import * as T from 'three';
import { mesh, mix, steps } from './geometry.mjs';
import { joinRow } from './hood.mjs';
import { headlampOutline } from './fascias.mjs';

// The painted front face: the bumper below the shut line, the upper fascia
// with a real opening for each headlamp, and the sweep and roll into the
// bonnet. Every vertex lies on the face profile and carries its exact normal.
// The skin is parameterized by (u, t): u is the signed column, t the mounting
// surface's height fraction, as for shell.end and the lamp hardpoints.

const marginX = .03, marginY = .012;   // paint kept between each opening and its box
const rowPitch = .006;                 // row spacing beside the openings (m)
const samples = 240;                   // points around each opening
const ringRows = [0, .06, .15, .27, .42, .6, .78, .92]; // fraction of the way from the opening to its box

// Corner arcs of the hardpoint outline, sampled densely enough for the paint edge.
function denseOutline(points, round = .16) {
  const out = [];
  points.forEach((here, i) => {
    const prev = points[(i + points.length - 1) % points.length], next = points[(i + 1) % points.length];
    const pre = here.map((x, k) => mix(x, prev[k], round)), post = here.map((x, k) => mix(x, next[k], round));
    const nextPre = next.map((x, k) => mix(x, here[k], round));
    for (let s = 0; s < 10; s++) {
      const t = s / 10;
      out.push(here.map((x, k) => (1 - t) ** 2 * pre[k] + 2 * t * (1 - t) * x + t * t * post[k]));
    }
    for (let s = 0; s < 8; s++) out.push(post.map((x, k) => mix(x, nextPre[k], s / 8)));
  });
  return out;
}

// Where a ray from c at angle a leaves a closed polygon: [segment, fraction, point].
function rayExit(polygon, c, a) {
  const d = [Math.cos(a), Math.sin(a)];
  let best = null;
  for (let j = 0; j < polygon.length; j++) {
    const p = polygon[j], q = polygon[(j + 1) % polygon.length];
    const e = [q[0] - p[0], q[1] - p[1]];
    const den = d[0] * e[1] - d[1] * e[0];
    if (Math.abs(den) < 1e-15) continue;
    const w = [p[0] - c[0], p[1] - c[1]];
    const s = (w[0] * e[1] - w[1] * e[0]) / den;   // distance along the ray
    const f = (w[0] * d[1] - w[1] * d[0]) / den;   // fraction along the edge
    if (s > 0 && f >= -1e-12 && f <= 1 + 1e-12 && (!best || s < best[3])) best = [j, f, [c[0] + s * d[0], c[1] + s * d[1]], s];
  }
  if (!best) throw new Error('Opening is not star-shaped about its centre');
  return best;
}

function surface(body, name, material, vertices, triangles) {
  const positions = [], normals = [], index = [];
  for (const { p, n } of vertices) {
    positions.push(p.x, p.y, p.z);
    normals.push(n.x, n.y, n.z);
  }
  const ab = new T.Vector3(), ac = new T.Vector3();
  for (const [a, b, c] of triangles) {
    // Wind every triangle to face along the surface normal.
    ab.subVectors(vertices[b].p, vertices[a].p);
    ac.subVectors(vertices[c].p, vertices[a].p);
    const n = vertices[a].n.clone().add(vertices[b].n).add(vertices[c].n);
    if (ab.cross(ac).dot(n) < 0) index.push(a, c, b);
    else index.push(a, b, c);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new T.Float32BufferAttribute(normals, 3));
  geometry.setIndex(index);
  return mesh(body, name, material, geometry);
}

function grid(body, name, material, us, vs, vertex) {
  const vertices = [], triangles = [], w = us.length;
  for (const v of vs) for (const u of us) vertices.push(vertex(u, v));
  for (let j = 0; j + 1 < vs.length; j++) for (let i = 0; i + 1 < w; i++) {
    const a = j * w + i;
    triangles.push([a, a + 1, a + w], [a + 1, a + w + 1, a + w]);
  }
  return surface(body, name, material, vertices, triangles);
}

