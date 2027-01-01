import { Float32BufferAttribute, Vector3 } from 'three';

// Punch a convex throat through the stamped face *inside* its rolled perimeter.
// Clip in front elevation so the sidewalls and all three mounting heights can
// keep their own rake. Split vertices inherit normals from the uncut skin.
export function cutDuct(body, outline, edge) {
  const center = outline.reduce((p, q) => p.addScaledVector(q, 1 / outline.length), new Vector3());
  const planes = outline.slice(1).map((b, i) => {
    const a = outline[i], dx = b.x-a.x, dy = b.y-a.y;
    const sign = Math.sign(dx*(center.y-a.y) - dy*(center.x-a.x));
    return p => sign * (dx*(p.y-a.y) - dy*(p.x-a.x));
  });
  if (edge) planes.push(edge);
  const bottom = Math.min(...outline.map(p=>p.y));
  const top = Math.max(...outline.map(p=>p.y));
  const left = Math.min(...outline.map(p=>p.x));
  const right = Math.max(...outline.map(p=>p.x));
  for (const panel of body.children) {
    if (!['front_bumper','front_upper_fascia'].includes(panel.name)) continue;
    const g = panel.geometry;
    g.computeBoundingBox();
    const {min, max} = g.boundingBox;
    if (min.x>=right || max.x<=left || min.y>=top || max.y<=bottom) continue;
    const position = g.getAttribute('position'), normal = g.getAttribute('normal');
    const vertices = Array.from({length:position.count}, (_,i) => ({
      p: new Vector3().fromBufferAttribute(position,i), n: new Vector3().fromBufferAttribute(normal,i),
    }));
    const index = g.index.array, result = [], cuts = new Map();
    for (let i=0; i<index.length; i+=3) {
      let poly = [index[i],index[i+1],index[i+2]];
      if (planes.some(side=>poly.every(j=>side(vertices[j].p)<=0))) {
        result.push(...poly);
        continue;
      }
      for (const [k,side] of planes.entries()) {
        if (poly.length<3) break;
        const stay = [], shed = [];
        let a = poly.at(-1), da = side(vertices[a].p);
        for (const b of poly) {
          const db = side(vertices[b].p);
          if (da * db < 0) {
            const key = [k, Math.min(a,b), Math.max(a,b)].join('/');
            if (!cuts.has(key)) {
              const lerp = field => vertices[a][field].clone().lerp(vertices[b][field], da/(da-db));
              cuts.set(key,vertices.length);
              vertices.push({p:lerp('p'),n:lerp('n').normalize()});
            }
            stay.push(cuts.get(key));
            shed.push(cuts.get(key));
          }
          if (db >= 0) stay.push(b);
          if (db <= 0) shed.push(b);
          a = b;
          da = db;
        }
        for (let j=2; j<shed.length; j++) result.push(shed[0],shed[j-1],shed[j]);
        poly = stay;
      }
    }
    g.setAttribute('position',new Float32BufferAttribute(vertices.flatMap(v=>v.p.toArray()),3));
    g.setAttribute('normal',new Float32BufferAttribute(vertices.flatMap(v=>v.n.toArray()),3));
    g.setIndex(result);
  }
}
