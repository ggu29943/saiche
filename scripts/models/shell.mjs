import { buildRearFascia } from './rear.mjs';
import { hoodRoundover, noseOutline } from './nose.mjs';
import { cabinFrame } from './cabin.mjs';
import { createHood } from './hood.mjs';
import { buildFrontFace } from './face.mjs';
import { v3, mix, clamp, smooth, steps, profile, patch, bead } from './geometry.mjs';

// Each row specifies the design hardpoints in metres, from tail (-Z) to nose.
const designs = {
  hatch: {
    tailZ: -1.905, rearTipZ: -2.00263524, frontTipZ: 2.26055336, bodyWidth: 1.80, height: 1.498, seatTop: 1.27, sill: .145,
    waistY: .98, axleY: .90, noseY: .75, edgeHeight: .84, bumperUpperY: .52, rakeDeg: 7,
    cabin: [-1.794,-1.68,.33,1.12], roofWidth:.62, roofCrown:.045, headlinerCrown:.015, doorSplit:.46,
  },
  coupe: {
    tailZ: -1.895, rearTipZ: -2.10021687, frontTipZ: 2.34371090, bodyWidth: 1.87, height: 1.30, sill: .115,
    waistY: .88, axleY: .72, noseY: .58, edgeHeight: .73, bumperUpperY: .36, rakeDeg: 18, faceCrown: .010,
    cabin: [-1.44,-.68,.22,.84], roofWidth:.61, roofCrown:.062, doorSplit:.33,
  },
  rally: {
    tailZ: -2.20, rearTipZ: -2.32579708, frontTipZ: 2.33300185, bodyWidth: 1.84, doorWidth: 1.80, height: 1.47, sill: .185,
    waistY: 1.00, axleY: .86, noseY: .70, edgeHeight: .84, fasciaDatumHeight: .89, bumperUpperY: .48, rakeDeg: 8, lampLift: .04,
    cabin: [-1.54,-.94,.18,.93], roofWidth:.63, roofCrown:.075, doorSplit:.48,
  },
};

