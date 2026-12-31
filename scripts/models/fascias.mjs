import { bead, mix, patch, smooth, steps, v3 } from './geometry.mjs';
import { fitIntake } from './intakeFit.mjs';

// Fascia hardpoints live on the stamped bumper: u is signed half-width, v is
// height from sill to deck. Each concentric layer stands clear of the last.
const lamps = {
  hatch: {
    coverHeight: .190,
    head: [[.37,.77],[.44,.88],[.78,.98],[.97,.94],[.96,.73],[.76,.61],[.49,.65]],
    brow: [[.43,.78],[.56,.86],[.76,.93],[.90,.91]],
    projector: [.76,.77,.081,.10],
  },
  coupe: {
    coverBounds: [.470, .650], // complete cover, including the skirt under the seal
    minRollGap: .025,
    head: [[.30,.77],[.63,.92],[.92,.985],[.99,.93],[.90,.74],[.58,.68],[.40,.69]],
    brow: [[.35,.78],[.57,.85],[.78,.92],[.94,.94]],
    projector: [.77,.833,.046,.057],
  },
  rally: {
    coverHeight: .190,
    head: [[.38,.64],[.40,.87],[.72,.97],[.94,.93],[.975,.83],[.92,.61],[.61,.59]],
    brow: [[.43,.86],[.67,.92],[.88,.89]],
    projector: [.75,.765,.086,.115],
  },
};

const apertures = {
  hatch: [[-.68,.17],[-.49,.51],[-.37,.55],[.37,.55],[.49,.51],[.68,.17],[.62,.13],[-.62,.13]],
  coupe: [[-.68,.14],[-.51,.39],[-.32,.48],[.32,.48],[.51,.39],[.68,.14],[.58,.09],[-.58,.09]],
  rally: [[-.63,.17],[-.55,.51],[-.44,.54],[.45,.54],[.55,.51],[.63,.17],[.54,.13],[-.54,.13]],
};

const mainRim = [[1.02,1.02,.003], [1,1,.017], [.962,.88,.038], [.93,.79,.037], [.89,.70,.008]];
const cornerRim = [[1.04,1.05,.002], [1,1,.019], [.90,.86,.029], [.79,.72,.008]];
const upperGrille = [[-.37,.72],[-.34,.85],[.34,.85],[.37,.72],[.23,.665],[-.23,.665]];

// Quadratic corner rounds preserve the flat optically active parts of a lens.
// Subdividing towards the centre makes the patch follow the curved fascia.
function roundedOutline(points, round = .16) {
  const boundary = [];
  for (let i = 0; i < points.length; i++) {
    const prev = points[(i + points.length - 1) % points.length];
    const here = points[i], next = points[(i + 1) % points.length];
    const pre = here.map((x, k) => mix(x, prev[k], round));
    const post = here.map((x, k) => mix(x, next[k], round));
    for (const t of [0, .5, 1]) {
      boundary.push(here.map((x, k) => mix(mix(pre[k], x, t), mix(x, post[k], t), t)));
    }
    const nextPre = next.map((x, k) => mix(x, here[k], round));
    boundary.push(post.map((x,k) => mix(x,nextPre[k],.5)));
  }
  boundary.push(boundary[0]);
  return boundary;
}

const middle = points => [0, 1].map(k => points.reduce((sum, p) => sum + p[k], 0) / points.length);

function panel(body, name, material, points, point, normal) {
  const center = middle(points);
  const boundary = roundedOutline(points);
  return patch(body, name, material, boundary.map((_, i) => i), steps(4), (i,t) => {
    const p = boundary[i];
    return point(mix(center[0], p[0], t), mix(center[1], p[1], t));
  }, normal);
}

// A rim is a hollow, rolled section. Its outer flange meets the bumper, its
// peak catches a highlight and its inner face descends to the dark back wall.
function rim(body, name, mat, outline, project, normal, profile) {
  const center = middle(outline);
  const boundary = roundedOutline(outline);
  patch(body, name, mat, boundary.map((_, index) => index), profile.map((_, index) => index),
    (index, section) => {
      const [width, height, depth] = profile[section];
      const [u, v] = boundary[index];
      return project(mix(center[0], u, width), mix(center[1], v, height)).addScaledVector(normal, depth);
    }, normal);
}

function ellipse(body, name, mat, center, rx, ry, project, normal) {
  const points = steps(20).slice(0,-1).map(t => [
    center[0] + rx * Math.cos(t * 2 * Math.PI), center[1] + ry * Math.sin(t * 2 * Math.PI),
  ]);
  // A spun optical projector is domed, to distinguish it from the DRL strip.
  patch(body, name, mat, steps(20).map((_, i) => i), steps(4), (i, t) => {
    const p = points[i % points.length];
    return project(mix(center[0], p[0], t), mix(center[1], p[1], t)).addScaledVector(normal, .008 * (1-t*t));
  }, normal);
}

