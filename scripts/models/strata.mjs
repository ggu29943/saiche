// Periodic split rock. RG are tangent slopes and B is crevice visibility /
// mineral weathering. Derived offline instead of evaluating faults on mobile.
import { createRequire } from 'node:module';
const sharp = createRequire(import.meta.resolve('@gltf-transform/cli'))('sharp');
const size=1024;
const height=new Float32Array(size*size), tint=new Float32Array(size*size);
const index=(x,y)=>(x & (size-1))+(y & (size-1))*size;
function hash(x,y,seed) {
  let h=Math.imul(123457+x,0x1742a3b9) ^ Math.imul(8942+y,0x2ae34dc7) ^ Math.imul(seed,0x2c1153b7);
  h=Math.imul(h ^ h>>>15,0x47d393d9);
  return ((h ^ h>>>16)>>>0)/2147483648-1;
}
const mix=(a,b,t)=>a+(b-a)*t;
const ease=x=>x*x*(3-2*x);
function noise(u,v,n,m,s) {
  const x=u*n, y=v*m, i=Math.floor(x), j=Math.floor(y);
  const ax=ease(x-i), ay=ease(y-j);
  const h=(a,b)=>hash(a&n-1,b&m-1,s);
  return mix(mix(h(i,j),h(i+1,j),ax),mix(h(i,j+1),h(i+1,j+1),ax),ay);
}
function seam(d) {
  // Slabs weather from the edge, leaving a shelf and a fractured dark lip.
  const f=d-Math.floor(d);
  return 1.8*Math.sqrt(f*(1-f))-.66*Math.exp(-f*28)+.24*f;
}
for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const u=x/size,v=y/size,i=index(x,y);
  const low=noise(u,v,4,8,31);
  const mid=noise(u,v,32,32,134);
  const high=noise(u,v,64,128,19)+.58*noise(u,v,256,256,1);
  const chip=noise(u,v,128,128,611)+.61*noise(u,v,512,256,653);
  const grit=hash(x,y,319);
  const p=u+.022*noise(u,v,8,4,35)+.008*mid+.0028*high+.0018*chip;
  const q=v+.034*low+.008*noise(u,v,16,16,65)+.004*mid+.0016*high+.001*chip;
  const cleft=seam(8*p+2*q+.16*noise(p,q,4,8,201));
  const bedding=seam(5*q-p+.3*noise(p,q,4,4,31));
  const vein=seam(16*q-3*p-.08*cleft);
  const strata=noise(p,q,16,32,10);
  const weather=noise(u,v,8,8,93);
  height[i]=bedding*7+cleft*3.4+(1.+.65*weather)*vein*1.8
    +9*low+3.1*strata+2.3*mid+1.35*high+.71*chip+.42*grit;
  tint[i]=.52+.152*weather+.063*strata+.044*grit-.057*high+.053*chip;
}
const pixels=Buffer.alloc(size*size*3);
function byte(v){return Math.max(0,Math.min(255,Math.round(v*255)));}
for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const i=index(x,y), z=height[i];
  const dx=(height[index(x+1,y)]-height[index(x-1,y)])*.38;
  const dy=(height[index(x,y+1)]-height[index(x,y-1)])*.38;
  const r=Math.hypot(1,dx,dy);
  let ao=0;
  for(const distance of [2,6,15,48]) {
    const mean=(height[index(x+distance,y)]+height[index(x-distance,y)]
      +height[index(x,y+distance)]+height[index(x,y-distance)])*.25;
    ao+=Math.max(-.19,(mean-z)/Math.pow(distance,.53));
  }
  pixels[i*3]=byte(.5-.5*dx/r);
  pixels[i*3+1]=byte(.5+.5*dy/r);
  pixels[i*3+2]=byte(tint[i]*Math.exp(-.33*ao));
}
await sharp(pixels,{raw:{width:size,height:size,channels:3}})
  .webp({quality:92,smartSubsample:true,effort:5}).toFile('public/assets/track/strata.webp');
