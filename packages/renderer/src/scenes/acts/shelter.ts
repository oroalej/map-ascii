import type { Act } from '../act';
import { fitted } from '../fit';
import { folk, type Folk } from '../folk';
import { clamp, dimmed, ease, mix, On, type Ink, type Stage } from '../stage';

/** Rows from one floor to the next, and of the roof. */
const HIGH = 6,
  ROOF = 4;
/** Where the stairs are from the left wall, and how far each flight of them goes across. */
const STAIRS = 7,
  RUN = HIGH * 2;
/** Where the room beside them begins, and how much of it everybody has, characters. */
const ROOM = STAIRS + RUN + 3,
  PLACE = 6;
/** How far off they come into sight, characters, how fast they go, and how far behind each other. */
const COMES = 12,
  PACE = 8.5,
  GAP = 0.6;
/** How long the water takes to stand in the lowest rooms, and how many rows deep it is there. */
const RISES = 7,
  DEEP = 2;

const POST: Ink = 0xe8d8b8,
  STAIR: Ink = 0xc89858,
  SHEET: Ink = 0x9ab0b8,
  LAMP: Ink = 0xffd070,
  GLASS: Ink = 0x6f9cc0,
  COAT: Ink = 0xffd23a,
  WATER: Ink = 0xb08850,
  FOAM: Ink = 0xe0cca0;

/** Where somebody is on the way to their place: characters from the left wall and rows up. */
type Pace = { col: number; up: number; way: number; there: boolean };

/** The way of whoever is `gone` characters on: in at the door, up so many flights, along the floor. */
function paceOf(gone: number, floor: number, place: number): Pace {
  const legs: (readonly [number, number])[] = [[-COMES, 0]];
  for (let k = 0; k < floor; k++) {
    const [from, to] = k % 2 ? [STAIRS + RUN, STAIRS] : [STAIRS, STAIRS + RUN];
    legs.push([from, k * HIGH], [to, (k + 1) * HIGH]);
  }
  legs.push([place, floor * HIGH]);
  let left = gone;
  for (let i = 1; i < legs.length; i++) {
    const [[a, low], [b, high]] = [legs[i - 1]!, legs[i]!];
    const long = Math.abs(b - a) * (low === high ? 1 : 1.3);
    if (left < long) {
      const share = Math.max(0, left) / long;
      return { col: a + (b - a) * share, up: low + (high - low) * share, way: Math.sign(b - a), there: false }; // prettier-ignore
    }
    left -= long;
  }
  return { col: place, up: floor * HIGH, way: 1, there: true };
}
/** How long that way is. */
const longOf = (floor: number, place: number) => {
  const start = floor % 2 ? STAIRS + RUN : STAIRS;
  return COMES + STAIRS + floor * RUN * 1.3 + Math.abs(place - start);
};

/**
 * A house of several floors seen without its front wall, while the water comes: families climb the
 * stairs with what they could take along, and settle by a lamp on the upper floors. Once all of them
 * are up, after `seconds`, the lowest rooms go under.
 */
export const shelter: Act<'shelter'> = (stage, act, time, seed) => {
  const { at, floors, places: each, seconds } = act;
  const cols = ROOM + each * PLACE + 2;
  const [x, y] = stage.spot(at);
  const rows = ROOF + floors * HIGH + 1;
  if (!stage.sees(x, y, cols * stage.wide)) return;
  const [left, top] = fitted(stage, x, y, cols, rows);
  const slab = (floor: number) => top + ROOF + (floors - floor) * HIGH;
  // The first ones go to the top, and through to the end of the room.
  const all = Array.from({ length: each * (floors - 1) }, (_, n) => {
    const floor = floors - 1 - Math.floor(n / each);
    const place = ROOM + 1 + (each - 1 - (n % each)) * PLACE + 1;
    return { n, floor, place, takes: longOf(floor, place) / PACE };
  });
  const last = all.at(-1)!;
  const gone = (one: (typeof all)[number]) =>
    (time - (seconds - last.takes - (all.length - 1 - one.n) * GAP)) * PACE;

  for (let floor = 0; floor < floors; floor++) {
    const first = all.find((one) => one.floor === floor);
    const lit = first ? ease(-0.8, 0.4, gone(first) / PACE - first.takes * 0.8) : 0.25;
    drawFloor(stage, left, slab(floor), cols, lit, seed * 16 + floor, floor > 0);
  }
  for (let floor = 0; floor < floors - 1; floor++) flight(stage, left, slab(floor) - 1, floor % 2);
  roof(stage, left, top, cols, seed);
  belongings(stage, left, slab(0) - 1, cols);

  for (const one of all) {
    const pace = paceOf(gone(one), one.floor, one.place);
    if (gone(one) < 0) continue;
    const own = seed * 256 + one.n;
    // Families: a load on the head, a child behind, and a bag in the hand.
    const child = one.n % 3 === 1;
    const has = child ? undefined : one.n % 3 ? 'bag' : 'bundle';
    const [col, foot] = [left + Math.round(pace.col), slab(0) - 1 - Math.round(pace.up)];
    if (!pace.there) {
      folk(stage, own, col, foot, { does: 'walks', step: stage.beat(5, stage.dice(own, 1)), child, has, way: pace.way, light: pace.col < 0 ? 0.75 : 0.95 }); // prettier-ignore
      continue;
    }
    settled(stage, own, col, foot, child, has);
  }
  for (let floor = 1; floor < floors; floor++) carer(stage, left, slab(floor) - 1, cols, seed * 32 + floor, time - seconds - floor * 0.7); // prettier-ignore
  warden(stage, left, slab(0) - 1, time - seconds + (COMES + STAIRS) / PACE + 0.4, seed);
  water(stage, left, slab(0) - 1, cols, ease(0, RISES, time - seconds + 0.6));
};

