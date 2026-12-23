/**
 * A flood from right above: brown water that comes up out of a river, finds the low ground first and
 * then goes the river's way between the houses. Roofs and the crowns of trees stay out of it.
 */
import type { HistoryPosition, SceneActOf } from '@atlas/shared';
import type { Act } from '../act';
import { strip } from '../crafts';
import { homeOf } from '../gusts';
import { evenly, lanes, noise, softly } from '../noise';
import { within } from '../outline';
import { person, roomOf } from '../people';
import { clamp, ease, leanOf, mix, On, type Ink, type Stage } from '../stage';
import { awayFrom } from '../water';
import { wordOf, wordsOf } from '../words';

/** Water shows on the ground and on the river. */
const WET = On.land | On.water;
/** Its colors from the troughs to the crests: brown with mud, and paler where the sky lies on it. */
const SHADES = 10;
const SHEENS = 4;
const MUD = [0x4e3318, 0xd8a25a] as const,
  PALE = [0x55504a, 0xd8d0be] as const;
const inkOf = (lift: number, sheen: number) =>
  mix(mix(MUD[0], MUD[1], lift ** 1.2), mix(PALE[0], PALE[1], lift ** 1.2), sheen * 0.8);
const CREST = inkOf(1, 0);
/** Its surface, from the troughs to the crests. */
const RIPPLES = '.--~~~~=~=';
const SURFACE = Array.from(
  { length: SHEENS },
  (_, sheen) =>
  Uint32Array.from({ length: SHADES }, (_, i) => wordOf(RIPPLES[i]!, inkOf(i / (SHADES - 1), sheen / (SHEENS - 1)))), // prettier-ignore
);
const FOAM = 0xfff6e4;
/** Foam: at its edge, in threads along the current, and where it breaks on a wall. */
const FRINGES = [...'-:~%'].map((glyph, i) => wordOf(glyph, mix(CREST, FOAM, 0.4 + i * 0.2)));
const THREADS = Object.fromEntries(
  ['-', '\\', '|', '/'].map((lean) => [lean, [lean, '~', lean, '='].map((glyph) => wordOf(glyph, mix(CREST, FOAM, 0.45)))]), // prettier-ignore
);
const BREAKS = [...'~=~%'].map((glyph) => wordOf(glyph, mix(CREST, FOAM, 0.8)));
const WAKES = [...'~=-~'].map((glyph) => wordOf(glyph, mix(CREST, FOAM, 0.65)));

/** How far it flows in a second, m. */
const CURRENT = 3.4;
/** How far it is led astray on its way, m. */
const WINDS = 26;
/** How wide the foam is at its edge, and over how much more of it the ground still shows, m. */
const FRINGE = 3,
  SHALLOW = 9;
/** How long the wake of a house is, m, and how much it spreads. */
const WAKE = 17,
  SPREADS = 0.13;
/** How many things float by. */
const FLOTSAM = 46;
/** One drop at a time falls into each patch of so many characters, and its ring lasts so long, s. */
const DROPS = { wide: 7, high: 4, every: 1.1, lasts: 0.55 };
const GRIT = lanes(1, 1, 67);

/** The ground it runs over, for every character of the screen: that stays while the camera does. */
type Bed = {
  key: string;
  /** How far from the river a place is, m, and how much further than others the water comes there. */
  bank: Float32Array;
  low: Float32Array;
  /** How far down the current it is, and how far across, m. */
  along: Float32Array;
  across: Float32Array;
  /** Foam round houses: 255 where the water breaks on a wall, less in a wake. */
  foams: Uint8Array;
};
const beds = new WeakMap<SceneActOf<'flood'>, Bed>();

type Way = readonly [x: number, y: number];

