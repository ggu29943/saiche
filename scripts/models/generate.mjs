import fs from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { Group } from 'three';
import { makeMaterials } from './geometry.mjs';
import { buildShell } from './shell.mjs';
import { buildCabin } from './cabin.mjs';
import { addAero } from './aero.mjs';
import { addFascias } from './fascias.mjs';
import { buildWheel, buildCaliper } from './wheels.mjs';
import { writeCar } from './export.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url));
const ids=process.argv.slice(2);
const models=['hatch','coupe','rally'];
for(const id of ids.length ? ids : models){
  if(!models.includes(id)) throw new Error('Unknown car: '+id);
  const car=JSON.parse(await fs.readFile(path.join(root,'src/data/cars',id+'.json'),'utf8'));
  const body=new Group(), materials=makeMaterials(car);
  const shell=buildShell(body,car,materials);
  const cabin=buildCabin(body,car,shell,materials);
  addFascias(body,car,shell,materials);
  addAero(body,car,shell,cabin,materials);
  const pair=build=>new Map([-1,1].map(sign=>[sign,build(car,sign)]));
  const dir=path.join(root,'public/assets/cars',id);
  await fs.mkdir(dir,{recursive:true});
  const glb=path.join(dir,id+'.glb');
  const staging=await fs.mkdtemp(path.join(tmpdir(),'apex-car-'));
  try {
    const raw=path.join(staging,'loft.glb'), finished=path.join(staging,'blender.glb');
    const packed=path.join(staging,id+'.glb');
    await writeCar(raw,body,pair(buildWheel),pair(buildCaliper),car);
    // Blender cuts the fascia, forms the trims and bakes short-range contact
    // occlusion on the rigid body. Wheel nodes never inherit the body's bake.
    execFileSync(process.env.BLENDER ?? 'blender',['--background','--factory-startup','--python-exit-code','1',
      '--python',path.join(root,'scripts/models/blender/finish.py'),'--',id,raw,finished],{stdio:'inherit'});
    execFileSync(process.execPath,[path.join(root,'scripts/optimize-assets.mjs'),finished,packed,'--precise-positions'],{stdio:'inherit'});
    // tmpdir can be a separate filesystem. Keep the final replacement atomic.
    const output=glb+'.tmp';
    await fs.copyFile(packed,output);
    await fs.rename(output,glb);
  } finally {
    await fs.rm(staging,{recursive:true,force:true});
  }
  console.log(path.relative(root,glb)+' ('+(await fs.stat(glb)).size+' bytes)');
}
