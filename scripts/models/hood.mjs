import { clamp, mix, smooth, v3 } from './geometry.mjs';

// The original upper fascia still fixes the bonnet: its top edge places the
// 70 mm roll, and with it the bonnet's front edge and crown. The painted face is
// a separate profile: the original raked bumper, a parabolic sweep tangent to
// it, and the roll from the point where the sweep reaches it.
const radius = .07;
const runout = .012;
const bulge = .020;
export const joinRow = .5;

function tangentZ(faceZ, slopeAt) {
  let z = faceZ - radius;
  // The tangent point of the 70 mm circle depends on the slope of the loft there.
  for (let i = 0; i < 8; i++) z = faceZ - radius * (1 - Math.sin(Math.atan(slopeAt(z))));
  return z;
}

export function createHood(base, frame) {
  const { noseZ, axle, beltLimit, bumperFloor, edgeHeight } = base;
  const halfWidth = base.bodyWidth / 2;
  const glass = frame.panePoint(true, 0, .060);
  const rise = glass.y - edgeHeight;
  // The rally optics move rigidly. Lift their painted mounting surface with
  // them, leaving the grille, its outer flange and the bumper shut line fixed.
  const lampLift = base.lampLift ?? 0;
  function liftAtHeight(u,y) {
    if (!lampLift) return 0;
    const outer = smooth((Math.abs(u)-.336)/.044);
    const low = mix(.595,.485,outer), high = mix(.627,.507,outer);
    return lampLift*smooth((y-low)/(high-low));
  }
  function mounting(u,t) {
    const p = base.end(true,u,t);
    p.y += liftAtHeight(u,p.y);
    return p;
  }
  function mountingEdge(u) {
    const edge = mounting(u,1), below = mounting(u,.9999);
    const slope = (edge.z - below.z) / (edge.y - below.y);
    return { edge, slope, faceZ: edge.z + slope * runout / 2 };
  }
  const front = tangentZ(mountingEdge(0).faceZ, z => (rise + 4*bulge)/(z-glass.z));
  const length = front - glass.z;
  const progress = z => (front-z)/length;
  const slopeAt = z => (rise + 4*bulge*(1-2*progress(z)))/length;
  const heightAt = (x,z) => {
    const t = progress(z);
    return edgeHeight + rise*t + 4*bulge*t*(1-t) - .038*(x/halfWidth)**2;
  };
  const columns = new Map();
  function column(u) {
    if (columns.has(u)) return columns.get(u);
    const { edge, faceZ } = mountingEdge(u);
    const z = tangentZ(faceZ,slopeAt), y = heightAt(edge.x,z);
    const angle = Math.atan(slopeAt(z));
    const circleY = y - radius*Math.cos(angle);
    if (circleY <= edge.y + runout) throw new Error('Hood roll intersects the fascia at u=' + u);
    // 规格未指定：后掠从保险杠接缝高度开始，取与直面、圆弧都相切的抛物线。
    // The painted face of this column, as Z at a physical height. Below the
    // bumper shut line it is the original raked bumper. Above it, a parabolic
    // setback leaves the rake line tangentially and meets the roll tangentially;
    // the roll keeps its centre and radius and starts where the face meets it.
    const cz = faceZ - radius, cy = circleY;
    const topLean = Math.PI/2 - angle;
    const foot = base.end(true,u,0);
    const rakeZ = h => foot.z + (foot.y - h)*base.rake;
    const startY = base.bumperUpperY;
    const joinAt = lean => ({ z: cz + radius*Math.cos(lean), y: cy + radius*Math.sin(lean) });
    // Z by which the parabola ending at this lean would miss the roll.
    const miss = lean => {
      const j = joinAt(lean);
      return rakeZ(j.y) - j.z - (j.y - startY)*(Math.tan(lean) - base.rake)/2;
    };
    let lo = 0, hi = topLean;
    if (!(miss(lo) > 0 && miss(hi) < 0)) throw new Error('Face sweep cannot reach the roll at u=' + u);
    for (let i = 0; i < 60; i++) {
      const mid = (lo + hi)/2;
      if (miss(mid) > 0) lo = mid;
      else hi = mid;
    }
    const lean = (lo + hi)/2, join = joinAt(lean);
    const bend = (base.rake - Math.tan(lean)) / (2*(join.y - startY));
    const profile = h => {
      if (h >= join.y) return cz + Math.sqrt(Math.max(0, radius*radius - (h-cy)**2));
      return rakeZ(h) + (h > startY ? bend*(h - startY)**2 : 0);
    };
    const q = Math.min(1,Math.abs(u)/beltLimit);
    const rearStation = base.beltZ(q,1);
    const oldRear = base.top(rearStation,u);
    // Meet the fixed lower windscreen seal in the centre and the original
    // painted A-pillar foot at the sides. Only the bonnet perimeter moves.
    const rear = Math.abs(u) < beltLimit
      ? frame.panePoint(true,Math.sign(u)*q,.060*(1-smooth((q-.78)/.22))) : oldRear;
    const data = { edge, z, y, angle, circleY, faceZ, profile, lean, topLean, join,
      rearStation, oldRear, rear, axleZ: base.top(axle,u).z };
    columns.set(u,data);
    return data;
  }
  function top(z,u) {
    const p = base.top(z,u);
    if (z < base.cabin[3]) return p;
    const c = column(u);
    if (z < c.rearStation - 1e-8) return p;
    if (z < axle) {
      const blend = 1-smooth((z-c.rearStation)/(axle-c.rearStation));
      p.x += blend*(c.rear.x-c.oldRear.x);
      p.z += blend*(c.rear.z-c.oldRear.z);
    } else {
      p.z += (c.z-c.edge.z)*smooth((p.z-c.axleZ)/(c.edge.z-c.axleZ));
    }
    p.y = heightAt(p.x,p.z);
    if (p.z < glass.z && c.rear.z < glass.z) {
      // The swept-back corners end behind the centre of the glass. Close this
      // short strip on the fixed seal with zero slope change at the centre station.
      const t = clamp((glass.z-p.z)/(glass.z-c.rear.z));
      p.y += t*t*(c.rear.y-heightAt(c.rear.x,c.rear.z));
    }
    return p;
  }
  // Put an entire row of vertices at the centre glass station. Triangles
  // behind this row meet the swept-back seal without crossing onto the hood.
  function cowlEnd(u) {
    const c = column(u);
    if (c.cowlEnd !== undefined) return c.cowlEnd;
    let lo = c.rearStation, hi = axle;
    if (c.rear.z >= glass.z - 1e-9) hi = lo;
    else for (let i=0; i<28; i++) {
      const mid = (lo+hi)/2;
      if (top(mid,u).z < glass.z) lo = mid;
      else hi = mid;
    }
    return c.cowlEnd = (lo+hi)/2;
  }
  function skinWeight(t, gap) {
    const keep = Math.min(.055, gap/2);
    return t*smooth((t*gap-keep)/Math.min(.12,gap-keep));
  }
  function side(z,t,sign) {
    const p = base.side(z,t,sign);
    if (z <= base.cabin[3] || t === 0) return p;
    const upper = base.top(z,sign);
    const weight = skinWeight(t,upper.y-base.side(z,0,sign).y);
    p.addScaledVector(top(z,sign).sub(upper), weight);
    if (z > axle) {
      const c = column(sign);
      const old = base.end(true,sign,t);
      const oldEdgeY = c.edge.y-lampLift;
      const w = skinWeight(t,oldEdgeY-bumperFloor);
      const height = old.y + w*(c.y-oldEdgeY);
      p.z += smooth((z-axle)/(noseZ-axle))*(c.profile(height)-old.z-w*(c.z-c.edge.z));
    }
    return p;
  }
  // The painted skin at the mounting surface's (u, t): its X and lifted Y,
  // with Z on the face profile.
  function fascia(u,t) {
    const p = mounting(u,t);
    p.z = column(u).profile(p.y);
    return p;
  }
  // Grilles, ducts and the splitter keep their mounting X and Y. Only their
  // Z moves onto the painted face.
  function face(u,t) {
    const p = base.end(true,u,t);
    p.z = column(u).profile(p.y);
    return p;
  }
  // Above the mounting surface: up the face to the join (s <= joinRow), then
  // round the 70 mm roll into the bonnet.
  function upperFascia(u,s) {
    const c = column(u);
    if (s <= joinRow) {
      const h = mix(c.edge.y,c.join.y,s/joinRow);
      return v3(c.edge.x,h,c.profile(h));
    }
    const lean = mix(c.lean,c.topLean,(s-joinRow)/(1-joinRow));
    return v3(c.edge.x,c.circleY+radius*Math.sin(lean),c.faceZ-radius+radius*Math.cos(lean));
  }
  function setTopNormals(mesh) {
    const pos = mesh.geometry.getAttribute('position'), normals = mesh.geometry.getAttribute('normal');
    for (let i=0; i<pos.count; i++) {
      const n = v3(2*.038*pos.getX(i)/(halfWidth**2),1,slopeAt(pos.getZ(i))).normalize();
      normals.setXYZ(i,n.x,n.y,n.z);
    }
  }
  return { top, side, fascia, face, cowlEnd, upperFascia, setTopNormals, column };
}
