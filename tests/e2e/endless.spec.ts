import { expect, test } from '@playwright/test';
test('loads Blender train and drives an endless highway with adjustable time',async({page},testInfo)=>{
  const errors:string[]=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{
    if(message.type()==='error'&&/shader|WebGLProgram|GL_INVALID|WebGL.*error/i.test(message.text()))errors.push(message.text());
  });
  const locomotive=page.waitForResponse(r=>r.url().endsWith('/assets/scenery/endless-locomotive.glb'));
  const coach=page.waitForResponse(r=>r.url().endsWith('/assets/scenery/endless-coach.glb'));
  await page.goto('/?view=drive&track=endless&car=hatch&q=low');
  expect((await locomotive).ok()).toBe(true);
  expect((await coach).ok()).toBe(true);
  await expect(page.locator('#game canvas')).toHaveAttribute('data-ready','true',{timeout:60000});
  await page.waitForFunction(()=>window.__apex?.state().trackId==='endless'&&window.__apex.state().fps>0);
  await page.screenshot({path:testInfo.outputPath('endless-day.png')});
  await page.evaluate(()=>window.__apex.setInputOverride({steer:0,throttle:1,brake:0,handbrake:0}));
  await page.waitForFunction(()=>window.__apex.state().speedKmh>35,{},{timeout:30000});
  expect((await page.evaluate(()=>window.__apex.state())).pos[2]).toBeGreaterThan(5);
  await page.evaluate(()=>window.__apex.setInputOverride(null));
  await page.evaluate(async()=>{await window.__apex.startRace('endless','hatch');window.__apex.skipCountdown();});
  await page.waitForFunction(()=>window.__apex.state().screen==='racing');
  await expect(page.locator('.hud:not(.touch-hud-placeholder) .hud-lap')).toContainText('自由驾驶');
  await expect(page.locator('.hud:not(.touch-hud-placeholder) .hud-map')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('slider',{name:'地图时间'})).toBeVisible();
  await page.getByRole('slider',{name:'地图时间'}).fill('0');
  await expect(page.locator('.endless-time')).toContainText('00:00');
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
  await page.screenshot({path:testInfo.outputPath('endless-accretion.png')});
  // Compact diagnostic preview is printed only in CI so the rendered pixels can be reviewed without a running game host.
  if(process.env.CI){
    const preview=await page.screenshot({type:'jpeg',quality:30,scale:'css'});
    console.log('ACCRETION_PREVIEW_JPEG:'+preview.toString('base64'));
  }
  await page.evaluate(()=>window.__apex.setInputOverride(null));
  await page.keyboard.press('Escape');
  const returnButton=page.getByRole('button',{name:'返回公路'});
  await expect(returnButton).toBeVisible();
  await page.emulateMedia({reducedMotion:'reduce'});
  await returnButton.click();
  await page.waitForFunction(()=>window.__apex.state().screen==='racing'&&window.__apex.state().endlessWorld==='road');
  await expect(page.locator('.accretion-transition')).toHaveCount(0);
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
