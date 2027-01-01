import {bead, mix, oval, patch, smooth, steps, v3} from './geometry.mjs';

const rounded = n => Math.sign(n)*Math.abs(n)**.43;
const loop = n => steps(n).map(t=>t*2*Math.PI);

export function centreMirror(body,m,at,top) {
  // Keep the mirror on the inside of the raked glass, with a small, opaque
  // ceramic frit behind the bonded foot. It moves with the header on each car.
  patch(body,'sensor_mount',m.rubber,steps(8),steps(6),(u,v)=>{
    const p=at((u-.5)*(.146-.072*smooth((v-.35)/.65)),top-.138*v+.02*v*v*(2*u-1)**4);
    p.y-=.003;
    return p;
  },v3(0,.6,1));
  const anchor=at(0,top-.066).add(v3(0,-.014,-.016));
  const hub=anchor.clone().add(v3(0,-.038,-.096));
  oval(body,'rearview_foot',m.liner,anchor,[.034,.019,.029],12);
  bead(body,'rearview_arm',m.dark,[anchor,hub.clone().add(v3(0,.024,.041)),hub],.012,6);
  const surface=(a,[s,d])=>{
    const x=s*rounded(Math.cos(a)), y=s*rounded(Math.sin(a));
    return hub.clone().add(v3(.123*x*(1+.043*y),.034*y-.003*x*x,d+.015*x-.004*y-.005*x*x));
  };
  const rim=loop(28);
  patch(body,'rearview_shell',m.liner,rim,
    [[0,0],[.8,-.006],[.96,-.015],[1,-.027],[.981,-.034],[.906,-.035],[.87,-.031]],surface,v3(-1,0,0));
  patch(body,'rearview_lens',m.alloy,rim,steps(4).map(t=>[.89*t,-.032]),surface,v3(0,0,-1));
}

export function seatTrim(body,m,seat,id,base,height) {
  const at=(a,t,d)=>{
    const p=seat(a,mix(base,height,t));
    p.z+=d;
    return p;
  };
  const centre=u=>Math.PI*(.5+.24*u);
  for (const side of [-1,1]) {
    const pad=(s,t)=>at(Math.PI*(.5+side*mix(.20+.055*t,.455,s)),.38+.416*t,
      .002+(id==='rally'?.089:.061)*Math.sin(Math.PI*t)**.8*Math.sin(Math.PI*s));
    patch(body,'seat_wing',m.textile,steps(8),steps(12),pad,v3(0,0,1));
    bead(body,'seat_binding',m.piping,steps(16).map(t=>pad(.135,t)),.0036,5);
    if (id!=='hatch') {
      // Recessed harness outlets, rising towards the outer shoulder.
      const socket=(theta,[r,d])=>{
        const x=r*rounded(Math.cos(theta)), y=r*rounded(Math.sin(theta));
        return at(centre(side*(.47+.23*x)),.738+.027*y+.008*x,d);
      };
      patch(body,'belt_slot',m.liner,loop(20),[[0,.001],[.87,.003],[1,.007]],socket,v3(0,0,1));
      patch(body,'belt_bezel',m.piping,loop(20),[[.84,.003],[.94,.009],[1,.008],[1.07,.001]],socket,v3(0,0,1));
    }
  }
  if (id==='hatch') {
    for (const h of [.462,.539,.616,.693])
      bead(body,'quilt',m.piping,steps(15).map(u=>at(centre(1.56*(u-.5)),h+.016*(2*u-1)**2,.001)),.0026,4);
  }
}

export function doorMirror(body,m,housing,sign,id) {
  const rim=loop(32);
  const profile=(a,[r,d])=>{
    const x=r*rounded(Math.cos(a)), y=r*rounded(Math.sin(a));
    return housing.clone().add(v3(.114*x*(1-.045*y*y),.055*y-.004*x*x+.0015*sign*x,
      d+.008*y-.007*x*x-(id==='coupe'?.011:.003)*sign*x));
  };
  // The cap, bevel, black return and convex lens share the same perimeter.
  // The indicator is laid onto the finished cap after sweep in Blender.
  patch(body,'mirror_cap',m.paint,rim,[
    [0,.093],[.40,.088],[.71,.075],[.90,.052],[.985,.023],[1,-.012],[.99,-.038],[.976,-.048]
  ],profile,v3(-1,0,0));
  patch(body,'mirror_backplate',m.rubber,rim,[
    [.976,-.048],[.963,-.062],[.934,-.077],[.89,-.083],[.83,-.084],[.797,-.081],[.78,-.073]
  ],profile,v3(-1,0,0));
  patch(body,'mirror_glass',m.alloy,rim,steps(6).map(t=>[.807*t,-.09+.012*t*t]),profile,v3(0,0,-1));
}