/** Somebody who has a place on the floor, their things beside them. Children go to sleep. */
function settled(
  stage: Stage,
  own: number,
  col: number,
  foot: number,
  child: boolean,
  has: Folk['has'],
) {
  const looks = stage.dice(own, 600 + (stage.beat(0.3, stage.dice(own, 2)) & 255)) < 0.5 ? 1 : -1;
  if (child) return folk(stage, own, col, foot, { does: 'sleeps' });
  folk(stage, own, col, foot, { does: 'sits', way: looks });
  stage.set(col - 2, foot, has === 'bundle' ? '%' : '&', 0xd8b070, On.lit);
}

/** A floor to stand on, the wall behind it with a window, and a lamp from the ceiling. */
function drawFloor(
  stage: Stage,
  left: number,
  slab: number,
  cols: number,
  lit: number,
  own: number,
  lived: boolean,
) {
  const wall = mix(0x343a48, 0xa87c48, lit);
  for (let row = slab - HIGH; row <= slab; row++)
    for (let col = 0; col < cols; col++) {
      const edge = col < 2 || col >= cols - 2;
      // The door is open, on the side they come from.
      const door = !lived && col < 2 && row > slab - 5 && row < slab;
      if (row === slab || row === slab - HIGH)
        stage.set(left + col, row, '=', dimmed(POST, 0.3 - 0.3 * lit), On.lit); // prettier-ignore
      else if (edge && !door)
        stage.set(left + col, row, '|', dimmed(POST, 0.4 - 0.3 * lit), On.lit); // prettier-ignore
      else if (stage.dice(own * 512 + (slab - row) * 80 + col, 133) < 0.34)
        stage.set(left + col, row, (slab - row) % 2 ? '-' : '.', wall, On.lit);
      else stage.clear(left + col, row);
    }
  // Rain runs down the window.
  const pane = left + Math.round((ROOM + cols) / 2) - 4;
  for (let row = 0; row < 2; row++)
    for (let col = 0; col < 9; col++) {
      const frame = col % 4 === 0;
      const runs = stage.dice(own * 64 + col, 700 + ((stage.beat(9, stage.dice(col, 3)) - row) & 7)) < 0.5; // prettier-ignore
      stage.set(pane + col, slab - HIGH + 1 + row, frame ? '|' : runs ? '/' : ' ', frame ? dimmed(POST, 0.4 - 0.2 * lit) : GLASS, On.lit); // prettier-ignore
    }
  if (!lived || lit < 0.05) return;
  const lick = 0.9 + 0.1 * Math.sin(stage.time * 6 + own);
  for (const hangs of [left + ROOM, left + cols - 5]) {
    stage.set(hangs, slab - HIGH + 1, '|', POST, On.lit);
    '(*)'.split('').forEach((glyph, i) => stage.set(hangs - 1 + i, slab - HIGH + 2, glyph, mix(0x3a3020, i === 1 ? 0xfff6d0 : LAMP, lit), On.lit)); // prettier-ignore
    stage.glow((hangs + 0.5) * stage.wide, (slab - 3) * stage.tall, 15 * stage.wide, 0xffa040, 0.3 * lit * lick); // prettier-ignore
  }
}

/** A flight of stairs up from a floor, to the right or, if it `turns`, to the left. */
function flight(stage: Stage, left: number, foot: number, turns: number) {
  for (let i = 0; i < HIGH; i++) {
    const col = left + STAIRS + (turns ? RUN - 2 - i * 2 : i * 2);
    // Each step, with the boards under it.
    for (let k = 0; k < 4; k++)
      stage.set(col + (turns ? k : 1 - k), foot - i, k ? '=' : turns ? '[' : ']', dimmed(STAIR, k * 0.16), On.lit); // prettier-ignore
    // What they hold on to.
    if (i < HIGH - 2) stage.set(col + (turns ? 0 : 1), foot - i - 2, turns ? '\\' : '/', dimmed(STAIR, 0.5), On.lit); // prettier-ignore
  }
}

