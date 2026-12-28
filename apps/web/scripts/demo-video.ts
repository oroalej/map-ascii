/**
 * Render the README promo clip (`docs/media/demo.avif`) from the static export, frame by frame.
 *
 * Playwright's fake clock advances the app exactly one video frame between screenshots, so the
 * clip is smooth however slowly this machine renders. The app runs in a frame above a strip that
 * holds the caption, so no caption covers the map or its controls, and the pointer drawn over it
 * is where the real one is. Shots are derived from the city pack and its generated files, never
 * hardcoded. Needs ffmpeg (with libsvtav1) on PATH or in `FFMPEG`.
 *
 *   pnpm demo:video [-- --city <slug>] [--output <path.avif>] [--mp4 <path.mp4>] [--shots 2,5]
 *     [--frames <folder>]
 *
 * `--shots` films only those (numbered from 1), to work on them, into `--output`. `--frames` keeps
 * the frames, and films only what the folder lacks: delete a shot's folder in it to film it again,
 * also after the app changed.
 */
import { chromium, type Browser, type Frame, type Locator, type Page } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rename, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { atCityMinutes } from '../../../packages/renderer/src/life/clock';
import { cities, mapReady, openMenu } from '../e2e/helpers';
import { serveExport } from './serve-export';

const FPS = 30;
const FRAME_MS = 1000 / FPS;
// Characters keep their CSS size, so a smaller window shows fewer of them: legible when a README
// scales the clip down, and small enough to encode. The whole open menu still fits its height.
const VIEW = { width: 1120, height: 704 };
const STRIP = 48;
/** Video pixels per CSS pixel. */
const SCALE = 1.25;
/** Frames to fade a shot in or out. */
const FADE = 6;
/** How much of the left the open menu covers, in CSS px. */
const MENU = 396;
/** Between the zooms where the street names and the building names fade in. */
const WHOLE_NAMES = 17.5;
/** Seconds the city lives before a shot of it begins. */
const WARM_UP = 8;

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const port = Number(process.env.E2E_PORT ?? 3196);
const flag = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? undefined : process.argv[i + 1];
};
const city = cities.find((c) => c.slug === (flag('city') ?? c.slug) && c.hasMeta);
if (!city) throw new Error('Build or fetch the city tiles before rendering the demo');
/** pnpm runs this in the web app's folder, not where it was called. */
const fromCaller = (path: string) => resolve(process.env.INIT_CWD ?? '.', path);
const only = process.argv.includes('--shots')
  ? (flag('shots') ?? '').split(',').map(Number)
  : undefined;
if (only && !flag('output')) throw new Error('--shots renders a part of the clip: set --output');
const output = flag('output') ? fromCaller(flag('output')!) : resolve(root, 'docs/media/demo.avif');
const mp4 = flag('mp4');
const kept = flag('frames');
const ffmpeg = process.env.FFMPEG ?? 'ffmpeg';
if (spawnSync(ffmpeg, ['-hide_banner', '-version']).status !== 0)
  throw new Error('ffmpeg not found: install it (winget install Gyan.FFmpeg) or set FFMPEG');

type Place = { lat: number; lng: number };
type Camera = Place & { zoom: number };
const meta = JSON.parse(
  await readFile(resolve(root, `apps/web/public/tiles/${city.slug}.meta.json`), 'utf8'),
) as { defaultCamera: Camera };
const home = meta.defaultCamera;
const place = city.smokePlace!;
const square = city.demo?.place ?? home;
const season = city.seasons.find((s) => s.id === city.demo?.season);
const tour = city.demo?.tour;
if (city.demo && !(city.demo.place && season && tour))
  throw new Error(
    `${city.slug}: city.json "demo" names a landmark, season or tour it doesn't have`,
  );

// The seasonal event to replay: boats if there are any, else a street procession or a parade.
const seasonal = (kind: string) =>
  city.processions.find((p) => p.kind === kind && city.seasons.some((s) => s.id === p.season));
const event = seasonal('fluvial') ?? seasonal('procession') ?? seasonal('parade');
const eventSeason = city.seasons.find((s) => s.id === event?.season);