function bedOf(stage: Stage, act: SceneActOf<'flood'>, flow: Way): Bed {
  const { cols, rows, wide, tall } = stage;
  const [homeX, homeY] = homeOf(stage);
  const key = [cols, rows, wide, homeX, homeY].join();
  const known = beds.get(act);
  if (known?.key === key) return known;
  const soft = softly();
  const size = cols * rows;
  const bed: Bed = {
    key,
    bank: new Float32Array(size),
    low: new Float32Array(size),
    along: new Float32Array(size),
    across: new Float32Array(size),
    foams: new Uint8Array(size),
  };
  const away = evenly(cols, rows, awayFrom(stage, act.along));
  const lies = evenly(cols, rows, (col, row) => noise((col - homeX) * wide * 0.032, (row - homeY) * tall * 0.032, 61)); // prettier-ignore
  // Counted from the river's head: small enough numbers to be exact.
  const [headX, headY] = stage.spot(act.along[0]!);
  for (let row = 0, i = 0; row < rows; row++)
    for (let col = 0; col < cols; col++, i++) {
      const [x, y] = [col * wide - headX, row * tall - headY];
      bed.bank[i] = away(col, row);
      bed.low[i] = 0.35 + 1.3 * lies(col, row);
      bed.along[i] = x * flow[0] + y * flow[1] + WINDS * soft(x * 0.017 + 9, y * 0.017);
      bed.across[i] = y * flow[0] - x * flow[1] + WINDS * soft(x * 0.014, y * 0.014 + 5);
    }
  for (const house of act.houses ?? []) parts(stage, house, flow, bed.foams);
  beds.set(act, bed);
  return bed;
}

/** The water parts round a house: it breaks on the walls that face it, and trails off behind. */
function parts(
  stage: Stage,
  house: readonly HistoryPosition[],
  [flowX, flowY]: Way,
  foams: Uint8Array,
) {
  const { cols, rows, wide, tall } = stage;
  const corners = house.map((at) => stage.spot(at));
  const us = corners.map(([x, y]) => x * flowX + y * flowY),
    vs = corners.map(([x, y]) => y * flowX - x * flowY);
  const [front, back] = [Math.min(...us), Math.max(...us)];
  const [left, right] = [Math.min(...vs), Math.max(...vs)];
  const [midX, midY] = [corners.reduce((sum, [x]) => sum + x, 0), corners.reduce((sum, [, y]) => sum + y, 0)].map((sum) => sum / corners.length) as [number, number]; // prettier-ignore
  const reach = (back - front) / 2 + WAKE + 2;
  if (!stage.sees(midX, midY, reach)) return;
  const thick = 0.55 * (Math.abs(flowX) * tall + Math.abs(flowY) * wide);
  const mid = (front + back) / 2;
  for (
    let row = Math.max(0, Math.floor((midY - reach) / tall));
    row < Math.min(rows, (midY + reach) / tall);
    row++
  )
    // prettier-ignore
    for (let col = Math.max(0, Math.floor((midX - reach) / wide)); col < Math.min(cols, (midX + reach) / wide); col++) { // prettier-ignore
      const [x, y] = [(col + 0.5) * wide, (row + 0.5) * tall];
      const i = row * cols + col;
      if (within(corners, x, y)) continue;
      const [u, v] = [x * flowX + y * flowY, y * flowX - x * flowY];
      if (within(corners, x + flowX * wide * 1.4, y + flowY * wide * 1.4)) foams[i] = 255;
      const gone = u - mid;
      if (gone < 0 || gone > WAKE + back - mid) continue;
      const out = Math.max(left - v, v - right);
      if (Math.abs(out - 0.4 - gone * SPREADS) < thick)
        foams[i] = Math.max(foams[i]!, 200 * (1 - gone / (WAKE + back - mid)));
    }
}
/** What the scene has afloat: nothing else floats there. A buffer, filled anew each time. */
let boats = new Uint8Array(0);

