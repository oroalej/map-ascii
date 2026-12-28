// Real speed on a real graphics card, in a Chrome without any window: nothing can take the focus. One capture at a time.
// Made from pc-speed-20261227T071007-288a.cjs. ORIGIN=http://localhost:<port> BUILD=<name> node pc-night.cjs <1080|window> [scene,scene] [label]
// Stop at once if a line says "gpu" is SwiftShader or Basic Render: then the card isn't used and the numbers mean nothing.
const { chromium } = require('D:/Projects/naga-ascii/apps/web/node_modules/@playwright/test');
const fs = require('fs'), path = require('path');
const { execFileSync } = require('child_process');
const [, , a1, a2, a3] = process.argv;
const ORIGIN = process.env.ORIGIN || 'https://map-ascii.vercel.app';
const OUT = path.join(__dirname, 'raw');
fs.mkdirSync(OUT, { recursive: true });
const CAPTURE = 12000;
const NOON = '2027-02-09T04:00:00Z'; // an ordinary Tuesday in Naga
const RUSH = '2027-02-09T09:30:00Z'; // 5:30 PM in Naga
const SCENES = {
  'plaza-rush': { q: 'lat=13.6245&lng=123.1859&z=18', day: RUSH },
  'downtown-night': { q: 'lat=13.624012&lng=123.185139&z=17', day: NOON, time: 'night' },
  'plaza-night': { q: 'lat=13.6245&lng=123.1859&z=19', day: NOON, time: 'night' },
  'rotonda-night': { q: 'lat=13.62145&lng=123.20085&z=19.6', day: NOON, time: 'night' },
  'rotonda-night-drag': { q: 'lat=13.62145&lng=123.20085&z=19.6', day: NOON, time: 'night', input: 'drag' },
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const q = (v, p) => { const s = [...v].sort((x, y) => x - y); return s.length ? +s[Math.min(s.length - 1, Math.floor(s.length * p))].toFixed(1) : null; };
const gpu = () => { try { return execFileSync('nvidia-smi', ['--query-gpu=utilization.gpu,clocks.gr,power.draw', '--format=csv,noheader'], { windowsHide: true }).toString().trim(); } catch { return null; } };
const init = ({ day, time, wind, rain, quality }) => {
  if (quality) localStorage.setItem('atlas.quality', JSON.stringify(quality));
  localStorage.setItem('atlas.life', JSON.stringify({ enabled: true, time, wind, rain }));
  const Real = Date, ahead = Real.parse(day) - Real.now();
  window.Date = new Proxy(Real, {
    construct: (_, args) => (args.length ? Reflect.construct(Real, args) : new Real(Real.now() + ahead)),
    get: (_, k) => (k === 'now' ? () => Real.now() + ahead : Reflect.get(Real, k)),
  });
  window.__long = [];
  new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push([e.startTime, e.duration]); }).observe({ type: 'longtask', buffered: true });
};
// The size and the pixel ratio of the large window, or 1080p.
const launch = (size, dir) => chromium.launchPersistentContext(dir, {
  channel: 'chrome', headless: true, acceptDownloads: true, reducedMotion: 'no-preference',
  ...(size === '1080' ? { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 } : { viewport: { width: 2304, height: 1922 }, deviceScaleFactor: 1.25 }),
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'],
});
const newPage = (ctx) => ctx.newPage();
async function play(page, kind) {
  const { w, h } = await page.evaluate(() => ({ w: innerWidth, h: innerHeight }));
  const until = Date.now() + CAPTURE - 300;
  if (!kind) { await page.mouse.move(-10, -10); return; }
  if (kind === 'zoom') {
    await page.mouse.move(w / 2, h / 2);
    for (let i = 0; Date.now() < until; i++) { await page.mouse.wheel(0, i % 18 < 9 ? 100 : -100); await sleep(100); }
    return;
  }
  // Drags of 40% of the width at about 900 px a second, always onward, so new streets keep coming.
  while (Date.now() < until) {
    const y = h * 0.55, x0 = w * 0.75, len = w * 0.4, t0 = Date.now(), T = (len / 900) * 1000;
    await page.mouse.move(x0, y); await page.mouse.down();
    for (let t = 0; t < T && Date.now() < until; t = Date.now() - t0) { await page.mouse.move(x0 - (len * t) / T, y); await sleep(6); }
    await page.mouse.up(); await sleep(60);
  }
}
async function frames(size, names, label) {
  const ctx = await launch(size, path.join(__dirname, `profile-${size}${process.env.BUILD ? "-" + process.env.BUILD : ""}`));
  const results = [];
  // The driver compiles the largest programs for over 20 s the first time: not while anything is measured.
  if (process.env.WARM) {
    for (const name of ['plaza-rush', 'rotonda-night']) {
      const s = SCENES[name], page = await newPage(ctx);
      await page.addInitScript(init, { day: s.day, time: s.time || 'live', wind: 'breeze', rain: 'none', quality: 'high' });
      await page.goto(`${ORIGIN}/naga?${s.q}`);
      const card = await page.evaluate(() => { const g = document.createElement('canvas').getContext('webgl2'), e = g && g.getExtension('WEBGL_debug_renderer_info'); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'none'; });
      console.log('gpu', card);
      if (/swift|basic render|none/i.test(card)) { await ctx.close(); throw new Error('The graphics card is not used: ' + card); }
      await sleep(40000); await page.close();
    }
    return ctx.close();
  }
  for (const name of names) {
    if (fs.existsSync(path.join(__dirname, 'STOP'))) { console.log('stopped'); break; }
    const s = SCENES[name], page = await newPage(ctx, size), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const before = gpu();
    await page.addInitScript(init, { day: s.day, time: s.time || 'live', wind: 'breeze', rain: s.rain || 'none', quality: s.quality || 'high' });
    await page.goto(`${ORIGIN}/naga?debug=1&captureMs=${CAPTURE}&${s.q}`);
    await page.waitForFunction(() => performance.getEntriesByName('atlas:detail').length > 0, undefined, { timeout: 240000 });
    await page.waitForFunction(() => /tiles\s+\d+ \(\+0\)/.test(document.querySelector('[class*="stats"]')?.textContent ?? ''), undefined, { timeout: 60000 });
    // As long from the start in every run, so that as many are out.
    const now = await page.evaluate(() => performance.now()); await sleep(Math.max(0, 14500 - now));
    const t0 = await page.evaluate(() => performance.now());
    await page.getByRole('button', { name: `Capture ${CAPTURE / 1000} seconds`, exact: true }).press('Enter');
    await play(page, s.input);
    const dl = page.getByRole('button', { name: 'Download profile', exact: true });
    await page.waitForFunction(() => !([...document.querySelectorAll('button')].find((b) => b.textContent === 'Download profile')?.disabled ?? true), undefined, { timeout: 60000 });
    const [d] = await Promise.all([page.waitForEvent('download'), dl.press('Enter')]);
    const file = path.join(OUT, `${label}-${size}-${name}.json`);
    await d.saveAs(file);
    const r = JSON.parse(fs.readFileSync(file, 'utf8'));
    const long = await page.evaluate((t) => window.__long.filter((x) => x[0] >= t), t0);
    const canvas = await page.evaluate(() => { const c = document.querySelector('canvas'); return `${c.width}x${c.height}`; });
    const smp = r.profile.samples, drawn = smp.filter((x) => x.drawn);
    const gaps = drawn.slice(1).map((x, i) => x.at - drawn[i].at), of = (k, l = smp) => l.flatMap((x) => (x.ms[k] === undefined ? [] : [x.ms[k]]));
    const out = {
      scene: name, size, canvas, dpr: r.start.viewport.dpr, quality: `${r.start.quality.name}->${r.end.quality.name}`,
      drawnFps: +(((drawn.length - 1) * 1000) / (drawn.at(-1).at - drawn[0].at)).toFixed(1),
      gapP50: q(gaps, 0.5), gapP95: q(gaps, 0.95), gapMax: q(gaps, 1), over50ms: gaps.filter((g) => g > 50).length,
      gpuP50: q(of('gpu'), 0.5), gpuP95: q(of('gpu'), 0.95), gpuN: of('gpu').length,
      cpuP50: q(of('callback', drawn), 0.5), cpuP95: q(of('callback', drawn), 0.95), lifeStepP50: q(of('step'), 0.5), lifeStepP95: q(of('step'), 0.95),
      agents: q(drawn.map((x) => x.agents), 0.5), longTasks: long.length, longMax: Math.round(Math.max(0, ...long.map((x) => x[1]))),
      focused: r.start.focused && r.end.focused, visible: r.start.visibility + '/' + r.end.visibility, backend: r.profile.gpuRenderer, gpuBefore: before, errors,
      ok: (size === '1080' ? canvas === '1920x1080' : canvas.startsWith('2880x')) && !/swift|basic render/i.test(r.profile.gpuRenderer ?? 'swift'),
    };
    results.push(out); console.log(JSON.stringify(out));
    await page.close();
  }
  fs.writeFileSync(path.join(OUT, `${label}-${size}-summary-${Date.now()}.json`), JSON.stringify({ browser: ctx.browser()?.version(), results }, null, 1));
  await ctx.close();
}
frames(a1 || 'window', a2 && a2 !== 'all' ? a2.split(',') : Object.keys(SCENES), a3 || 'run').then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