/** The instant it is `hour` o'clock in the city, on a day outside most cities' high seasons. */
function cityInstant(hour: number) {
  const day = new Date(Date.UTC(new Date().getFullYear(), 4, 20));
  return atCityMinutes(day, { lng: home.lng, timezone: city!.timezone }, hour * 60);
}

/** The camera that shows `at` this many CSS px right of and below the middle of the window. */
function framed(at: Place, zoom: number, right = 0, below = 0): Camera {
  const lngPerPx = 360 / (512 * 2 ** zoom);
  const latPerPx = lngPerPx * Math.cos((at.lat * Math.PI) / 180);
  return { lat: at.lat + below * latPerPx, lng: at.lng - right * lngPerPx, zoom };
}

type Shot = {
  caption: string;
  /** The hour in the city when it starts. */
  hour: number;
  start: Camera;
  /** The start year, with the timeline open. */
  year?: string;
  season?: string | undefined;
  /** Show the map alone, with its attribution. */
  bare?: boolean;
  /** Before the first frame: once the map is drawn, and once its streets are busy. */
  setUp?: (stage: Stage) => Promise<void>;
  prepare?: (stage: Stage) => Promise<void>;
  /** False: it didn't work out, so film it again. */
  play: (stage: Stage) => Promise<void | boolean>;
};

const TITLE = String.raw`
    ___     _____    ______     ____     ____        ___    ______   __      ___     _____
   /   |   / ___/   / ____/    /  _/    /  _/       /   |  /_  __/  / /     /   |   / ___/
  / /| |   \__ \   / /         / /      / /        / /| |   / /    / /     / /| |   \__ \
 / ___ |  ___/ /  / /___     _/ /     _/ /        / ___ |  / /    / /___  / ___ |  ___/ /
/_/  |_| /____/   \____/    /___/    /___/       /_/  |_| /_/    /_____/ /_/  |_| /____/`.slice(1);

