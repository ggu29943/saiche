import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three';
import { mulberry32 } from '@/math/rng';

export function kerbTexture(anisotropy: number) {
  const canvas = document.createElement('canvas');
  canvas.width = 128; canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const rng = mulberry32(637);
  for (let i=0; i<2; i++) {
    ctx.fillStyle = i ? '#e3ded1' : '#b4322d';
    ctx.fillRect(0,i*128,128,128);
    ctx.fillStyle = '#201e1d88';
    ctx.fillRect(0,i*128,128,3);
    ctx.fillStyle = '#ffe2bd66';
    ctx.fillRect(0,i*128+3,128,1);
  }
  for (let i=0;i<940;i++) {
    ctx.fillStyle = rng()<.4 ? '#ded0b935' : '#332d2634';
    ctx.fillRect(rng()*128,rng()*256,.7+rng()*2.2,rng()*3.8);
  }
  for (let i=0;i<55;i++) {
    const x = 14 + rng()*46;
    ctx.fillStyle = '#19191a0a';
    ctx.fillRect(x,0,rng()*7,256);
  }
  for (const x of [0,119]) {
    ctx.fillStyle = '#353638';
    ctx.fillRect(x,0,4,256);
    ctx.fillStyle = '#b5b0a3';
    ctx.fillRect(x+4,0,5,256);
  }
  const tex = new CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}
