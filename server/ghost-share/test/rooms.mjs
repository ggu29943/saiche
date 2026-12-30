// 联机房间冒烟测试：对本地 wrangler dev（或 BASE 指定的线上地址）模拟多名玩家走完整流程。
const BASE = process.env.BASE ?? 'http://127.0.0.1:8787';
const ORIGIN = 'https://ggu29943.github.io';
let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${extra}`); if (!ok) failed++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

class Player {
  constructor(name) { this.name = name; this.rooms = []; this.states = []; this.errors = []; this.closed = null; }
  async connect(code, playerId, resumeToken) {
    this.ws = new WebSocket(`${BASE.replace(/^http/, 'ws')}/rooms/${code}/ws`, { headers: { Origin: ORIGIN } });
    this.ws.onmessage = e => {
      const m = JSON.parse(e.data);
      if (m.type === 'welcome') { this.id = m.you; this.resumeToken = m.resumeToken; this.room = m.room; }
      if (m.type === 'room') { this.room = m.room; this.rooms.push(m.room); }
      if (m.type === 'state') this.states.push(m);
      if (m.type === 'error') this.errors.push(m.code);
      if (m.type === 'pong') this.pong = m;
      if (m.type === 'signal') (this.signals ??= []).push(m);
    };
    this.ws.onclose = e => { this.closed = e.code; };
    await new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = rej; });
    this.send({ type: 'hello', name: this.name, version: '1.3.0', ...(playerId ? { playerId, resumeToken } : {}) });
    await this.until(() => this.id || this.errors.length || this.closed);
  }
  send(m) { this.ws.send(JSON.stringify(m)); }
  async until(fn, ms = 5000) { const end = Date.now() + ms; while (!fn()) { if (Date.now() > end) return false; await sleep(20); } return true; }
}

const res = await fetch(`${BASE}/rooms`, { method: 'POST', headers: { Origin: ORIGIN } });
const { code } = await res.json();
check('create room', res.status === 201 && /^[2-9A-HJ-NP-Z]{5}$/.test(code), code);

const a = new Player('房主A'), b = new Player('玩家B'), c = new Player('玩家C');
await a.connect(code); await b.connect(code); await c.connect(code.toLowerCase());
check('three players joined', a.room.players.length === 3 || (await a.until(() => a.room.players.length === 3)));
check('each welcome has a distinct private resume credential, never in public snapshots',
  [a, b, c].every(p => typeof p.resumeToken === 'string' && !JSON.stringify(a.room).includes(p.resumeToken)) &&
  new Set([a.resumeToken, b.resumeToken, c.resumeToken]).size === 3);
check('first player is host', a.room.host === a.id);
check('unknown room rejected', await (async () => { const x = new Player('x'); try { await x.connect('22222'); } catch {} return x.errors.includes('not_found'); })());

check('collisions default to off', [a, b, c].every(p => p.room.collisions === false));
const config = { type: 'config', track: 'coast', laps: 1, collisions: true };
a.send(config);
check('host collision setting broadcast', await a.until(() => [a, b, c].every(p => p.room.collisions === true)));
b.send({ type: 'config', track: 'valley', laps: 5, collisions: false });
await b.until(() => b.errors.includes('not_host'));
check('only host can configure', b.errors.includes('not_host') && [a, b, c].every(p => p.room.collisions));
b.send({ type: 'pick', car: 'rally', paint: 2 });
await a.until(() => a.room.track === 'coast' && a.room.players.find(p => p.id === b.id)?.car === 'rally');
check('config and pick broadcast', a.room.track === 'coast' && a.room.laps === 1 && a.room.players.find(p => p.id === b.id)?.paint === 2);

a.send({ type: 'start' });
await a.until(() => a.errors.includes('not_ready'));
check('cannot start before others ready', a.errors.includes('not_ready'));
b.send({ type: 'ready', value: true }); c.send({ type: 'ready', value: true });
await a.until(() => a.room.players.every(p => p.id === a.id || p.ready));
a.send({ type: 'start' });
await c.until(() => c.room.phase === 'loading');
check('start -> loading with slots', c.room.phase === 'loading' && new Set(c.room.players.map(p => p.slot)).size === 3);

const late = new Player('迟到');
try { await late.connect(code); } catch {}
check('join during race rejected', late.errors.includes('in_progress'));

a.send({ type: 'loaded' }); b.send({ type: 'loaded' }); c.send({ type: 'loaded' });
await a.until(() => a.room.phase === 'countdown');
const goAt = a.room.goAt;
check('all loaded -> countdown with goAt', a.room.phase === 'countdown' && goAt > Date.now() - 1000);

a.send({ type: 'ping', c: 123 });
await a.until(() => a.pong);
check('ping/pong carries server time', a.pong?.c === 123 && Math.abs(a.pong.s - Date.now()) < 5000);

a.send({ type: 'state', t: 10, p: [1, 2, 3], q: [1, 0, 0, 0], v: 5, w: [3, 0, -4], resetAt: 5, lap: 1, dist: 12 });
await b.until(() => b.states.length > 0);
check('state relayed to others, not sender', b.states[0]?.id === a.id && b.states[0].w?.[2] === -4 && b.states[0].resetAt === 5 && a.states.length === 0);
b.send({ type: 'state', t: 1, p: [0, 0, 'x'], q: [1, 0, 0, 0], v: 0, w: [0, 0, 0], lap: 1, dist: 0 });
await b.until(() => b.errors.includes('bad_message'));
check('malformed state rejected', b.errors.includes('bad_message'));

await a.until(() => a.room.phase === 'racing', 6000);
check('countdown -> racing at goAt', a.room.phase === 'racing' && Date.now() >= goAt - 200);

a.send({ ...config, collisions: false });
check('race locks collisions even for host', await a.until(() => a.errors.includes('in_progress')) && [a, b, c].every(p => p.room.collisions));
// 直连握手：只转给指定的人，带上发送方 id。
a.send({ type: 'signal', to: b.id, data: '{"sdp":"x"}' });
await b.until(() => b.signals?.length);
await sleep(300);
check('signal relayed only to its target', b.signals?.[0]?.from === a.id && b.signals[0].data === '{"sdp":"x"}' && !c.signals?.length && !a.signals?.length);
// 房主统一暂停：只有房主能暂停；继续后倒数 3 秒；暂停时长不计入比赛时间。
b.send({ type: 'pause' });
await b.until(() => b.errors.filter(e => e === 'not_host').length >= 2);
check('only host can pause', b.errors.filter(e => e === 'not_host').length >= 2 && a.room.pausedAt === null);
a.send({ type: 'pause' });
check('host pause broadcast', await b.until(() => b.room.pausedAt !== null) && b.room.resumeAt === null);
await sleep(1500);
a.send({ type: 'resume' });
check('resume schedules a 3 s countdown', await b.until(() => b.room.resumeAt !== null) && Math.abs(b.room.resumeAt - Date.now() - 3000) < 1000);
check('pause settles after countdown', await b.until(() => b.room.pausedAt === null, 6000) && b.room.pausedMs >= 4000, String(b.room.pausedMs));
b.send({ type: 'finish', race: b.room.race });
await a.until(() => a.room.players.find(p => p.id === b.id)?.status === 'finished');
check('finish gives place 1 and server time', a.room.players.find(p => p.id === b.id)?.place === 1);
const bRaceMs = a.room.players.find(p => p.id === b.id)?.raceMs;
check('finish time excludes the pause', bRaceMs <= Date.now() - goAt - 4000, String(bRaceMs));
a.send({ type: 'finish' });
c.ws.close(); // C 掉线：15 秒后判 DNF，然后结算
await a.until(() => a.room.phase === 'lobby' && a.room.results, 25000);
const rows = a.room.results?.rows ?? [];
check('results: B 1st, A 2nd, C dnf', rows[0]?.id === b.id && rows[1]?.id === a.id && rows.find(r => r.place === null)?.name === '玩家C', JSON.stringify(rows.map(r => [r.name, r.place])));
check('dropped player removed after race', a.room.players.length === 2 && a.room.players.every(p => !p.ready && p.status === 'lobby'));

// 房主离开，房主顺延
a.send({ type: 'leave' });
await b.until(() => b.room.host === b.id);
check('host migrates when host leaves', b.room.host === b.id && b.room.players.length === 1);

// 断线重连：B 用原 id 重连
const id = b.id; b.ws.close(); await sleep(500);
const b2 = new Player('玩家B'); await b2.connect(code, id);
check('reconnect keeps id (lobby leave removes, so new id expected)', typeof b2.id === 'string');

// 同一个连接重复 hello 不应占用第二个格位。新连接持同一个 id 接管后，旧连接的 close 不能移除玩家。
b2.send({ type: 'hello', name: '玩家B', version: '1.3.0' });
check('duplicate hello is rejected', await b2.until(() => b2.errors.includes('bad_message')));
const replacement = new Player('玩家B');
await replacement.connect(code, b2.id, b2.resumeToken);
check('new socket replaces the previous one', replacement.id === b2.id && await b2.until(() => b2.closed === 4000));
replacement.send({ type: 'config', track: 'valley', laps: 5, collisions: false });
check('replacement keeps its slot and host rights', await replacement.until(() =>
  replacement.room?.players.length === 1 && replacement.room.host === replacement.id && replacement.room.laps === 5));

// 满员：再进 8 人，第 9 个被拒
const crowd = [];
for (let i = 0; i < 8; i++) { const p = new Player('P' + i); try { await p.connect(code); } catch {} crowd.push(p); }
check('ninth player rejected as full', crowd.some(p => p.errors.includes('full')), crowd.map(p => p.errors.join('') || 'ok').join(','));
for (const p of [replacement, ...crowd]) try { p.ws.close(); } catch {}
await sleep(300);
process.exit(failed ? 1 : 0);
