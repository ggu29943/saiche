import { expect, test } from '@playwright/test';
test('loads Blender train and drives an endless highway with adjustable time',async({page},testInfo)=>{
  test.setTimeout(180000);
  const errors:string[]=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{
    if(message.type()==='error'&&/shader|WebGLProgram|GL_INVALID|WebGL.*error/i.test(message.text()))errors.push(message.text());
  });
  const locomotive=page.waitForResponse(r=>r.url().endsWith('/assets/scenery/endless-locomotive.glb'));
  const coach=page.waitForResponse(r=>r.url().endsWith('/assets/scenery/endless-coach.glb'));
  const highCab=page.waitForResponse(r=>r.url().endsWith('/assets/scenery/endless-highspeed-cab.glb'));
  const highCoach=page.waitForResponse(r=>r.url().endsWith('/assets/scenery/endless-highspeed-coach.glb'));
  const treeTextures=['tree_sprays','tree_a','tree_b','tree_c'].map(name=>page.waitForResponse(r=>r.url().endsWith('/assets/scenery/'+name+'.png')));
  await page.goto('/?view=drive&track=endless&car=hatch&q=low');
  expect((await locomotive).ok()).toBe(true);
  expect((await coach).ok()).toBe(true);
  expect((await highCab).ok()).toBe(true);
  expect((await highCoach).ok()).toBe(true);
  for(const response of await Promise.all(treeTextures))expect(response.ok()).toBe(true);
  await expect(page.locator('#game canvas')).toHaveAttribute('data-ready','true',{timeout:60000});
  await page.waitForFunction(()=>window.__apex?.state().trackId==='endless'&&window.__apex.state().fps>0);
  await page.screenshot({path:testInfo.outputPath('endless-day.png')});
  if(process.env.CI){
    const preview=await page.screenshot({type:'jpeg',quality:45,scale:'css'});
    console.log('ENDLESS_DAY_PREVIEW_JPEG:'+preview.toString('base64'));
  }
  await page.evaluate(()=>window.__apex.setInputOverride({steer:0,throttle:1,brake:0,handbrake:0}));
  await page.waitForFunction(()=>window.__apex.state().speedKmh>35,{},{timeout:30000});
  expect((await page.evaluate(()=>window.__apex.state())).pos[2]).toBeGreaterThan(5);
  await page.evaluate(()=>window.__apex.setInputOverride(null));
  await page.evaluate(async()=>{await window.__apex.startRace('endless','hatch');window.__apex.skipCountdown();});
  await page.waitForFunction(()=>window.__apex.state().screen==='racing');
  await expect(page.locator('.hud:not(.touch-hud-placeholder) .hud-lap')).toContainText('自由驾驶');
  await expect(page.locator('.hud:not(.touch-hud-placeholder) .hud-map')).toHaveCount(0);
  await page.waitForFunction(()=>{const s=window.__apex.state();return s.endlessRail!.speedKmh>=5;});
  await page.keyboard.press('Escape');
  const rail=page.getByRole('combobox',{name:'无限直道列车'});
  await expect(rail).toHaveValue('train');
  await expect(rail.locator('option')).toHaveText(['蒸汽机车 · 200 km/h', '动车 · 350 km/h']);
  const pausedFrame=await page.evaluate(()=>window.__apex.state().renderFrame);
  await page.waitForFunction(frame=>window.__apex.state().renderFrame>frame,pausedFrame);
  const trainBefore=(await page.evaluate(()=>window.__apex.state().endlessRail))!;
  expect(trainBefore.speedKmh).toBeGreaterThan(0);
  expect(trainBefore.speedKmh).toBeLessThan(100);
  await page.waitForTimeout(500);
  expect((await page.evaluate(()=>window.__apex.state().endlessRail))!).toEqual(trainBefore);
  // 模拟标准手柄的真实浏览器 Gamepad API，验证暂停页能上下聚焦、左右调节两个控件。
  await page.evaluate(() => {
    const pad = { index: 0, id: 'test pad', mapping: 'standard', connected: true, axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0, touched: false })) };
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad] });
    window.addEventListener('test-pause-pad', event => {
      const { index, pressed } = (event as CustomEvent<{ index: number; pressed: boolean }>).detail;
      pad.buttons[index].pressed = pressed;
      pad.buttons[index].value = Number(pressed);
    });
  });
  const padPress = (index: number) => page.evaluate(async index => {
    const send = (pressed: boolean) => window.dispatchEvent(new CustomEvent('test-pause-pad', { detail: { index, pressed } }));
    const frames = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    send(true); await frames(); send(false); await frames();
  }, index);
  await padPress(12);
  await expect(rail).toBeFocused();
  await padPress(12);
  const pausedTime = page.getByRole('slider', { name: '地图时间' });
  await expect(pausedTime).toBeFocused();
  const timeBefore = Number(await pausedTime.inputValue()), step = timeBefore < 24 ? .25 : -.25;
  await padPress(step > 0 ? 15 : 14);
  await expect(pausedTime).toHaveValue(String(timeBefore + step));
  await padPress(step > 0 ? 14 : 15);
  await expect(pausedTime).toHaveValue(String(timeBefore));
  await padPress(13);
  await expect(rail).toBeFocused();
  await padPress(15);
  await expect(rail).toHaveValue('highSpeed');
  await padPress(0);
  await expect(rail).toHaveValue('train');
  await padPress(0);
  await expect(rail).toHaveValue('highSpeed');
  await page.waitForFunction(()=>window.__apex.state().endlessRail?.rail==='highSpeed');
  const high=(await page.evaluate(()=>window.__apex.state().endlessRail))!;
  expect(high.speedKmh).toBeCloseTo(trainBefore.speedKmh,5);
  expect(high.z).toBeCloseTo(trainBefore.z,3);
  const highStartTime=await page.evaluate(()=>window.__apex.state().lapTimeMs);
  await page.keyboard.press('Escape');
  await page.waitForFunction(()=>window.__apex.state().screen==='racing');
  await page.waitForFunction(initial=>{const r=window.__apex.state().endlessRail!;return r.z>initial.z+8&&r.speedKmh>initial.speedKmh+8;},high);
  const accelerating=await page.evaluate(()=>window.__apex.state());
  expect(accelerating.endlessRail!.speedKmh).toBeLessThan(350);
  expect(Math.abs(accelerating.endlessRail!.speedKmh-high.speedKmh-(350/90)*(accelerating.lapTimeMs-highStartTime)/1000)).toBeLessThan(4);
  await page.screenshot({path:testInfo.outputPath('endless-highspeed.png')});
  await page.keyboard.press('Escape');
  const highPauseFrame=await page.evaluate(()=>window.__apex.state().renderFrame);
  await page.waitForFunction(frame=>window.__apex.state().renderFrame>frame,highPauseFrame);
  const highPaused=(await page.evaluate(()=>window.__apex.state().endlessRail))!;
  await rail.selectOption('train');
  await page.waitForFunction(()=>window.__apex.state().endlessRail?.rail==='train');
  const trainAgain=(await page.evaluate(()=>window.__apex.state().endlessRail))!;
  expect(trainAgain.z).toBeCloseTo(highPaused.z,3);
  expect(trainAgain.speedKmh).toBeCloseTo(highPaused.speedKmh,5);
  const time=page.getByRole('slider',{name:'地图时间'});
  const timeFill=()=>time.evaluate(e=>e.style.getPropertyValue('--level'));
  await expect(time).toBeVisible();
  await time.fill('12');
  await expect(page.locator('.endless-time')).toContainText('12:00');
  expect(await timeFill()).toBe('50%');
  await time.fill('0');
  await expect(page.locator('.endless-time')).toContainText('00:00');
  expect(await timeFill()).toBe('0%');
  await page.keyboard.press('Escape');
  await page.waitForFunction(()=>window.__apex.state().screen==='racing');
  await page.screenshot({path:testInfo.outputPath('endless-night.png')});
  // Enter using the same real keyboard events as the range slider, not a debug shortcut.
  await page.evaluate(()=>window.__apex.setInputOverride({steer:0,throttle:1,brake:0,handbrake:0}));
  await page.waitForFunction(()=>window.__apex.state().speedKmh>25,{},{timeout:30000});
  await page.evaluate(()=>window.__apex.setInputOverride(null));
  await page.keyboard.press('Escape');
  const slider=page.getByRole('slider',{name:'地图时间'});
  await expect(slider).toBeVisible();
  const paused=await page.evaluate(()=>window.__apex.state());
  expect(paused.endlessWorld).toBe('road');
  await slider.focus();
  await page.keyboard.press('Home');
  await page.keyboard.press('End');
  await expect(page.locator('.endless-time')).toContainText('24:00');
  expect(await timeFill()).toBe('100%');
  expect((await page.evaluate(()=>window.__apex.state())).endlessWorld).toBe('road');
  for(const key of ['Home','End','Home','End'])await page.keyboard.press(key);
  await expect(page.locator('.accretion-transition')).toBeVisible();
  await page.waitForFunction(()=>window.__apex.state().endlessWorld==='accretion'&&window.__apex.state().screen==='paused');
  const onDisk=await page.evaluate(()=>window.__apex.state());
  expect(onDisk.pos).toEqual(paused.pos);
  expect(onDisk.progressS).toBe(paused.progressS);
  expect(onDisk.speedKmh).toBe(paused.speedKmh);
  await page.waitForFunction(()=>window.__apex.state().screen==='racing'&&window.__apex.state().endlessWorld==='accretion',undefined,{timeout:25000});
  await expect(page.locator('.accretion-transition')).toHaveCount(0);
  await expect(page.locator('.hud:not(.touch-hud-placeholder) .hud-map')).toHaveCount(0);
  await page.evaluate(()=>window.__apex.setInputOverride({steer:0,throttle:1,brake:0,handbrake:0}));
  await page.waitForFunction(z=>window.__apex.state().pos[2]>z+18&&window.__apex.state().speedKmh>35,onDisk.pos[2]);
  expect((await page.evaluate(()=>window.__apex.state())).cameraMode).toBe('chase');
  await page.screenshot({path:testInfo.outputPath('endless-accretion.png')});
  // Compact diagnostic preview is printed only in CI so the rendered pixels can be reviewed without a running game host.
  if(process.env.CI){
    const preview=await page.screenshot({type:'jpeg',quality:30,scale:'css'});
    console.log('ACCRETION_PREVIEW_JPEG:'+preview.toString('base64'));
  }
  // Exercise the optional free camera in the real hidden scene. The first
  // screenshot above must retain the original default chase view.
  await page.evaluate(()=>window.__apex.setInputOverride(null));
  for(const mode of ['chaseFar','hood','bumper','free']){
    await page.keyboard.press('c');
    await page.waitForFunction(m=>window.__apex.state().cameraMode===m,mode);
  }
  const relativeX=()=>page.evaluate(()=>{const s=window.__apex.state();return s.cameraPosition[0]-s.pos[0];});
  const initialX=await relativeX();
  await page.mouse.move(640,180);
  await page.mouse.down();
  await page.mouse.move(444,165,{steps:8});
  await page.mouse.up();
  await expect.poll(async()=>Math.abs((await relativeX())-initialX)).toBeGreaterThan(2);
  const mouseX=await relativeX();
  expect(mouseX).toBeLessThan(-3);
  await page.screenshot({path:testInfo.outputPath('endless-accretion-free.png')});
  if(process.env.CI){
    const preview=await page.screenshot({type:'jpeg',quality:30,scale:'css'});
    console.log('ACCRETION_FREE_PREVIEW_JPEG:'+preview.toString('base64'));
  }
  // Mobile landscape touch: yaw and elevation both respond on the free
  // canvas. A second finger can keep the accelerator held independently.
  await page.setViewportSize({width:896,height:414});
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:448,y:165,id:1}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:300,y:165,id:1}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await expect.poll(async()=>Math.abs((await relativeX())-mouseX)).toBeGreaterThan(2);
  const relativeY=()=>page.evaluate(()=>{const s=window.__apex.state();return s.cameraPosition[1]-s.pos[1];});
  const originalY=await relativeY();
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:448,y:223,id:1}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:448,y:93,id:1}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await expect.poll(relativeY).toBeGreaterThan(originalY+1.5);
  const raisedY=await relativeY();
  await page.screenshot({path:testInfo.outputPath('endless-free-up.png')});
  const pedal=page.locator('.touch-overlay [data-control="throttle"]');
  await expect(pedal).toBeVisible();
  const box=await pedal.boundingBox();
  if(!box)throw new Error('missing accelerator');
  const accelerator={x:box.x+box.width/2,y:box.y+box.height/2,id:2};
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[accelerator]});
  await expect(pedal).toHaveClass(/\bheld\b/);
  const touchX=await relativeX();
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[accelerator,{x:448,y:93,id:3}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[accelerator,{x:578,y:223,id:3}]});
  await expect(pedal).toHaveClass(/\bheld\b/);
  await expect.poll(async()=>Math.abs((await relativeX())-touchX)).toBeGreaterThan(2);
  await expect.poll(relativeY).toBeLessThan(raisedY-1.5);
  await page.screenshot({path:testInfo.outputPath('endless-free-down.png')});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await expect(pedal).not.toHaveClass(/\bheld\b/);
  await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:false});
  await cdp.detach();
  await page.setViewportSize({width:1280,height:720});
  await page.keyboard.press('c');
  await page.waitForFunction(()=>window.__apex.state().cameraMode==='chase');
  await page.keyboard.press('Escape');
  const returnButton=page.getByRole('button',{name:'返回公路'});
  await expect(returnButton).toBeVisible();
  await page.emulateMedia({reducedMotion:'reduce'});
  await returnButton.click();
  await page.waitForFunction(()=>window.__apex.state().screen==='racing'&&window.__apex.state().endlessWorld==='road');
  await expect(page.locator('.accretion-transition')).toHaveCount(0);
  // Real pause menu at the phone screenshot aspect ratio, then a shorter landscape screen.
  const pauseTouch=await page.context().newCDPSession(page);
  await pauseTouch.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2});
  await page.setViewportSize({width:820,height:369});
  await page.keyboard.press('Escape');
  await expect(page.locator('#ui[data-touch] .pause-screen')).toBeVisible();
  for (const [width,height,fraction] of [[820,369,.75],[710,320,.25]] as const) {
    await page.setViewportSize({width,height});
    await time.fill('12');
    const layout=await page.evaluate(()=>{
      const rect=(s:string)=>document.querySelector(s)!.getBoundingClientRect();
      const end=rect('.pause-actions .pause-choice:last-child');
      const label=rect('.endless-time'), range=rect('.endless-time input'), dist=rect('.pause-summary'), rail=rect('.endless-rail');
      return {end:end.bottom,timeTop:label.top,timeBottom:label.bottom,distTop:dist.top,railBottom:rail.bottom,
        range:{x:range.x,y:range.y,width:range.width,height:range.height}};
    });
    expect(layout.timeTop).toBeGreaterThanOrEqual(layout.end);
    expect(layout.distTop).toBeGreaterThanOrEqual(layout.timeBottom);
    expect(height-layout.timeBottom).toBeGreaterThan(32);
    expect(layout.railBottom).toBeLessThanOrEqual(height-6);
    expect(layout.range.height).toBeGreaterThanOrEqual(28);
    expect(await timeFill()).toBe('50%');
    const point=(f:number)=>({x:layout.range.x+layout.range.width*f,y:layout.range.y+layout.range.height/2,id:1});
    await pauseTouch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point(.5)]});
    await pauseTouch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[point((.5+fraction)/2)]});
    await pauseTouch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[point(fraction)]});
    await pauseTouch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    const value=Number(await time.inputValue());
    expect(Math.abs(value-fraction*24)).toBeLessThan(2);
    expect(await timeFill()).toBe(value/24*100+'%');
    await page.screenshot({path:testInfo.outputPath('endless-pause-'+height+'.png')});
    if(process.env.CI){
      const preview=await page.screenshot({type:'jpeg',quality:50,scale:'css'});
      console.log('ENDLESS_PAUSE_'+height+'_JPEG:'+preview.toString('base64'));
      console.log('ENDLESS_PAUSE_LAYOUT:'+JSON.stringify({width,height,value,...layout}));
    }
  }
  await pauseTouch.send('Emulation.setTouchEmulationEnabled',{enabled:false});
  await pauseTouch.detach();
  // Real pause-menu restart must return the train to its starting position and speed.
  await page.getByRole('button',{name:'重新开始'}).click();
  await page.waitForFunction(()=>{const s=window.__apex.state();return s.screen==='countdown'&&s.endlessRail!.speedKmh===0&&Math.abs(s.endlessRail!.z-95)<.001;});
  expect(errors).toEqual([]);
});

test('retains the minimap for both closed circuits',async({page})=>{
  await page.goto('/?view=drive&track=valley&car=hatch&q=low');
  await expect(page.locator('#game canvas')).toHaveAttribute('data-ready','true',{timeout:60000});
  for(const track of ['valley','coast'] as const){
    await page.evaluate(async id=>{await window.__apex.startRace(id,'hatch');window.__apex.skipCountdown();},track);
    await page.waitForFunction(id=>window.__apex?.state().screen==='racing'&&window.__apex.state().trackId===id,track);
    await expect(page.locator('.hud:not(.touch-hud-placeholder) .hud-map svg')).toBeVisible();
  }
});
