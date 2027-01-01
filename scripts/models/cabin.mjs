import * as T from 'three';
import { v3, mix, clamp, profile, smooth, steps, patch, bead, oval, mesh } from './geometry.mjs';
import { centreMirror, doorMirror, seatTrim } from './cockpit.mjs';

const rearGlassSlope = Math.tan(Math.PI / 6); // 30° from vertical on the hatch
const screenSill = .060;
const hatchGlassTop = .91;
const hatchHeaderStart = .92;
const hatchHeaderDepth = .060;
const aPillarStart = .949;

export function cabinFrame(car, f) {
  const [, backRoof, frontRoof] = f.cabin;
  const hatch = car.id === 'hatch';
  // t runs from the C pillar to the A pillar; the hatch peaks near the B pillar.
  const tailRoll = t => hatch ? 1 - smooth(t / f.doorSplit) : 0;
  const roofHalfWidth = t => f.roofWidth * (.955 + .045*Math.sin(Math.PI*t)) - .028*tailRoll(t);
  const gt = car.id === 'coupe';
  // A long falling cant rail for the GT, a flat centre and two short
  // radiused ends for the saloon. The crown still peaks above the B post.
  const roofRailHeight = t => f.height - f.roofCrown - (hatch
    ? .025 * tailRoll(t) + .010 * smooth((t - .54) / .46)
    : gt ? (t<.5 ? .068 : .042) * (2*t-1)**2
    : .020 * (2*t-1)**2 + .022 * (2*t-1)**4);
  const rearRoofZ = u => {
    if (!hatch) return backRoof - .07*(1-u*u);
    const foot = f.belt(u,0);
    const topY = roofRailHeight(0) + f.roofCrown*(1-u*u);
    return foot.z + (topY - foot.y)*rearGlassSlope;
  };
  // Reserve the lower rail for the seal. At h=.065 the first glass vertex
  // falls exactly on the specified beltline, regardless of local roof height.
  const sideHeightFraction = (t,h) => {
    const bottom = f.belt(1,t).y;
    const seal = (f.waistY - bottom) / (roofRailHeight(t) - bottom);
    return h < .065 ? seal*h/.065 : mix(seal,1,(h-.065)/.935);
  };
  // The original cowl was formed against a 1.32 m A-pillar rail and an
  // 80 mm crown. The bonnet uses this same lower edge across its full width.
  const lowerCornerY = hatch ? f.belt(1,1).y : 0;
  function hatchFront(u,h) {
    const foot = f.belt(u,1), crown = 1-u*u;
    const sealFraction = (f.waistY-lowerCornerY) / (1.32-lowerCornerY);
    const s = sealFraction * Math.min(h,screenSill) / .065;
    const bow = .012*Math.sin(Math.PI*s);
    const railX = roofHalfWidth(1)*u, apexZ = frontRoof + .07*crown;
    const sill = v3(mix(foot.x,railX,s) + u*bow,
      mix(foot.y,1.32 + .080*crown,s) + bow*crown, mix(foot.z,apexZ,s));
    if (h <= screenSill) return sill;

    const apex = v3(railX,roofRailHeight(1) + f.roofCrown*crown,apexZ);
    // 规格未指定：漆面从理论交线下方 12 mm（两角）至 26 mm（中线）开始包边。
    const drop = .012 + .014*crown;
    const lip = sill.clone().lerp(apex,1-drop/(apex.y-sill.y));
    if (h <= hatchHeaderStart) {
      return sill.lerp(lip,(h-screenSill)/(hatchHeaderStart-screenSill));
    }
    // Only the painted return follows this quadratic. Its lower tangent is
    // the straight glass/seal line; its upper tangent points back along the roof.
    const q = (h-hatchHeaderStart)/(1-hatchHeaderStart);
    const back = apex.clone();
    back.z -= hatchHeaderDepth*q;
    return lip.lerp(apex,q).lerp(back,q);
  }
  // The narrower roof pulls the top of the side glazing inwards.
  const sideRail = (t,h,sign) => {
    const foot = f.belt(sign,t);
    const topZ = mix(rearRoofZ(sign),frontRoof,t);
    const roofX = sign * roofHalfWidth(t);
    const roofY = roofRailHeight(t);
    const linear = sideHeightFraction(t,h), q = hatch ? clamp((linear - .86)/.14) : 0;
    const s = linear + t*(.14*q*(1-q));
    const section = .012 + (gt ? .034 : .019)*smooth((.47-t)/.45);
    return v3(mix(foot.x,roofX,s) + sign*section*Math.sin(Math.PI*s),
      mix(foot.y,roofY,s), mix(foot.z,topZ,s) - hatchHeaderDepth*t*q*q);
  };
  const rail = (t,h,sign) => {
    const p = sideRail(t,h,sign);
    if (hatch && t > aPillarStart) {
      // Close the painted A pillar on the exact edge shared with the glass/header.
      p.addScaledVector(hatchFront(sign,h).sub(sideRail(1,h,sign)), smooth((t-aPillarStart)/(1-aPillarStart)));
    }
    return p;
  };
  const panePoint = (front,u,h) => {
    if (hatch && front) return hatchFront(u,h);
    const end = front ? 1 : 0;
    const foot = f.belt(u,end);
    const corner = rail(end,1,1);
    const crown = 1-u*u;
    const edgeHeight = sideHeightFraction(end,h);
    const s = !front && (hatch || car.id === 'rally') ? mix(h,edgeHeight,u*u) : edgeHeight;
    const bow = .012*Math.sin(Math.PI*s);
    const y = mix(foot.y,corner.y + f.roofCrown*crown,s) + bow*crown;
    const z = !front && hatch ? foot.z + (y - foot.y)*rearGlassSlope
      : mix(foot.z,front ? corner.z + .07*crown : rearRoofZ(u),s);
    const sail = front ? 0 : (gt?.034:.019)*Math.sin(Math.PI*s);
    return v3(mix(foot.x,corner.x*u,s) + u*bow+u**5*sail, y, z);
  };
  return { rail, panePoint, roofRailHeight, roofHalfWidth };
}

