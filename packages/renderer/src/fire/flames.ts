/**
 * The flames on a burning roof, seen from above: blobs that are white hot in the middle and ragged
 * and red at their rim, tongues that the wind draws out over the eaves, the glowing bed under them,
 * which shows as they die down, and sparks. Heat runs through them with the wind, so they lick and
 * never hold still.
 *
 * Flashing light harms some people (WCAG 2.3.1): no place may get brighter more than twice in a second.
 * So each character settles only every `beat` what burns there. In between it changes shape alone,
 * between characters with as much ink.
 */
import { sample } from '../life/exhaust';
import type { Meters } from '../life/sky';
import { churn, noise } from '../scenes/noise';
import { between, easeOut } from '../touch/ink';
import type { Blaze } from './blaze';
import { type Cells, Over } from './cells';
import { growthOf, leanOf, spotsOf } from './roof';
import type { View } from './view';

export const FLAMES = {
  /** s: two of them are more than half a second. */
  beat: 0.28,
  /** How many shapes a character has in a second. */
  licks: 6,
  /** How long and how broad a tongue is, m, or so many characters at least; and how fast it runs, m/s. */
  tongue: [3.2, 1.5],
  least: 1.7,
  runs: 3.6,
  /** The way they lean where there is no wind; and how far upwind they seem to come from, m. */
  lean: [0.8, -0.6],
  upwind: 6,
  /** How far beyond what is burnt it burns at its worst, as a share of the roof. */
  ahead: 0.45,
  /** It breaks out along the eaves in so many places too, as it gets so hot. */
  eaves: [0.22, 0.38, 0.5, 0.62],
  /** Where something breaks it flares up, so far, m, and for so long, s. */
  flares: [2.8, 1.5],
} as const;

/** From how hot on, what it looks like there. */
export const BANDS = [
  [0.72, '&8$%', 0xffe9a8],
  [0.53, '%&8$', 0xffbe4a],
  [0.36, '%{%(', 0xff8a2c],
  [0.2, '', 0xd9561c],
  [0.08, '^"!;', 0x8e2c12],
] as const;
/** What a tongue is drawn with, by the way it leans. */
const TONGUES: Record<string, string> = { '/': '(/)/', '\\': '(\\)\\', '|': '(|)|', '-': '~=~=' };
/** What glows, from dull to bright, and how long it still does once the fire is out, s. */
const COALS = [0x5a1c0e, 0x8e2c12, 0xc24a14, 0xe8691c] as const;
const COOLS = 30;

export const SPARKS = {
  /** They fly from so hot on, and only where a character covers less than that, m. */
  heat: 0.55,
  small: 1.6,
  /** One after the other in lanes along the wind, so wide, m: a place is passed once in so many s. */
  lane: 1,
  every: 1.3,
  flies: 1.15,
  /** How far, m: with the wind, and in still air so much less of it; and all round from where something breaks, so many at once. */
  far: [7, 13],
  still: 0.7,
  burst: { many: 28, far: [4, 9], drift: 2 },
} as const;
const HOT = [
  ['*', 0xfff0b8],
  ['*', 0xffbe4a],
  ['+', 0xff9434],
  ["'", 0xf07a26],
  ["'", 0xc24a14],
  ['.', 0x8e2c12],
] as const;

/** How it burns at a moment. */
type Burns = {
  heat: number;
  /** How far it has got, as a share of the roof, and how much it still is of what it was, 0-1. */
  front: number;
  vigor: number;
  /** Which way it leans, 1 long, how much, 0-1, and where from, m east and south. */
  lean: Meters;
  press: number;
  from: Meters;
  /** How far it has broken out in each place along the eaves, 0-1, and flares up where something broke. */
  eaves: readonly number[];
  flares: number;
  /** How much of its bed glows. */
  glows: number;
};
function burnsNow({ heat, burnt, seat, broke, age, out }: Blaze, { lean: wind }: View): Burns {
  const press = Math.hypot(...wind);
  const lean = press > 0.01 ? ([wind[0] / press, wind[1] / press] as Meters) : FLAMES.lean;
  const since = broke ? (age - broke.at) / FLAMES.flares[1] : 1;
  return {
    heat,
    front: burnt + FLAMES.ahead * heat ** 0.75 + 0.03,
    vigor: Math.min(1, heat / (0.12 + 0.9 * burnt)),
    lean,
    press: Math.min(1, press),
    from: [seat[0] - FLAMES.upwind * lean[0], seat[1] - FLAMES.upwind * lean[1]],
    eaves: FLAMES.eaves.map((from) => Math.min(1, 5 * (heat - from))),
    flares: Math.max(0, 1 - since),
    glows: out === undefined ? 0.75 - 0.4 * heat : 0.3 * (1 - out / COOLS),
  };
}