const shots: Shot[] = [
  {
    caption: `${city.name}, drawn entirely in text`,
    hour: 12,
    start: framed(place, 15.2),
    bare: true,
    play: async (s) => {
      await s.hold(0.4);
      await s.zoomTo(19.2, 3.4);
      await s.hold(1.6);
    },
  },
  {
    caption: 'Every street is alive: follow anyone',
    hour: 8,
    start: framed(square, 19.7),
    prepare: (s) => s.pointAtSomeone(),
    play: async (s) => {
      await s.hold(0.7);
      if (!(await s.follow())) return false;
      await s.pointTo({ x: VIEW.width * 0.76, y: VIEW.height * 0.84 }, 0.5);
      await s.hold(0.7);
      const from = await s.center();
      await s.hold(2.5);
      // Whoever it was may have stood still, or hardly moved.
      const to = await s.center();
      return Math.hypot(to.lat - from.lat, to.lng - from.lng) * METERS_PER_DEGREE > 12;
    },
  },
  {
    caption: season ? 'Any hour, any season' : 'Any hour of the day',
    hour: 12,
    start: framed(square, 19.2, MENU / 2, 0),
    play: async (s) => {
      await s.click(s.app.getByRole('button', { name: 'Menu', exact: true }), 0.5);
      await s.hold(0.5);
      await s.click(s.choice('Time', '22:00'), 0.4);
      await s.hold(1.2);
      if (season) {
        await s.click(s.choice('Season', season.title.en), 0.3);
        await s.hold(2);
      }
    },
  },
  {
    caption: 'Tilt the buildings, make it rain',
    hour: 15,
    start: framed(square, 19.4, 0, 260),
    play: async (s) => {
      const menu = s.app.getByRole('button', { name: 'Menu', exact: true });
      await s.click(menu, 0.4);
      await s.click(s.app.getByRole('tab', { name: 'Map', exact: true }), 0.3);
      await s.click(s.choice('Tilt', 'On'), 0.3);
      await s.hold(0.5);
      await s.click(s.app.getByRole('tab', { name: 'Time & sky', exact: true }), 0.3);
      await s.click(s.choice('Rain', 'Downpour'), 0.3);
      await s.hold(0.3);
      await s.click(menu, 0.3);
      // They lean away from the middle of the window, so moving the map shows it best.
      await s.pointTo({ x: VIEW.width * 0.6, y: VIEW.height * 0.2 }, 0.4);
      await s.drag({ x: VIEW.width * 0.55, y: VIEW.height * 0.85 }, 2.6);
      await s.hold(0.8);
    },
  },
  ...(event
    ? [
        {
          caption: `${eventSeason?.title.en ?? event.title.en}, replayed`,
          hour: 12,
          season: event.season,
          start: { ...home, zoom: 17 },
          setUp: async (s: Stage) => {
            await openMenu(s.app);
            await s.app
              .getByRole('button', { name: `▶ ${event.label!.en}`, exact: true })
              .press('Enter');
            await s.app.getByRole('button', { name: 'Menu', exact: true }).click();
            // The flight to its start, then closer in.
            await s.page.waitForTimeout(4000);
            await s.wheel(1);
          },
          play: async (s: Stage) => {
            await s.hold(1);
            await s.zoomTo(19, 1.4);
            await s.hold(2);
          },
        },
      ]
    : []),
  {
    caption: 'Search places, read their stories',
    hour: 12,
    start: framed(square, WHOLE_NAMES),
    play: async (s) => {
      await s.click(s.app.getByRole('combobox', { name: 'Search places' }), 0.5);
      await s.type(place.name.split(' ').at(-1)!, 0.7);
      await s.hold(0.3);
      await s.click(s.app.getByRole('option', { name: place.name }).first(), 0.3);
      await s.pointTo({ x: VIEW.width * 0.7, y: VIEW.height * 0.8 }, 0.6);
      await s.hold(1.6);
      // Its facts cover it.
      await s.closeFacts();
      await s.zoomTo(18.9, 1.4);
      await s.hold(1.2);
    },
  },
  ...(tour
    ? [
        {
          caption: `${city.tours.length} guided tours`,
          hour: 16,
          start: { ...tour.steps[0]!.camera, zoom: WHOLE_NAMES },
          play: async (s: Stage) => {
            await s.click(s.app.getByRole('button', { name: 'Tours', exact: true }), 0.5);
            await s.hold(0.5);
            const listed = s.app.getByRole('button', { name: tour.title.en }).first();
            await s.scrollTo(listed, 0.8);
            await s.click(listed, 0.4);
            await s.hold(1.5);
            // The facts of the first stop cover the tour's own card in a window this small.
            await s.closeFacts();
            await s.hold(2.4);
          },
        },
      ]
    : []),
  ...(city.firstYear
    ? [
        {
          caption: `Watch the city grow, from ${city.firstYear} to today`,
          hour: 12,
          year: city.firstYear,
          start: framed(home, 15.4, 0, -85),
          play: (s: Stage) => s.throughTheYears(),
        },
      ]
    : []),
  {
    caption: 'An engine for explorable ASCII city maps',
    hour: 22,
    start: framed(square, 18.6),
    bare: true,
    play: async (s) => {
      await s.hold(0.4);
      await s.zoomTo(16, 2.4);
      await s.title(TITLE, 0.8);
      await s.hold(1.7);
    },
  },
];