function pipe(body, name, mat, points, project, radius) {
  bead(body, name, mat, points.map(([u,v]) => project(u,v)), radius);
}

function grilleInsert(body, face, m, outline, id) {
  const normal = v3(0,0,1);
  const on = depth => (u,v) => face(u,v).addScaledVector(normal,depth);
  const project = on(0);
  panel(body, 'radiator_back', m.rubber, outline, on(.006), normal);
  rim(body, 'intake_return', m.dark, outline, project, normal, mainRim);
  if (id !== 'coupe') {
    const honeycomb = id === 'hatch';
    const radiusU = honeycomb ? .031 : .034;
    const radiusV = honeycomb ? .031 : .037;
    const rowStep = radiusV * (honeycomb ? 1.5 : 1);
    const colStep = radiusU * (honeycomb ? Math.sqrt(3) : 2);
    const sides = honeycomb ? 6 : 4;
    const rows=honeycomb?5:6;
    for (let row = 0; row < rows; row++) {
      const v = .237 + row * rowStep;
      const span = mix(.534, .379, row / (rows-1));
      for (let col = -11; col <= 11; col++) {
        const u = colStep * (col + (row % 2) / 2);
        if (Math.abs(u) + radiusU > span) continue;
        // Taper the walls into each opening. All cell walls share the same
        // graphite material and are packed into a single exported primitive.
        patch(body, 'grille_cell', m.lens, steps(sides), [0, 1, 2], (t, section) => {
          const a = t * Math.PI * 2 + Math.PI / 2;
          const radius = [1, .81, .68][section];
          return on([.018, .021, .010][section])(u + radius * radiusU * Math.cos(a),
            v + radius * radiusV * Math.sin(a));
        }, normal);
      }
    }
    return;
  }
  const count = 4;
  for (let j = 0; j < count; j++) {
    const row = (j+1)/(count+1);
    const y = mix(.12,.43,row);
    const span = mix(.545,.405,row);
    patch(body, 'intake_louvre', m.lens, steps(20), [0, 1, 2, 3], (t, edge) => {
      const u = (2*t - 1) * span;
      const rise = y + .039 * Math.pow(Math.abs(t*2-1),1.65);
      return on([.012, .018, .020, .012][edge])(u, rise + [-.016, -.008, .003, .025][edge]);
    }, normal);
  }
}

// Each headlamp sits in a real opening in the painted skin. A rubber seal dips
// just below the paint and rises to the cover, which follows the skin and domes
// 2 mm above it. The housing and optics sit in a cavity behind the cover.
// 规格未指定：灯罩沿用原灯罩轮廓，中部凸起 2 mm；密封条最深 2.5 mm；灯腔深 3.5 cm；光学件后移 4.5 cm。
export const coverScale = [.97, .91];   // exposed cover outline about the hardpoint centre
export const skirtScale = coverScale.map(s => mix(s, 1, .25));
const cavityDepth = .035;        // housing back, behind the skin
const recess = .045;             // optics sit this much further back than when surface-mounted
// [fraction from the paint edge to the cover edge, depth]. The first section
// tucks under the paint, so the shut line never shows a gap.
const seal = [[-.35, -.0008], [0, 0], [.12, -.0011], [.28, -.0021], [.42, -.0025], [.58, -.0022], [.76, -.0015], [1, -.0008]];

export const headlampDesign = id => lamps[id];