/** How it burned at the last few ticks, each so many s, of which it keeps a power of two: a character goes by that of its own beat. */
const TICK = 0.07;
const KEPT = 8;
const past = new WeakMap<Blaze, { tick: number; burns: Burns[] }>();
function pastOf(blaze: Blaze, view: View): readonly Burns[] {
  const tick = Math.floor(view.time / TICK);
  let known = past.get(blaze);
  if (!known || tick < known.tick) past.set(blaze, (known = { tick: tick - KEPT, burns: [] }));
  if (tick > known.tick) {
    const now = burnsNow(blaze, view);
    for (let i = Math.max(known.tick + 1, tick - KEPT + 1); i <= tick; i++)
      known.burns[i & (KEPT - 1)] = now;
    known.tick = tick;
  }
  return known.burns;
}

/** How it burned a little while ago, no more than a beat. */
export const burnedAt = (blaze: Blaze, view: View, time: number): Readonly<Burns> =>
  pastOf(blaze, view)[Math.floor(time / TICK) & (KEPT - 1)]!;

export function drawFlames(cells: Cells, blaze: Blaze, view: View) {
  const { burnt, seed, broke, out = 0, house } = blaze;
  if (out > COOLS) return;
  const { time } = view;
  const { wide, tall } = cells;
  const { beat, licks, tongue, least, runs, upwind, flares } = FLAMES;
  const [across, down] = growthOf(blaze, wide, tall);
  const long = Math.max(tongue[0], (least * tall) / down);
  const broad = Math.max(tongue[1], (least * wide) / across);
  /** From afar there is little more than its heart to be seen. */
  const heart = 0.33 * Math.min(1, 2 * (across - 1));
  const { ring } = house;
  const eaves = FLAMES.eaves.map((_, i) => {
    const at = Math.floor((i * ring.length) / FLAMES.eaves.length);
    const [a, b] = [ring[at]!, ring[(at + 1) % ring.length]!];
    const share = between([0.25, 0.75], sample(seed, i, 41));
    return [between([a[0], b[0]], share), between([a[1], b[1]], share)] as const;
  });
  const burned = pastOf(blaze, view);
  /** Where flames come and go: nothing else may light up there. */
  const restless = new Set<number>();
  for (const { col, row, x, y, inside, turn, beam, dice, off } of spotsOf(
    blaze,
    wide,
    tall,
    true,
  )) {
    const phase = 0.6 * dice - (0.4 * off) / (runs * beat);
    const held = (Math.floor(time / beat + phase) - phase) * beat;
    const was = burned[Math.floor(held / TICK) & (KEPT - 1)]!;
    const { lean, from, glows } = was;
    if (turn < burnt && inside > 0 && (dice * 31) % 1 < glows) {
      const warm = churn(x * 0.5 + 9, y * 0.5 + 9, held * 0.35, 21) + 0.5 * (glows - 0.5);
      if (warm > 0.2)
        cells.set(col, row, beam || '%:=%'[Math.floor(dice * 4)]!, COALS[Math.min(3, Math.floor(warm * 4))]!, Over.ember, true); // prettier-ignore
    }
    if (was.heat <= 0) continue;
    let base = Math.min(0.55, 2.4 * (was.front - turn));
    if (base < 0.55)
      eaves.forEach(([ex, ey], i) => {
        const strength = was.eaves[i]!;
        if (strength > 0) base = Math.max(base, 0.6 * strength - 0.36 * Math.hypot(x - ex, y - ey)); // prettier-ignore
      });
    // How far along the wind it is from where they come, how far aside, and how far in all.
    const [dx, dy] = [x - from[0], y - from[1]];
    const along = dx * lean[0] + dy * lean[1];
    const far = Math.hypot(dx, dy) + 1e-6;
    if (inside < 0) base += inside / (0.6 + (0.6 + 1.4 * was.press) * Math.max(0, along / far) ** 4); // prettier-ignore
    if (base < -0.6) continue;
    restless.add(placeOf(col, row));
    const gone = (far - held * runs) / long;
    const side = (Math.atan2(dx * lean[1] - dy * lean[0], along) * (upwind + 2)) / broad;
    const rough =
      0.72 * noise(gone + 99, side + 99, seed & 31) +
      0.28 * noise(2.3 * gone + 99, 2.3 * side + 99, 5);
    let hot = base + heart + 0.65 * (was.vigor - 1) + (1.35 - heart) * (rough - 0.5);
    if (was.flares > 0) {
      const [px, py] = broke!.place;
      hot += 0.7 * was.flares * Math.max(0, 1 - Math.hypot(x - px, y - py) / flares[0]);
    }
    const band = BANDS.find(([least]) => hot > least);
    if (!band) continue;
    const shapes = band[1] || TONGUES[leanOf(dx, dy)]!;
    cells.set(col, row, shapes[Math.floor(time * licks + 4 * dice - 0.8 * far) & 3]!, band[2], Over.flame, true); // prettier-ignore
  }
  if (wide < SPARKS.small)
    sparks(cells, blaze, time, burned[Math.floor(time / TICK) & (KEPT - 1)]!, restless);
}
const placeOf = (col: number, row: number) => row * 8192 + col;

