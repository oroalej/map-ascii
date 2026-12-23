import type { Act } from '../act';
import { evenly, noise } from '../noise';
import { bust, person, roomOf } from '../people';
import { sprite } from '../sprite';
import { clamp, ease, leanOf, mix, On, type Ink, type Plan, type Stage } from '../stage';
import { awayFrom } from '../water';

/** Water shows on the ground and on the river; roofs and the crowns of trees stay above it. */
const WET = On.land | On.water | On.under;
/** Brown with mud: from the troughs of its ripples to their crests. */
const SHADES = 12;
const MUD: readonly Ink[] = Array.from({ length: SHADES }, (_, i) =>
  mix(0x33261a, 0xb08a58, (i / (SHADES - 1)) ** 1.25),
);
/** Its surface, from the troughs, which stay dark, to the crests. */
const RIPPLES = ' .-~~~=~=%';
const FOAM = 0xfff6e4;
const FOAMS = ':*o%';
const THREAD: Ink = mix(MUD[SHADES - 1]!, FOAM, 0.55);
/** What foams downstream in threads: how much of the water does, and how long one is, characters. */
const THREADS = { share: 0.045, long: 9 };
/** How far it flows in a second, characters. */
const CURRENT = 5;
/** How wide the foam is at its edge, characters. */
const FRINGE = 4;
/** How far apart eddies can be, characters. */
const WHIRL = 20;
/** How many things float by. */
const FLOTSAM = 46;
/** One drop at a time falls into each patch of so many characters, and its ring lasts so long, s. */
const DROPS = { wide: 7, high: 4, every: 1.1, lasts: 0.55 };

