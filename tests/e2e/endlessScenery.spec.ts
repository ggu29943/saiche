import { expect, test, type Page, type TestInfo } from '@playwright/test';

async function capture(page:Page, info:TestInfo, name:string){
  const prev=await page.evaluate(()=>window.__apex.state().renderFrame);
  await page.waitForFunction(frame=>window.__apex.state().renderFrame>frame,prev);
  const state=await page.evaluate(()=>window.__apex.state());
  await page.screenshot({path:info.outputPath(name+'.png')});
  console.log('SCENERY_METRICS:'+JSON.stringify({name,quality:state.quality,speedKmh:state.speedKmh,
    drawCalls:state.drawCalls,triangles:state.triangles,fps:state.fps,pos:state.pos,camera:state.cameraPosition}));
  expect(state.drawCalls).toBeGreaterThan(0);
  expect(state.drawCalls).toBeLessThan(1500);
  expect(state.triangles).toBeLessThan(4000000);
  if(process.env.CI){
    const preview=await page.screenshot({type:'jpeg',quality:36,scale:'css'});
    console.log(name.toUpperCase().replaceAll('-','_')+'_JPEG:'+preview.toString('base64'));
  }
}
async function start(page:Page,track:'endless'|'valley'|'coast'){
  await page.goto('/?view=drive&track='+track+'&car=coupe&q=low');
  await expect(page.locator('#game canvas')).toHaveAttribute('data-ready','true',{timeout:60000});
  await page.evaluate(async id=>{await window.__apex.startRace(id,'coupe');window.__apex.skipCountdown();},track);
  await page.waitForFunction(()=>window.__apex.state().screen==='racing');
}
async function free(page:Page){
  for(const mode of ['chaseFar','hood','bumper','free'] as const){
    await page.keyboard.press('c');
    await page.waitForFunction(m=>window.__apex.state().cameraMode===m,mode);
  }
}
async function inspect(page:Page,position:[number,number,number],target:[number,number,number]){
  await page.evaluate(view=>{
    if(!window.__apex.inspectCamera)throw new Error('CI-only camera inspection unavailable');
    window.__apex.inspectCamera(view);
  },{position,target});
  await page.waitForFunction(p=>window.__apex.state().cameraPosition.every((x,i)=>Math.abs(x-p[i])<.001),position);
}
async function setTime(page:Page,value:string){
  await page.keyboard.press('Escape');
  const slider=page.getByRole('slider',{name:'地图时间'});
  await expect(slider).toBeVisible();
  await slider.fill(value);
  await page.keyboard.press('Escape');
  await page.waitForFunction(()=>window.__apex.state().screen==='racing');
}
test('mobile low-quality river, planted woodland, real shadows and chunk streaming',async({page},info)=>{
  test.setTimeout(240000);
  const errors:string[]=[];
  page.on('pageerror',r=>errors.push(r.message));
  page.on('console',m=>{if(m.type()==='error'&&/shader|WebGLProgram|GL_INVALID|WebGL.*error/i.test(m.text()))errors.push(m.text());});
  await page.setViewportSize({width:896,height:414});
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2});
  const normals=page.waitForResponse(r=>r.url().endsWith('/assets/env/waternormals.jpg'));
  await start(page,'endless');
  expect((await normals).ok()).toBe(true);
  await capture(page,info,'river-noon-chase');
  await free(page);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:535,y:230,id:1}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:339,y:157,id:1}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await page.waitForFunction(()=>{const s=window.__apex.state();return s.cameraPosition[0]-s.pos[0]<-3&&s.cameraPosition[1]-s.pos[1]>3;});
  await capture(page,info,'river-car-shadow');
  // Same active game scene, scoped CI camera overlooking the actual river.
  await inspect(page,[42,16,-25],[64,-2.2,55]);
  await capture(page,info,'river-noon-bank');
  const waveFrame=await page.evaluate(()=>window.__apex.state().renderFrame);
  await page.waitForFunction(frame=>window.__apex.state().renderFrame>=frame+12,waveFrame);
  await capture(page,info,'river-noon-flow');
  await setTime(page,'9');
  await capture(page,info,'river-morning-bank');
  await setTime(page,'17');
  await capture(page,info,'river-evening-bank');
  await setTime(page,'12');
  await page.evaluate(()=>window.__apex.inspectCamera!(null));
  await page.keyboard.press('c');
  await page.waitForFunction(()=>window.__apex.state().cameraMode==='chase');
  const pedal=page.locator('.touch-overlay [data-control="throttle"]');
  await expect(pedal).toBeVisible();
  const box=await pedal.boundingBox();if(!box)throw new Error('no touch accelerator');
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:box.x+box.width/2,y:box.y+box.height/2,id:2}]});
  await expect(pedal).toHaveClass(/\bheld\b/);
  await page.waitForFunction(()=>{const s=window.__apex.state();return s.speedKmh>120&&s.pos[2]>450;},undefined,{timeout:90000});
  await capture(page,info,'river-highspeed-new-chunk');
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await expect(pedal).not.toHaveClass(/\bheld\b/);
  expect(errors).toEqual([]);
  await cdp.detach();
});
test('ordinary valley and coastal guards retain scene lighting and cast real silhouettes',async({page},info)=>{
  test.setTimeout(150000);
  await page.setViewportSize({width:896,height:414});
  await start(page,'valley');
  await capture(page,info,'valley-day-chase');
  await start(page,'coast');
  await inspect(page,[54,26,1],[61,20,11]);
  await capture(page,info,'coast-evening-guardrail');
});
