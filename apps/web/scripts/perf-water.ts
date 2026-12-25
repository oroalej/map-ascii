/**
 * Hardware water on/off and control campaign (select and glyph passes timed together: water depth
 * and the sun's glitter at its peak, against the water detail off), over a river given by
 * --lat and --lng; run under heavy.ts --exclusive. Life is off, so this times wake cells' branch
 * but no wakes: perf-life.ts `water/boats` times those. Adapted from perf-mist.ts.
 */
/* eslint-disable @typescript-eslint/unbound-method -- Native GL methods retain their receiver. */
import { chromium } from '@playwright/test';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cities } from '../e2e/helpers';
import { currentSourceHash } from '../../../packages/renderer/scripts/snapshot';
import { e2ePort } from './e2e-port';
import { prepareExport } from './static-export';
import { detailReady } from './detail-ready';
import { serveExport } from './serve-export';

type Sample = { block: number; ms: number };
type Capture = {
  on: boolean;
  block: number;
  samples: Sample[];
  issued: Record<number, number>;
  supported: boolean;
  renderer: string | null;
  errors: string[];
  disjoint: number;
  probe: boolean;
  probes: { on: boolean; hash: number; mean: number }[];
  /** Hold the fixture texture as drawn: a flag waves on the CPU even in calm wind. */
  freeze: boolean;
  frozenUploads: number;
};
type CaptureWindow = Window & { waterCapture: Capture };