export const flood: Act<'flood'> = (stage, act, time, seed) => {
  const { along, reach, seconds, refuges = [], rescues = [], rain = 0, risen: already = 0 } = act;
  const { cols, rows, rules } = stage;
  const [head, mouth] = [stage.spot(along[0]!), stage.spot(along.at(-1)!)];
  const long = Math.hypot(mouth[0] - head[0], mouth[1] - head[1]) || 1;
  // It all goes the way the river goes, however that winds.
  const flow = [(mouth[0] - head[0]) / long, (mouth[1] - head[1]) / long] as const;
  const bed = bedOf(stage, act, flow);
  const { bank, low, along: downs, across: asides, foams } = bed;
  // It comes fast at first, and slower as it spreads.
  const risen = reach * (already + (1 - already) * (1 - (1 - clamp(time / seconds)) ** 1.7));
  const words = wordsOf(stage);
  const soft = softly();
  const size = cols * rows;
  if (boats.length < size) boats = new Uint8Array(size);
  const threads = THREADS[leanOf(flow[0], flow[1])]!;
  const [homeX, homeY] = homeOf(stage);
  const gone = time * CURRENT;
  const beat = stage.beat(5);
  for (let row = 0, i = 0; row < rows; row++) {
    const south = ((row - homeY) & 255) << 8;
    for (let col = 0; col < cols; col++, i++) {
      boats[i] = 0;
      let under = risen * low[i]! - bank[i]!;
      if (under <= 0) continue;
      const grit = GRIT[south | ((col - homeX) & 255)]!;
      // Its edge is ragged.
      under -= (grit / 255) * FRINGE;
      if (under <= 0) continue;
      if (words[i]) {
        // What the scene has put on the river floats here too.
        if (rules[i]! & On.water) rules[i] = rules[i]! | WET;
        boats[i] = 1;
        continue;
      }
      const down = downs[i]! - gone;
      const aside = asides[i]!;
      const chop = soft(down * 0.4 - time * 0.7, aside * 1.05);
      // It is thin there, and the ground still shows; and it foams where it creeps on.
      if (under < FRINGE + SHALLOW) {
        if (under < FRINGE) {
          words[i] = FRINGES[(chop * 3.99) | 0]!;
          rules[i] = WET;
          continue;
        }
        if (grit > 150 + 105 * ((under - FRINGE) / SHALLOW)) continue;
      }
      rules[i] = WET;
      const foam = foams[i]!;
      if (foam && foam > 340 * soft(down * 0.45, aside * 0.7)) {
        words[i] = (foam === 255 ? BREAKS : WAKES)[(grit + beat) & 3]!;
        continue;
      }
      // Whoever wades and whatever floats has a ripple round them.
      if ((col > 0 && boats[i - 1]) || (col < cols - 1 && words[i + 1])) {
        if ((grit + beat) & 1) {
          words[i] = WAKES[(grit >> 1) & 3]!;
          continue;
        }
      }
      // Where the current pulls there are threads of foam in it.
      const thread = soft(down * 0.05 + 3, aside * 0.27) - 0.5;
      if (thread < 0.02 && thread > -0.02 && chop > 0.34) {
        words[i] = threads[grit & 3]!;
        continue;
      }
      const swell = 0.58 * soft(down * 0.13, aside * 0.5) + 0.42 * chop;
      const lift = clamp((swell - 0.22) * 1.75);
      const sheen = clamp(soft(downs[i]! * 0.028 - time * 0.12, aside * 0.05) * 2.2 - 0.75);
      words[i] = SURFACE[(sheen * (SHEENS - 0.01)) | 0]![(lift * (SHADES - 0.01)) | 0]!;
    }
  }
  /** How far in the water a place is, m, for something `long` characters long: not at all by a boat. */
  const free = (col: number, row: number, long: number) => {
    if (col < 0 || row < 0 || col >= cols || row >= rows) return 0;
    for (let down = Math.max(0, row - 1); down < Math.min(rows, row + 4); down++)
      for (let at = Math.max(0, col - 1); at <= Math.min(cols - 1, col + long); at += 2)
        if (boats[down * cols + at]) return 0;
    return risen * low[row * cols + col]! - bank[row * cols + col]!;
  };
  if (rain) rings(stage, rain, free, time, seed);
  flotsam(stage, flow, free, time, seed);
  refuges.forEach((at, n) => stranded(stage, stage.spot(at), seed * 64 + n * PARTY));
  rescues.forEach(({ roof, boat, from }, n) =>
    fetched(stage, stage.spot(roof), stage.spot(boat), seed * 64 + 40 + n * PARTY, time - from),
  );
};