const STAGE = `<!doctype html>
<style>
  * { box-sizing: border-box; margin: 0; }
  body { overflow: hidden; background: #04050a; }
  body, pre { font-family: ui-monospace, 'Cascadia Mono', 'SFMono-Regular', Menlo, Consolas, monospace; }
  iframe { display: block; width: ${VIEW.width}px; height: ${VIEW.height}px; border: 0; }
  #strip {
    display: flex; align-items: center; justify-content: space-between; height: ${STRIP}px;
    padding: 0 18px; border-top: 1px solid #2a2c36; font-size: 21px; color: #f2ecdc; white-space: pre;
  }
  #reel { font-size: 15px; color: #7a7a86; }
  #reel b { font-weight: 400; color: #ffd35c; }
  #cover { position: fixed; inset: 0 0 ${STRIP}px; background: #04050a; opacity: 0; pointer-events: none; }
  #title {
    position: fixed; inset: 0 0 ${STRIP}px; display: grid; place-content: center;
    background: rgb(4 5 10 / 72%); font-size: 18px; line-height: 1.15; font-weight: 700;
    color: #ffd35c; pointer-events: none;
  }
  #pointer { position: fixed; left: -2px; top: -2px; pointer-events: none; }
  #ring {
    position: fixed; left: -22px; top: -22px; width: 44px; height: 44px; border-radius: 50%;
    border: 2px solid #ffd35c; pointer-events: none;
  }
  [hidden] { display: none !important; }
</style>
<iframe></iframe>
<div id="cover"></div>
<div id="title" hidden><pre></pre></div>
<div id="ring" hidden></div>
<svg id="pointer" hidden width="26" height="30" viewBox="0 0 26 30">
  <path d="M2 2v21l5.5-5 3.6 8.4 4-1.7-3.6-8.2H19z" fill="#f2ecdc" stroke="#04050a" stroke-width="2" />
</svg>
<div id="strip"><span id="caption"></span><span id="reel"></span></div>`;

/** Hide the app's chrome; the map and its attribution stay. */
const BARE = `
  main > :not(canvas) { visibility: hidden !important; }
  footer, footer * { visibility: visible !important; }
`;

const METERS_PER_DEGREE = 111_320;
const ease = (t: number) => t * t * (3 - 2 * t);
type Point = { x: number; y: number };

/** One shot being filmed: what a visitor does, and a video frame for every step of it. */
class Stage {
  private at: Point = { x: -40, y: -40 };
  private shown = false;
  private filmed = 0;
  /** Frames since the last press of the pointer. */
  private pressed = Infinity;
  /** Frames until the shot is black, while it ends. */
  private ending = Infinity;
  private titleText = '';
  /** Frames since the title began. */
  private titled = 0;

  constructor(
    readonly page: Page,
    readonly app: Frame,
    private readonly shot: Shot,
    private readonly number: number,
    private readonly frames: string,
  ) {}

  /** Before the shot: stop the clock, and let traffic and pedestrians spread out unseen. */
  async fillStreets() {
    // Time flows until the pause arrives: seconds, where a slow machine draws a busy map.
    await this.page.clock.pauseAt((await this.page.evaluate(() => Date.now())) + 10_000);
    for (let f = 0; f < WARM_UP * FPS; f++) await this.tick();
  }

  /** One video frame's time, and a moment for the workers and the GPU to answer it. */
  private async tick() {
    await this.page.clock.runFor(FRAME_MS);
    await this.page.waitForTimeout(15);
  }

  /** Let one video frame's time pass and film it. */
  private async film() {
    // The clip's first frame is its picture wherever it doesn't play.
    const opens = this.number === 1;
    if (this.shown) await this.page.mouse.move(this.at.x, this.at.y);
    await this.page.clock.runFor(FRAME_MS);
    // The app's own transitions run on the compositor's clock, which nothing fakes.
    await this.app.evaluate((ms) => {
      for (const animation of document.getAnimations()) {
        const played = animation.playState === 'paused' ? Number(animation.currentTime) : 0;
        animation.pause();
        const end = Number(animation.effect?.getComputedTiming().endTime ?? 0);
        if (played + ms >= end) animation.finish();
        else animation.currentTime = played + ms;
      }
    }, FRAME_MS);
    await this.page.evaluate(
      ({ text, reel, opacity, at, ring, title, titleOpacity }) => {
        document.querySelector('#caption')!.textContent = text;
        document.querySelector('#reel')!.innerHTML = reel;
        document.querySelector<HTMLElement>('#cover')!.style.opacity = String(opacity);
        for (const el of document.querySelectorAll<SVGElement | HTMLElement>('#pointer, #ring')) {
          el.toggleAttribute('hidden', !at || (el.id === 'ring' && ring >= 1));
          el.style.transform = `translate(${at?.x ?? 0}px, ${at?.y ?? 0}px)`;
        }
        const pressed = document.querySelector<HTMLElement>('#ring')!;
        pressed.style.transform += ` scale(${0.3 + ring * 0.7})`;
        pressed.style.opacity = String(1 - ring);
        document.querySelector('#title')!.toggleAttribute('hidden', !title);
        document.querySelector<HTMLElement>('#title')!.style.opacity = String(titleOpacity);
        document.querySelector('#title pre')!.textContent = title;
      },
      {
        // The caption is typed as the shot fades in.
        text: `> ${this.shot.caption.slice(0, opens ? undefined : 1 + 2 * this.filmed)}${
          Math.floor(this.filmed / 15) % 2 ? ' ' : '_'
        }`,
        reel: `[<b>${'#'.repeat(this.number)}</b>${'.'.repeat(shots.length - this.number)}]`,
        opacity: Math.max(
          opens ? 0 : 1 - (this.filmed + 1) / FADE,
          1 - (this.ending - 1) / FADE,
          0,
        ),
        at: this.shown ? this.at : null,
        ring: Math.min(1, this.pressed / 10),
        title: this.titleText,
        titleOpacity: Math.min(1, this.titled / FADE),
      },
    );
    // Let the life and tile workers answer this frame's step before it is shot. A season that was
    // just chosen makes the life worker start again.
    await this.page.waitForTimeout(this.pressed < 4 ? 250 : 15);
    await this.page.screenshot({
      path: join(this.frames, `${String(this.filmed++).padStart(6, '0')}.jpg`),
      type: 'jpeg',
      quality: 95,
    });
    this.pressed++;
    this.ending--;
    if (this.titleText) this.titled++;
  }

