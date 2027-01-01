import { v3, steps, mix, patch, bead, smooth } from './geometry.mjs';

function rearWing(body, material, center, span, chord, thickness) {
  const sections = steps(36).map(t=>2*t-1);
  const chordwise = steps(20);
  const point = (u,t,upper) => {
    const taper = 1 - .25 * Math.abs(u)**5;
    const foil = thickness * Math.sin(Math.PI*t)**.68 * taper;
    return v3(span*u, center.y - .026*u*u + .030*(1-t) + (upper ? foil : -foil*.48),
      center.z + .048*u*u + chord*taper*(t-.5));
  };
  for(const upper of [false,true]) {
    patch(body,'rear_airfoil',material,sections,chordwise,(u,t)=>point(u,t,upper),v3(0,upper?1:-1,0));
  }
  for(const sign of [-1,1]) {
    patch(body,'wing_tip',material,chordwise,[0,1],(t,h)=>point(sign,t,false).lerp(point(sign,t,true),h),v3(sign,0,0));
  }
}

export function addAero(body, car, f, c, m) {
  for(const sign of [-1,1]) {
    const gt=car.id==='coupe';
    const end=gt?.56:car.id==='hatch'?.62:.643;
    const bonnet = steps(30).map(t=>{
      const u=sign*mix(.74,end,gt?t*t:t);
      const z=mix(f.hood.column(u).rearStation,f.noseZ,t);
      return f.top(z,u);
    });
    // Fold round the actual leading edge. The seam continues into the
    // opposite fender rather than terminating on top of a painted panel.
    for (const t of steps(8).slice(1)) {
      bonnet.push(f.hood.roll(sign*(end-.042*t*t),1-t));
    }
    for (const t of steps(38).slice(1)) {
      const u=sign*(end-.042)*(1-t);
      const lip=f.hood.column(u).join.y;
      bonnet.push(f.skinPoint(u,lip-(gt?.082:.067)*(1-(1-t)**3)));
    }
    for (const p of bonnet) { p.y+=.0007; p.z+=.0007; }
    bead(body,'bonnet_shut_line',m.rubber,bonnet,.00255,6);
  }
  if(car.id==='hatch') {
    // Twin shoulder ridges feed the C posts into the two end fences. Form
    // the stop lamp from the actual trailing section, including its crown.
    const us = steps(36).map(t => 2*t - 1);
    const chord = u => .224 + .047*u**2 - .034*u**8;
    const lip = (u,t,upper) => {
      const root = c.roof(u,0);
      const p = root.clone();
      p.z -= chord(u)*t;
      const rib = Math.exp(-(((Math.abs(u)-.84)/.114)**2));
      p.y += t*(.018*smooth(t) + rib*.030-.023*(1-rib)*t);
      p.x += .039*u*t;
      if (!upper) {
        const underside = c.panePoint(false,u,.917);
        p.addScaledVector(underside.sub(root), (1-t)**1.6);
        p.y -= (.047-.028*smooth((Math.abs(u)-.40)/.54))*t+.020*Math.sin(Math.PI*t);
      }
      return p;
    };
    patch(body,'roof_spoiler_extension',m.paint,us,steps(14),(u,t)=>lip(u,t,true),v3(0,1,0));
    patch(body,'spoiler_reveal',m.dark,us,steps(14),(u,t)=>lip(u,t,false),v3(0,-1,0));
    const edge = (u,h) => lip(u,1,false).lerp(lip(u,1,true),h);
    for (const [mat,lo,hi] of [[m.dark,0,.58],[m.paint,.58,1]]) {
      patch(body,'spoiler_edge',mat,us,[lo,hi],edge,v3(0,0,-1));
    }
    for (const [mat,half,h,d] of [[m.redLens,.435,.238,.002],[m.light_brake,.393,.146,.004]]) {
      patch(body,'third_stop',mat,steps(28).map(t=>half*(2*t-1)),[-1,0,1],(u,v)=>{
        const p=edge(u,.31+h*v*(1-.2*(u/half)**6));
        p.z-=d; return p;
      },v3(0,0,-1));
    }
    for (const side of [-1,1]) {
      patch(body,'roof_spoiler_cap',m.paint,steps(14),[0,1],
        (t,h)=>lip(side,t,false).lerp(lip(side,t,true),h),v3(side,0,0));
      const fence=(t,u)=>{
        const tip=lip(side*u,t,false);
        const fin=c.panePoint(false,side*u,.714+.203*t);
        return fin.lerp(tip,.16+.84*t);
      };
      const band=[.948,.96,.98,1];
      patch(body,'spoiler_web',m.dark,steps(14),band,fence,v3(0,-1,-1));
      for(const u of [.948,1]) {
        patch(body,'spoiler_fin',u===1?m.paint:m.dark,steps(14),steps(4),
          (t,h)=>fence(t,u).lerp(lip(side*u,t,false),h),v3(u===1?side:-side,0,0));
      }
    }
  } else if(car.id==='rally') {
    // The scoop starts flush just ahead of the axle. Its roof descends more
    // slowly than the bonnet, making room for the forward-facing opening.
    const zBack = f.axle + .025, zMouth = f.noseZ - .22;
    const onBonnet = (z,x) => f.top(z,x/f.width(z));
    const base = (u,t) => onBonnet(mix(zBack,zMouth,t),u*mix(.285,.265,t));
    const scoop = (u,t) => {
      const p = base(u,t);
      const z = mix(zBack,zMouth,t);
      const back = f.mountingTop(zBack,p.x/f.width(zBack));
      const datum = f.mountingTop(z,p.x/f.width(z));
      p.y += (back.y - datum.y) * .64 * (1 - .53*u**4);
      return p;
    };
    patch(body,'hood_scoop',m.paint,steps(22).map(t=>2*t-1),steps(21),scoop,v3(0,1,0));
    for(const sign of [-1,1]) {
      patch(body,'scoop_cheek',m.paint,steps(20),steps(5),(t,h)=>{
        const p=scoop(sign,t);
        p.y=mix(base(sign,t).y,p.y,h); p.x+=sign*.004*t*Math.sin(Math.PI*h); return p;
      },v3(sign,0,0));
    }
    const mouth=(u,h)=>{
      const p=scoop(u,1);
      p.y=mix(base(u,1).y,p.y,h);
      p.z-=.045*Math.sin(Math.PI*h)*(1-u**4);
      return p;
    };
    patch(body,'scoop_opening',m.rubber,steps(24).map(t=>2*t-1),steps(9),mouth,v3(0,0,1));
    const across=steps(30).map(t=>2*t-1);
    patch(body,'scoop_lip',m.paint,across,[0,1],(u,t)=>{
      const p=scoop(u,1);
      p.z+=.007*t; p.y-=.009*t;
      return p;
    },v3(0,.3,1));
    for(const u of [-.55,0,.55]) {
      bead(body,'intake_internal_fin',m.dark,steps(9).map(h=>mouth(u,.12+.72*h)),.005);
    }
    const wing=v3(0,1.257,-1.96);
    for(const sign of [-1,1]){
      const z=-1.87, x=sign*.579, foot=f.top(z,x/f.width(z));
      // Deep roots and curved stanchions open out to the top blade.
      const post=(u,t)=>{
        const flare=.047*(1-t)**4+.025*t**5;
        const h=t*(wing.y-foot.y+.013), halfChord=.089+flare;
        return v3(x+sign*(.072*smooth(t))+(.018+.47*flare)*Math.cos(u),
          foot.y-.014+h,z-.071*smooth(t)+halfChord*Math.sin(u));
      };
      patch(body,'spoiler_pedestal',m.paint,steps(20).map(t=>2*Math.PI*t),steps(12),post,v3(-1,0,0));
    }
    rearWing(body,m.paint,wing,.858,.285,.037);
    for(const axis of [-f.axle,f.axle]) for(const sign of [-1,1]) {
      const z=axis-car.wheel.radius-.066;
      const flap=(u,t,reverse=0)=>v3(sign*(.645+.232*u),mix(.106,.48,t),
        z-.047*(1-t)**2-.017*u*u-.012*Math.sin(Math.PI*t)+reverse);
      const out=v3(0,0,-1);
      patch(body,'mudflap',m.rubber,steps(8),steps(10),(u,t)=>flap(u,t),out);
      patch(body,'mudflap_reverse',m.rubber,steps(6),steps(8),(u,t)=>flap(u,t,.006),v3(0,0,1));
      bead(body,'mudflap_reinforcement',m.dark,steps(10).map(u=>flap(u,.77,-.004)),.008);
    }
  }
}
