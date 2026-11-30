import { clamp, mix, smooth, v3 } from './geometry.mjs';

// The original upper fascia is the mounting surface for the lamps and grilles.
// Ease its last tangent into a short upright panel, then roll over into the hood.
const radius = .07;
const runout = .012;
const bulge = .020;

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
  function fascia(u,t) {
    const p = base.end(true,u,t);
    p.y += liftAtHeight(u,p.y);
    return p;
  }
  function mountingEdge(u) {
    const edge = fascia(u,1), below = fascia(u,.9999);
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
    const { edge, slope, faceZ } = mountingEdge(u);
    const z = tangentZ(faceZ,slopeAt), y = heightAt(edge.x,z);
    const angle = Math.atan(slopeAt(z));
    const circleY = y - radius*Math.cos(angle);
    if (circleY <= edge.y + runout) throw new Error('Hood roll intersects the fascia at u=' + u);
    const faceAt = h => {
      if (h <= edge.y) {
        let sourceY = h;
        if (h >= .627 + lampLift) sourceY -= lampLift;
        else if (lampLift && h > .485) {
          let lo = h-lampLift, hi = h;
          for (let i=0; i<20; i++) {
            const mid = (lo+hi)/2;
            if (mid+liftAtHeight(u,mid) < h) lo = mid;
            else hi = mid;
          }
          sourceY = (lo+hi)/2;
        }
        return base.end(true,u,(sourceY-bumperFloor)/(edge.y-lampLift-bumperFloor)).z;
      }
      if (h >= circleY) {
        const dy = h - circleY;
        return faceZ - radius + Math.sqrt(Math.max(0,radius*radius-dy*dy));
      }
      const d = Math.min(h-edge.y,runout);
      return edge.z + slope*d*(1-d/(2*runout));
    };
    const q = Math.min(1,Math.abs(u)/beltLimit);
    const rearStation = base.beltZ(q,1);
    const oldRear = base.top(rearStation,u);
    // Meet the fixed lower windscreen seal in the centre and the original
    // painted A-pillar foot at the sides. Only the bonnet perimeter moves.
    const rear = Math.abs(u) < beltLimit
      ? frame.panePoint(true,Math.sign(u)*q,.060*(1-smooth((q-.78)/.22))) : oldRear;
    const data = { edge, z, y, angle, circleY, faceZ, faceAt, rearStation, oldRear, rear,
      axleZ: base.top(axle,u).z };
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
      p.z += smooth((z-axle)/(noseZ-axle))*(c.faceAt(height)-old.z-w*(c.z-c.edge.z));
    }
    return p;
  }
  function upperFascia(u,t) {
    const c = column(u);
    if (t < .5) {
      const h = t < .25 ? mix(c.edge.y,c.edge.y+runout,t*4)
        : mix(c.edge.y+runout,c.circleY,(t-.25)*4);
      return v3(c.edge.x,h,c.faceAt(h));
    }
    const a = mix(Math.PI/2,c.angle,(t-.5)*2);
    return v3(c.edge.x,c.circleY+radius*Math.cos(a),c.faceZ-radius+radius*Math.sin(a));
  }
  function setTopNormals(mesh) {
    const pos = mesh.geometry.getAttribute('position'), normals = mesh.geometry.getAttribute('normal');
    for (let i=0; i<pos.count; i++) {
      const n = v3(2*.038*pos.getX(i)/(halfWidth**2),1,slopeAt(pos.getZ(i))).normalize();
      normals.setXYZ(i,n.x,n.y,n.z);
    }
  }
  return { top, side, fascia, cowlEnd, upperFascia, setTopNormals };
}