export function buildFrontFace(body, cfg, f, hood, m, faceUs, bumperSeam) {
  const clamp1 = x => Math.max(-1, Math.min(1, x));
  const skin = (u, t) => hood.fascia(u, t);
  // Exact surface normal from the parameterization; one-sided at the borders.
  function normalAt(at, u, v, lo = 0, hi = 1) {
    const e = 1e-4;
    const du = at(clamp1(u + e), v).sub(at(clamp1(u - e), v));
    const dv = at(u, Math.min(hi, v + e)).sub(at(u, Math.max(lo, v - e)));
    return du.cross(dv).normalize();
  }
  const skinVertex = (u, t) => ({ p: skin(u, t), n: normalAt(skin, u, t) });
  const upper = (u, v) => mix(bumperSeam(u), 1, v);   // t of the upper fascia rows

  // Lamp hardpoints (fascias.mjs) to skin coordinates, as the lamps have always been placed.
  function lampToSkin(sign, u, v) {
    if (cfg.id === 'coupe') return [sign * u, v];
    const top = f.end(true, sign * u, 1).y;
    const y = mix(f.bumperUpperY + .014, top - .011, (v - .54) / .48);
    return [sign * u, (y - f.sill) / (top - f.sill)];
  }
  // 规格未指定：开口边缘取大灯 head 硬点轮廓，圆角按完整曲线采样。
  const outline = headlampOutline(cfg.id);
  const dense = denseOutline(outline);
  const mid = [0, 1].map(k => outline.reduce((s, p) => s + p[k], 0) / outline.length);
  // A near-metric plane for angles and spacing around each opening. Across the
  // face it measures arc length along the lamps' mid-height, which keeps the
  // paint ring evenly spaced where the face wraps round the corner. Upper-fascia
  // rows scale by the fascia height at the centre.
  const tRef = lampToSkin(1, ...mid)[1], lengths = [0], table = 2000;
  for (let i = 1; i <= table; i++) lengths.push(lengths[i - 1] + skin(i / table, tRef).distanceTo(skin((i - 1) / table, tRef)));
  const arc = u => {
    const x = Math.abs(u) * table, i = Math.min(table - 1, Math.floor(x));
    return Math.sign(u) * mix(lengths[i], lengths[i + 1], x - i);
  };
  const arcInverse = s => {
    const a = Math.min(Math.abs(s), lengths[table]);
    let i = 0, j = table;
    while (j - i > 1) { const k = (i + j) >> 1; if (lengths[k] <= a) i = k; else j = k; }
    return Math.sign(s) * (i + (a - lengths[i]) / (lengths[j] - lengths[i])) / table;
  };
  const scaleV = skin(0, 1).y - skin(0, bumperSeam(0)).y;
  const plane = (u, t) => [arc(u), (t - bumperSeam(u)) / (1 - bumperSeam(u)) * scaleV];
  const fromPlane = ([x, y]) => { const u = arcInverse(x); return [u, upper(u, y / scaleV)]; };
  // The right-hand opening fixes the box; the left one mirrors it.
  const shape = dense.map(([u, v]) => plane(...lampToSkin(1, u, v)));
  const box = [Math.min(...shape.map(p => p[0])) - marginX, Math.max(...shape.map(p => p[0])) + marginX,
    Math.min(...shape.map(p => p[1])) - marginY, Math.max(...shape.map(p => p[1])) + marginY];
  const u0 = arcInverse(box[0]), u1 = arcInverse(box[1]);
  const v0 = Math.max(.02, box[2] / scaleV), v1 = Math.min(1, box[3] / scaleV);

  const columns = [...new Set([...faceUs, -u1, -u0, u0, u1])].sort((a, b) => a - b);
  const count = Math.ceil((v1 - v0) * scaleV / rowPitch);
  const besideRows = steps(count).map(t => mix(v0, v1, t));
  const rows = [...new Set([...steps(20), ...besideRows])].sort((a, b) => a - b);
  const below = rows.filter(v => v <= v0), above = rows.filter(v => v >= v1);
  const beside = rows.filter(v => v >= v0 && v <= v1);
  const inside = (u, a, b) => u >= a - 1e-12 && u <= b + 1e-12;

  // Bumper, from the splitter to the shut line.
  grid(body, 'front_bumper', m.paint, columns, steps(12), (u, v) => skinVertex(u, v * bumperSeam(u)));
  // Upper fascia: full-width strips below and above the openings, and the
  // panels between and outside them.
  const upperVertex = (u, v) => skinVertex(u, upper(u, v));
  grid(body, 'front_upper_fascia', m.paint, columns, below, upperVertex);
  if (above.length > 1) grid(body, 'front_upper_fascia', m.paint, columns, above, upperVertex);
  for (const [a, b] of [[-1, -u1], [-u0, u0], [u1, 1]]) {
    const us = columns.filter(u => inside(u, a, b));
    if (us.length > 1) grid(body, 'front_upper_fascia', m.paint, us, beside, upperVertex);
  }
  // Sweep and roll above the mounting surface.
  const roll = (u, s) => hood.upperFascia(u, s);
  const rollRows = [...steps(12).map(t => t * joinRow), ...steps(16).slice(1).map(t => mix(joinRow, 1, t))];
  grid(body, 'front_upper_fascia', m.paint, columns, rollRows, (u, s) => ({ p: roll(u, s), n: normalAt(roll, u, s) }));

  // Paint ring between each box and its opening. Its outer edge reuses the
  // strips' vertices; its inner edge is the opening, shared with the seal.
  const openings = new Map();
  for (const sign of [-1, 1]) {
    const lo = sign > 0 ? u0 : -u1, hi = sign > 0 ? u1 : -u0;
    const centre = plane(...lampToSkin(sign, ...mid));
    const polygon = dense.map(([u, v]) => plane(...lampToSkin(sign, u, v)));
    const angle = p => Math.atan2(p[1] - centre[1], p[0] - centre[0]);
    // Box perimeter, as [u, v] pairs on the strips' grid.
    const across = columns.filter(u => inside(u, lo, hi));
    const perimeter = [...across.map(u => [u, v0]), ...beside.slice(1, -1).map(v => [hi, v]),
      ...across.slice().reverse().map(u => [u, v1]), ...beside.slice(1, -1).reverse().map(v => [lo, v])];
    const outer = perimeter.map(([u, v]) => ({ uv: [u, v], at: angle([arc(u), v * scaleV]) }))
      .sort((a, b) => a.at - b.at);
    const rect = [[arc(lo), v0 * scaleV], [arc(hi), v0 * scaleV], [arc(hi), v1 * scaleV], [arc(lo), v1 * scaleV]];
    // Even spacing along the opening keeps the narrow lamp tips in shape.
    const along = [0];
    polygon.forEach((p, j) => {
      const q = polygon[(j + 1) % polygon.length];
      along.push(along[j] + Math.hypot(q[0] - p[0], q[1] - p[1]));
    });
    const ring = [];
    for (let k = 0, j = 0; k < samples; k++) {
      const s = along.at(-1) * k / samples;
      while (along[j + 1] < s) j++;
      const frac = (s - along[j]) / (along[j + 1] - along[j]);
      const lamp = [0, 1].map(i => mix(dense[j][i], dense[(j + 1) % dense.length][i], frac));
      const edge = lampToSkin(sign, ...lamp), opening = plane(...edge), a = angle(opening);
      ring.push({ lamp, skin: edge, at: a, opening, box: rayExit(rect, centre, a)[2] });
    }
    ring.sort((p, q) => p.at - q.at);
    const vertices = [], triangles = [];
    const rowStart = [];
    for (const r of ringRows) {
      rowStart.push(vertices.length);
      for (const s of ring) {
        const [u, t] = r === 0 ? s.skin : fromPlane([0, 1].map(i => mix(s.opening[i], s.box[i], r)));
        vertices.push(skinVertex(u, t));
      }
    }
    for (let i = 0; i + 1 < ringRows.length; i++) for (let k = 0; k < samples; k++) {
      const a = rowStart[i] + k, b = rowStart[i] + (k + 1) % samples;
      const c = rowStart[i + 1] + k, d = rowStart[i + 1] + (k + 1) % samples;
      triangles.push([a, b, c], [b, d, c]);
    }
    // Zip the last ring row to the box perimeter by angle.
    const inner = rowStart.at(-1), base = vertices.length;
    for (const { uv } of outer) vertices.push(upperVertex(...uv));
    let i = 0, k = 0;
    const innerAt = n => ring[n % samples].at + 2 * Math.PI * Math.floor(n / samples);
    const outerAt = n => outer[n % outer.length].at + 2 * Math.PI * Math.floor(n / outer.length);
    // Start both loops at the first sample past the box's first vertex.
    while (innerAt(k) < outerAt(0)) k++;
    const k0 = k;
    while (i < outer.length || k < k0 + samples) {
      const nextOuter = i < outer.length ? outerAt(i + 1) : Infinity;
      const nextInner = k < k0 + samples ? innerAt(k + 1) : Infinity;
      const o = base + i % outer.length, n = inner + k % samples;
      if (nextOuter <= nextInner) { triangles.push([o, base + (i + 1) % outer.length, n]); i++; }
      else { triangles.push([o, inner + (k + 1) % samples, n]); k++; }
    }
    surface(body, 'front_upper_fascia', m.paint, vertices, triangles);
    openings.set(sign, { mid, ring: ring.map(({ lamp, skin: s }) => ({ lamp, skin: s })) });
  }
  return { openings, lampPoint: (sign, u, v) => skin(...lampToSkin(sign, u, v)), skinPoint: skin };
}
