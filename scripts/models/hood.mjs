import { clamp, mix, smooth, v3 } from './geometry.mjs';

// The rolled lip is tangent to both the crowned bonnet and the stamped fascia.
const radius = .07;
const runout = .012;
const bulge = .020;

function tangentZ(faceZ, slopeAt) {
  let z = faceZ - radius;
  // The tangent point of the 70 mm circle depends on the slope of the loft there.
  for (let i = 0; i < 8; i++) z = faceZ - radius * (1 - Math.sin(Math.atan(slopeAt(z))));
  return z;
}

function bonnetLoft(height, front, glass, halfWidth) {
  const length = front - glass.z, rise = glass.y - height;
  const progress = z => (front-z)/length;
  return {
    slopeAt: z => (rise + 4*bulge*(1-2*progress(z)))/length,
    heightAt(x,z) {
      const t = progress(z);
      return height + rise*t + 4*bulge*t*(1-t) - .038*(x/halfWidth)**2;
    },
  };
}

// Fit a new roll to an existing lamp mounting surface. At the contact point
// the circle centre is one radius along the inward normal of the painted face.
// Its other radius is normal to the bonnet. Iterate until the two centres agree.
function rollOnFixedFace(datum, heightAt, slopeAt) {
  let z = datum.z, h = datum.join.y;
  for (let i = 0; i < 32; i++) {
    const angle = Math.atan(slopeAt(z)), y = heightAt(z);
    const circleY = y - radius*Math.cos(angle);
    const lean = Math.atan(-datum.sweepSlope(h));
    const joinY = circleY + radius*Math.sin(lean), joinZ = datum.sweep(joinY);
    const centreZ = joinZ - radius*Math.cos(lean);
    const nextZ = centreZ + radius*Math.sin(angle);
    if (Math.max(Math.abs(h-joinY), Math.abs(z-nextZ)) < 1e-11) {
      return { ...datum, z: nextZ, y, circleY, faceZ: centreZ + radius, lean,
        topLean: Math.PI/2-angle, join: { y: joinY, z: joinZ } };
    }
    h = joinY;
    z = nextZ;
  }
  throw new Error('Cannot fit the bonnet roll to the fixed lamp mounting surface');
}