export function buildCabin(body, car, f, m) {
  const hatch = car.id === 'hatch';
  const gt = car.id === 'coupe';
  const pillarEnd = hatch ? .079 : gt ? .132 : .101;
  const sideSeal = hatch ? .007 : .013;
  const rearMetal = hatch ? .917 : gt ? .845 : .888;
  const rearAperture = rearMetal - .015;
  const { rail, panePoint, roofRailHeight, roofHalfWidth } = f.frame;
  const range = (a,b,n)=>steps(n).map(t=>mix(a,b,t));
  const returnRows = range(hatchHeaderStart,1,16);
  const frontMetal = .936, frontClear = .915;
  const tile = (name, material, at, outward, left, right, low, high, nx = 12, ny = 6) =>
    patch(body, name, material, range(left,right,nx), range(low,high,ny), at, outward);
  for (const sign of [-1,1]) {
    // Move the actual window opening on the body surface. The GT quarter
    // light tapers into the haunch. The hatch has a kicked-up belt, the
    // saloon retains the long, near-horizontal sight line of a four-door.
    const at = (u,v) => {
      const aft = smooth((f.doorSplit-u)/f.doorSplit);
      const limit = smooth(u/pillarEnd);
      const h = clamp((v-.065)/.795);
      const kick = (hatch?.238:gt?.335:.143)*aft*limit;
      const drop = (gt?.156:hatch?.054:.094)*aft*limit;
      const lift = mix(kick,-drop,h)*Math.min(1,v/.065,(1-v)/.14);
      // Roll both corners into the upper frame. This is a reparameterisation,
      // not an overlapping black mask on top of a rectangular piece of glass.
      const corner = .014*(1-smooth(h/.21))+.027*smooth((h-.71)/.29);
      const bend = corner*(aft*limit - smooth((u-.74)/.19)*smooth((1-u)/.051));
      const lead = (hatch?.032:gt?.048:.038)*limit*aft*h;
      return rail(u+(bend+lead)*Math.min(1,v/.065,(1-v)/.14),v+lift,sign);
    };
    const normal = v3(sign,0,0);
    const windowRows = range(.065,.86,12);
    const windowEdge = [0];
    function sideWindow(name, material, start, end) {
      const columns = range(start,end,12);
      patch(body,name,material,columns,windowRows,at,normal);
      windowEdge.push(...columns.slice(1));
    }
    sideWindow('C_pillar',m.paint,0,pillarEnd);
    const rearReturn=windowEdge.slice();
    sideWindow('C_pillar_gasket',m.rubber,pillarEnd,pillarEnd+sideSeal);
    sideWindow(sign > 0 ? 'quarter_glass_L' : 'quarter_glass_R',m.glass,pillarEnd+sideSeal,f.doorSplit-.017);
    sideWindow('B_pillar',m.dark,f.doorSplit-.017,f.doorSplit+.026);
    sideWindow(sign > 0 ? 'door_glass_L' : 'door_glass_R',m.glass,f.doorSplit+.026,.933);
    sideWindow('A_pillar_gasket',m.rubber,.933,aPillarStart);
    const frontReturn=range(aPillarStart,1,12);
    const aperture=windowEdge.slice(rearReturn.length-1);
    const sillEdge = [...windowEdge,...frontReturn.slice(1)];
    patch(body,'side_window_sill',m.paint,sillEdge,range(0,.054,5),at,normal);
    // End the rubber at the daylight opening. Carry paint over the whole
    // width of each post, including the narrow lip directly above the sill.
    for (const post of [rearReturn,frontReturn])
      patch(body,'pillar_foot',m.paint,post,[.054,.059,.065],at,normal);
    patch(body,'side_window_seal',m.rubber,aperture,[.054,.059,.065],at,normal);
    {
      // Stop the seal at the A-pillar gasket. Use the window's exact top edge
      // and carry the pillar through the matching rows to the painted roof.
      const sealRows = range(.86,.9,6);
      const railRows = hatch ? [.9,hatchGlassTop,...returnRows] : range(.9,1,7);
      // 规格未指定：胶条末端搭入 A 柱约 1 mm，防止不同材质独立量化后露缝。
      const sealPoint = (u,v) => {
        const p = at(u,v);
        if (u > aPillarStart) p.x -= sign*.0005;
        return p;
      };
      patch(body,'cant_rail_return',m.paint,rearReturn,sealRows,at,normal);
      patch(body,'roof_seal',m.rubber,[...aperture,aPillarStart+.0006],sealRows,sealPoint,normal);
      patch(body,'upper_roof_rail',m.paint,windowEdge,railRows,at,normal);
      const pillarRows = [...windowRows,...sealRows.slice(1),...railRows.slice(1)];
      patch(body,'A_pillar',m.paint,range(aPillarStart,1,12),pillarRows,at,normal);
    }
    // A folded lower reveal and chrome edge follow the new daylight opening.
    const moulding=(a,b,v,offset) => range(a,b,42).map(t=>{
      const p=at(t,v);p.x+=sign*offset;return p;
    });
    bead(body,'window_belt_trim',m.dark,moulding(pillarEnd,aPillarStart,.058,.001),.005,5);
    if (gt) bead(body,'satin_daylight_edge',m.alloy,moulding(pillarEnd,aPillarStart,.052,.004),.003,5);

    const doorLine = (fraction, sweep) => {
      const z0 = rail(fraction,.02,sign).z, pts = [rail(fraction,0,sign)];
      for (const t of steps(34)) {
        const z = z0 + sweep*t;
        const p = f.side(z, mix(.99,.09,t), sign);
        // Keep a continuous 6 mm reveal on the pressed panel. The exposed
        // crown remains within the door and bumper hard points.
        p.x = sign*Math.min(Math.abs(p.x)+.00145, f.envelope(z)-.0035);
        pts.push(p);
      }
      bead(body, 'door_shut_line', m.dark, pts, .00335, 6);
    };
    doorLine(.978,.17);
    doorLine(car.id === 'coupe' ? f.doorSplit : .12,.13);
    if (car.id !== 'coupe') doorLine(f.doorSplit,-.075);
    const handle = t => {
      const z = rail(t,0,sign).z, mount = f.side(z,.83,sign);
      const outer = f.doorWidth ? f.envelope(z) : f.bodyWidth/2;
      mount.x = sign*Math.min(Math.abs(mount.x)-.003, outer-.010);
      oval(body,'door_handle_recess',m.rubber,mount,[.006,.023,.088]);
      mount.y += .005;
      oval(body,'flush_door_handle',m.paint,mount,[.009,.013,.073]);
    };
    handle(f.doorSplit+.075);
    if (car.id !== 'coupe') handle(.225);

    const root = rail(.916,.12,sign), elbow = root.clone().add(v3(sign*.080,.025,-.006));
    bead(body,'mirror_stalk',m.dark,[root,elbow,elbow.clone().add(v3(sign*.026,.022,0))],.024,8);
    const housing = elbow.clone().add(v3(sign*.042,.040,0));
    doorMirror(body,m,housing,sign,car.id);
  }

  for (const front of [false,true]) {
    const at = (u,v)=>panePoint(front,u,v);
    const normal = v3(0,.6,front?1:-1);
    const metal = front ? frontMetal : rearMetal, clear = front ? frontClear : rearAperture;
    const bottom = !front && hatch ? .018 : screenSill, top = hatch ? (front ? hatchGlassTop : .985) : .948;
    const headerEnd = hatch && front ? hatchHeaderStart : 1;
    // Match the jambs to the glass, upper seal and adjacent side rail.
    const jambRows = [...new Set([
      ...range(0,bottom,6), ...range(bottom,top,20), ...range(top,headerEnd,6), ...range(.86,.9,6),
    ])].sort((a,b)=>a-b);
    const jamb = (name,material,lo,hi) =>
      patch(body,name,material,range(lo,hi,12),jambRows,at,normal);
    jamb('painted_screen_pillar',m.paint,-1,-metal);
    jamb('painted_screen_pillar',m.paint,metal,1);
    for (const sign of [-1,1]) {
      const [lo,hi] = sign < 0 ? [-metal,-clear] : [clear,metal];
      if (hatch && front) {
        // Tuck each edge of the upper weatherstrip beneath the glass and paint.
        const sealPoint = (u,v) => {
          const lip = smooth((v-.75)/.1);
          const p = at(mix(lo,hi,u) + (2*u-1)*.002*lip,v);
          if (u === 0 || u === 1) p.addScaledVector(normal,-.00015*lip);
          return p;
        };
        patch(body,'screen_gasket',m.rubber,steps(12),jambRows,sealPoint,normal);
      } else {
        jamb('screen_gasket',m.rubber,lo,hi);
      }
    }
    // Match the hatch seals to the curved glass, including the tight corners of the rear aperture.
    const sealSections = 32;
    tile('screen_gasket',m.rubber,at,normal,-clear,clear,0,bottom,sealSections);
    const header = hatch && front ? 'windscreen_header_seal' : 'screen_gasket';
    tile(header,m.rubber,at,normal,-clear,clear,top,headerEnd,hatch && front ? 32 : sealSections);
    tile(front ? 'windscreen' : 'rear_windscreen',m.glass,at,normal,-clear,clear,bottom,top,32,20);
    if (!front) {
      // The printed heater traces sit on the inside of the curved rear pane.
      for (let row = 1; row <= 7; row++) {
        const h = mix(bottom, top, row / 8);
        const inward = normal.clone().normalize().multiplyScalar(-.0014);
        tile('backlight_heater',m.heater,(u,v)=>at(u,v).add(inward),normal,-clear+.024,clear-.024,h-.0011,h+.0011,32,1);
      }
    }
    if (front) {
      centreMirror(body,m,at,top);
      for (const shift of [-.40,.36]) {
        const points = steps(12).map(t => {
          const p = at(shift-.33+.55*t,.067+.052*t);
          p.z += .005; p.y += .003; return p;
        });
        bead(body,'windscreen_wiper',m.dark,points,.009);
      }
    } else if (car.id === 'hatch') {
      const onGlass = (u, h) => at(u,h).add(v3(0,.002,-.014));
      const pivot = onGlass(.13,.04);
      oval(body,'tailgate_wiper_pivot',m.rubber,pivot,[.025,.025,.015],12);
      bead(body,'tailgate_wiper_arm',m.dark,[pivot,onGlass(.03,.12),onGlass(-.21,.16)],.009);
      bead(body,'tailgate_wiper_blade',m.rubber,
        steps(10).map(t => onGlass(mix(-.52,.095,t),.15+.012*Math.sin(Math.PI*t))),.011,8);
    }
  }
  const roof = (u,t,crown = f.roofCrown) => {
    const aft = panePoint(false,u,1), fore = panePoint(true,u,1);
    const p = aft.clone().lerp(fore,t);
    p.y = roofRailHeight(t) + crown * (1-u*u);
    if (hatch) {
      // The 45 mm outer crown rolls off to zero transverse curvature at the
      // rails. Keep the liner's independent profile and both screen seams.
      const across = u*u;
      const betweenScreens = smooth(t/.12) * smooth((1-t)/.12);
      const shoulder = crown === f.roofCrown ? -.20 : .46;
      p.y += shoulder * crown * across * (1-across) * betweenScreens;
      // The liner keeps its own crown and meets the sloped rear glass at its own height.
      p.z += (1-t) * (crown-f.roofCrown) * (1-across) * rearGlassSlope;
    }
    p.x = roofHalfWidth(t)*u;
    return p;
  };
  // Share transverse samples with the jambs and upper seal. The last rows
  // continue the same paint mesh down to the rubber, with no overlapping lip.
  const sections = hatch ? [
    ...range(-1,-frontMetal,12), ...range(-frontMetal,-frontClear,12).slice(1),
    ...range(-frontClear,frontClear,32).slice(1), ...range(frontClear,frontMetal,12).slice(1),
    ...range(frontMetal,1,12).slice(1),
  ] : range(-1,1,26);
  const stations = steps(26);
  if (hatch) stations.push(...returnRows.slice(0,-1).reverse().map(h=>2-h));
  const skin = (u,t) => t <= 1 ? roof(u,t) : panePoint(true,u,2-t);
  const panel = patch(body,'crowned_roof_panel',m.paint,sections,stations,skin,v3(0,1,0));
  if (hatch) {
    // Use the loft tangents for clearcoat reflections, including on the centre
    // row. Shading then follows the panel independently of its triangulation.
    const normals = panel.geometry.getAttribute('normal');
    const h = .0001;
    let i = 0;
    for (const t of stations) for (const u of sections) {
      const lateral = skin(Math.min(1,u+h),t).sub(skin(Math.max(-1,u-h),t));
      const fore = skin(u,Math.min(stations.at(-1),t+h)).sub(skin(u,Math.max(0,t-h)));
      const normal = fore.cross(lateral).normalize();
      normals.setXYZ(i++,normal.x,normal.y,normal.z);
    }
  }

  patch(body, 'headliner', m.textile, range(-1,1,18), steps(16), (u,t) => {
    const p = roof(.995*u, t, f.headlinerCrown);
    p.y -= .018;
    return p;
  }, v3(0,-1,0));
  for (const sign of [-1,1]) {
    const interiorPillar = (name, u0, u1) =>
      tile(name, m.rubber, (u,h) => {
        const p = rail(u,h,sign);
        p.x -= sign*.012;
        return p;
      }, v3(-sign,0,0), u0,u1,0,1,4,8);
    interiorPillar('A_pillar_inner', .943,1);
    interiorPillar('B_pillar_inner', f.doorSplit-.017,f.doorSplit+.026);
    interiorPillar('C_pillar_inner', 0,pillarEnd);
  }
  buildInterior(body, car, f, m);
  return { rail, roof, panePoint };
}

