import { bead, mix, patch, smooth, steps, v3 } from './geometry.mjs';
import { fitIntake } from './intakeFit.mjs';
import { cutDuct } from './ducts.mjs';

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
    guide: [[.42,.733],[.53,.729],[.67,.746],[.827,.786]],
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
  coupe: [[-.641,.153],[-.548,.395],[-.449,.458],[.449,.458],[.548,.395],[.641,.153],[.502,.094],[-.502,.094]],
  rally: [[-.63,.17],[-.55,.51],[-.44,.54],[.45,.54],[.55,.51],[.63,.17],[.54,.13],[-.54,.13]],
};

const mainRim = [[1.02,1.02,.003], [1.01,.995,.009], [.997,.954,.010], [.986,.922,.005],
  [.978,.904,-.011], [.93,.794,-.077], [.92,.77,-.110]];
const cornerRim = [[1.04,1.05,.003], [1.01,1.02,.009], [.956,.971,.011],
  [.924,.934,.006], [.879,.89,-.009], [.81,.82,-.079]];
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
  const mapped = ([u,v], [width,height,depth]) =>
    project(mix(center[0],u,width),mix(center[1],v,height)).addScaledVector(normal,depth);
  const throat=boundary.map(p=>mapped(p,profile[2]));
  if (outline===upperGrille) {
    // The two upper ports straddle the pressed central mount for the badge.
    for (const s of [-1,1]) cutDuct(body,throat,p=>s*p.x-.068);
  } else {
    cutDuct(body,throat);
  }
  // Follow the bow of the bumper even along a metre-wide horizontal slot.
  const points = [];
  for (let i=1; i<boundary.length; i++) {
    const a=boundary[i-1], b=boundary[i];
    const count=Math.max(1,Math.ceil(Math.hypot(a[0]-b[0],a[1]-b[1])/.055));
    for(let j=0;j<count;j++) points.push(a.map((v,k)=>mix(v,b[k],j/count)));
  }
  points.push(points[0]);
  patch(body,name,mat,points,profile,mapped,normal);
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
  rim(body, 'intake_return', m.dark, outline, project, normal, mainRim);
  panel(body, 'radiator_back', m.liner, outline, on(-.094), normal);
  if (id !== 'coupe') {
    const honeycomb = id === 'hatch';
    if (!honeycomb) {
      // Exposed horizontal intercooler core behind the diamond stone guard.
      for (let j=0; j<13; j++) {
        const h=.170+j*.027;
        patch(body,'intercooler',m.lens,steps(20),[0,1,2],(t,k)=>
          on([-.083,-.076,-.081][k])((2*t-1)*(.56-.006*j),h+[0,.012,.016][k]),normal);
      }
    }
    const radiusU = honeycomb ? .032 : .039;
    const radiusV = honeycomb ? .032 : .041;
    const rowStep = radiusV * (honeycomb ? 1.5 : 1);
    const colStep = radiusU * (honeycomb ? Math.sqrt(3) : 2);
    const sides = honeycomb ? 6 : 4;
    const rows=8;
    for (let row = 0; row < rows; row++) {
      const v = (honeycomb?.18:.20) + row * rowStep;
      const span = honeycomb ? mix(.662,.478,row/(rows-1)) : mix(.638,.552,row/(rows-1));
      for (let col = -11; col <= 11; col++) {
        const u = colStep * (col + (row % 2) / 2);
        if (Math.abs(u) + radiusU > span) continue;
        // Taper the walls into each opening. All cell walls share the same
        // graphite material and are packed into a single exported primitive.
        patch(body, 'grille_cell', m.lens, steps(sides), [0, 1, 2], (t, section) => {
          const a = t * Math.PI * 2 + Math.PI / 2;
          const radius = [1, .81, .68][section];
          return on([-.043, -.040, -.061][section])(u + radius * radiusU * Math.cos(a),
            v + radius * radiusV * Math.sin(a));
        }, normal);
      }
    }
    return;
  }
  // A single, low intake with swept blades and the radiator set behind them.
  for (const u of steps(26).map(t=>t-.5)) {
    patch(body,'core_vane',m.dark,[-1,0,1],steps(6),(s,t)=>
      on(-.084+.011*(1-s*s))(u+.006*s,mix(.135,.428,t)),normal);
  }
  for (let j=0;j<5;j++) {
    const h=.145+j*.059, extent=.614-.026*j;
    const edge = t=>h + .023*(2*t-1)**2;
    patch(body,'intake_louvre',m.lens,steps(32),[0,1,2,3,4],(t,i)=>
      on([-.074,-.049,-.044,-.046,-.062][i])((2*t-1)*extent,
        edge(t)+[-.019,-.007,.000,.004,.009][i]),normal);
    if (j===1 || j===4) pipe(body,'intake_highlight',m.alloy,
      steps(30).map(t=>[(2*t-1)*extent*.96,edge(t)]),on(-.042),.0017);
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
  if (car.id === 'coupe') {
    // The lower guide sits behind five projector cells fitted to the cover in Blender.
    pipe(body,'projector_guide',m.light_head,p.guide,on(-.016),.0028);
    return;
  }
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
  pipe(body, 'front_running_light', m.light_head,p.brow,on(.029 - recess),.009);
}