function installCapture() {
  // Pin only Date. Leave native performance, RAF and timers available for GPU sampling.
  const NativeDate = Date,
    // Noon in the city: no mist, so its shader stays out of the comparison.
    fixed = NativeDate.parse('2026-07-10T04:00:00Z');
  globalThis.Date = new Proxy(NativeDate, {
    construct: (target, args) => Reflect.construct(target, args.length ? args : [fixed]) as Date,
    apply: () => new NativeDate(fixed).toString(),
    get: (target, key) => (key === 'now' ? () => fixed : (Reflect.get(target, key) as unknown)),
  });
  localStorage.setItem('atlas.quality', JSON.stringify('high'));
  localStorage.setItem(
    'atlas.life',
    JSON.stringify({ enabled: false, time: 'noon', wind: 'calm' }),
  );
  const c: Capture = {
    on: false,
    block: -1,
    samples: [],
    issued: {},
    supported: false,
    renderer: null,
    errors: [],
    disjoint: 0,
    probe: false,
    probes: [],
    freeze: false,
    frozenUploads: 0,
  };
  (window as unknown as CaptureWindow).waterCapture = c;
  const proto = WebGL2RenderingContext.prototype;
  const location = proto.getUniformLocation,
    scalar = proto.uniform1f,
    integer = proto.uniform1i,
    unsigned = proto.uniform1ui,
    vector = proto.uniform2fv,
    upload = proto.texSubImage2D,
    draw = proto.drawArrays;
  // The glyph pass's fixture texture: flag cloth is re-packed from renderer time each frame
  // (life/fixtures.ts updateFixtureFlags), which no uniform override can hold still. Textures are
  // recorded only before the freeze, which follows the tile-quiet settle: a fixture texture made
  // after it (say, a late tile adding fixtures) would upload freely and show up as unstable.
  const fixtureTextures = new WeakSet<WebGLTexture>();
  proto.texSubImage2D = function (this: WebGL2RenderingContext, ...args: unknown[]) {
    const bound = this.getParameter(this.TEXTURE_BINDING_2D) as WebGLTexture | null;
    if (c.freeze && bound && fixtureTextures.has(bound)) {
      c.frozenUploads++;
      return;
    }
    return (upload as (...a: unknown[]) => void).apply(this, args);
  };
  const names = new WeakMap<WebGLUniformLocation, string>();
  // 1: the select pass (it has the sun's steps), 2: the glyph pass (it draws labels), 0: other.
  const roles = new WeakMap<WebGLProgram, number>();
  type Extension = { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number };
  const contexts = new Map<
    WebGL2RenderingContext,
    {
      ext: Extension | null;
      pending: { query: WebGLQuery; block: number }[];
      open: { query: WebGLQuery; block: number } | null;
    }
  >();
  proto.getUniformLocation = function (program, name) {
    const at = location.call(this, program, name);
    if (at) names.set(at, name);
    return at;
  };
  proto.uniform1f = function (at, value) {
    const name = at && names.get(at);
    scalar.call(
      this,
      at,
      name === 'u_sunGlint'
        ? c.on
          ? 1
          : 0
        : name === 'u_cloudCover' || name === 'u_mist'
          ? 0
          : name === 'u_daylight' || name === 'u_lampDay'
            ? 1
            : name === 'u_wind'
              ? 0
              : name === 'u_time' ||
                  name === 'u_lifeTime' ||
                  name === 'u_moon' ||
                  name === 'u_rain' ||
                  name === 'u_buntingWind'
                ? 0
                : value,
    );
  };
  proto.uniform1i = function (at, value) {
    const name = at && names.get(at);
    integer.call(
      this,
      at,
      name === 'u_cloudDetail'
        ? 1
        : name === 'u_waterDepth'
          ? c.on
            ? 1
            : 0
          : name === 'u_shimmer'
            ? 0
            : name === 'u_pulse'
              ? -1
              : value,
    );
  };
  proto.uniform1ui = function (at, value) {
    const name = at && names.get(at);
    // The window is shown on a shared desktop: a real pointer resting on the map would hover a
    // feature (select pass u_hover) and brighten its cells between probes.
    unsigned.call(this, at, name === 'u_cloudSeed' ? 1234567 : name === 'u_hover' ? 0 : value);
  };
  proto.uniform2fv = function (at, value, offset, length) {
    const name = at && names.get(at);
    if (name === 'u_cloudOffset') vector.call(this, at, [0, 0]);
    else if (name === 'u_windDir' || name === 'u_buntingWindDir') vector.call(this, at, [1, 0]);
    else vector.call(this, at, value, offset, length);
  };
  proto.drawArrays = function (mode, first, count) {
    const program = this.getParameter(this.CURRENT_PROGRAM) as WebGLProgram | null;
    if (!program) return draw.call(this, mode, first, count);
    let role = roles.get(program);
    if (role === undefined) {
      role =
        location.call(this, program, 'u_sunStep') !== null
          ? 1
          : location.call(this, program, 'u_cellBits') !== null
            ? 2
            : 0;
      roles.set(program, role);
    }
    if (!role) return draw.call(this, mode, first, count);
    let ctx = contexts.get(this);
    if (!ctx) {
      ctx = {
        ext: this.getExtension('EXT_disjoint_timer_query_webgl2') as Extension | null,
        pending: [],
        open: null,
      };
      contexts.set(this, ctx);
      c.supported = !!ctx.ext;
      const info = this.getExtension('WEBGL_debug_renderer_info');
      if (info) c.renderer = this.getParameter(info.UNMASKED_RENDERER_WEBGL) as string;
    }
    const { ext, pending } = ctx;
    if (role === 1) {
      // A select pass starts a frame's span; one left open (no glyph pass followed) is dropped.
      if (ctx.open && ext) {
        this.endQuery(ext.TIME_ELAPSED_EXT);
        this.deleteQuery(ctx.open.query);
        ctx.open = null;
      }
      const disjoint = !!ext && !!this.getParameter(ext.GPU_DISJOINT_EXT);
      if (disjoint) {
        c.disjoint++;
        for (const p of pending) this.deleteQuery(p.query);
        pending.length = 0;
      }
      for (let i = pending.length - 1; i >= 0; i--) {
        const p = pending[i]!;
        if (!this.getQueryParameter(p.query, this.QUERY_RESULT_AVAILABLE)) continue;
        const ms = Number(this.getQueryParameter(p.query, this.QUERY_RESULT)) / 1e6;
        if (Number.isFinite(ms) && ms > 0) c.samples.push({ block: p.block, ms });
        this.deleteQuery(p.query);
        pending.splice(i, 1);
      }
      if (ext && this.getQuery(ext.TIME_ELAPSED_EXT, this.CURRENT_QUERY))
        c.errors.push('Unexpected nested elapsed query');
      const query =
        ext &&
        !disjoint &&
        c.block >= 0 &&
        (c.issued[c.block] ?? 0) < 30 &&
        pending.length < 8 &&
        !this.getQuery(ext.TIME_ELAPSED_EXT, this.CURRENT_QUERY)
          ? this.createQuery()
          : null;
      if (query && ext) {
        this.beginQuery(ext.TIME_ELAPSED_EXT, query);
        ctx.open = { query, block: c.block };
      }
      draw.call(this, mode, first, count);
    } else {
      draw.call(this, mode, first, count);
      if (!c.freeze) {
        const at = location.call(this, program, 'u_fixtures');
        if (at) {
          const unit = this.getUniform(program, at) as number;
          const active = this.getParameter(this.ACTIVE_TEXTURE) as number;
          this.activeTexture(this.TEXTURE0 + unit);
          const texture = this.getParameter(this.TEXTURE_BINDING_2D) as WebGLTexture | null;
          if (texture) fixtureTextures.add(texture);
          this.activeTexture(active);
        }
      }
      if (ctx.open && ext) {
        this.endQuery(ext.TIME_ELAPSED_EXT);
        pending.push(ctx.open);
        c.issued[ctx.open.block] = (c.issued[ctx.open.block] ?? 0) + 1;
        ctx.open = null;
      }
      if (c.probe) {
        c.probe = false;
        const viewport = this.getParameter(this.VIEWPORT) as Int32Array;
        const pixels = new Uint8Array(viewport[2]! * viewport[3]! * 4);
        this.readPixels(0, 0, viewport[2]!, viewport[3]!, this.RGBA, this.UNSIGNED_BYTE, pixels);
        let hash = 2166136261,
          sum = 0;
        for (let i = 0; i < pixels.length; i++) {
          hash = Math.imul(hash ^ pixels[i]!, 16777619);
          if (i % 4 !== 3) sum += pixels[i]!;
        }
        c.probes.push({ on: c.on, hash: hash >>> 0, mean: sum / ((pixels.length / 4) * 3) });
      }
    }
    const error = this.getError();
    if (error !== this.NO_ERROR) c.errors.push(`WebGL error ${error}`);
  };
}