/** A tin roof the rain drums on. */
function roof(stage: Stage, left: number, top: number, cols: number, seed: number) {
  for (let row = 0; row < ROOF; row++) {
    const inset = (ROOF - row) * 3 - 5;
    for (let col = inset; col < cols - inset; col++) {
      const edge = col === inset ? '/' : col === cols - inset - 1 ? '\\' : '';
      const glyph = edge || (row === 0 ? '_' : col % 3 ? '=' : '|');
      stage.set(left + col, top + row, glyph, dimmed(SHEET, edge || row === 0 ? 0 : 0.2 + 0.08 * row)); // prettier-ignore
    }
  }
  for (let n = 0; n < cols / 2; n++) {
    const now = stage.beat(5, stage.dice(seed * 64 + n, 134));
    const row = Math.floor(stage.dice(n * 512 + (now & 511), 135) * ROOF);
    const inset = (ROOF - row) * 3 - 5;
    const col = inset + Math.floor(stage.dice(n * 512 + (now & 511), 136) * (cols - 2 * inset));
    stage.set(left + col, top + row - 1, stage.dice(n + now, 137) < 0.5 ? "'" : '"', 0xc8e0f0);
  }
}

/** What stays downstairs, put up as high as it goes: chairs upon a table, a sack on a shelf. */
function belongings(stage: Stage, left: number, foot: number, cols: number) {
  const rows = [' h h   ', '=======', '|     |'];
  const ink = 0xb08a58;
  rows.forEach((line, i) => [...line].forEach((glyph, k) => glyph !== ' ' && stage.set(left + ROOM + 2 + k, foot - 2 + i, glyph, ink, On.lit))); // prettier-ignore
  const shelf = left + cols - 11;
  [...'{%}{%}['].forEach((glyph, k) => stage.set(shelf + k, foot - 3, glyph, dimmed(0xd8b070, 0.25), On.lit)); // prettier-ignore
  for (let k = 0; k < 8; k++) stage.set(shelf + k, foot - 2, '-', ink, On.lit);
}

/** Somebody who stays up, and goes from one to the next with something hot. */
function carer(stage: Stage, left: number, foot: number, cols: number, own: number, time: number) {
  if (time < 0) return;
  const lap = cols - ROOM - 6;
  const gone = (time * 2.4) % (lap * 2);
  const [col, way] = gone < lap ? [gone, 1] : [lap * 2 - gone, -1];
  const at = left + ROOM + 1 + Math.round(col);
  folk(stage, own + 9000, at, foot, { does: 'walks', step: stage.beat(2.6), way });
  stage.set(at + 2 * way, foot - 1, 'u', 0xf4f0e0, On.lit);
  stage.set(at + 2 * way, foot - 2, stage.beat(2) & 1 ? '~' : "'", 0xd8dce4, On.lit);
}

/** Whoever shows them in at the door with a lamp, and is the last one to go up. */
function warden(stage: Stage, left: number, foot: number, after: number, seed: number) {
  const gone = Math.max(0, after) * PACE;
  const { col, up, way, there } = paceOf(COMES - 3 + gone, 1, STAIRS + RUN + 1);
  const walks = gone > 0 && !there;
  const [at, row] = [left + Math.round(col), foot - Math.round(up)];
  folk(stage, seed * 256 + 200, at, row, { does: walks ? 'walks' : 'stands', step: stage.beat(5), shirt: COAT, way }); // prettier-ignore
  const swing = walks || there ? 0 : stage.beat(1.6) & 1;
  stage.set(at - 2, row - 1 - swing, '*', 0xfff2c0, On.lit);
  stage.glow((at - 1.5) * stage.wide, (row - 0.5 - swing) * stage.tall, 9 * stage.wide, 0xffb050, 0.5); // prettier-ignore
}

/** The water that gets into the lowest rooms, brown and with a swell. */
function water(stage: Stage, left: number, foot: number, cols: number, share: number) {
  if (share <= 0) return;
  for (let col = 0; col < cols; col++) {
    const swell = 0.35 * Math.sin(col * 0.35 - stage.time * 2.2);
    const high = share * (DEEP + 0.4) + swell * clamp(share * 3);
    for (let up = 0; up < Math.round(high); up++) {
      const surface = up === Math.round(high) - 1;
      const moves = stage.grain(col + stage.beat(3), up, 138);
      stage.set(left + col, foot - up, surface ? (moves < 0.5 ? '~' : '-') : moves < 0.6 ? '~' : '=', surface ? FOAM : dimmed(WATER, 0.2 * moves), On.lit); // prettier-ignore
    }
  }
}