export function buildShell(body, cfg, m) {
  const f = designs[cfg.id];
  const { tailZ, frontTipZ, sill, noseY } = f;
  // Freeze the original longitudinal envelope at the splitter leading edge.
  // The raked lower face and the hood define the tangent lines of the roundover.
  const rake = Math.tan(f.rakeDeg * Math.PI / 180);
  const noseZ = frontTipZ - .05 - (noseY - sill) * rake;
  const axle = (cfg.wheels[0].mount[2] - cfg.wheels[2].mount[2]) / 2;
  const radius = cfg.wheel.radius, opening = radius + (cfg.id === 'rally' ? .094 : .065);
  const coupe = cfg.id === 'coupe';
  const hatch = cfg.id === 'hatch';
  const bumperFloor = coupe ? .15 : sill;
  // Keep the tires centred in circular openings as the rear overhang shrinks.
  // Most rounding of the shorter bumper happens behind the rear wheel.
  const rearBlendLength = hatch ? .54 : coupe ? .52 : .68;
  const endBlend = z => z >= 0
    ? clamp((z - noseZ + .66) / .66)
    : clamp((tailZ - z + rearBlendLength) / rearBlendLength);
  const axleLobe = z => Math.exp(-(((Math.abs(z) - axle) / .54) ** 2));
  const arch = z => {
    const d = Math.abs(Math.abs(z) - axle) / opening;
    if (d >= 1) return f.sill;
    // The small straight legs reach the sill; the crown is a circular sweep.
    return f.sill + (radius - f.sill) * smooth((1 - d) / .045) + opening * Math.sqrt(1 - d * d);
  };
  // The shoulder carries the full tyre footprint. Draw the waist in between
  // the axles and roll each bumper corner in plan, independently of its width.
  const half = f.bodyWidth / 2;
  const bumperHalf = f.doorWidth ? f.doorWidth / 2 : half;
  const waist = f.doorWidth ? [[-.65, f.doorWidth / 2], [.65, f.doorWidth / 2]] :
    [[0, half - (coupe ? .035 : .021)]];
  const breadth = [[tailZ, bumperHalf - .019], [-axle-radius, half], [-axle+radius, half],
    ...waist, [axle-radius, half], [axle+radius, half], [noseZ, bumperHalf - (coupe ? .019 : .015)]];
  const envelope = z => profile(breadth, z);
  const shoulderInset = z => mix(.014, .004, axleLobe(z));
  const width = z => envelope(z) - shoulderInset(z);
  const nose = noseOutline(width(noseZ), coupe ? .30 : .25);
  const noseStart = axle + radius;
  const setback = (z, u) => {
    const corner = clamp((Math.abs(u) - .82) / .18);
    const depth = .006*u*u + (coupe ? .095 : .080) * (1-Math.sqrt(1-corner*corner));
    if (z < 0) return -smooth(endBlend(z))*depth;
    const original = endBlend(z)**2 * depth;
    if (z <= noseStart) return original;
    // Ease the new shoulder in ahead of the tyre; keep every station in order
    // even at the wide coupe's outer corner, where little overhang remains.
    const start = noseStart - endBlend(noseStart)**2 * depth;
    const t = clamp((z - original - start) / (noseZ - depth - start));
    const weight = (t < .16 ? t*t/.32 : t-.08) / .92;
    return original + weight * (nose.depth(u) - depth);
  };
  const beltLimit = coupe ? .939 : .974;
  // The transverse span changes, but the sill-to-cowl rise stays at its
  // original height so the bonnet and its camera keep their centre profile.
  const beltCrown = .018 * (coupe ? .86 : .925 / .955) ** 2;
  const [backFoot,,,frontFoot] = f.cabin;
  const crown = (z, u) => {
    const a = Math.abs(u);
    // The paint ends 18 mm below the side glass at the weatherstrip.
    const atWaist = f.waistY - .018 + beltCrown * (1 - (a/beltLimit)**2)
      - .018 * smooth((a - beltLimit) / (1 - beltLimit));
    const aft = smooth((backFoot + .38 - z) / .38);
    if (aft > 0) {
      // A broad crown turns into the side. Carry this section through the
      // backlight sill so a sudden height change cannot pinch the C-pillar feet.
      const roll = .060 * (1-Math.sqrt(1-.965*a**6)) / (1-Math.sqrt(.035));
      const cross = f.waistY - .002 - .014*a*a - roll;
      const rear = smooth((backFoot-z) / (backFoot-tailZ));
      const form = hatch ? -.083 * smooth((backFoot+.38-z)/.47)
        : coupe ? -.016*smooth((backFoot-z)/.20) + .019*smooth((tailZ+.15-z)/.15)
        : -.041*rear;
      return mix(atWaist, cross, aft) + form;
    }
    if (z <= frontFoot) return atWaist;
    const fender = coupe ? .044 * smooth((a - .42) / .50) - .005 * smooth((a - .93) / .07)
      : .012 * a * Math.sin(Math.PI * a)**2 - .025 * a**4;
    return profile([[frontFoot - .1, atWaist], [frontFoot, atWaist], [axle, f.axleY + fender],
      [noseZ, noseY - .012*a*a - .011*a**8]], z);
  };
  // 规格未指定：从引擎盖原前缘后方 14 cm 开始倒圆。
  const rollStart = noseZ - .14;
  const roundovers = new Map();
  function frontZ(u, y) {
    const a = Math.abs(u);
    if (!roundovers.has(a)) {
      const h = .0001;
      const station = z => z - setback(z, a);
      const slope = (crown(rollStart+h,a) - crown(rollStart-h,a)) /
        (station(rollStart+h) - station(rollStart-h));
      roundovers.set(a, hoodRoundover(station(rollStart), crown(rollStart,a), slope,
        noseZ - nose.depth(a), crown(noseZ,a), rake));
    }
    return roundovers.get(a)(y);
  }
  const top = (z, u) => {
    const worldZ = z > rollStart ? frontZ(u, crown(z,u)) : z - setback(z,u);
    // Parameterize rear cross-sections at their actual Z. Sampling width at
    // the unrounded station folds the outer quarter back over itself.
    const station = z < 0 ? worldZ : z;
    return v3(u * width(station), crown(station,u), worldZ);
  };
  const backlightBow = hatch ? .071 : coupe ? .059 : .145;
  const beltZ = (u, t) => mix(f.cabin[0], f.cabin[3], t) + mix(-backlightBow,.145,t) * (1-u*u);
  const belt = (u, t) => top(beltZ(u,t), u*beltLimit);

  const bumperBelt = .40;
  // A quarter ellipse turns the deck into a broad, almost upright rump.
  // The old overall length is a hardpoint on the skin, independent of lamps.
  const rearDepth = t => {
    const depth = tailZ - f.rearTipZ;
    if (t < bumperBelt) return depth - .079 * ((bumperBelt - t) / bumperBelt) ** 2;
    const height = (t - bumperBelt) / (1 - bumperBelt);
    return depth * Math.sqrt(Math.max(0, 1 - height * height));
  };
  const side = (z, t, sign) => {
    const upper = top(z,sign);
    const roof = upper.y;
    const ground = Math.max(arch(z), mix(sill, bumperFloor, smooth(endBlend(z))));
    const y = mix(ground, roof, t);
    const h = roof - y;
    // Stamp highlights follow their physical height along the flank. They do
    // not rise and fall over the wheel cutouts when the panel gets narrower.
    const clearance = f.doorWidth ? .004*smooth((Math.abs(z)-.65)/(axle-radius-.65)) : .004;
    const swell = (shoulderInset(z < 0 ? upper.z : z) - clearance) * smooth(h / .10);
    const rocker = .065 * (1 - smooth((y - f.sill) / .27));
    const scoop = (coupe ? .045 : .028) * (1-axleLobe(z))
      * Math.exp(-(((y - .42 - .035*z) / .13) ** 2)) * (1-Math.exp(-h/.065));
    // Stamp the character line in the full loft. Displacing the exported
    // triangles instead would leave a zigzag reflection across the doors.
    const betweenArches = 1 - smooth((Math.abs(z)-.69)/.49);
    const crease = y - (coupe ? .653 : .764) + z*.049;
    const press = betweenArches * (f.doorWidth ? smooth((h-.117)/.074) : smooth(h/.12)) * smooth((y-sill)/.14) * (
      .012 * Math.exp(-(((crease+.056)/.060)**2))
      + (coupe ? .020 : .014) * Math.exp(-(((crease+.24)/.16)**2))
      + .008 * Math.exp(-(((y-.277-.042*z)/.055)**2)));
    // A stamped flare follows the tyre arc rather than running straight
    // along the entire flank. Fade it into both the shoulder and the rocker.
    const archDistance = Math.hypot(Math.abs(z) - axle, y - radius) - opening;
    const archFlare = coupe ? .003 * Math.exp(-((archDistance - .07) ** 2) / .016)
      * smooth(h / .06) * smooth((y - f.sill) / .16) : 0;
    const blend = z < 0 ? smooth(endBlend(z)) : endBlend(z)**2;
    const x = Math.abs(upper.x) + (swell + archFlare - rocker * (z < 0 ? 1 - .72*blend : 1) - scoop) * (z > 0 ? 1 - blend : 1);
    let wrap = -blend * rearDepth(t);
    if (z > 0) {
      const rimY = crown(noseZ,1);
      wrap = blend * (rimY - bumperFloor) * (1 - t) * rake;
      if (z > noseStart) {
        const rimZ = frontZ(1, mix(bumperFloor, rimY, t)) - frontZ(1, rimY);
        wrap = mix(wrap, rimZ, smooth((z-noseStart)/(noseZ-noseStart)));
      }
    }
    return v3(sign*(x-press), y, upper.z + wrap);
  };
  const end = (front, u, t) => {
    const z = front ? noseZ : tailZ;
    const edge = side(z,t,1);
    const upper = top(z,u);
    const upperEdge = top(z,1);
    const y = mix(bumperFloor, upper.y, t);
    const x = upper.x + u*(edge.x-upperEdge.x);
    return v3(x,y,front ? frontZ(u,y) : upper.z - rearDepth(t));
  };
  // The original loft fixes the windscreen, optical assemblies and grille in
  // world space. The new upper stamping closes on those mounting surfaces.
  const frame = cabinFrame(cfg,{ ...f, belt });
  const hood = createHood({ ...f, top, side, end, beltZ, beltLimit, noseZ, axle, opening, bumperFloor, rake },frame);
  const wheelTub = (z, t, sign) => {
    const p = hood.side(z, 0, sign);
    p.x = mix(p.x, sign * .47, t);
    if (coupe && z > 0) {
      // The low bonnet falls inboard of the arch. Tuck the liner under
      // that surface with clearance for its thickness, including at the axle.
      const panel = crown(z, Math.min(1, Math.abs(p.x) / width(z)));
      p.y = Math.min(p.y, panel - .018 * smooth(t / .16));
    }
    p.y -= .013 * Math.sin(Math.PI * t);
    return p;
  };
  const rear = buildRearFascia(body,cfg.id,{ end, bumperBelt, bumperFloor, beltLimit },m);
  const raw = [backFoot,frontFoot, ...steps(82).map(t => mix(tailZ,noseZ,t))];
  const cowlEdge = hood.cowlEnd(1);
  for (const t of steps(8)) raw.push(mix(frontFoot,cowlEdge,t));
  for (const t of steps(28)) raw.push(mix(cowlEdge,axle,t),mix(axle,noseZ,t));
  for (const t of steps(18)) raw.push(mix(tailZ,backFoot,t));
  for (const axis of [-axle, axle]) {
    for (const t of steps(48)) raw.push(axis + opening * Math.cos(Math.PI * t));
  }
  const zs = [...new Set(raw.map(n => Number(n.toFixed(9))))].sort((a, b) => a - b);
  const topUs = steps(40).map(t => -Math.cos(Math.PI*t));
  const bonnetUs = [...topUs, -nose.joinU/beltLimit, nose.joinU/beltLimit].sort((a,b)=>a-b);
  const lampStations = f.lampLift ? [.336,.347,.358,.369,.38].flatMap(u=>[-u,u]) : [];
  const faceUs = [...new Set([...bonnetUs.map(u=>u*beltLimit), ...lampStations,
    ...rear.deckUs.filter(u=>Math.abs(u)>=beltLimit)])].sort((a,b)=>a-b);
  const deckUs = rear.deckUs.filter(u=>Math.abs(u)<=beltLimit).map(u=>u/beltLimit);
  const deckRows = zs.filter(z=>z >= tailZ && z <= backFoot).map(z=>(backFoot-z)/(backFoot-tailZ)).reverse();
  patch(body,'rear_deck',m.paint,deckUs,deckRows,(u,t)=>top(mix(beltZ(u,0),tailZ,t),u*beltLimit),v3(0,1,0));

  function bonnet(columns) {
    const panel = patch(body,'bonnet',m.paint,columns,steps(56),(u,t)=>{
      const z = t < .5 ? mix(hood.cowlEnd(u),axle,2*t) : mix(axle,noseZ,2*t-1);
      return hood.top(z,u);
    },v3(0,1,0));
    hood.setTopNormals(panel);
  }
  function cowlReturn(columns) {
    patch(body,'bonnet_cowl_return',m.paint,columns,steps(8),(u,t)=>{
      const rearZ = beltZ(Math.min(1,Math.abs(u)/beltLimit),1);
      return hood.top(mix(rearZ,hood.cowlEnd(u),t),u);
    },v3(0,1,0));
  }
  bonnet(bonnetUs.map(u=>u*beltLimit));
  for (const sign of [-1, 1]) {
    const shoulder = rear.deckUs.filter(u=>u*sign>=beltLimit).map(Math.abs).sort((a,b)=>a-b);
    const outer = shoulder.map(u=>u*sign);
    patch(body,'outer_fender_shoulders',m.paint,outer,zs.filter(z=>z<=frontFoot),
      (u,z)=>top(z,u),v3(0,1,0));
    bonnet(outer);
    cowlReturn([0,...bonnetUs.filter(u=>u>1e-7).map(u=>sign*u*beltLimit)]);
    cowlReturn(outer);
    const pressRows = [...new Set([...rear.sideRows, ...steps(42)])].sort((a,b)=>a-b);
    // Steep cutouts can shift two adjacent samples by 70 mm in height.
    // Ease each row onto the arch with a smooth maximum. Keep both ends
    // pinned and a small linear term so the lower strips stay distinct.
    const heights = new Map();
    const flank = patch(body, 'pressed_flanks', m.paint, zs, pressRows, (z,h) => {
      if (z >= axle-opening && z <= axle+opening) {
        if (!heights.has(z)) {
          const rise = hood.top(z,sign).y-bumperFloor;
          if (arch(z)>=rise+bumperFloor) throw new Error('Arch above front wing on '+cfg.id);
          heights.set(z,clamp((arch(z)-bumperFloor)/rise));
        }
        const g = heights.get(z);
        const level = Math.pow(mix(g**6,1,h**6),1/6);
        h = mix(h,(level-g)/(1-g),.96);
      }
      return hood.side(z,h,sign);
    },v3(sign,0,0));
    // Preserve matching stations on both doors. Before the Blender forming
    // pass these panels are almost planar: the simplifier used to bridge over
    // a metre on one side, skipping the future shoulder and lower scallop.
    const pins = new Uint8Array(zs.length*pressRows.length);
    const rows = steps(14).map(t=>pressRows.indexOf(t));
    // Keep a small grid of reflection samples at the wheel-to-lamp turn.
    // The polished wing is nearly flat until the forming pass in Blender.
    const stations = flank.geometry.getAttribute('position');
    let previous = -Infinity;
    for (let i=0; i<zs.length; i++) {
      if (zs[i]<axle-.06 || zs[i]-previous<.015) continue;
      previous = zs[i];
      let level = Infinity;
      for (let j=pressRows.length-1; j>=0; j--) {
        const k = j*zs.length+i, y = stations.getY(k);
        if (y<f.edgeHeight-.175) break;
        if (level-y<.015) continue;
        pins[k]=1;
        level=y;
      }
    }
    let last = -Infinity;
    for (let i=0; i<zs.length; i++) {
      if (Math.abs(zs[i]) > axle || zs[i]-last < .082) continue;
      last = zs[i];
      for (const j of rows) pins[j*zs.length+i]=1;
    }
    flank.userData.controlPoints = pins;
    // Inner wheel tubs follow the actual arch opening and continue behind each tire.
    patch(body, 'inner_sill_and_wheel_tubs', m.liner, zs, steps(coupe ? 8 : 3),
      (z, t) => wheelTub(z,t,sign), v3(0,-1,0));
    for (const a of [-axle, axle]) {
      const archZ = zs.filter(z => Math.abs(z-a) <= opening+1e-8);
      // Close the inboard wall between the arch liner and undertray, so the
      // background cannot show through the wheel from a side-on view.
      patch(body, 'wheelhouse_inner_wall', m.liner, archZ, [0,1], (z,h) => {
        const p = wheelTub(z,1,sign);
        p.y = mix(sill,p.y,h);
        return p;
      },v3(sign,0,0));
      patch(body, 'rolled_arch_lip', cfg.id === 'rally' ? m.dark : m.paint, archZ, steps(4), (z, h) => {
        const p = hood.side(z, 0, sign);
        const angle = Math.acos(Math.max(-1, Math.min(1,(z-a)/opening)));
        const band = cfg.id === 'rally' ? .039 : coupe ? (a > 0 ? .019 : .048) : .024;
        const newZ = z + h * band * Math.cos(angle);
        const newY = p.y + h * band * Math.sin(angle);
        const lower = hood.side(newZ,0,sign).y;
        const ratio = clamp((newY-lower)/(hood.top(newZ,sign).y-lower));
        const lip = hood.side(newZ,ratio,sign);
        // The bead crests at the finished body width and blends back into
        // the stamped panel. The lower ends return into the rocker.
        const roll = Math.sin(Math.PI*h) * smooth((newY-sill)/.16);
        lip.x = sign * mix(Math.abs(lip.x) - .0015*h, envelope(newZ), roll);
        return lip;
      }, v3(sign, .1, 0));
    }
    const sillPoint = z => { const p = side(z, .035, sign); p.x += sign*.006; return p; };
    bead(body, 'sill_blade', m.dark, steps(18).map(t=>sillPoint(mix(-axle+opening+.025,axle-opening-.025,t))), .019,8);
  }
  const bumperSeam = u => (f.bumperUpperY - bumperFloor) / (crown(noseZ,u) - bumperFloor);
  const face = buildFrontFace(body, cfg, { end, sill, bumperFloor, bumperUpperY: f.bumperUpperY }, hood, m, faceUs);
  patch(body, 'undertray', m.dark, [-1,1], [tailZ,noseZ], (u,z)=>v3(.47*u,f.sill,z),v3(0,-1,0));
  // Close the leading edge of the belly pan behind the lower radiator lip.
  const pan=(x,h)=>{
    const front=hood.faceAtHeight(x/width(noseZ),bumperFloor);
    return v3(x,mix(sill,bumperFloor+.002,smooth(h)),mix(noseZ,front.z,h));
  };
  patch(body,'undertray_return',m.liner,steps(24),steps(5),(t,h)=>pan(.47*(2*t-1),h),v3(0,-1,1));
  for(const s of [-1,1]) {
    patch(body,'belly_pan_edge',m.liner,steps(5),[0,1],(h,k)=>{
      const p=pan(s*.47,h);
      if(k) p.y=bumperFloor+.016;
      return p;
    },v3(s,0,0));
  }
  smoothPanelSeams(body, ['rear_bumper','lower_valance','rear_deck','outer_fender_shoulders','pressed_flanks'], -Infinity, backFoot+.2);
  smoothPanelSeams(body, ['bonnet','front_bumper','front_upper_fascia'], noseStart, Infinity);
  return { ...f, noseZ, nose, axle, opening, side: hood.side, top: hood.top, mountingTop: top, frame, hood,
    end, face: hood.face, headlampOpenings: face.openings, lampPoint: face.lampPoint, skinPoint: face.skinPoint,
    width, envelope, belt, bumperSeam, bumperFloor, bumperBelt };
}

// Blend shading only across coincident body-panel vertices. Keep the optical
// apertures, wheel arches, glass and door seals as distinct material boundaries.
function smoothPanelSeams(body, names, minZ, maxZ) {
  const panels = new Set(names);
  const joins = new Map();
  for (const part of body.children) {
    if (!panels.has(part.name)) continue;
    const pos = part.geometry.getAttribute('position'), normals = part.geometry.getAttribute('normal');
    for (let i=0; i<pos.count; i++) {
      if (pos.getZ(i)<minZ || pos.getZ(i)>maxZ) continue;
      const key = [pos.getX(i),pos.getY(i),pos.getZ(i)].map(v=>Math.round(v*1e6)).join(',');
      let group = joins.get(key);
      if (!group) joins.set(key,group=[]);
      group.push([normals,i]);
    }
  }
  for (const join of joins.values()) {
    if (join.length < 2) continue;
    const average = v3(0,0,0);
    for (const [normals,i] of join) average.add(v3(normals.getX(i),normals.getY(i),normals.getZ(i)));
    average.normalize();
    for (const [normals,i] of join) normals.setXYZ(i,average.x,average.y,average.z);
  }
}