// A horizontal slice loft gives each seat a lumbar section, a shoulder and a
// neck; both the visible front and back contain real upholstery geometry.
function seatLoft(body, name, material, cx, sections) {
  const widths = sections.map(([y,w]) => [y,w]);
  const depths = sections.map(([y,,d]) => [y,d]);
  const offsets = sections.map(([y,,,z]) => [y,z]);
  const at = (angle, h) => {
    const depth = profile(depths,h);
    const width = profile(widths,h);
    const z = profile(offsets,h);
    const rounded = n => Math.sign(n) * Math.abs(n)**.68;
    return v3(cx + width*rounded(Math.cos(angle)),h,z + depth*rounded(Math.sin(angle)));
  };
  const angles = steps(20).map(t => 2*Math.PI*t);
  const height = [...new Set([...steps(22).map(t => mix(sections[0][0], sections.at(-1)[0], t)),
    ...sections.map(([y])=>y)])].sort((a,b)=>a-b);
  patch(body,name,material,angles,height,at,v3(-1,0,0));
  return at;
}

function buildInterior(body, car, f, m) {
  const floor = f.sill + .115;
  const cockpitAdvance = car.id === 'coupe' ? .30 : 0;
  const atFloor = (u,t) => {
    const p = f.belt(u,t);
    return v3(p.x*.86, floor, mix(cockpitAdvance,p.z,.87));
  };
  const across = steps(16).map(t => 2*t-1);
  patch(body,'footwells',m.textile,across,steps(18),atFloor,v3(0,1,0));
  for (const sign of [-1,1]) {
    const innerDoor = (t,h) => {
      const p = atFloor(sign,t).lerp(f.belt(sign,t),h);
      p.x -= sign*.033*Math.sin(Math.PI*h);
      return p;
    };
    patch(body,'door_cards',m.dark,steps(30),steps(8),innerDoor,v3(-sign,0,0));
    const inset = (t,h,amount) => {
      const p = innerDoor(t,h);
      p.x -= sign*amount;
      return p;
    };
    bead(body, 'inner_belt_seal',m.rubber,steps(24).map(t => inset(t,.985,.006)),.012);
    bead(body, 'door_armrest', m.textile, steps(12).map(t => inset(.31+.43*t,.53+.065*t,.03)),.043);
    bead(body, 'door_pull',m.alloy,steps(6).map(t => inset(.66+.062*t,.75+.025*t,.014)),.009);
  }
  for (const t of [0,1]) {
    patch(body,t ? 'firewall' : 'rear_bulkhead',m.rubber,across,steps(5),
      (u,h) => atFloor(u,t).lerp(f.belt(u,t),h),v3(0,0,t ? -1 : 1));
  }

  const dash = (u,t) => {
    const base = f.belt(u,1);
    const dz = profile([[0,0],[.25,.095],[.55,.272],[.69,.34],[.8,.35],[1,.305]],t);
    const dy = profile([[0,-.008],[.25,.003],[.55,.014],[.69,-.008],[.8,-.078],[1,-.225]],t);
    base.z -= dz*(1-.20*u*u);
    base.x *= 1-.037*t;
    base.y += dy;
    return base;
  };
  patch(body,'padded_dashboard',m.dark,across,steps(18),dash,v3(0,1,-.4));
  bead(body,'dashboard_parting_line',m.rubber,
    across.map(u => dash(u*.97,.805).add(v3(0,0,-.004))),.005);
  const instrumentBase = dash(.48,.66);
  oval(body,'instrument_binnacle',m.rubber,instrumentBase.clone().add(v3(0,.008,.014)),
    [.174,.064,.125],24);
  const dialPanel = instrumentBase.clone().add(v3(0,.002,-.083));
  oval(body,'dial_face',m.lens,dialPanel,[.14,.043,.031],20);
  for (const shift of [-.068,.058]) {
    const ring = mesh(body,'gauge_ring',m.alloy,new T.TorusGeometry(.03,.0025,6,18));
    ring.position.copy(dialPanel).add(v3(shift,.003,-.026));
  }
  for (const u of [-.75,-.13,.14,.76]) {
    const vent = dash(u,.78);
    oval(body,'dash_vents',m.rubber,vent,[.064,.015,.016],12);
  }

  const [backFoot,,,frontFoot] = f.cabin;
  const rearDeck = (u,h) => {
    const base = f.belt(u,0);
    base.z += .24*h*(1-.34*u*u);
    base.y -= .035*h;
    base.x *= 1-.04*h;
    return base;
  };
  patch(body,'parcel_shelf',m.textile,across,steps(8),rearDeck,v3(0,1,0));
  const frontZ = car.id === 'coupe' ? -.46 + cockpitAdvance : -.25;
  const seatHeight = f.seatTop ?? f.height - (car.id === 'coupe' ? .15 : .17);
  for (const x of [-.365,.365]) {
    const cushionY = floor+.17;
    oval(body,'front_cushion',m.textile,v3(x,cushionY,frontZ+.16),[.225,.091,.26]);
    // The seat inclines towards the rear as it rises; shoulders taper into
    // a narrower head rest. This also keeps the head rests below the roof.
    const bucket=car.id!=='hatch';
    const seatSections = [
      [cushionY-.055,.135,.064,frontZ+.035],
      [cushionY+.075,.185,.076,frontZ+.026],
      [mix(cushionY,seatHeight,.47),.196,.080,frontZ-.056],
      [mix(cushionY,seatHeight,.71),bucket?.222:.213,.068,frontZ-.105],
      [mix(cushionY,seatHeight,.79),bucket?.190:.171,.050,frontZ-.127],
      [mix(cushionY,seatHeight,.82),bucket?.139:.057,.037,frontZ-.132],
      [mix(cushionY,seatHeight,.865),bucket?.123:.101,.048,frontZ-.133],
      [mix(cushionY,seatHeight,.95),bucket?.111:.105,.048,frontZ-.147],
      [seatHeight-.011,.087,.041,frontZ-.149],
      [seatHeight-.003,.062,.031,frontZ-.150],
      [seatHeight,.008,.008,frontZ-.150]
    ];
    const seat = seatLoft(body,'sport_seat',m.textile,x,seatSections);
    seatTrim(body,m,seat,car.id,cushionY,seatHeight);
    for (const angle of [.20,Math.PI-.20]) {
      const piping = steps(20).map(t => seat(angle,mix(cushionY+.04,seatHeight-.14,t)));
      bead(body,'seat_welt',m.piping,piping,.005,6);
    }
    for (const side of [-1,1]) {
      const bolster = oval(body,'seat_side_bolster',m.textile,
        v3(x+side*.16,mix(cushionY,seatHeight,.40),frontZ+.005),[.052,.23,.079],16);
      bolster.rotation.x=-.21;
    }
  }
  const rearZ = mix(backFoot,frontZ,.36);
  oval(body,'rear_seat_base',m.textile,v3(0,floor+.22,rearZ+.11),[.58,.10,.22],20);
  const bench = oval(body,'rear_seat_back',m.textile,v3(0,floor+.43,rearZ-.02),[.60,.23,.105]);
  bench.rotation.x = -.25;
  for (const side of [-1,1]) {
    oval(body,'rear_headrest',m.textile,v3(side*.32,floor+.64,rearZ-.065),[.115,.085,.068],16);
  }
  oval(body,'centre_console',m.dark,v3(0,floor+.19,frontZ+.39),[.105,.16,.42],20);
  const lever = v3(0,floor+.33,frontZ+.54);
  bead(body,'shift_lever',m.rubber,[lever,lever.clone().add(v3(0,.095,-.016))],.015,8);
  oval(body,'shift_knob',m.alloy,lever.clone().add(v3(0,.105,-.018)),[.028,.037,.027],12);

  const hub = v3(.365, instrumentBase.y-.033,frontFoot-.50);
  const wheel = mesh(body,'steering_wheel',m.rubber,new T.TorusGeometry(.155,.017,8,36));
  wheel.position.copy(hub);
  wheel.rotation.x=.39;
  const col = dash(.48,.97);
  bead(body,'steering_column',m.rubber,[col,hub],.044,10);
  oval(body,'steering_horn_pad',m.dark,hub,[.076,.057,.031],16);
  for(const angle of [-Math.PI/2,.12,Math.PI-.12]) {
    const rim = v3(.153*Math.cos(angle),.153*Math.sin(angle),0);
    rim.applyAxisAngle(v3(1,0,0),wheel.rotation.x).add(hub);
    bead(body,'steering_spoke',m.dark,[hub,rim],.019,8);
  }
}
