import { Construction, cladding } from './construction';
import { DoubleSide, type Group } from 'three';

const zinc = 0x9aabb3, enamel = 0xecead9, shadow = 0x303e47;
const amber = 0xf29425, red = 0xb32d20, iron = 0x4c555b, cement = 0x948c7e;

// One static template shared by every 400 m section. Only the supports on
// the far side of the line reach the ground. No pole between car and train.
export function electrify(group:Group, railX:number, length:number) {
  const steel=new Construction(), fine=new Construction(), distant=new Construction();
  const edge=railX-4.9, contact=7.25, span=50;
  for(let z=0;z<length;z+=span){
    steel.box(edge,.26,z,1.02,.78,1.12,cement);
    steel.box(edge,4.88,z,.20,8.68,.31,iron);
    for(const side of [-1,1])steel.box(edge+side*.15,4.88,z,.078,8.66,.31,zinc);
    steel.box(edge+.20,2.32,z,.068,.74,.27,enamel);
    fine.box(edge+.25,2.31,z,.05,.16,.29,amber);
    steel.beam([edge,8.77,z],[railX+.48,8.26,z],.12,zinc);
    steel.beam([edge,5.85,z],[railX-.55,8.389,z],.122,zinc);
    steel.beam([edge+2.6,7.45,z],[railX+.19,contact,z],.09,shadow);
    for(let k=0;k<3;k++){
      fine.box(edge+1.51+.11*k,6.76+.064*k,z,.058,.32,.28,shadow);
      fine.box(edge+.44+.106*k,8.71,z,.058,.28,.28,shadow);
    }
    // A tensioned contact line below a hanging messenger wire.
    for(const batch of [fine,distant]) batch.box(railX,contact,z+span/2,.036,.038,span,iron);
    const height=(i:number)=>7.59+.69*(i*.4-1)**2;
    for(let k=0;k<5;k++){
      const at=z+k*span/5, top=height(k);
      fine.beam([railX,top,at],[railX,height(k+1),at+span/5],.046,shadow);
      fine.beam([railX,contact,at],[railX,top,at],.031,iron);
    }
  }
  // Low signal cabinet and marker on the mountainside of the tracks.
  steel.box(edge-.88,.42,113,2.37,1.31,2.46,cement);
  steel.box(edge-.88,1.47,113,1.98,1.46,2.23,zinc);
  steel.box(edge-.88,2.25,113,2.08,.13,2.36,shadow);
  steel.box(edge+.25,3.17,118,.24,6.57,.22,iron);
  steel.box(edge+.25,5.54,118,.64,1.92,.33,shadow);
  for(let k=0;k<3;k++){
    fine.box(edge+.25,5.06+.55*k,117.77,.45,.34,.15,k===2?0x299f70:0x13191a);
    fine.box(edge+.25,5.28+.55*k,117.68,.56,.045,.44,iron);
  }

  for(const side of [-1,1]){
    const x=10*side;
    // Folded metal, with a bright return and a darker recess in the
    // centre. The folds stay inside the existing visual guard envelope.
    const fold=[[.069,.775],[-.073,.738],[.032,.623],[-.073,.493],[.069,.464]];
    for(let j=1;j<fold.length;j++){
      const [a,ya]=fold[j-1], [b,yb]=fold[j];
      const z0=side>0?0:length, z1=length-z0;
      for(const batch of [fine,distant]) batch.quad([x+a*side,ya,z0],[x+b*side,yb,z0],[x+b*side,yb,z1],
        [x+a*side,ya,z1],j%2===1?0xbcc8cb:0x808d90);
    }
    for(let z=2;z<length;z+=16){
      fine.box(x,.861,z,.083,.54,.116,enamel);
      fine.box(x,1.015,z,.108,.19,.127,shadow);
      fine.box(x,1.017,z-.073,.099,.105,.037,side===1?amber:red);
      fine.box(x,1.017,z+.073,.099,.105,.037,side===1?red:amber);
    }
  }
  const sheet=cladding(.35,.53);
  sheet.side=DoubleSide;
  group.add(steel.mesh('catenary',cladding(.47,.44)),fine.mesh('guard-folds',sheet));
  return distant.geometry();
}