function sideInlet(body,intake,face,m,sgn,id) {
  const normal = v3(0,0,1);
  const on = depth => (u,v) => face(sgn*u,v).addScaledVector(normal,depth);
  rim(body, 'corner_duct_bezel', m.dark, intake, on(0), normal, cornerRim);
  panel(body, 'corner_duct_back', m.liner, intake, on(-.066), normal);
  if (id==='hatch') {
    // Three polished cells return into the recessed duct below the vanes.
    for (const u of [.766,.808,.85]) {
      patch(body,'inlet_cells',m.alloy,steps(4),[0,1,2],(s,i)=>
        on([-.026,-.008,-.024][i])(u+.033*s,.231+.010*i+.062*(u+s*.033-.77)),normal);
    }
    // Two vertical fins follow the rounded corners of the small hot hatch.
    for(const u of [.777,.841]) {
      patch(body,'intake_blade',m.lens,steps(8),[0,1,2],(t,k)=>
        on([-.059,-.017,-.043][k])(u+.012*t+.010*(k-1),.216+.204*t),normal);
    }
  } else if(id==='coupe'){
    // Three fins arch up the brake duct towards the shoulder.
    for (const base of [.236,.322,.408]) {
      patch(body,'air_curtain',m.lens,steps(14),[0,1,2,3],(t,k)=>
        on([-.052,-.009,-.005,-.045][k])(.676+.24*t,base+.075*t**2+[-.036,-.01,.004,.033][k]),normal);
    }
  } else {
    // Recessed round fog-light bucket. The smaller reflector inside it
    // stays unlit. Only the two existing headlamps have running lights.
    const stage = (mat, profile) => patch(body,'fog_lamp',mat,steps(28),profile,(t,[r,d])=>{
      const a=2*Math.PI*t;
      return on(d-.047)(.817+.079*r*Math.cos(a), .335+.082*r*Math.sin(a));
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

// Join the outer lens seal to the wheel return. The y coordinate follows a
// continuous parting line across the fascia and its round, swept-back flank.
function bumperJoint(body,shape,m,side,target) {
  const edge=shape.headlampOpenings.get(side).ring.map(r=>r.skin)
    .filter(([u])=>Math.abs(u)>.8).sort((a,b)=>Math.abs(a[1]-target)-Math.abs(b[1]-target))[0];
  const [u0,y0]=edge;
  const seam=steps(16).map(t=>shape.skinPoint(mix(u0,side,Math.sin(t*Math.PI/2)),y0-.025*t));
  for (const t of steps(17).slice(1)) {
    const z=mix(shape.noseZ,shape.axle,t);
    const y=y0-.025-.038*t;
    if(shape.side(z,0,side).y>y) {
      let lo=z, hi=mix(shape.noseZ,shape.axle,t-1/17);
      for (let i=0; i<16; i++) {
        const mid=(lo+hi)/2;
        if (shape.side(mid,0,side).y>y) lo=mid; else hi=mid;
      }
      seam.push(shape.side(hi,0,side));
      break;
    }
    let lo=0, hi=1;
    for (let i=0; i<16; i++) {
      const mid=(lo+hi)/2;
      if(shape.side(z,mid,side).y<y) lo=mid; else hi=mid;
    }
    seam.push(shape.side(z,hi,side));
  }
  bead(body,'bumper_shut_line',m.dark,seam,.0018,6);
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
  if (!coupe) {
    const upperFace = resizedFace(grilleHeight);
    const grillePoint = depth => (u,v)=>upperFace(u,v).add(v3(0,0,depth));
    rim(body,'grille_frame',m.dark,upperGrille,grillePoint(0),v3(0,0,1),
      [[1,1,.003],[.984,.964,.009],[.969,.891,.008],[.956,.833,-.003],[.91,.736,-.048]]);
    panel(body,'upper_grille',m.rubber,upperGrille,grillePoint(-.038),v3(0,0,1));
    patch(body,'badge_bridge',m.dark,steps(10),steps(8),(s,t)=>
      grillePoint(.012-.007*(2*s-1)**6)((s-.5)*(.22-.036*t),mix(.670,.848,t)),v3(0,0,1));
    for (const u of [-1,1]) {
      if (car.id==='hatch') {
        const lip = steps(14).map(t=>[u*(.066+.291*t),.755+.018*t+.029*t*t]);
        pipe(body,'grille_crossbar',m.accent,lip,grillePoint(.008),.007);
        for (const v of [.716,.752,.789,.823]) {
          pipe(body,'radiator_vane',m.lens,steps(12).map(t=>[u*(.07+.264*t),v]),grillePoint(-.021),.004);
        }
      } else {
        for(let j=0;j<13;j++) {
          const x=u*(.075+.019*j);
          patch(body,'vent_divider',m.lens,steps(6),[0,1,2],(t,k)=>
            grillePoint([-.031,-.010,-.019][k])(x+.005*u*(k-1),.692+.142*t),v3(0,0,1));
        }
        pipe(body,'grille_crossbar',m.dark,[[.062*u,.76],[.19*u,.76],[.327*u,.76]],grillePoint(.003),.009);
      }
    }
  }
  for (const s of [-1,1]) bumperJoint(body,shape,m,s,shape.bumperUpperY+(coupe?.157:.116));
  frontSplitter(body,shape,m,stations);
}
