// 联机直连（1.3.0）：比赛中每两个玩家之间试着建一条 WebRTC 数据通道，只用来发位置。
// 默认走 Cloudflare 中转；测到直连明显更快才切到直连，直连变慢或断了马上退回中转。
// 房间状态（开始、冲线、暂停、结算）始终走服务器，这里不管。
import { MAX_MESSAGE_BYTES, messageBytes, parseCarState, type CarState } from './protocol';

export type Path = 'relay' | 'direct';

/** 打洞用的公共 STUN：Cloudflare 的，加一个国内能连的备用。连不上也没关系，最多只能走中转。 */
const ICE_SERVERS: RTCIceServer[] = [{ urls: 'stun:stun.cloudflare.com:3478' }, { urls: 'stun:stun.miwifi.com:3478' }];
/** 直连每隔这么久测一次往返（不经过服务器，不占请求额度）。 */
const PROBE_MS = 1000;
/** 直连至少比中转快这么多（往返 ms），才算「更快」。 */
const FASTER_BY_MS = 10;
/** 连续这么多次更快才切到直连，避免来回跳。 */
const SWITCH_AFTER = 3;
/** 直连这么久没回应就退回中转。 */
const DIRECT_TIMEOUT_MS = 2500;

type Wire =
  | { k: 's'; s: CarState }
  /** 测往返：c 是发送时刻，r 是发送方自己到服务器的往返（中转要经过两边）。 */
  | { k: 'p'; c: number; r: number | null }
  | { k: 'q'; c: number; r: number | null };

interface Peer {
  id: string;
  pc: RTCPeerConnection;
  channel?: RTCDataChannel;
  path: Path;
  /** 直连往返（平滑后）。 */
  rtt: number | null;
  better: number;
  worse: number;
  lastPong: number;
  /** 对方的 SDP 到之前先到的 ICE 候选。 */
  pending: RTCIceCandidateInit[];
}

function parseWire(raw: unknown): Wire | null {
  if (typeof raw !== 'string' || raw.length > MAX_MESSAGE_BYTES || messageBytes(raw) > MAX_MESSAGE_BYTES) return null;
  let packet: Record<string, unknown>;
  try { packet = JSON.parse(raw); } catch { return null; }
  if (!packet || typeof packet !== 'object') return null;
  const { k, c, r } = packet;
  if (k === 's') {
    const s = parseCarState(packet.s);
    return s && { k, s };
  }
  if ((k !== 'p' && k !== 'q') || typeof c !== 'number' || !Number.isFinite(c)) return null;
  if (r !== null && (typeof r !== 'number' || !Number.isFinite(r) || r < 0)) return null;
  return { k, c, r };
}

function useRelay(peer: Peer) {
  peer.path = 'relay';
  peer.better = peer.worse = 0;
}

/** 中转往返 ≈ 我到服务器 + 对方到服务器。直连往返比它少 FASTER_BY_MS 以上才算更快。 */
export function directIsFaster(direct: number | null, mine: number | null, theirs: number | null) {
  return direct !== null && mine !== null && theirs !== null && direct + FASTER_BY_MS < mine + theirs;
}

export class PeerMesh {
  private readonly peers = new Map<string, Peer>();
  /** 应该连上的玩家。没建成连接的人也要靠中转收到位置。 */
  private wanted: string[] = [];
  private probeTimer?: number;

  constructor(private readonly you: string,
    private readonly signal: (to: string, data: string) => void,
    private readonly onState: (id: string, state: CarState) => void,
    private readonly serverRtt: () => number | null) {
    this.probeTimer = window.setInterval(this.probe, PROBE_MS);
  }

  /** 和这些玩家保持连接；不在名单里的断开。 */
  sync(ids: readonly string[]) {
    this.wanted = ids.filter(id => id !== this.you);
    for (const id of this.wanted) if (!this.peers.has(id)) this.connect(id);
    for (const peer of this.peers.values()) if (!this.wanted.includes(peer.id)) this.drop(peer);
  }