export const flood: Act<'flood'> = (stage, act, time, seed) => {
  const { along, reach, seconds, refuges = [], rescues = [], rain = 0 } = act;
  const { cols, rows, wide, tall, rules } = stage;
  const [homeX, homeY] = stage.spot(along[0]!);
  const [home, line] = [Math.floor(homeX / wide), Math.floor(homeY / tall)];
  const [endX, endY] = stage.spot(along.at(-1)!);
  const long = Math.hypot(endX - homeX, endY - homeY) || 1;
  // It all goes the way the river goes, however that winds.
  const [flowX, flowY] = [(endX - homeX) / long, (endY - homeY) / long];
  const [goneX, goneY] = [flowX * CURRENT * time, (flowY * CURRENT * time * wide) / tall];
  // It comes fast at first, and slower as it spreads.
  const risen = reach * (1 - (1 - clamp(time / seconds)) ** 1.7);
  const bank = awayFrom(stage, along);
  // Low ground goes under first: how far in the water a place is, m; below 0 if it is dry.
  const deep = evenly(cols, rows, (col, row) => {
    const low = noise((col - home) * 0.05, (row - line) * 0.09, 61);
    return risen * (0.35 + 1.3 * low) - bank(col, row);
  });
  const edge = FRINGE * wide;
  /** The boats that are out already: nothing else floats there. */
  const boats = new Uint8Array(cols * rows);
  for (let row = 0; row < rows; row++) {
    const v = row - line - goneY;
    const eddyRow = Math.floor(((row - line) * 2) / WHIRL);
    let eddy = NaN;
    let turns = false;
    // Threads of foam: one after the other along a row, each row a little ahead of the next.
    const phase = stage.dice(row - line, 73) * THREADS.long;
    let segment = NaN;
    let thread = 1;
    for (let col = 0; col < cols; col++) {
      let under = deep(col, row);
      // Its edge is ragged.
      if (under < edge * 2) under += (stage.grain(col, row, 62) - 0.5) * edge;
      if (under <= 0) continue;
      if (stage.taken(col, row)) {
        // What the scene has put on the river floats here too.
        const i = row * cols + col;
        if (rules[i]! & On.water) rules[i] = rules[i]! | WET;
        boats[i] = 1;
        continue;
      }
      // The pattern of its ripples goes down with the current.
      const u = col - home - goneX;
      let swell = noise(u * 0.11, v * 0.26, 63) * 0.6 + noise(u * 0.31 - time * 0.4, v * 0.7, 64) * 0.4; // prettier-ignore
      // Here and there it turns round on itself.
      const eddyCol = Math.floor((col - home) / WHIRL);
      if (eddyCol !== eddy) {
        eddy = eddyCol;
        turns = stage.dice(eddyCol * 211 + eddyRow, 69) < 0.4;
      }
      if (turns) {
        const dx = col - home - (eddyCol + 0.5) * WHIRL;
        const dy = (row - line) * 2 - (eddyRow + 0.5) * WHIRL;
        const off = Math.hypot(dx, dy) / (WHIRL / 2);
        if (off < 1) {
          const arms = 0.5 + 0.5 * Math.sin(2 * Math.atan2(dy, dx) - off * 7 - time * 2.6);
          swell += (0.22 + 0.62 * arms - swell) * (1 - off * off);
        }
      }
      if (under < edge) {
        const foam = mix(FOAM, MUD[SHADES - 1]!, clamp(under / edge) * 0.8);
        stage.set(col, row, FOAMS[Math.floor(clamp(swell * 1.6 - 0.3) * 3.99)]!, foam, WET);
        continue;
      }
      // Where the current pulls there are threads of foam in it.
      const now = Math.floor(u / THREADS.long + phase);
      if (now !== segment) {
        segment = now;
        thread = stage.dice((now & 1023) * 64 + ((row - line) & 63), 74);
      }
      if (thread < THREADS.share && !turns) {
        stage.set(col, row, thread < THREADS.share / 2 ? '~' : '=', THREAD, WET);
        continue;
      }
      const lift = clamp((swell - 0.2) * 1.65);
      const ripple = RIPPLES[Math.floor(lift * (RIPPLES.length - 0.01))]!;
      stage.set(col, row, ripple, MUD[Math.floor(lift * (SHADES - 0.01))]!, WET);
    }
  }
  /** How far in the water a place is, m, for something `long` characters long: not at all by a boat. */
  const free = (col: number, row: number, long: number) => {
    for (let down = -1; down < 4; down++)
      for (let i = -1; i <= long; i += 2) if (boats[(row + down) * cols + col + i]) return 0;
    return deep(clamp(col, 0, cols - 1), clamp(row, 0, rows - 1));
  };
  if (rain) rings(stage, rain, free, time, seed);
  flotsam(stage, [flowX, flowY], free, time, seed);
  refuges.forEach((at, n) => stranded(stage, stage.spot(at), seed * 64 + n * PARTY));
  rescues.forEach(({ roof, boat, from }, n) =>
    fetched(stage, stage.spot(roof), stage.spot(boat), seed * 64 + 40 + n * PARTY, time - from),
  );
};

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
      if (free(col, row, 2) < stage.wide * FRINGE) continue;
      const share = age / lasts;
      const ink = mix(0xf2f8ff, MUD[SHADES - 2]!, share * 0.7);
      if (share < 0.3) stage.set(col, row, 'o', ink, WET);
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
  stranded(stage, roof, first, Math.min(PARTY, Math.max(0, next + 1)));
  // Then it is pulled in again.
  const out = ease(0, THROWN, since) * (1 - ease(whole, whole + THROWN, since));
  if (out <= 0) return;
  const [dx, dy] = [roof[0] - boat[0], roof[1] - boat[1]];
  /** Where the rope is `share` of the way to the roof: it hangs through, and the current tugs. */
  const placeOf = (share: number): readonly [number, number] => {
    const belly = 4 * share * (1 - share) * (1.1 + 0.4 * Math.sin(stage.time * 1.9));
    return [boat[0] + dx * share, boat[1] + dy * share + belly * stage.tall];
  };
  const steps = Math.max(2, Math.ceil(Math.hypot(dx, dy) / stage.wide));
  for (let i = 0; i <= steps * out; i++) {
    const [x, y] = placeOf(i / steps);
    const [toX, toY] = placeOf((i + 1) / steps);
    stage.mark(x, y, leanOf(toX - x, toY - y), ROPE);
  }
  if (next < 0 || next >= PARTY) return;
  const [x, y] = placeOf(1 - ((since - THROWN) % CROSSES) / CROSSES);
  const [col, row] = [Math.floor(x / stage.wide), Math.floor(y / stage.tall)];
  const pulls = stage.beat(2.4) & 1;
  for (let side = -3; side <= 3; side++) {
    stage.clear(col + side, row);
    stage.set(col + side, row + 1, Math.abs(side) > 1 ? '~' : pulls ? 'o' : '=', FOAM);
  }
  bust(stage, 'townsfolk', first + next, col, row, pulls ? '/#' : '#\\');
}