  async hold(seconds: number) {
    for (let f = Math.round(seconds * FPS); f > 0; f--) await this.film();
  }

  async record() {
    for (let take = 0; take < 8; take++) {
      this.filmed = 0;
      this.pressed = Infinity;
      await rm(this.frames, { recursive: true, force: true });
      await mkdir(this.frames, { recursive: true });
      await this.shot.prepare?.(this);
      if ((await this.shot.play(this)) === false) continue;
      this.ending = FADE;
      await this.hold(FADE / FPS);
      return this.filmed;
    }
    throw new Error(`"${this.shot.caption}" kept failing`);
  }

  zoom() {
    return this.app.evaluate(() => Number(new URL(location.href).searchParams.get('z')));
  }

  center(): Promise<Place> {
    return this.app.evaluate(() => {
      const view = new URL(location.href).searchParams;
      return { lat: Number(view.get('lat')), lng: Number(view.get('lng')) };
    });
  }

  /** The atlas zooms 1/300 per wheel pixel, anchored where the event lands (the center here). */
  async wheel(by: number) {
    await this.app.evaluate(
      ({ deltaY, x, y }) =>
        document
          .querySelector('canvas')!
          .dispatchEvent(
            new WheelEvent('wheel', { deltaY, clientX: x, clientY: y, cancelable: true }),
          ),
      { deltaY: -by * 300, x: VIEW.width / 2, y: VIEW.height / 2 },
    );
  }

  async zoomTo(zoom: number, seconds: number) {
    const from = await this.zoom();
    const count = Math.round(seconds * FPS);
    let now = from;
    for (let f = 1; f <= count; f++) {
      const next = from + (zoom - from) * ease(f / count);
      await this.wheel(next - now);
      now = next;
      await this.film();
    }
  }

  async pointTo(target: Point | Locator, seconds: number) {
    let to: Point;
    if ('x' in target) to = target;
    else {
      const { x, y, width, height } = (await target.boundingBox())!;
      to = { x: x + width / 2, y: y + height / 2 };
    }
    if (!this.shown) {
      this.shown = true;
      this.at = { x: VIEW.width * 0.55, y: VIEW.height * 0.6 };
    }
    const from = this.at;
    const count = Math.round(seconds * FPS);
    for (let f = 1; f <= count; f++) {
      const t = ease(f / count);
      this.at = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
      await this.film();
    }
  }

  async press() {
    await this.page.mouse.down();
    await this.page.mouse.up();
    this.pressed = 0;
  }

  async click(target: Locator, seconds: number) {
    await this.pointTo(target, seconds);
    await this.press();
  }