const quantile = (values: number[], q: number) => {
  const sorted = [...values].sort((a, b) => a - b);
  const index = (sorted.length - 1) * q,
    lo = Math.floor(index),
    f = index - lo;
  return sorted[lo]! * (1 - f) + sorted[Math.ceil(index)]! * f;
};
const median = (values: number[]) => quantile(values, 0.5);
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const outputArg = process.argv.find((v) => v.startsWith('--output='));
if (!process.argv.includes('--interleaved') || !outputArg)
  throw new Error('Use --interleaved --output=<task scratch>/gpu.json under heavy.ts --exclusive');
const output = resolve(outputArg.slice('--output='.length));
const coordinate = (name: string) => {
  const value = Number(
    process.argv.find((v) => v.startsWith(`--${name}=`))?.slice(name.length + 3),
  );
  if (!Number.isFinite(value)) throw new Error(`Use --${name}=<a point on a river>`);
  return value;
};
const river = { lat: coordinate('lat'), lng: coordinate('lng') };
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
let server: Awaited<ReturnType<typeof serveExport>> | undefined;
const scenes: Record<string, unknown>[] = [];
let exitCode = 2;
try {
  for (let attempt = 0; await prepareExport({ root }); attempt++) {
    if (attempt >= 2) throw new Error('Export inputs remain unstable');
  }
  const city = cities.find(
    (c) => c.hasMeta && (!process.env.PERF_CITY || c.slug === process.env.PERF_CITY),
  );
  if (!city) throw new Error('No generated city archive');
  const sourceHash = await currentSourceHash(root);
  const archive = resolve(root, `apps/web/out/tiles/${city.slug}.pmtiles`);
  const archiveHash = async () =>
    createHash('sha256')
      .update(await readFile(archive))
      .digest('hex');
  const tileHash = await archiveHash();
  server = await serveExport(root, e2ePort(process.env, root), city.slug);
  browser = await chromium.launch({
    headless: process.env.PERF_HEADLESS === 'true',
    channel: process.env.PERF_BROWSER_CHANNEL ?? 'chromium',
    args: [
      '--disable-features=CalculateNativeWinOcclusion',
      '--disable-backgrounding-occluded-windows',
    ],
  });
  for (const zoom of [16, 18]) {
    const page = await browser.newPage({
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 1,
      reducedMotion: 'no-preference',
    });
    const errors: string[] = [];
    const failedRequests: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('requestfailed', (request) =>
      failedRequests.push(`${request.url()}: ${request.failure()?.errorText}`),
    );
    // Tile reads (range requests into the archive) still in flight, and when the last one ended.
    const tiles = { inFlight: 0, lastAt: performance.now() };
    const tileRequest = (url: string) => url.includes('.pmtiles');
    page.on('request', (request) => {
      if (!tileRequest(request.url())) return;
      tiles.inFlight++;
      tiles.lastAt = performance.now();
    });
    const tileDone = (url: string) => {
      if (!tileRequest(url)) return;
      tiles.inFlight = Math.max(0, tiles.inFlight - 1);
      tiles.lastAt = performance.now();
    };
    page.on('requestfinished', (request) => tileDone(request.url()));
    page.on('requestfailed', (request) => tileDone(request.url()));
    await page.addInitScript({
      content: `globalThis.__name = (value) => value; (${installCapture.toString()})();`,
    });
    await page.goto(
      `${server.origin}/${city.slug}?lat=${river.lat}&lng=${river.lng}&z=${zoom}&fullUniforms=1`,
    );
    await page.bringToFront();
    // Read actual GL readiness rather than waiting for unrelated network requests.
    const waitCapture = async (ready: (capture: Capture) => boolean) => {
      const deadline = performance.now() + 30_000;
      while (performance.now() < deadline) {
        const capture = await page.evaluate(
          () => (window as unknown as CaptureWindow).waterCapture,
        );
        if (capture && ready(capture)) return;
        await page.waitForTimeout(50);
      }
      throw new Error('Water capture did not become ready within 30 seconds');
    };
    try {
      await waitCapture((c) => c.renderer !== null);
    } catch (error) {
      throw new Error(
        JSON.stringify({
          reason: String(error),
          url: page.url(),
          title: await page.title(),
          body: (await page.locator('body').innerText()).slice(0, 2000),
          errors,
          failedRequests,
          viewport: await page.evaluate(() => {
            const rect = document.querySelector('canvas')?.getBoundingClientRect();
            return {
              width: innerWidth,
              height: innerHeight,
              canvas: rect && { width: rect.width, height: rect.height },
              visibility: document.visibilityState,
              capture: (window as unknown as CaptureWindow).waterCapture,
            };
          }),
        }),
      );
    }
    await detailReady(page);
    await page.waitForTimeout(3000);
    await page.evaluate(() => {
      (window as unknown as CaptureWindow).waterCapture.freeze = true;
    });
    const capture = () => page.evaluate(() => (window as unknown as CaptureWindow).waterCapture);
    const probe = async (on: boolean) => {
      const before = (await capture()).probes.length;
      await page.evaluate((on) => {
        const c = (window as unknown as CaptureWindow).waterCapture;
        c.on = on;
        c.block = -1;
        c.probe = true;
        window.dispatchEvent(new Event('resize'));
      }, on);
      await waitCapture((c) => c.probes.length > before);
    };
    // Settle: tiles keep arriving in bursts after the map is ready. Wait until no tile read has
    // been in flight for 3 s (at most 60 s), then until two consecutive off frames match (at most
    // 20 tries); stability counts from there.
    const quietBy = performance.now() + 60_000;
    while (
      (tiles.inFlight > 0 || performance.now() - tiles.lastAt < 3000) &&
      performance.now() < quietBy
    )
      await page.waitForTimeout(250);
    await probe(false);
    for (let i = 0; i < 20; i++) {
      await probe(false);
      const p = (await capture()).probes;
      if (p.at(-1)!.hash === p.at(-2)!.hash) break;
    }
    const settled = (await capture()).probes.length - 1;
    await probe(true);
    await probe(false);
    const initial = await capture();
    const hardware =
      !!initial.renderer &&
      !/swiftshader|llvmpipe|software|basic render|lavapipe/i.test(initial.renderer);
    const blocks: {
      id: number;
      label: string;
      on: boolean;
      pair: number;
      control: boolean;
      warmup: boolean;
    }[] = [];
    let id = 0;
    const block = async (
      label: string,
      on: boolean,
      pair: number,
      control: boolean,
      warmup = false,
    ) => {
      const current = id++;
      blocks.push({ id: current, label, on, pair, control, warmup });
      await page.evaluate(
        ({ id, on }) => {
          const c = (window as unknown as CaptureWindow).waterCapture;
          c.on = on;
          c.block = id;
          window.dispatchEvent(new Event('resize'));
        },
        { id: current, on },
      );
      try {
        await waitCapture((c) => c.samples.filter((s) => s.block === current).length === 30);
      } catch {
        return false;
      }
      console.log(`z${zoom} ${label}: 30 valid select+glyph timings`);
      return true;
    };
    let complete = hardware && initial.supported;
    if (complete) {
      for (let i = 0; i < 2; i++)
        for (const on of [false, true])
          complete = (await block(`warmup-${i}-${on}`, on, i, false, true)) && complete;
      for (let pair = 0; pair < 6 && complete; pair++) {
        for (const on of pair % 2 ? [true, false] : [false, true]) {
          complete = (await block(on ? 'on' : 'off', on, pair, false)) && complete;
        }
        for (const label of pair % 2 ? ['off-B', 'off-A'] : ['off-A', 'off-B'])
          complete = (await block(label, false, pair, true)) && complete;
        await probe(false);
      }
    }
    await probe(false);
    const evidence = await capture();
    const offProbes = evidence.probes.slice(settled).filter((p) => !p.on),
      onProbe = evidence.probes.find((p) => p.on);
    const stable =
      sourceHash === (await currentSourceHash(root)) &&
      tileHash === (await archiveHash()) &&
      offProbes.every((p) => p.hash === offProbes[0]!.hash);
    const exercised = !!onProbe && onProbe.hash !== offProbes[0]!.hash;
    const blockMedian = (label: string, pair: number) => {
      const b = blocks.find((b) => b.label === label && b.pair === pair)!;
      return median(evidence.samples.filter((s) => s.block === b.id).map((s) => s.ms));
    };
    const changes = complete
      ? Array.from({ length: 6 }, (_, p) => blockMedian('on', p) - blockMedian('off', p))
      : [];
    const control = complete
      ? Array.from({ length: 6 }, (_, p) => blockMedian('off-B', p) - blockMedian('off-A', p))
      : [];
    const deltaMs = complete ? median(changes) : null;
    const controlSpreadMs = complete ? quantile(control, 0.95) - quantile(control, 0.05) : null;
    const limitMs = controlSpreadMs === null ? null : Math.max(0.5, 2 * controlSpreadMs);
    const allErrors = [...errors, ...evidence.errors];
    const status = allErrors.length
      ? 'fail'
      : !hardware || !initial.supported || !complete || !stable || !exercised || evidence.disjoint
        ? 'pending'
        : deltaMs! <= limitMs!
          ? 'pass'
          : 'fail';
    scenes.push({
      zoom,
      camera: river,
      status,
      hardware,
      stable,
      settledProbe: settled,
      exercised,
      deltaMs,
      controlSpreadMs,
      limitMs,
      changes,
      control,
      blocks,
      evidence: { ...evidence, errors: allErrors },
    });
    console.log(
      JSON.stringify({
        zoom,
        status,
        renderer: evidence.renderer,
        deltaMs,
        controlSpreadMs,
        limitMs,
        complete,
        stable,
        exercised,
      }),
    );
    await page.close();
  }
  exitCode = scenes.some((s) => s.status === 'fail')
    ? 1
    : scenes.every((s) => s.status === 'pass')
      ? 0
      : 2;
  await mkdir(dirname(output), { recursive: true });
  await writeFile(
    output,
    JSON.stringify(
      {
        status: exitCode === 0 ? 'pass' : exitCode === 1 ? 'fail' : 'pending',
        sourceHash,
        tileHash,
        commit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
        city: city.slug,
        viewport: [1920, 1080],
        dpr: 1,
        quality: 'high',
        life: false,
        date: '2026-07-10T04:00:00Z',
        scenes,
      },
      null,
      2,
    ),
  );
} catch (error) {
  await mkdir(dirname(output), { recursive: true });
  await writeFile(
    output,
    JSON.stringify({ status: 'pending', reason: String(error), scenes }, null, 2),
  );
  console.error(error);
} finally {
  await browser?.close();
  server?.close();
  process.exitCode = exitCode;
}
