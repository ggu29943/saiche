// Offline alpine relief. This is a periodic 6.4 km x 720 m height field in
// the local east/outward frame of the range. R = relief, GB = octahedral
// normal. One map feeds the actual silhouette mesh and much finer rock facets.
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const sharp = createRequire(import.meta.resolve('@gltf-transform/cli'))('sharp');
const width = 3072, height = 320;
const surface = new Float32Array(width * height);
const clamp = a => Math.max(0,Math.min(1,a));
const mix = (a,b,f) => a + (b-a)*f;
function smooth(a,b,t) {
  const f = clamp((t-a)/(b-a));
  return f*f*(3-2*f);
}
function seed(x,y) {
  let h = Math.imul(x+712,1518583) ^ Math.imul(y-17,73492813);
  h = Math.imul(h ^ h>>>16, 1597334677);
  return ((h ^ h>>>16)>>>0)/2147483648 - 1;
}
function noise(x,y,freq) {
  const u = x*freq, v = y*freq*.111;
  const i = Math.floor(u), j = Math.floor(v);
  const a = (i%freq+freq)%freq, b = (a+1)%freq;
  const t = smooth(i,i+1,u), s = smooth(j,j+1,v);
  return mix(mix(seed(a,j),seed(b,j),t),mix(seed(a,j+1),seed(b,j+1),t),s);
}
const id = (i,j) => j*width+(i+width)%width;
function ridge(x,y) {
  // Multiple divides. A steep scarp on one side and a debris fan on the other.
  const bend = .12*noise(x,0,10)+.038*noise(x,y,53);
  const u = x+.009*noise(x,y,24)+.002*noise(x,y,102);
  const v = y+bend;
  const profile = 271+102*noise(u,1,8)+57*noise(u,4,15);
  const spine = profile * Math.max(.05,1.-Math.abs(v-.704)*1.35);
  const spur = (148+72*noise(u,.4,13))*Math.max(0,1.-Math.abs(v-.433)*2.4);
  let h = Math.max(spine,spur);
  const vein = u+.014*noise(u,y,11)+.0028*noise(u,v,106)-.012*Math.cos(v*3.);
  let weight = 83;
  for (let f=28;f<=1792;f*=2) {
    const t = noise(vein+.025*(v-.62),v*.71+f*.001,f);
    h += weight*(.34-Math.abs(t));
    weight *= .515;
  }
  return h*smooth(0,.24,y)-32;
}
for (let j=0;j<height;j++) for (let i=0;i<width;i++) surface[id(i,j)] = ridge(i/width,j/(height-1));

// Distribute runoff in descending order. Depress connected drainage channels,
// returning some of their sediment to the bottom of each fan.
const order = Uint32Array.from(surface,(_,i)=>i);
order.sort((a,b)=>surface[b]-surface[a]);
const water = new Float32Array(surface.length).fill(1);
for (const k of order) {
  const i = k%width, j = (k-i)/width;
  if (j===0 || j===height-1) continue;
  let total = 0;
  const drains = [];
  for (let s=-1;s<=1;s++) for (let t=-1;t<=1;t++) {
    const q = id(i+s,j+t);
    if (surface[k]<=surface[q]) continue;
    const loss = (surface[k]-surface[q])**2/(s*s+t*t);
    const flow = loss*loss;
    total += flow;
    drains.push([q,flow]);
  }
  for (const [q,flow] of drains) water[q] += water[k]*flow/total;
}
for (let k=0;k<surface.length;k++) {
  const w = Math.log(water[k]);
  surface[k] -= w * mix(-.28,1.18,smooth(18,96,surface[k]));
}
const data = Buffer.alloc(width*height*3);
for (let j=0;j<height;j++) for (let i=0;i<width;i++) {
  const k = id(i,j), dst = id(i,height-1-j)*3;
  const dx = (surface[id(i-1,j)]-surface[id(i+1,j)])*width/12800;
  const dy = (surface[id(i,Math.max(j-1,0))]-surface[id(i,Math.min(j+1,height-1))])*height/1440;
  const l1 = Math.abs(dx)+1+Math.abs(dy);
  data[dst] = Math.round(clamp((surface[k]+48)/496)*255);
  data[dst+1] = Math.round((1+dx/l1)*127.5);
  data[dst+2] = Math.round((1+dy/l1)*127.5);
}
const output = fileURLToPath(new URL('../../public/assets/env/range.webp', import.meta.url));
const file = await sharp(data,{raw:{width,height,channels:3}}).webp({lossless:true,effort:5}).toFile(output);
console.log(output,file.size,'bytes');