  /** Take hold of the map where the pointer is, and move it. */
  async drag(to: Point, seconds: number) {
    await this.page.mouse.down();
    await this.pointTo(to, seconds);
    await this.page.mouse.up();
  }

  /** Close the card of a landmark's facts, if it is open. */
  async closeFacts() {
    const close = this.app.getByRole('dialog').getByRole('button', { name: 'Close', exact: true });
    if (await close.count()) await this.click(close.first(), 0.5);
  }

  /** One of the menu's options. */
  choice(label: string, option: string) {
    return this.app
      .getByRole('radiogroup', { name: label, exact: true })
      .getByRole('radio', { name: option, exact: true });
  }

  /** Scroll the list that `target` is in until it is in the middle, the pointer over the list. */
  async scrollTo(target: Locator, seconds: number) {
    const list = target.locator('xpath=ancestor::ul').first();
    await this.pointTo(list, seconds / 2);
    const [from, to] = await target.evaluate((el) => {
      const list = [...document.querySelectorAll('ul')].find(
        (ul) => ul.contains(el) && ul.scrollHeight > ul.clientHeight,
      );
      if (!list) return [0, 0];
      const from = list.scrollTop;
      el.scrollIntoView({ block: 'center' });
      const to = list.scrollTop;
      list.scrollTop = from;
      return [from, to];
    });
    const count = Math.round((seconds / 2) * FPS);
    for (let f = 1; f <= count && to !== from; f++) {
      await list.evaluate((el, top) => el.scrollTo(0, top), from + (to - from) * ease(f / count));
      await this.film();
    }
  }

  async type(text: string, seconds: number) {
    for (const key of text) {
      await this.page.keyboard.type(key);
      await this.hold(seconds / text.length);
    }
  }

  async title(text: string, seconds: number) {
    const lines = text.split('\n');
    const width = Math.max(...lines.map((line) => line.length));
    const count = Math.round(seconds * FPS);
    for (let f = 1; f <= count; f++) {
      const shown = Math.ceil((width * f) / count);
      this.titleText = lines.map((line) => line.slice(0, shown).padEnd(width)).join('\n');
      await this.film();
    }
  }

  /** How much each part of the map changed over a quarter of a second. */
  private async movement() {
    const pictures: string[] = [];
    for (let i = 0; i < 2; i++) {
      if (i) for (let f = 0; f < FPS / 4; f++) await this.tick();
      pictures.push((await this.page.locator('iframe').screenshot()).toString('base64'));
    }
    return this.page.evaluate(
      async ({ pictures, width, height, block }) => {
        const [before, after] = await Promise.all(
          pictures.map(async (data) => {
            const image = new Image();
            image.src = `data:image/png;base64,${data}`;
            await image.decode();
            const canvas = Object.assign(document.createElement('canvas'), { width, height });
            const context = canvas.getContext('2d')!;
            context.drawImage(image, 0, 0, width, height);
            return context.getImageData(0, 0, width, height).data;
          }),
        );
        const blocks: { x: number; y: number; change: number }[] = [];
        // Clear of the controls, and with room to ride.
        for (let top = 120; top < height - 110; top += block)
          for (let left = 150; left < width - 150; left += block) {
            let change = 0;
            for (let y = top; y < top + block; y++)
              for (let x = left; x < left + block; x++) {
                const i = (y * width + x) * 4;
                for (let c = i; c < i + 3; c++) change += Math.abs(before![c]! - after![c]!);
              }
            blocks.push({ x: left + block / 2, y: top + block / 2, change });
          }
        return blocks;
      },
      { pictures, ...VIEW, block: 24 },
    );
  }