export function createHood(base, frame) {
  const { noseZ, axle, beltLimit, bumperFloor, edgeHeight } = base;
  const halfWidth = base.bodyWidth / 2;
  const glass = frame.panePoint(true, 0, .060);
  const rise = glass.y - edgeHeight;
  // The rally lamp tooling includes the earlier 40 mm lift above the grille.
  // Its hardpoints are defined on the original stamping.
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
  const datumHeight = base.fasciaDatumHeight ?? edgeHeight;
  const datumFront = tangentZ(mountingEdge(0).faceZ, z => (glass.y-datumHeight + 4*bulge)/(z-glass.z));
  const datumLoft = bonnetLoft(datumHeight, datumFront, glass, halfWidth);
  function stampedColumn(u) {
    const { edge, faceZ } = mountingEdge(u);
    const z = tangentZ(faceZ,datumLoft.slopeAt), y = datumLoft.heightAt(edge.x,z);
    const angle = Math.atan(datumLoft.slopeAt(z));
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
    const sweep = h => rakeZ(h) + (h > startY ? bend*(h-startY)**2 : 0);
    const sweepSlope = h => -base.rake + 2*bend*Math.max(0,h-startY);
    return { edge, z, y, circleY, faceZ, lean, topLean, join, sweep, sweepSlope };
  }
  const fixedFascia = datumHeight !== edgeHeight;
  const front = fixedFascia ? rollOnFixedFace(stampedColumn(0), () => edgeHeight,
    z => (rise + 4*bulge)/(z-glass.z)).z : datumFront;
  const { heightAt, slopeAt } = bonnetLoft(edgeHeight,front,glass,halfWidth);
  const columns = new Map();
  function column(u) {
    if (columns.has(u)) return columns.get(u);
    const datum = stampedColumn(u);
    const section = fixedFascia ? rollOnFixedFace(datum, z => heightAt(datum.edge.x,z), slopeAt) : datum;
    const { join, faceZ, circleY } = section;
    const crown = (base.faceCrown ?? 0) * (1-smooth(Math.abs(u)/.28));
    function profile(h) {
      if (h >= join.y) return faceZ-radius + Math.sqrt(Math.max(0, radius*radius - (h-circleY)**2));
      // 规格未指定：金雕两灯之间的漆面向前鼓起 10 mm，在进气口上方和圆弧切点平滑收回。
      return section.sweep(h) + crown*smooth((h-.485)/.105)*smooth((join.y-h)/.068);
    }
    const q = Math.min(1,Math.abs(u)/beltLimit);
    const rearStation = base.beltZ(q,1);
    const oldRear = base.top(rearStation,u);
    // Meet the fixed lower windscreen seal in the centre and the original
    // painted A-pillar foot at the sides. Only the bonnet perimeter moves.
    const rear = Math.abs(u) < beltLimit
      ? frame.panePoint(true,Math.sign(u)*q,.060*(1-smooth((q-.78)/.22))) : oldRear;
    const data = { ...section, profile, toolingJoinY: datum.join.y,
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
  // Loft the front wing in physical height. A row halfway up a wheel arch
  // sits much higher than the same row on a bumper. Using that row number
  // to set the rake used to fold the paint and the liner over one another.
  function side(z,t,sign) {
    const p = base.side(z,t,sign);
    if (z <= base.cabin[3]) return p;
    const upper = top(z,sign);
    if (z<axle) p.addScaledVector(upper.clone().sub(base.top(z,sign)),t);
    const y = mix(base.side(z,0,sign).y,upper.y,t);
    const h = upper.y-y;
    const easing = smooth((z-base.cabin[3])/(axle-base.cabin[3]));
    const nose = smooth((z-axle)/(noseZ-axle));
    const camber = .004*smooth(h/.124)-.052*smooth((.382-y)/.246);
    const x = upper.x+sign*camber*(1-nose);
    const edge = column(sign);
    const limit = axle+base.opening;
    // At the wheel the legs stay vertical. Ahead of it map the remaining
    // width onto the curved bumper with a unit tangent at the wheel.
    const w = Math.max(0,(z-limit)/(noseZ-limit));
    const run = Math.max(.001,edge.profile(y)-limit);
    const foot = z<=limit ? z : limit + run*w/(w+(1-w)*run/(noseZ-limit));
    const crest = upper.z+nose*(edge.profile(edge.y-h)-edge.z);
    const lead = mix(foot,crest,smooth((y-edge.y+.198)/.182));
    return p.lerp(v3(x,y,lead),easing);
  }
  function faceAtHeight(u,y) {
    const c = column(u);
    return v3(c.edge.x,y,c.profile(y));
  }
  // Grilles, ducts and the splitter keep their mounting X and Y. Only their
  // Z moves onto the painted face.
  function face(u,t) {
    return faceAtHeight(u,base.end(true,u,t).y);
  }
  // From the lower tangent of the 70 mm roll to the bonnet.
  function roll(u,t) {
    const c = column(u);
    const lean = mix(c.lean,c.topLean,t);
    return v3(c.edge.x,c.circleY+radius*Math.sin(lean),c.faceZ-radius+radius*Math.cos(lean));
  }
  function setTopNormals(mesh) {
    const pos = mesh.geometry.getAttribute('position'), normals = mesh.geometry.getAttribute('normal');
    for (let i=0; i<pos.count; i++) {
      const n = v3(2*.038*pos.getX(i)/(halfWidth**2),1,slopeAt(pos.getZ(i))).normalize();
      normals.setXYZ(i,n.x,n.y,n.z);
    }
  }
  return { top, side, mounting, faceAtHeight, face, cowlEnd, roll, setTopNormals, column };
}
