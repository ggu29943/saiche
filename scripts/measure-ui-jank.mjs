import { chromium } from '@playwright/test';

// Run against a production build served by npm run preview.
// The sixth field names a menu backdrop that must be drawing before the next action. The time spent
// waiting for it lies outside every measured window: a player who stays on the main menu sees it ready.
const actions = [
  ['title → mainMenu', 'Enter', 2500, 'mainMenu', undefined, 'valley'],
  ['mainMenu → carSelect', 'Enter', 4000, 'carSelect', 'hatch'],
  ['hatch → coupe', 'ArrowRight', 2500, 'carSelect', 'coupe'],
  ['coupe → rally', 'ArrowRight', 2500, 'carSelect', 'rally'],
  ['carSelect → mainMenu', 'Escape', 4000, 'mainMenu', undefined, 'valley'],
  ['mainMenu → carSelect again', 'Enter', 4000, 'carSelect', 'rally'],
  ['carSelect → trackSelect', 'Enter', 2500, 'trackSelect', 'rally'],
];

async function measure() {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.addInitScript(() => {
      const tasks = [], gaps = [], marks = [];
      const record = entries => {
        for (const { startTime, duration } of entries) tasks.push({ start: startTime, end: startTime + duration });
      };
      const observer = new PerformanceObserver(list => record(list.getEntries()));
      observer.observe({ type: 'longtask', buffered: true });
      let previous;
      function frame(time) {
        if (time - previous > 50) gaps.push({ start: previous, end: time });
        previous = time;
        requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
      window.uiJank = {
        mark: () => {
          const now = performance.now();
          marks.push(now);
          return now;
        },
        read: () => {
          record(observer.takeRecords());
          return { tasks, gaps, marks };
        },
      };
    });
    await page.goto('http://localhost:4173/?q=medium');
    await page.waitForFunction(() => window.__apex?.state().screen === 'title');
    // 先过启动开场：等提示出现后按键，黑底扩开结束后再开始测
    await page.waitForSelector('.boot-intro[data-state="ready"]', { timeout: 60000 });
    await page.waitForTimeout(1100);
    await page.keyboard.press('Enter');
    await page.waitForSelector('.boot-intro', { state: 'detached' });
    await page.waitForTimeout(1000);
    const outcomes = [], windows = [];
    for (const [, key, wait, screen, car, backdrop] of actions) {
      const start = await page.evaluate(() => window.uiJank.mark());
      await page.keyboard.press(key);
      await page.waitForTimeout(wait);
      const state = await page.evaluate(() => window.__apex.state());
      outcomes.push({ reached: state.screen === screen && (!car || state.carId === car),
        observed: [state.screen, state.carId].join('/') });
      windows.push([start, await page.evaluate(() => window.uiJank.mark())]);
      if (backdrop) {
        await page.waitForFunction(id => window.__apex.state().trackId === id, backdrop, { timeout: 60000 });
        await page.waitForTimeout(1000);
      }
    }
    const { tasks, gaps } = await page.evaluate(async () => {
      const end = window.uiJank.mark();
      await new Promise(resolve => {
        const finish = time => time >= end ? resolve() : requestAnimationFrame(finish);
        requestAnimationFrame(finish);
      });
      return window.uiJank.read();
    });
    return actions.map(([name], i) => {
      const [start, end] = windows[i];
      const lengths = tasks.filter(t => start <= t.start && t.start < end).map(t => t.end - t.start);
      // An input can fall inside an unfinished frame. Report the full gap in each affected window.
      const pauses = gaps.filter(g => g.end > start && g.start < end).map(g => g.end - g.start);
      return { name, count: lengths.length, totalMs: lengths.reduce((a, b) => a + b, 0),
        maxTaskMs: Math.max(0, ...lengths), maxFrameMs: Math.max(0, ...pauses),
        valid: outcomes[i].reached && (i === 0 || outcomes[i - 1].reached), observed: outcomes[i].observed };
    });
  } finally {
    await browser.close();
  }
}

const runs = [];
for (let i = 0; i < 3; i++) {
  runs.push(await measure());
  console.log('Run', i + 1, JSON.stringify(runs[i]));
}
const medians = actions.map(([name], i) => {
  const validRuns = runs.filter(run => run[i].valid).length;
  if (validRuns !== 3) {
    process.exitCode = 1;
    return { name, validRuns, observed: runs.map(run => run[i].observed).join(', ') };
  }
  const median = key => runs.map(run => run[i][key]).sort((a, b) => a - b)[1];
  if (median('maxFrameMs') > (i === 1 ? 500 : 150)) process.exitCode = 1;
  return { name, count: median('count'), totalMs: median('totalMs'), maxTaskMs: median('maxTaskMs'),
    maxFrameMs: Number(median('maxFrameMs').toFixed(1)) };
});
console.table(medians);