  /** Before the shot: put the pointer on whoever can be followed, a vehicle if one is in view. */
  async pointAtSomeone() {
    // What a take that failed left open.
    await this.page.keyboard.press('Escape');
    const hint = this.app.getByRole('tooltip').filter({ hasText: 'click to follow' });
    // Trees and water always move. Someone passing by is a change where there was less just now.
    let before = await this.movement();
    for (let round = 1; round <= 16; round++) {
      const now = await this.movement();
      const passing = now
        .map(({ x, y, change }, i) => ({ x, y, change: change - before[i]!.change }))
        .sort((a, b) => b.change - a.change);
      before = now;
      for (const { x, y } of passing.slice(0, 8)) {
        await this.page.mouse.move(x, y);
        // Who is there is read back from the GPU over a few frames, and then waits for the pointer.
        for (let i = 0; i < 4; i++) await this.tick();
        const [label] = await hint.allInnerTexts();
        const still = /^(Parked|Person sitting|Street vendor)/;
        const slow = /^(Person|People|Dog|Cat)/;
        if (!label || still.test(label) || (slow.test(label) && round < 12)) continue;
        this.at = { x, y };
        this.shown = true;
        return;
      }
    }
    throw new Error('Nobody to follow in view');
  }

  /** Click whoever the pointer is on, and hold until the camera rides along. */
  async follow() {
    const chip = this.app.getByText(/^Following: /);
    await this.press();
    for (let f = 0; f < FPS; f++) {
      await this.film();
      if (await chip.count()) return true;
    }
    return false;
  }

  /** Drag the timeline from its first stop to its last, resting longer where more changes. */
  async throughTheYears() {
    const slider = this.app.getByRole('slider', { name: 'Year' });
    const box = (await slider.boundingBox())!;
    const last = Number(await slider.getAttribute('max'));
    const thumb = 12;
    const at = (stop: number): Point => ({
      x: box.x + thumb / 2 + ((box.width - thumb) * stop) / last,
      y: box.y + box.height / 2,
    });
    const inYearlyRun = await this.app
      .locator('[data-timeline-bar] [data-minor]')
      .evaluateAll((ticks) => ticks.map((tick) => tick.getAttribute('data-minor') === 'true'));
    this.shown = true;
    this.at = { x: at(0).x + 60, y: at(0).y - 90 };
    await this.hold(0.6);
    await this.pointTo(at(0), 0.3);
    await this.press();
    await this.page.mouse.down();
    await this.hold(0.3);
    for (let stop = 1; stop <= last; stop++) {
      const yearly = inYearlyRun[stop];
      await this.pointTo(at(stop), yearly ? 0.1 : 0.14);
      // The old streets and buildings are made in the tile worker, in real time.
      const ready = this.app.locator('[data-timeline-bar] [data-ready="true"]');
      for (let tries = 0; !(await ready.count()); tries++) {
        if (tries > 300) throw new Error(`The map of stop ${stop} never came`);
        await this.page.waitForTimeout(30);
        await this.page.clock.runFor(16);
      }
      await this.hold(yearly ? 0.04 : 0.36);
    }
    await this.page.mouse.up();
    await this.hold(1.4);
  }
}

/** The debug panel (`?debug=1`) knows what the page doesn't say. */
const statsShow = (app: Frame, pattern: RegExp) =>
  app.waitForFunction(
    (source) =>
      new RegExp(source).test(document.querySelector('[class*="stats"]')?.textContent ?? ''),
    pattern.source,
    { timeout: 60_000 },
  );
const tilesSettled = (app: Frame) => statsShow(app, /tiles\s+\d+ \(\+0\)/);