/** From how many m a character on a ring is no more than one. */
const RING = 0.7;
/** The rings that drops of rain leave on the water: each opens, and is gone. */
function rings(
  stage: Stage,
  rain: number,
  free: (col: number, row: number, long: number) => number,
  time: number,
  seed: number,
) {
  const [east, south] = stage.corner;
  const { wide, high, every, lasts } = DROPS;
  for (let top = -(((south % high) + high) % high); top < stage.rows; top += high)
    for (let left = -(((east % wide) + wide) % wide); left < stage.cols; left += wide) {
      const own = (((east + left) / wide) & 255) * 256 + (((south + top) / high) & 255);
      const turn = time / every + stage.dice(own, 75);
      const pick = own + (Math.floor(turn) & 63) * 131;
      const age = (turn % 1) * every;
      if (age > lasts || stage.dice(pick, 76 + seed) > rain) continue;
      const col = left + 1 + Math.floor(stage.dice(pick, 77) * (wide - 2)),
        row = top + Math.floor(stage.dice(pick, 78) * high);
      if (col < 1 || row < 0 || col >= stage.cols - 1 || row >= stage.rows) continue;
      if (free(col, row, 2) < FRINGE) continue;
      const share = age / lasts;
      const ink = mix(0xf2f8ff, CREST, share * 0.7);
      if (share < 0.3 || stage.wide > RING) stage.set(col, row, 'o', ink, WET);
      else
        [...(share < 0.65 ? '(_)' : '( )')].forEach((glyph, i) =>
          stage.set(col - 1 + i, row, glyph, ink, WET),
        );
    }
}

/** How many people wait on a roof together. */
const PARTY = 3;
/** They stand close to each other, and take turns to wave a cloth; `gone` of them have left. */
function stranded(stage: Stage, [x, y]: readonly [number, number], first: number, gone = 0) {
  const [broad, high] = roomOf(stage);
  for (let n = gone; n < PARTY; n++) {
    const own = first + n;
    const waves = stage.dice(own, 70 + stage.beat(0.3, stage.dice(own, 71))) < 0.6;
    person(stage, 'townsfolk', own, x + (n - 1) * broad, y + (n & 1) * high * 0.4, Math.PI / 2, {
      stands: waves ? stage.beat(3, stage.dice(own, 72)) & 1 : 0,
      ...(waves && { does: 'kerchief' }),
    });
  }
}

/** How long the throw of a rope takes, and the way of one of them along it, s. */
const THROWN = 0.9;
const CROSSES = 2.8;
const ROPE: Ink = 0xffe9a0;

/** A rope is thrown over from a boat, and one after the other they come along it hand over hand. */
function fetched(
  stage: Stage,
  roof: readonly [number, number],
  boat: readonly [number, number],
  first: number,
  since: number,
) {
  const whole = THROWN + PARTY * CROSSES;
  const next = Math.floor((since - THROWN) / CROSSES);
  // Then it is pulled in again.
  const out = ease(0, THROWN, since) * (1 - ease(whole, whole + THROWN, since));
  const [dx, dy] = [roof[0] - boat[0], roof[1] - boat[1]];
  if (out > 0) stage.line(boat, [boat[0] + dx * out, boat[1] + dy * out], ROPE);
  stranded(stage, roof, first, Math.min(PARTY, Math.max(0, next + 1)));
  if (next < 0 || next >= PARTY) return;
  const share = 1 - ((since - THROWN) % CROSSES) / CROSSES;
  const [x, y] = [boat[0] + dx * share, boat[1] + dy * share];
  // Foam round whoever is in the water, hand over hand.
  const [broad, high] = roomOf(stage);
  for (let i = 0; i < 12; i++) {
    const turn = (i / 12) * 2 * Math.PI;
    if (stage.dice(i, stage.beat(3)) < 0.7) stage.mark(x + Math.cos(turn) * broad * 0.6, y + Math.sin(turn) * high * 0.6, '~', FOAM); // prettier-ignore
  }
  person(stage, 'townsfolk', first + next, x, y, Math.atan2(-dy, -dx), {
    walks: stage.beat(2.4) & 3,
    bare: true,
  });
}

