// Four crossed-card species for verge and hill vegetation. Paint the leaves
// and grasses from seeded branch structures, not a repeated opaque hedge.
import { createRequire } from 'node:module';
const sharp = createRequire(import.meta.resolve('@gltf-transform/cli'))('sharp');
let state=2197;
const rand=()=>((state=Math.imul(state,1664525)+1013904223>>>0)/4294967296);
const int=Math.round;
const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
const sample=(a,b)=>a+(b-a)*rand();
const parts=[];
const rgb=(rgb,light)=>'rgb('+rgb.map(v=>clamp(int(v*light),0,255)).join(',')+')';
function leaf(x,y,rx,ry,rot,c) {
  parts.push(`<ellipse cx="0" cy="0" rx="${rx.toFixed(1)}" ry="${ry.toFixed(1)}" transform="translate(${int(x)} ${int(y)}) rotate(${int(rot)})" fill="${c}"/>`);
}
function stem(x,y,x2,y2,r,c) {
  parts.push(`<path stroke-width="${r.toFixed(2)}" stroke="${c}" d="M${int(x)} ${int(y)}L${int(x2)} ${int(y2)}"/>`);
}
function tussock(flowers) {
  for(let i=0;i<910;i++){
    const bend=sample(-1,1), xx=sample(-126,126), base=flowers?[127,148,76]:[146,138,83];
    const x=256+xx*.71,y=sample(498,532);
    const h=sample(95,411)*(1-.36*Math.abs(bend))*(1-.27*Math.abs(xx/126))*(1-i/1560);
    const bx=x+bend*h*.48, by=y-h*.6;
    const endX=x+bend*h*.79,endY=y-h+Math.abs(bend)*h*.23;
    const c=rgb(base,sample(.38,1.3)*(.55+h/428));
    const w=sample(1.5,6);
    parts.push(`<path fill="${c}" d="M${x} ${y}Q${bx-w*.8} ${by} ${endX} ${endY}Q${bx+w*.8} ${by} ${x+w} ${y}Z"/>`);
  }
  for(let i=0;i<(flowers?66:123);i++){
    const x=sample(101,417),droop=(x-256)/170;
    const dx=droop*sample(-.08,.37)+sample(-.24,.24);
    const y=sample(54,391)+Math.abs(droop)*65;
    stem(x-110*dx,493,x,y,sample(1.4,2.5),rgb([139,147,82],sample(.44,1.1)));
    const len=flowers?11:26;
    for(let j=0;j<len;j++){
      const t=j/len, xx=x+dx*t*44+sample(-3,3),yy=y-t*45;
      if(flowers){
        const tone=i%3===1?[221,195,134]:[133,135,186];
        leaf(xx+sample(-5,5),yy,sample(2,4),sample(3,6),dx*35,rgb(tone,sample(.66,1.36)));
      }else{
        leaf(xx,yy,1.2,4,dx*22+sample(-30,30),rgb([203,174,112],sample(.84,1.16)));
      }
    }
  }
}
function brush(sapling) {
  const shoots=sapling?15:47;
  const root=rgb([72,64,44],.85);
  if(sapling)stem(258,520,240,128,17,root);
  function branch(x,y,xx,yy,r,n,tone){
    stem(x,y,xx,yy,r,rgb([88,79,59],sample(.4,1)));
    if(n>0){
      const k=n===1?4:3;
      for(let j=0;j<k;j++){
        const t=sample(.49,.98), left=(j%2-.5)*2;
        const d=sample(17,54)*left;
        branch(x+t*(xx-x),y+t*(yy-y),clamp(xx+d,25,487),yy-sample(-9,36),
          r*.56,n-1,tone*sample(.82,1.19));
      }
      return;
    }
    const num=sapling?81:26;
    for(let k=0;k<num;k++){
      const a=rand()*Math.PI*2, depth=rand()**.5;
      const r0=depth*(sapling?41:27);
      const u=xx+Math.cos(a)*r0, v=yy+Math.sin(a)*r0*.78;
      const color = sapling ? [92,122,66] : [111,133,68];
      const factor=clamp(.45+(439-v)/570+(yy-v)/88,.21,1.61);
      const light=sample(.58,1.32)*tone*factor;
      leaf(u,v,sample(4,10),sample(2,5),sample(-62,62),rgb(color,light));
    }
  }
  for(let i=0;i<shoots;i++){
    const x=sample(-1,1),y=sapling?127+Math.abs(x)*96+rand()*92:198+103*x*x+128*rand();
    const peak=y+179*i/shoots;
    branch(250+sample(-26,26),sapling?480-178*rand():510,x*146+256,peak,sapling?8:4,2,sample(.6,1.15));
  }
}
const artwork=[];
for(let i=0;i<4;i++){
  parts.length=0;
  if(i<2)tussock(i===0);else brush(i===3);
  artwork.push({input:Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><g>${parts.join('')}</g></svg>`),top:512*Math.floor(i/2),left:i%2*512});
}
// Build a small colour bleed into transparent texels so no black halo
// develops when the hardware generates the first few mip levels.
const size=1024;
const packed=await sharp({create:{width:size,height:size,channels:4,background:'#00000000'}})
  .composite(artwork).raw().toBuffer();
let covered=Uint8Array.from({length:size*size},(_,i)=>packed[i*4+3]?1:0);
for(let r=0;r<9;r++){
  const next=covered.slice();
  for(let i=0;i<covered.length;i++){
    if(covered[i])continue;
    for(const offset of [-1,1,size,-size]){
      const j=i+offset;
      if(!covered[j])continue;
      for(let c=0;c<3;c++)packed[i*4+c]=packed[j*4+c];
      next[i]=1;
      break;
    }
  }
  covered=next;
}
await sharp(packed,{raw:{width:size,height:size,channels:4}}).webp({lossless:true,effort:5})
  .toFile('public/assets/scenery/understory.webp');