/** Film one shot into its own folder. */
async function renderShot(browser: Browser, shot: Shot, number: number, frames: string) {
  const page = await browser.newPage({
    viewport: { width: VIEW.width, height: VIEW.height + STRIP },
    deviceScaleFactor: SCALE,
    reducedMotion: 'no-preference',
  });
  try {
    await page.clock.install({ time: cityInstant(shot.hour) });
    await page.addInitScript(
      ({ seasonKey, season }) => {
        localStorage.setItem('atlas.quality', JSON.stringify('high'));
        localStorage.setItem('atlas.menu', 'closed');
        localStorage.setItem(seasonKey, season);
      },
      { seasonKey: `atlas.life.season.${city!.slug}`, season: shot.season ?? 'auto' },
    );
    const stageUrl = `http://localhost:${port}/__demo`;
    await page.route(stageUrl, (route) => route.fulfill({ contentType: 'text/html', body: STAGE }));
    await page.goto(stageUrl);
    const { lat, lng, zoom } = shot.start;
    const view = new URLSearchParams({
      debug: '1',
      lat: String(lat),
      lng: String(lng),
      z: String(zoom),
      ...(shot.year && { year: shot.year }),
    });
    await page.locator('iframe').evaluate((frame, src) => {
      (frame as HTMLIFrameElement).src = src;
    }, `/${city!.slug}?${view}`);
    await page.waitForFunction(() => window.frames[0]?.location.href !== 'about:blank');
    const app = page.frames().find((frame) => frame.parentFrame())!;
    await mapReady(app);
    // The map stands still while its window doesn't have the focus.
    await page.locator('iframe').focus();
    await app.locator('details[class*="legend"]').evaluate((legend) => {
      (legend as HTMLDetailsElement).open = false;
    });
    // Its numbers say when the map is ready.
    await app.addStyleTag({
      content: `[class*="stats"] { display: none !important; } ${shot.bare ? BARE : ''}`,
    });
    const stage = new Stage(page, app, shot, number, frames);
    await tilesSettled(app);
    // The life layer starts by itself, and only while time flows. No one lives in the first years.
    if (!shot.year) await statsShow(app, /agents\s+[1-9]/);
    await shot.setUp?.(stage);
    await tilesSettled(app);
    await stage.fillStreets();
    const count = await stage.record();
    console.log(`shot ${number}/${shots.length}: ${shot.caption} (${count} frames)`);
  } finally {
    await page.close();
  }
}

/** Encode the shots' folders, in order, as one clip. */
function encode(folders: string[], args: string[]) {
  const input = folders.flatMap((folder) => [
    '-framerate',
    String(FPS),
    '-i',
    join(folder, '%06d.jpg'),
  ]);
  const joined = `${folders.map((_, i) => `[${i}:v]`).join('')}concat=n=${folders.length}:v=1,format=yuv420p`;
  const result = spawnSync(
    ffmpeg,
    ['-y', '-hide_banner', '-loglevel', 'error', ...input, '-filter_complex', joined, ...args],
    { stdio: 'inherit' },
  );
  if (result.status !== 0) throw new Error(`ffmpeg failed (${result.status})`);
}

const unknown = only?.filter((n) => !shots[n - 1]);
if (unknown?.length) throw new Error(`--shots takes numbers from 1 to ${shots.length}`);
await mkdir(dirname(output), { recursive: true });
const frames = kept
  ? join(fromCaller(kept), city.slug)
  : await mkdtemp(join(tmpdir(), 'atlas-demo-'));
try {
  const folders: string[] = [];
  const server = await serveExport(root, port, city.slug);
  let browser: Browser | undefined;
  try {
    // A real GPU where there is a screen.
    browser = await chromium.launch({
      headless: process.platform === 'linux' && !process.env.DISPLAY,
    });
    for (const [i, shot] of shots.entries()) {
      if (only && !only.includes(i + 1)) continue;
      const folder = join(frames, String(i + 1));
      folders.push(folder);
      if (existsSync(folder)) continue;
      const filming = `${folder}-filming`;
      await renderShot(browser, shot, i + 1, filming);
      await rename(filming, folder);
    }
  } finally {
    await browser?.close();
    server.close();
  }
  // An animated AVIF plays inline and loops in a README image, which a committed video file can't;
  // AV1 keeps it a fraction of an animated WebP's size, and its screen content tools (`scm`) draw
  // text better in fewer bytes.
  encode(folders, [
    '-c:v',
    'libsvtav1',
    '-crf',
    '50',
    '-preset',
    '6',
    '-g',
    '300',
    '-svtav1-params',
    'svt-log-level=1:scm=1',
    '-an',
    '-f',
    'avif',
    output,
  ]);
  if (mp4)
    encode(folders, [
      '-c:v',
      'libx264',
      '-crf',
      '20',
      '-preset',
      'slow',
      '-movflags',
      '+faststart',
      '-an',
      fromCaller(mp4),
    ]);
} finally {
  if (!kept) await rm(frames, { recursive: true, force: true });
}
console.log(`${output}: ${((await stat(output)).size / 2 ** 20).toFixed(1)} MiB`);