function addHeadlamp(body, car, shape, m, sign) {
  const p = lamps[car.id];
  const normal = v3(0,0,1);
  const { mid, ring } = shape.headlampOpenings.get(sign);
  const on = depth => (u,v) => shape.lampPoint(sign,u,v).addScaledVector(normal,depth);
  const loop = steps(ring.length).map((_, k) => k);
  const toward = (k, su, sv) => {
    const [u,v] = ring[k % ring.length].lamp;
    return [mix(mid[0],u,su), mix(mid[1],v,sv)];
  };
  // The seal's outer edge is the paint's inner edge, vertex for vertex.
  patch(body, 'headlamp_gasket', m.rubber, loop, seal.map((_, i) => i), (k, i) => {
    const [w, depth] = seal[i];
    if (w === 0) return shape.skinPoint(...ring[k % ring.length].skin);
    return on(depth)(...toward(k, mix(1, coverScale[0], w), mix(1, coverScale[1], w)));
  }, normal);
  patch(body, 'protective_optic_cover', m.opticCover, loop, steps(6), (k, r) =>
    on(-.0008 + .0028*(1 - r*r))(...toward(k, coverScale[0]*r, coverScale[1]*r)), normal);
  // A skirt carries the cover's edge on under the seal, so no hairline opens
  // between the two once each mesh is quantized on its own grid.
  patch(body, 'protective_optic_cover', m.opticCover, loop, [0, 1], (k, i) => i
    ? on(-.0024)(...toward(k, ...skirtScale))
    : on(-.0008)(...toward(k, coverScale[0], coverScale[1])), normal);
  // The cavity flares behind the seal. Its double-sided liner reads from any angle.
  patch(body, 'headlamp_cavity', m.liner, loop, steps(3), (k, d) =>
    on(mix(-.0008, -cavityDepth, d))(...toward(k, mix(coverScale[0], 1, d), mix(coverScale[1], .98, d))), normal);
  patch(body, 'headlamp_housing', m.lens, loop, steps(4), (k, r) =>
    on(-cavityDepth)(...toward(k, r, .98*r)), normal);
  const [u,v,rx,ry] = p.projector;
  const project = (x, y, r) => {
    // Parabolic reflector sections curl forward around a luminous lens.
    const section = [[1.05,.016], [1.02,.036], [.91,.041], [.83,.039], [.59,.015]];
    patch(body, 'projector_reflector', m.chrome, steps(32), section.map((_, i) => i), (t,i) => {
      const [radius, depth] = section[i], a = t * Math.PI * 2;
      return on(depth - recess)(x + rx*r*radius*Math.cos(a), y + ry*r*radius*Math.sin(a));
    }, normal);
    ellipse(body, 'projector_socket', m.lens, [x,y],rx*r*.64,ry*r*.64,on(.021 - recess),normal);
    ellipse(body, 'projector_lens', m.light_head, [x,y],rx*r*.48,ry*r*.48,on(.032 - recess),normal);
  };
  project(u,v,1);
  if (car.id==='rally') project(.54,.746,.80);
  if (car.id==='coupe') project(.62,.794,.84);
  pipe(body, 'front_running_light', m.light_head,p.brow,on(.029 - recess),car.id==='coupe'?.007:.009);
}

function sideInlet(body,intake,face,m,sgn,id) {
  const normal = v3(0,0,1);
  const on = depth => (u,v) => face(sgn*u,v).addScaledVector(normal,depth);
  panel(body, 'corner_duct_back', m.rubber, intake, on(.007), normal);
  rim(body, 'corner_duct_bezel', m.dark, intake, on(0), normal, cornerRim);
  if (id==='hatch') {
    // Two vertical fins follow the rounded corners of the small hot hatch.
    for(const u of [.777,.841]) {
      patch(body,'intake_blade',m.lens,steps(8),[0,1,2],(t,k)=>
        on([.012,.024,.015][k])(u+.012*t+.010*(k-1),.223+.17*t),normal);
    }
  } else if(id==='coupe'){
    // A single arched aerodynamic blade forks upwards into each cheek.
    for (const base of [.245,.315]) {
      patch(body,'air_curtain',m.dark,steps(16),[0,1,2,3],(t,k)=>
        on([.009,.032,.033,.012][k])(.72+.178*t,base+.065*t**2+[-.024,-.01,.004,.019][k]),normal);
    }
  } else {
    // Recessed round fog-light bucket. The smaller reflector inside it
    // stays unlit. Only the two existing headlamps have running lights.
    const stage = (mat, profile) => patch(body,'fog_lamp',mat,steps(28),profile,(t,[r,d])=>{
      const a=2*Math.PI*t;
      return on(d)(.817+.079*r*Math.cos(a), .335+.082*r*Math.sin(a));
    },normal);
    stage(m.dark,[[1.18,.007],[1,.035],[.86,.037],[.83,.010]]);
    stage(m.chrome,[[.94,.038],[.87,.039],[.82,.016],[.52,.018]]);
    stage(m.lens,[[.79,.018],[.55,.028],[.32,.033],[0,.034]]);
    stage(m.alloy,[[.35,.033],[.29,.036],[.06,.038]]);
  }
}

function splitterPoint(shape,u,edge) {
  const p = shape.face(u, .053 + .052 * u**4);
  const leadingZ = shape.frontTipZ - shape.nose.depth(u);
  // The upper and lower returns meet the bumper behind the rounded nose.
  p.z = edge === 0 || edge === 3 ? p.z - .006 : leadingZ - (edge === 2 ? .003 : 0);
  p.y += [.008, .006, -.005, -.012][edge] * (1 - .35*u**4);
  return p;
}

