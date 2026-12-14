// 联机直连（1.3.0）：比赛中每两个玩家之间试着建一条 WebRTC 数据通道，只用来发位置。
// 默认走 Cloudflare 中转；测到直连明显更快才切到直连，直连变慢或断了马上退回中转。
// 房间状态（开始、冲线、暂停、结算）始终走服务器，这里不管。
import type { CarState } from './protocol';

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
  /** 对方到服务器的往返。 */
  remoteServerRtt: number | null;
  better: number;
  worse: number;
  lastPong: number;
  /** 对方的 SDP 到之前先到的 ICE 候选。 */
  pending: RTCIceCandidateInit[];
}

export function directSupported() {
  return typeof RTCPeerConnection === 'function';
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
    for (const id of ids) if (id !== this.you && !this.peers.has(id)) this.connect(id);
    for (const id of [...this.peers.keys()]) if (!ids.includes(id)) this.drop(id);
  }

  private connect(id: string) {
    let pc: RTCPeerConnection;
    try { pc = new RTCPeerConnection({ iceServers: ICE_SERVERS }); }
    catch { return; }
    const peer: Peer = { id, pc, path: 'relay', rtt: null, remoteServerRtt: null, better: 0, worse: 0, lastPong: 0, pending: [] };
    this.peers.set(id, peer);
    pc.onicecandidate = event => { if (event.candidate) this.signal(id, JSON.stringify({ ice: event.candidate.toJSON() })); };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') peer.path = 'relay';
    };
    // 两边只有一方发起（id 小的），另一方等对方的通道，避免双方同时发 offer 撞车。
    if (this.you < id) {
      this.attach(peer, pc.createDataChannel('state', { ordered: false, maxRetransmits: 0 }));
      void pc.createOffer().then(offer => pc.setLocalDescription(offer))
        .then(() => this.signal(id, JSON.stringify({ sdp: pc.localDescription }))).catch(() => this.drop(id));
    } else {
      pc.ondatachannel = event => this.attach(peer, event.channel);
    }
  }

  private attach(peer: Peer, channel: RTCDataChannel) {
    peer.channel = channel;
    channel.onmessage = event => this.receive(peer, event.data);
    channel.onclose = () => { peer.path = 'relay'; };
  }

  /** 服务器转来的握手消息。 */
  async handleSignal(from: string, data: string) {
    let message: { sdp?: RTCSessionDescriptionInit; ice?: RTCIceCandidateInit };
    try { message = JSON.parse(data) as typeof message; } catch { return; }
    if (!this.peers.has(from) && from !== this.you && message.sdp?.type === 'offer') this.connect(from);
    const peer = this.peers.get(from);
    if (!peer) return;
    const { pc } = peer;
    try {
      if (message.sdp) {
        await pc.setRemoteDescription(message.sdp);
        for (const candidate of peer.pending.splice(0)) await pc.addIceCandidate(candidate);
        if (message.sdp.type === 'offer') {
          await pc.setLocalDescription(await pc.createAnswer());
          this.signal(from, JSON.stringify({ sdp: pc.localDescription }));
        }
      } else if (message.ice) {
        if (pc.remoteDescription) await pc.addIceCandidate(message.ice);
        else peer.pending.push(message.ice);
      }
    } catch { /* 握手失败：这一对就一直走中转 */ }
  }

  private receive(peer: Peer, raw: unknown) {
    if (typeof raw !== 'string') return;
    let message: Wire;
    try { message = JSON.parse(raw) as Wire; } catch { return; }
    if (message.k === 's') this.onState(peer.id, message.s);
    else if (message.k === 'p') this.write(peer, { k: 'q', c: message.c, r: this.serverRtt() });
    else if (message.k === 'q') this.pong(peer, performance.now() - message.c, message.r);
  }

  private pong(peer: Peer, sample: number, remoteServerRtt: number | null) {
    if (sample < 0 || sample > 10_000) return;
    peer.lastPong = performance.now();
    peer.rtt = peer.rtt === null ? sample : peer.rtt * .7 + sample * .3;
    peer.remoteServerRtt = remoteServerRtt;
    if (directIsFaster(peer.rtt, this.serverRtt(), remoteServerRtt)) { peer.better++; peer.worse = 0; }
    else { peer.worse++; peer.better = 0; }
    if (peer.path === 'relay' && peer.better >= SWITCH_AFTER) peer.path = 'direct';
    if (peer.path === 'direct' && peer.worse >= 2) peer.path = 'relay';
  }

  private probe = () => {
    const now = performance.now();
    for (const peer of this.peers.values()) {
      if (peer.path === 'direct' && now - peer.lastPong > DIRECT_TIMEOUT_MS) { peer.path = 'relay'; peer.better = 0; }
      this.write(peer, { k: 'p', c: now, r: this.serverRtt() });
    }
  };

  private write(peer: Peer, message: Wire) {
    if (peer.channel?.readyState !== 'open') return false;
    try { peer.channel.send(JSON.stringify(message)); return true; } catch { return false; }
  }

  /** 发自己的位置：走直连的玩家直接发；返回 true 表示还有人要靠服务器中转。 */
  send(state: CarState) {
    let relay = false;
    for (const id of this.wanted) {
      const peer = this.peers.get(id);
      if (!peer || peer.path !== 'direct' || !this.write(peer, { k: 's', s: state })) relay = true;
    }
    return relay;
  }

  paths(): Record<string, Path> {
    return Object.fromEntries([...this.peers.values()].map(peer => [peer.id, peer.path]));
  }

  private drop(id: string) {
    const peer = this.peers.get(id);
    this.peers.delete(id);
    try { peer?.channel?.close(); peer?.pc.close(); } catch { /* 已关闭 */ }
  }

  dispose() {
    window.clearInterval(this.probeTimer);
    for (const id of [...this.peers.keys()]) this.drop(id);
  }
}