type Loose = { share: number; look: Pick<Plan, 'glyphs' | 'parts'>; inks: readonly Ink[] };
/** What it has carried off, each `share` of the way through them all: `d` is its paint in the shade. */
const LOOSE: readonly Loose[] = [
  // A crate, a chair, a basin, a drum, a board, a plant torn out, a jug.
  { share: 0.2, look: { glyphs: ['[##]', '[XX]'], parts: ['pppp', 'dddd'] }, inks: [0xd9a860, 0xc89850] }, // prettier-ignore
  { share: 0.34, look: { glyphs: ['#   ', '#== ', '#  #'], parts: ['p__ ', 'ppp_', 'd__d'] }, inks: [0xf4f4f4, 0x5fd08a, 0xf06a5a] }, // prettier-ignore
  { share: 0.5, look: { glyphs: ['(====)', ' \\##/ '], parts: ['pppppp', '_dddd_'] }, inks: [0x5fc8f0, 0xff86b8, 0xffd24a] }, // prettier-ignore
  { share: 0.62, look: { glyphs: ['(#=#)'], parts: ['pppdd'] }, inks: [0x5a9cff, 0xf0703a] },
  { share: 0.76, look: { glyphs: ['=======', '#######'], parts: ['ppppppp', 'ddddddd'] }, inks: [0xb8c4d0, 0xc87a48, 0xb89058] }, // prettier-ignore
  { share: 0.9, look: { glyphs: ['%&#==--', '*%&    '], parts: ['ppppddd', 'ppd____'] }, inks: [0x8fd858, 0xa8c050] }, // prettier-ignore
  { share: 1, look: { glyphs: ['(O)'], parts: ['ppp'] }, inks: [0x8fd8ff, 0xf4f4f4] },
];

/** Boards, plants and things from the houses that go down on the current. */
function flotsam(
  stage: Stage,
  [flowX, flowY]: readonly [number, number],
  free: (col: number, row: number, long: number) => number,
  time: number,
  seed: number,
) {
  const [homeX, homeY] = stage.spot([0, 0]);
  const [across, down] = [stage.width + stage.wide * 20, stage.height + stage.tall * 20];
  for (let n = 0; n < FLOTSAM; n++) {
    const own = seed * 128 + n;
    const gone = time * stage.wide * CURRENT * (0.8 + 0.4 * stage.dice(own, 65));
    const bob = Math.sin(time * 0.8 + own) * stage.wide * 1.5;
    const x = wrap(homeX + stage.dice(own, 66) * across + flowX * gone - flowY * bob, across);
    const y = wrap(homeY + stage.dice(own, 67) * down + flowY * gone + flowX * bob, down);
    const [col, row] = [Math.floor(x / stage.wide) - 10, Math.floor(y / stage.tall) - 10];
    if (col < 0 || row < 0 || col >= stage.cols || row >= stage.rows) continue;
    if (free(col, row, 7) < stage.wide * 4) continue;
    const { look, inks } = LOOSE.find(({ share }) => stage.dice(own, 68) < share)!;
    const p = inks[Math.floor(stage.dice(own, 79) * inks.length)]!;
    sprite(stage, { ...look, inks: { p, d: mix(p, MUD[0]!, 0.4) } }, col, row, WET);
    // The water parts round it.
    const long = look.glyphs.at(-1)!.length;
    const under = row + look.glyphs.length;
    for (let i = 0; i < long; i++)
      if (stage.dice(own * 8 + i, stage.beat(3, i / 5)) < 0.6) stage.set(col + i, under, '~', mix(FOAM, MUD[SHADES - 1]!, 0.4), WET); // prettier-ignore
  }
}
const wrap = (at: number, size: number) => ((at % size) + size) % size;
