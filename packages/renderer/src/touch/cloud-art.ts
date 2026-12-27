/**
 * A little rain cloud seen from straight above (touch/cloud.ts): heaps of characters, lit from the
 * north-west as the clouds on a mountain are (mountain/shader.ts), and the drops that fall out of it.
 */
import { ramp } from '../characters';
import { cellHash } from '../glyphs/select';
import { dropOn, dropsOf } from '../life/drops';
import { RAINS } from '../life/showers';
import type { WindNow } from '../life/wind';
import { easeOut } from './ink';
import type { Pen } from './touches';

/** How a cloud looks in one frame. */
export type CloudLook = {
  id: number;
  /** How far it rains round its place, m. */
  radiusM: number;
  /** Seconds since it came, and since it was sent off, if it was. */
  age: number;
  gone: number | undefined;
  /** How much of it is there, 0-1, and how hard it rains. */
  there: number;
  rain: number;
  /** How fast it goes, in radii a second, east and south. */
  goes: readonly [number, number];
};

/** From the shade under a heap to its lit top. */
const RAMP = ':-~=coO0@@';
const [SHADE, BODY, LIT] = [0x43516b, 0x8fa3bf, 0xf8fbff];
/** Its drops, from the faint ones to those right before the eye, and the round they fall in. */
const [FAR, DROP, RIM] = [0x4f7299, 0xbfe0ff, 0x7fa6d3];
/** So many times as many come down as in a downpour: it all falls out of one cloud. */
const SHEETS = 2;
/** Where the light comes from: east, south and up. */
const SUN = [-0.48, -0.56, 0.68] as const;
/**
 * Its heaps, the first there first and gone last: how far east and south of the middle of the round,
 * how wide and how high, in radii of the round. All of them lie over its far side, so that whoever is
 * in the round stays in sight.
 */
const HEAPS = [
  [0.02, -0.82, 0.46, 1],
  [-0.46, -0.72, 0.4, 0.86],
  [0.5, -0.76, 0.41, 0.9],
  [-0.18, -1.12, 0.34, 0.8],
  [0.3, -1.14, 0.31, 0.74],
  [0.18, -0.52, 0.33, 0.72],
  [-0.27, -0.48, 0.29, 0.66],
  [0.9, -0.66, 0.28, 0.6],
  [-0.86, -0.64, 0.27, 0.58],
] as const;
/** How long each takes to come and to go, and how much later than the one before, s. */
const COMES = { takes: 0.45, apart: 0.07 } as const;
const GOES = { takes: 0.7, apart: 0.08 } as const;
/** Seconds until the last of a cloud that was sent off is gone. */
export const CLEARS = GOES.takes + GOES.apart * (HEAPS.length - 1);
/** How far the low heaps stay behind in a cloud that moves by one radius a second, radii; and at most. */
const TRAILS = [0.16, 0.4] as const;

type Heap = { x: number; y: number; wide: number; high: number };
function heapsOf({ age, gone, there, goes }: CloudLook): Heap[] {
  const fast = Math.hypot(...goes);
  const trails = fast > 0 ? Math.min(TRAILS[0] * fast, TRAILS[1]) / fast : 0;
  return HEAPS.flatMap(([x, y, wide, high], i) => {
    const grown = easeOut(ramp(age, [COMES.apart * i, COMES.apart * i + COMES.takes]));
    const later = GOES.apart * (HEAPS.length - 1 - i);
    const left = gone === undefined ? 1 : 1 - ramp(gone, [later, later + GOES.takes]);
    const size = grown * left * there;
    if (size <= 0.05) return [];
    // Each swells and sinks in its own time, and they part as the cloud clears.
    const turn = 0.9 * age + 2.4 * i;
    const parts = 1 + 0.35 * (1 - left);
    const lags = trails * (1.2 - high);
    return {
      x: x * parts + 0.025 * Math.sin(turn) - goes[0] * lags,
      y: y + 0.02 * Math.cos(1.3 * turn) - goes[1] * lags,
      wide: wide * size * (1 + 0.05 * Math.sin(1.7 * turn)),
      high: high * size,
    };
  });
}