  private connect(id: string) {
    let pc: RTCPeerConnection;
    try { pc = new RTCPeerConnection({ iceServers: ICE_SERVERS }); }
    catch { return; }
    const peer: Peer = { id, pc, path: 'relay', rtt: null, better: 0, worse: 0, lastPong: 0, pending: [] };
    this.peers.set(id, peer);
    pc.onicecandidate = event => { if (event.candidate) this.signal(id, JSON.stringify({ ice: event.candidate.toJSON() })); };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') this.drop(peer);
    };
    // 两边只有一方发起（id 小的），另一方等对方的通道，避免双方同时发 offer 撞车。
    if (this.you < id) {
      void this.offer(peer);
    } else {
      pc.ondatachannel = event => this.attach(peer, event.channel);
    }
  }

  private async offer(peer: Peer) {
    const { pc } = peer;
    try {
      this.attach(peer, pc.createDataChannel('state', { ordered: false, maxRetransmits: 0 }));
      await pc.setLocalDescription(await pc.createOffer());
      this.sendDescription(peer);
    } catch { this.drop(peer); }
  }

  private sendDescription(peer: Peer) {
    if (this.peers.get(peer.id) === peer) this.signal(peer.id, JSON.stringify({ sdp: peer.pc.localDescription }));
  }

  private attach(peer: Peer, channel: RTCDataChannel) {
    if (peer.channel) {
      peer.channel.onmessage = peer.channel.onclose = null;
      peer.channel.close();
      useRelay(peer);
    }
    peer.channel = channel;
    channel.onmessage = event => this.receive(peer, event.data);
    channel.onclose = () => useRelay(peer);
  }

  /** 服务器转来的握手消息。 */
  async handleSignal(from: string, data: string) {
    if (!this.wanted.includes(from)) return;
    let message: { sdp?: RTCSessionDescriptionInit; ice?: RTCIceCandidateInit };
    try { message = JSON.parse(data) as typeof message; } catch { return; }
    if (!message || typeof message !== 'object') return;
    if (!this.peers.has(from) && message.sdp?.type === 'offer') this.connect(from);
    const peer = this.peers.get(from);
    if (!peer) return;
    const { pc } = peer;
    try {
      if (message.sdp) {
        await pc.setRemoteDescription(message.sdp);
        for (const candidate of peer.pending.splice(0)) await pc.addIceCandidate(candidate);
        if (message.sdp.type === 'offer') {
          await pc.setLocalDescription(await pc.createAnswer());
          this.sendDescription(peer);
        }
      } else if (message.ice) {
        if (pc.remoteDescription) await pc.addIceCandidate(message.ice);
        else peer.pending.push(message.ice);
      }
    } catch { /* 握手失败：这一对就一直走中转 */ }
  }

  private receive(peer: Peer, raw: unknown) {
    const message = parseWire(raw);
    if (!message) return;
    if (message.k === 's') this.onState(peer.id, message.s);
    else if (message.k === 'p') this.write(peer, JSON.stringify({ k: 'q', c: message.c, r: this.serverRtt() }));
    else if (message.k === 'q') this.pong(peer, performance.now() - message.c, message.r);
  }

  private pong(peer: Peer, sample: number, remoteServerRtt: number | null) {
    if (sample < 0 || sample > 10_000) return;
    peer.lastPong = performance.now();
    peer.rtt = peer.rtt === null ? sample : peer.rtt * .7 + sample * .3;
    if (directIsFaster(peer.rtt, this.serverRtt(), remoteServerRtt)) { peer.better++; peer.worse = 0; }
    else { peer.worse++; peer.better = 0; }
    if (peer.path === 'relay' && peer.better >= SWITCH_AFTER) peer.path = 'direct';
    if (peer.path === 'direct' && peer.worse >= 2) useRelay(peer);
  }

  private probe = () => {
    const now = performance.now();
    const probe = JSON.stringify({ k: 'p', c: now, r: this.serverRtt() });
    for (const peer of this.peers.values()) {
      if (now - peer.lastPong > DIRECT_TIMEOUT_MS) useRelay(peer);
      this.write(peer, probe);
    }
  };

  private write(peer: Peer, text: string) {
    if (peer.channel?.readyState === 'open') {
      try { peer.channel.send(text); return true; } catch { /* 本包立即改走中转 */ }
    }
    useRelay(peer);
    return false;
  }

  /** 发自己的位置：走直连的玩家直接发；返回 true 表示还有人要靠服务器中转。 */
  send(state: CarState) {
    let relay = false;
    let packet: string | undefined;
    for (const id of this.wanted) {
      const peer = this.peers.get(id);
      if (!peer || peer.path !== 'direct') { relay = true; continue; }
      packet ??= JSON.stringify({ k: 's', s: state });
      if (!this.write(peer, packet)) relay = true;
    }
    return relay;
  }

  paths(): Record<string, Path> {
    return Object.fromEntries([...this.peers.values()].map(peer => [peer.id, peer.path]));
  }

  private drop(peer: Peer) {
    // 上一条连接的异步握手结束时，同一玩家可能已建好新连接。
    if (this.peers.get(peer.id) !== peer) return;
    this.peers.delete(peer.id);
    const { pc, channel } = peer;
    pc.onicecandidate = pc.onconnectionstatechange = pc.ondatachannel = null;
    if (channel) channel.onmessage = channel.onclose = null;
    pc.close();
  }

  dispose() {
    window.clearInterval(this.probeTimer);
    this.wanted = [];
    for (const peer of this.peers.values()) this.drop(peer);
  }
}