/**
 * They fly off with the wind, each in a lane of its own, and all round where something breaks. Only
 * one shows at any place it goes by, and none where there are flames.
 */
function sparks(
  cells: Cells,
  { seat, seed, heat, broke, age, house }: Blaze,
  time: number,
  { lean: [lx, ly], press }: Burns,
  taken: Set<number>,
) {
  const { wide, tall } = cells;
  const { burst, every, flies, far, still } = SPARKS;
  /** One that has `flown` so much of its way. */
  const fly = ([x, y]: Meters, flown: number) => {
    const [col, row] = [Math.round(x / wide), Math.round(y / tall)];
    if (flown >= 1 || taken.has(placeOf(col, row))) return;
    const [glyph, color] = HOT[Math.floor(flown * HOT.length)]!;
    cells.set(col, row, glyph, color, Over.spark, true);
  };
  const since = broke ? (age - broke.at) / flies : 1;
  if (broke && since < 1) {
    const [px, py] = broke.place;
    // A window bursts to its own side, a beam that comes down throws them up all round.
    const [ahead, fan] = broke.did === 'bursts' ? [Math.atan2(py, px), 2.4] : [0, 2 * Math.PI];
    for (let i = 0; i < burst.many; i++) {
      const own = (tag: number) => sample(seed + Math.floor(broke.at), i, tag);
      const way = ahead + ((i + own(43)) / burst.many - 0.5) * fan;
      const [ux, uy] = [Math.cos(way), Math.sin(way)];
      const reach = between(burst.far, own(44));
      const at = (share: number): Meters => {
        const [off, drift] = [reach * easeOut(share), burst.drift * share * share];
        return [px + ux * off + lx * drift, py + uy * off + ly * drift];
      };
      const flown = since / (0.6 + 0.4 * own(45));
      fly(at(flown), flown);
      for (let share = 0; share <= 1; share += 1 / 60) {
        const [x, y] = at(share);
        taken.add(placeOf(Math.round(x / wide), Math.round(y / tall)));
      }
    }
  }
  if (heat < SPARKS.heat) return;
  const lane = Math.max(SPARKS.lane, 1.1 * (wide * Math.abs(ly) + tall * Math.abs(lx)));
  const lanes = Math.ceil(Math.sqrt(house.area) / 2 / lane);
  for (let i = -lanes; i <= lanes; i++) {
    const turn = time / every + sample(seed, i + 50, 46);
    const own = (tag: number) => sample(seed + Math.floor(turn), i + 50, tag);
    if (own(47) > 0.4 + 0.6 * heat) continue;
    const flown = ((turn % 1) * every) / flies;
    const off =
      5 * own(48) + between(far, own(49)) * between([still, 1], press) * easeOut(flown, 1.4);
    const aside = (i + 0.12 * Math.sin(5 * flown + 6 * own(50))) * lane;
    fly([seat[0] / 2 + lx * off - ly * aside, seat[1] / 2 + ly * off + lx * aside], flown);
  }
}