function frontSplitter(body, shape, m, stations) {
  const section = (u,edge) => splitterPoint(shape,u,edge);
  for (const [a,b,normal] of [[0,1,v3(0,1,0)],[1,2,v3(0,0,1)],[2,3,v3(0,-1,0)]]) {
    patch(body, 'front_splitter', m.dark, stations, [a,b], section, normal);
  }
  for (const u of [stations[0],stations.at(-1)]) {
    patch(body,'splitter_end',m.dark,[0,1],[0,1],(t,h) =>
      section(u,h ? 3 : 0).lerp(section(u,h ? 2 : 1),t),v3(Math.sign(u),0,0));
  }
}

export function addFascias(body, car, shape, m) {
  const coupe = car.id === 'coupe';
  const stations = [...steps(64).map(t => -Math.cos(Math.PI*t)), -shape.nose.joinU, shape.nose.joinU].sort((a,b)=>a-b);
  const splitter = stations.map(u=>[u,splitterPoint(shape,u,0).y]);
  // Use the full outer flange for clearance; inner cells, blades and liners
  // then follow the same height mapping back onto the curved face.
  function contour(outline, [width,height] = [1,1]) {
    const center = middle(outline);
    return roundedOutline(outline).map(([u,v])=>{
      const col = mix(center[0],u,width), row = mix(center[1],v,height);
      return [col,shape.face(col,row).y];
    });
  }
  const resizedFace = height => (u,v) => shape.hood.faceAtHeight(u,height(shape.end(true,u,v).y,Math.abs(u)));
  const grille = contour(upperGrille);
  const grilleHeight = car.id === 'rally' ? fitIntake(grille,{scale:1.40}) : y=>y;
  const main = apertures[car.id], corner = coupe
    ? [[.71,.15],[.65,.29],[.72,.54],[.94,.60],[.91,.22]]
    : [[.70,.17],[.68,.30],[.76,.47],[.94,.48],[.91,.18]];
  const mainTrim = contour(main,mainRim[0]), cornerTrim = contour(corner,cornerRim[0]);
  const mainHeight = fitIntake(mainTrim,coupe ? {scale:1.40} : {
    splitter, bottomGap:.010, grille:grille.map(([x,y])=>[x,grilleHeight(y)]), topGap:.030,
  });
  const cornerHeight = fitIntake(cornerTrim,coupe
    ? {scale:1.27,splitter,bottomGap:.005} : {scale:1.30});
  const mainEnd = Math.max(...mainTrim.map(([u])=>u));
  const [lowPoint] = cornerTrim.reduce((lowest,p)=>p[1]<lowest[1] ? p : lowest);
  const cornerFace = resizedFace((y,u)=>{
    const fitted = cornerHeight(y);
    if (!coupe || fitted >= y) return fitted;
    // Only the outer foot of the coupe duct drops towards the splitter. Keep
    // the inner lip above the main grille where their horizontal spans overlap.
    return mix(y,fitted,smooth((u-mainEnd)/(lowPoint-mainEnd)));
  });
  grilleInsert(body,resizedFace(mainHeight),m,main,car.id);
  for (const sgn of [-1,1]) {
    addHeadlamp(body,car,shape,m,sgn);
    sideInlet(body,corner,cornerFace,m,sgn,car.id);
  }
  const facePoint = d => (u,v) => shape.face(u,v).add(v3(0,0,d));
  if (!coupe) {
    const upperFace = resizedFace(grilleHeight);
    const grillePoint = depth => (u,v)=>upperFace(u,v).add(v3(0,0,depth));
    panel(body,'upper_grille',m.rubber,upperGrille,grillePoint(.009),v3(0,0,1));
    for (const u of [-1,1]) {
      if (car.id==='hatch') {
        const lip = steps(14).map(t=>[u*(.069+.263*t),.765+.005*t+.026*t*t]);
        pipe(body,'grille_crossbar',m.redLens,lip,grillePoint(.017),.008);
        for (const v of [.721,.825]) {
          pipe(body,'radiator_vane',m.lens,steps(12).map(t=>[u*(.07+.241*t),v]),grillePoint(.014),.005);
        }
      } else {
        for(let j=0;j<13;j++) {
          const x=u*(.075+.019*j);
          patch(body,'vent_divider',m.lens,steps(6),[0,1,2],(t,k)=>
            grillePoint([.010,.018,.011][k])(x+.005*u*(k-1),.716+.11*t),v3(0,0,1));
        }
        pipe(body,'grille_crossbar',m.dark,[[.062*u,.76],[.19*u,.76],[.327*u,.76]],grillePoint(.016),.007);
      }
    }
  }
  // The seam is an exterior reference for the bumper top and headlamp base.
  const seam = steps(48).map(t => {
    const u = mix(-.99,.99,t);
    return facePoint(.002)(u,shape.bumperSeam(u));
  });
  bead(body,'bumper_shut_line',m.dark,seam,.0025,6);
  frontSplitter(body,shape,m,stations);
}