type Loose = { share: number; long: number; glyphs: string; inks: readonly Ink[] };
/** What it has carried off, each `share` of the way through them all, and how long it is, m. */
const LOOSE: readonly Loose[] = [
  // Crates, chairs, basins, drums, boards, plants torn out, jugs.
  { share: 0.2, long: 1.1, glyphs: '[#]', inks: [0xd9a860, 0xc89850] },
  { share: 0.32, long: 0.7, glyphs: '#=', inks: [0xf4f4f4, 0x5fd08a, 0xf06a5a] },
  { share: 0.46, long: 0.8, glyphs: '()', inks: [0x5fc8f0, 0xff86b8, 0xffd24a] },
  { share: 0.58, long: 1, glyphs: '(#)', inks: [0x5a9cff, 0xf0703a] },
  { share: 0.78, long: 2.8, glyphs: '-', inks: [0xb8c4d0, 0xc87a48, 0xb89058] },
  { share: 0.94, long: 3.2, glyphs: '%&#--', inks: [0x8fd858, 0xa8c050] },
  { share: 1, long: 0.4, glyphs: 'O', inks: [0x8fd8ff, 0xf4f4f4] },
];
/** What is shorter than this share of a character is too small to be seen. */
const SEEN = 0.3;

/** How far beyond the screen they go before they come round again, m. */
const BEYOND = 10;
/** Boards, plants and things from the houses that go down on the current. */
function flotsam(
  stage: Stage,
  [flowX, flowY]: readonly [number, number],
  free: (col: number, row: number, long: number) => number,
  time: number,
  seed: number,
) {
  const [homeX, homeY] = stage.spot([0, 0]);
  const [across, down] = [stage.width + BEYOND * 2, stage.height + BEYOND * 2];
  for (let n = 0; n < FLOTSAM; n++) {
    const own = seed * 128 + n;
    const gone = time * CURRENT * (0.8 + 0.4 * stage.dice(own, 65));
    const bob = Math.sin(time * 0.8 + own);
    const x =
      wrap(homeX + stage.dice(own, 66) * across + flowX * gone - flowY * bob, across) - BEYOND;
    const y = wrap(homeY + stage.dice(own, 67) * down + flowY * gone + flowX * bob, down) - BEYOND;
    const [col, row] = [Math.floor(x / stage.wide), Math.floor(y / stage.tall)];
    if (col < 0 || row < 0 || col >= stage.cols || row >= stage.rows) continue;
    if (free(col, row, 2) < FRINGE) continue;
    const { long, glyphs, inks } = LOOSE.find(({ share }) => stage.dice(own, 68) < share)!;
    if (long < stage.wide * SEEN) continue;
    const ink = inks[Math.floor(stage.dice(own, 79) * inks.length)]!;
    // It turns as it goes, and the water parts round it.
    const turn = stage.dice(own, 80) * Math.PI + time * 0.15;
    for (const side of [-1, 1])
      if (stage.dice(own * 8 + side, stage.beat(3)) < 0.6)
        stage.mark(x + (side * long) / 2 + side * stage.wide * 0.6, y, '~', mix(FOAM, CREST, 0.4), WET); // prettier-ignore
    strip(stage, [x, y], turn, long, glyphs, ink, WET);
  }
}
const wrap = (at: number, size: number) => ((at % size) + size) % size;
