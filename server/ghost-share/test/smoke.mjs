// 对本地 wrangler dev（或 BASE 指定的线上地址）跑一遍接口行为检查。
const BASE = process.env.BASE ?? 'http://127.0.0.1:8787';
const ORIGIN = 'https://ggu29943.github.io';
let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${extra}`); if (!ok) failed++; };

function payload(meta, bodyBytes = 64) {
  const header = new TextEncoder().encode(JSON.stringify(meta));
  const out = new Uint8Array(7 + header.length + bodyBytes);
  out.set([0x41, 0x50, 0x58, 0x47, 1, header.length & 255, header.length >> 8]);
  out.set(header, 7);
  for (let i = 7 + header.length; i < out.length; i++) out[i] = i * 37 & 255;
  return out;
}
const meta = { track: 'valley', car: 'hatch', lapMs: 85729, name: '小明', game: '1.2.0' };
const post = body => fetch(`${BASE}/ghosts`, { method: 'POST', body, headers: { Origin: ORIGIN, 'Content-Type': 'application/octet-stream' } });

const pre = await fetch(`${BASE}/ghosts`, { method: 'OPTIONS', headers: { Origin: ORIGIN, 'Access-Control-Request-Method': 'POST' } });
check('preflight allows github.io', pre.status === 204 && pre.headers.get('access-control-allow-origin') === ORIGIN);
const evil = await fetch(`${BASE}/ghosts/ABCDEF`, { headers: { Origin: 'https://evil.example' } });
check('foreign origin gets no CORS header', !evil.headers.get('access-control-allow-origin'));

const bytes = payload(meta);
const up = await post(bytes);
const { code, expiresAt } = await up.json();
check('upload returns 201 and code', up.status === 201 && /^[23456789A-HJKMNP-Z]{6}$/.test(code), `${up.status} ${code}`);
const days = (Date.parse(expiresAt) - Date.now()) / 86400000;
check('expires in 90 days', days > 89.9 && days <= 90, days.toFixed(2));
const down = await fetch(`${BASE}/ghosts/${code.toLowerCase()}`, { headers: { Origin: 'https://localhost' } });
const back = new Uint8Array(await down.arrayBuffer());
check('fetch returns identical bytes (lowercase code ok)', down.status === 200 && back.length === bytes.length && back.every((b, i) => b === bytes[i]));
check('APK origin allowed', down.headers.get('access-control-allow-origin') === 'https://localhost');
check('unknown code is 404', (await fetch(`${BASE}/ghosts/222222`)).status === 404);
check('malformed code is 404', (await fetch(`${BASE}/ghosts/hello!`)).status === 404);
check('bad track rejected', (await post(payload({ ...meta, track: 'moon' }))).status === 400);
check('garbage rejected', (await post(new Uint8Array(100))).status === 400);
check('oversize rejected', (await post(payload(meta, 25 * 1024))).status === 413);
const statuses = [];
for (let i = 0; i < 6; i++) statuses.push((await post(payload(meta))).status);
check('upload rate limited within a minute', statuses.includes(429), statuses.join(','));
process.exit(failed ? 1 : 0);