/** What of the cloud is over a place, radii from the middle: how high, and how much light it has. */
function over(heaps: readonly Heap[], x: number, y: number) {
  let high = 0,
    light = 0;
  for (const heap of heaps) {
    const [east, south] = [(x - heap.x) / heap.wide, (y - heap.y) / heap.wide];
    const off = east * east + south * south;
    if (off >= 1) continue;
    const up = Math.sqrt(1 - off);
    const here = heap.high * (0.35 + 0.65 * up);
    if (here <= high) continue;
    high = here;
    light = east * SUN[0] + south * SUN[1] + up * SUN[2];
  }
  return high && { high, light };
}

/** Whether a cloud is over a place, radii from the middle of its round. */
export const coversPlace = (look: CloudLook, x: number, y: number) => !!over(heapsOf(look), x, y);

const mixed = (a: number, b: number, t: number) =>
  [16, 8, 0].reduce((out, shift) => {
    const [from, to] = [(a >> shift) & 255, (b >> shift) & 255];
    return out * 256 + Math.round(from + (to - from) * t);
  }, 0);

/** The cloud itself: outlined where it ends, and heavier characters the more light a heap has. */
export function drawCloud({ mark, wide, tall }: Pen, look: CloudLook) {
  const heaps = heapsOf(look);
  if (!heaps.length) return;
  const [w, h] = [wide / look.radiusM, tall / look.radiusM];
  const [left, right] = [Math.min(...heaps.map((one) => one.x - one.wide)), Math.max(...heaps.map((one) => one.x + one.wide))]; // prettier-ignore
  const [top, foot] = [Math.min(...heaps.map((one) => one.y - one.wide)), Math.max(...heaps.map((one) => one.y + one.wide))]; // prettier-ignore
  for (let row = Math.floor(top / h); row <= foot / h; row++)
    for (let col = Math.floor(left / w); col <= right / w; col++) {
      const here = over(heaps, col * w, row * h);
      if (!here) continue;
      const open = (x: number, y: number) => !over(heaps, (col + x) * w, (row + y) * h);
      const [west, east, north, south] = [open(-1, 0), open(1, 0), open(0, -1), open(0, 1)];
      const light = Math.min(1, Math.max(0, 0.02 + 0.82 * here.light + 0.22 * (here.high - 0.5)));
      const color =
        light < 0.5 ? mixed(SHADE, BODY, light / 0.5) : mixed(BODY, LIT, (light - 0.5) / 0.5);
      let glyph = RAMP[Math.min(RAMP.length - 1, Math.floor(light * RAMP.length))]!;
      if (west !== east)
        glyph = north ? (west ? ',' : '.') : south ? (west ? '`' : "'") : west ? '(' : ')'; // prettier-ignore
      else if (north !== south) glyph = north ? (col % 3 ? '-' : '~') : col % 3 ? '~' : '-';
      mark(glyph, col, row, color);
    }
}

const METERS = 111_320;
/**
 * The drops, each where it comes down whichever way the cloud goes, and where they end: a round of
 * small splashes that shows how far it rains.
 */
export function drawDrops(
  { mark, wide, tall }: Pen,
  look: CloudLook,
  [lng, lat]: readonly [number, number],
  time: number,
  wind: WindNow,
) {
  if (look.rain <= 0) return;
  const heaps = heapsOf(look);
  const [w, h] = [wide / look.radiusM, tall / look.radiusM];
  const drops = dropsOf('downpour', RAINS.downpour.rain[0] * look.rain, wind, wide);
  const from = [
    Math.round((lng * METERS * Math.cos((lat * Math.PI) / 180)) / wide),
    -Math.round((lat * METERS) / tall),
  ].map((at) => at & 4095) as [number, number];
  const [across, down] = [Math.ceil(1 / w), Math.ceil(1 / h)];
  for (let row = -down; row <= down; row++)
    for (let col = -across; col <= across; col++) {
      const off = Math.hypot(col * w, row * h);
      if (off >= 1 + w || over(heaps, col * w, row * h)) continue;
      const [x, y] = [from[0] + col, from[1] + row];
      let drop: ReturnType<typeof dropOn>;
      for (let sheet = 0; sheet < SHEETS && !drop && off < 1; sheet++)
        drop = dropOn(x + 1009 * sheet, y, time, drops);
      if (drop) mark(drop.glyph, col, row, mixed(FAR, DROP, drop.bright));
      else if (off >= 1 - w) {
        const beat = Math.floor(3 * time + (cellHash(x, y) & 255) / 64);
        const splash = cellHash(x + 57 * beat, y) & 7;
        if (splash < 3) mark(splash ? '.' : "'", col, row, RIM);
      }
    }
}
