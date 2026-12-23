/**
 * What stands about where something is built (acts/building.ts): the heap it is built from, a
 * scaffold before the walls, a hoist on it and a derrick. What is high up is drawn that much
 * further up the screen, as if seen a little from the south.
 */
import type { SceneActOf, ScenePerson } from '@atlas/shared';
import { roundAt, type Footprint, type Wall } from './footprint';
import { noise } from './noise';
import { bust, person, type Shoulders } from './people';
import { clamp, dimmed, ease, leanOf, mix, type Ink, type Stage } from './stage';

export type Look = SceneActOf<'building'>['look'];

/** Rows from one floor of a scaffold to the next: planks, and room to stand on them. */
const FLOOR = 2;
/** The most floors it has, and how far from the wall it stands, in rows. */
const FLOORS = 3;
export const STANDS_OFF = 1.15;
/** A wall whose scaffold is seen from the front: one that looks this much to the south. */
const FACES = 0.25;
export const isFront = ({ ny }: Pick<Wall, 'ny'>) => ny > FACES;

/** How many floors the scaffold of a building gets. */
export const floorsOf = (stage: Stage, { deep }: Footprint) =>
  Math.round(clamp(deep / (stage.tall * 2.2), 1, FLOORS));

/** How many of them stand, `at` 0-1 through the work: they go up one by one, and come down so. */
export function floorsUp(floors: number, at: number, along = 0) {
  const up = Math.floor((at - 0.08 - 0.08 * along) / 0.13) + 1;
  const down = Math.floor((0.985 - 0.02 * along - at) / 0.03);
  return Math.round(clamp(Math.min(up, down), 0, floors));
}

/**
 * Poles and planks in front of the walls that face us, floor over floor, and behind them the wall
 * as high as it is by now.
 */
export function scaffold(stage: Stage, plan: Footprint, at: number, frame: Ink, stone: Ink) {
  const floors = floorsOf(stage, plan);
  const [pole, plank] = [mix(frame, 0xffffff, 0.25), dimmed(frame, 0.15)];
  const every = Math.max(6, Math.round(7 / stage.wide));
  for (const wall of plan.walls) {
    if (!isFront(wall)) continue;
    const out = stage.tall * STANDS_OFF;
    const [x, y] = [wall.x + wall.nx * out, wall.y + wall.ny * out];
    const [left, right] = [x, x + wall.dx * wall.long].sort((a, b) => a - b) as [number, number];
    const [first, last] = [Math.round(left / stage.wide), Math.round(right / stage.wide)];
    if (last - first < every / 2) continue;
    // Whole bays, so no two poles stand side by side.
    const bay = (last - first) / Math.max(1, Math.round((last - first) / every));
    for (let col = first; col <= last; col++) {
      const gone = clamp(((col + 0.5) * stage.wide - x) / (wall.dx || 1e-6), 0, wall.long);
      const foot = Math.floor((y + wall.dy * gone) / stage.tall);
      const along = (wall.from + gone) / plan.round;
      const up = floorsUp(floors, at, along);
      if (!up) continue;
      const post = Math.floor((col - first) / bay) !== Math.floor((col - first - 1) / bay);
      const built = ((at - 0.12 - 0.1 * along) / 0.4) * floors * FLOOR;
      for (let high = 0; high <= up * FLOOR; high++) {
        const planks = high && high % FLOOR === 0;
        if (post) stage.set(col, foot - high, planks ? '#' : 'H', pole);
        else if (planks) stage.set(col, foot - high, '=', plank);
        else if (high > built) stage.clear(col, foot - high);
        else stage.set(col, foot - high, high > built - 1 ? ':' : '%', dimmed(stone, 0.66));
      }
    }
  }
}

const PASSES: readonly Shoulders[] = ['##', '#\\', '\\/', '/#'];
/** Someone at work on a floor of it, at a place along the wall. */
export function scaffolder(
  stage: Stage,
  who: ScenePerson,
  own: number,
  foot: readonly [x: number, y: number],
  floor: number,
) {
  const step = stage.beat(2.2, stage.dice(own, 2)) & 3;
  const [col, row] = [Math.floor(foot[0] / stage.wide), Math.floor(foot[1] / stage.tall)];
  bust(stage, who, own, col, row - floor * FLOOR - 1, PASSES[step]!);
}

/** What a heap is made of: its characters from the light side to the shade, and its colors. */
const HEAPS: Readonly<Record<Look, { body: string; lit: Ink; dark: Ink }>> = {
  bamboo: { body: '#%&=', lit: 0xe8cc7a, dark: 0x6e5a2c },
  stone: { body: '#8%&', lit: 0xf0e2c6, dark: 0x6a5d4c },
  brick: { body: '#%&8', lit: 0xf08a5c, dark: 0x6e3422 },
  modern: { body: '#%&:', lit: 0xf2dca6, dark: 0x6b5a3c },
};
/** How broad a heap is at first, m, and the least it takes to know one, in characters. */
const HEAP = { broad: 11, least: 13 };
export const heapReach = (stage: Stage) => Math.max(HEAP.broad, HEAP.least * stage.wide) / 2;

/** What it is built of, thrown on a heap, of which `left` 0-1 is still there. */
export function heap(stage: Stage, look: Look, x: number, y: number, left: number) {
  const { body, lit, dark } = HEAPS[look];
  const half = (heapReach(stage) / stage.wide) * Math.sqrt(left);
  const high = Math.round((half * 2) / 3);
  const [middle, foot] = [Math.round(x / stage.wide), Math.round(y / stage.tall) + 2];
  for (let up = -1; up <= high; up++) {
    // Its top is round and its foot runs out.
    const reach = half * (1 - (Math.max(0, up) / (high + 0.4)) ** 1.4) + (up < 0 ? 1 : 0);
    for (let col = Math.round(-reach); col <= reach; col++) {
      const grain = stage.grain(middle + col, foot - up, 81);
      if (up < 0) {
        stage.set(middle + col, foot + 1, grain > 0.5 ? '.' : ' ', dark);
        continue;
      }
      if (Math.abs(col) > reach - 1 && grain > 0.7) continue;
      const light = clamp(0.62 - (0.6 * col) / half + 0.4 * (up / high - 0.4) + 0.3 * (grain - 0.5)); // prettier-ignore
      const glyph = body[Math.floor((1 - light) * (body.length - 0.01))]!;
      stage.set(middle + col, foot - up, glyph, mix(dark, lit, light));
    }
  }
}

/** What waits beside the heap: poles in a stack, cut stones, or a drum that mixes concrete. */
export function stack(stage: Stage, look: Look, x: number, y: number, left: number) {
  const [col, row] = [Math.round(x / stage.wide), Math.round(y / stage.tall)];
  const { lit, dark } = HEAPS[look];
  if (look === 'modern') {
    const turn = stage.beat(5) & 3;
    ['/###\\', '(###)', '\\###/'].forEach((line, up) =>
      [...line].forEach((glyph, i) => {
        const blade = i > 0 && i < 4 && (i - 1 + up + turn) % 4 === 0;
        stage.set(col - 2 + i, row - 1 + up, blade ? '=' : glyph, blade ? 0xffffff : 0xff9a3a);
      }),
    );
    stage.set(col - 1, row + 2, 'O', 0xa8b0be);
    stage.set(col + 1, row + 2, 'O', 0xa8b0be);
    return;
  }
  const [long, high] = look === 'bamboo' ? [9, 3] : [8, 3];
  for (let up = 0; up < Math.ceil(high * left); up++)
    for (let i = up; i < long - up; i++) {
      const joint = look === 'bamboo' ? i === up || i === long - up - 1 : (i + up * 2) % 4 === 3;
      const glyph = look === 'bamboo' ? (joint ? 'O' : '=') : joint ? '|' : '#';
      stage.set(col - (long >> 1) + i, row + 1 - up, glyph, mix(lit, dark, joint ? 0.45 : 0.12 * (high - up))); // prettier-ignore
    }
}

/** A rope over a wheel on the top floor: up it goes with a load, and down again without one. */
export function hoist(stage: Stage, plan: Footprint, at: number, time: number, ink: Ink) {
  const floors = floorsOf(stage, plan);
  const front = plan.walls.filter(isFront).sort((a, b) => b.long - a.long)[0];
  if (!front) return;
  const along = front.from + front.long * 0.5;
  if (floorsUp(floors, at, along / plan.round) < floors) return;
  const foot = roundAt(plan, along, stage.tall * (STANDS_OFF + 1));
  const [col, row] = [Math.floor(foot.x / stage.wide), Math.floor(foot.y / stage.tall)];
  const top = row - floors * FLOOR - 2;
  const turn = (time / 3.2) % 1;
  // A pull at a time.
  const pulls = Math.min(1, (Math.floor(turn * 8) + ease(0, 0.6, (turn * 8) % 1)) / 5);
  const share = turn < 0.68 ? pulls : 1 - ease(0.68, 0.95, turn);
  const load = Math.round(row - 1 - share * (row - top - 2));
  for (let up = top; up < row; up++) stage.set(col, up, up === top ? '@' : '|', up === top ? 0xf4f0e0 : 0xb8a47c); // prettier-ignore
  if (turn < 0.68)
    [...'[#]'].forEach((glyph, i) => stage.set(col - 1 + i, load, glyph, i === 1 ? ink : 0xe8dcc0));
  else stage.set(col, load, 'U', 0xe8dcc0);
}

/** How long the derrick takes to fetch a load and to come back for the next, s. */
const FETCHES = 7;
/** How high the end of its boom is over the ground, in rows. */
const TIP = 13;
const STEEL: Ink = 0xffb52e;

/**
 * A mast with a boom that swings what hangs from it from a heap over to the building; `up` 0-1:
 * how much of it stands.
 */
export function derrick(
  stage: Stage,
  foot: readonly [number, number],
  from: readonly [number, number],
  to: readonly [number, number],
  time: number,
  up: number,
  load: Ink,
) {
  if (up <= 0.02) return;
  const { tall, wide } = stage;
  const turn = (time / FETCHES) % 1;
  const swing = ease(0.12, 0.42, turn) - ease(0.6, 0.92, turn);
  // What hangs from it swings on a little when it stops.
  const sways =
    1.4 * wide * Math.sin(time * 2.4) * (ease(0.1, 0.3, turn) - 0.6 * ease(0.5, 0.9, turn));
  // It turns about its mast: over the near side, not through it.
  const [a, b] = [from, to].map(([x, y]) => [x - foot[0], y - foot[1]] as const) as [readonly [number, number], readonly [number, number]]; // prettier-ignore
  const long = (Math.hypot(...a) + (Math.hypot(...b) - Math.hypot(...a)) * swing) * (0.3 + 0.7 * up); // prettier-ignore
  const [start, end] = [Math.atan2(a[1], a[0]), Math.atan2(b[1], b[0])];
  const way = ((((end - start) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
  const angle = start + way * swing;
  const under: [number, number] = [foot[0] + Math.cos(angle) * long, foot[1] + Math.sin(angle) * long]; // prettier-ignore
  const tip: [number, number] = [under[0], under[1] - TIP * tall * up];
  const mast: [number, number] = [foot[0], foot[1] - TIP * 0.62 * tall * up];

  // Its shadow, and the load that it lets down at both ends of its way.
  const hangs = TIP * up * (0.42 + 0.5 * Math.max(ease(0.16, 0, turn), ease(0.42, 0.5, turn) - ease(0.5, 0.58, turn), ease(0.9, 1, turn))); // prettier-ignore
  const hook: [number, number] = [tip[0] + sways, tip[1] + hangs * tall];
  stage.line(tip, hook, 0xc9ccd4, { glyph: '|' });
  stage.line(mast, tip, dimmed(STEEL, 0.45));
  stage.line(foot, tip, STEEL, { glyph: 'X' });
  stage.line([foot[0] + wide, foot[1]], [tip[0] + wide, tip[1]], dimmed(STEEL, 0.3), {
    glyph: leanOf(tip[0] - foot[0], tip[1] - foot[1]),
  });
  stage.line(foot, mast, mix(STEEL, 0xffffff, 0.25), { glyph: 'H' });
  const [col, row] = [Math.round(foot[0] / wide), Math.floor(foot[1] / tall)];
  [...'/###\\'].forEach((glyph, i) => stage.set(col - 2 + i, row + 1, glyph, dimmed(STEEL, 0.15)));
  stage.mark(...tip, '@', 0xffffff);
  const [hc, hr] = [Math.floor(hook[0] / wide), Math.floor(hook[1] / tall)];
  if (turn > 0.02 && turn < 0.5)
    ['/^\\', '###', '###'].forEach((line, down) =>
      [...line].forEach((glyph, i) =>
        stage.set(hc - 1 + i, hr + down, glyph, down ? load : 0xe8e2d0),
      ),
    );
  else stage.set(hc, hr, 'J', 0xe8e2d0);
}

/** Two who go to and fro between the heap and the walls, laden on the way there. */
export function carriers(
  stage: Stage,
  who: ScenePerson,
  from: readonly [number, number],
  to: readonly [number, number],
  time: number,
  seed: number,
  count: number,
) {
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
  const long = Math.hypot(dx, dy) || 1;
  const lap = (2 * long) / 2.6;
  for (let n = 0; n < count; n++) {
    const turn = (time / lap + n / count) % 1;
    const there = turn < 0.5;
    const share = there ? turn * 2 : 2 - turn * 2;
    // They keep to the right of each other.
    const aside = (there ? 1 : -1) * stage.wide * 1.6;
    const [x, y] = [from[0] + dx * share - (dy / long) * aside, from[1] + dy * share + (dx / long) * aside * 0.8]; // prettier-ignore
    person(stage, who, seed * 512 + 300 + n, x, y, Math.atan2(there ? dy : -dy, there ? dx : -dx), {
      walks: stage.beat(4, n / count) & 3,
      small: true,
      ...(there && { with: 'bundle' }),
    });
  }
}

/** Rows that what is left of a tower still stands high, for each of its columns. */
const STUMP = 1.6;
/**
 * What is left of a tower: brickwork that is broken off at the top, with an arched window in it on
 * each floor, and weeds that have settled up there.
 */
export function stump(stage: Stage, plan: Footprint, stone: Ink, seed: number) {
  const { wide, tall } = stage;
  const half = Math.max(3, Math.round((plan.reach * 0.6) / wide));
  const [middle, foot] = [Math.round(plan.x / wide), Math.round((plan.y + plan.reach * 0.5) / tall)]; // prettier-ignore
  const high = Math.round(half * 2 * STUMP);
  for (let col = -half - 1; col <= half + 1; col++) {
    const out = Math.abs(col) > half;
    const broken = Math.round(2.6 * stage.dice(col + 40, seed + 91) + 0.22 * (col + half));
    const top = out ? 0 : high - broken;
    for (let up = 0; up <= top + 1; up++) {
      const [c, r] = [middle + col, foot - up];
      const grain = stage.grain(c, r, 93);
      if (up > top) {
        if (!out) stage.set(c, r, grain > 0.45 ? '"' : ' ', 0x6fae4a);
        continue;
      }
      // Round, so it falls off to its right side.
      const light = clamp(0.66 - 0.5 * (col / half) + 0.24 * (grain - 0.5));
      const storey = up % 5;
      const window = Math.abs(col) <= 1 && (storey === 2 || storey === 3) && up < top - 1;
      if (window) {
        if (storey === 3 && col) stage.set(c, r, col < 0 ? '/' : '\\', mix(0x4a2416, stone, 0.8));
        else stage.clear(c, r);
        continue;
      }
      const course = storey === 0 && up > 0;
      stage.set(c, r, out ? '%' : course ? '=' : grain > 0.72 ? '%' : '#', mix(0x4a2416, course ? 0xffd0a8 : stone, light)); // prettier-ignore
    }
  }
}

/**
 * The walls of a ruin: rows that they still stand high at the most, columns from window to window,
 * m of one that stand or fell together, and how much of them is gone, 0-1.
 */
const SHELL = { high: 7, windows: 7, stretch: 13, gone: 0.4 };
/** Walls without a roof, broken off along the top, with nothing behind their windows. */
export function shell(stage: Stage, plan: Footprint, stone: Ink, seed: number) {
  const { high, windows, stretch, gone: lost } = SHELL;
  // What is nearer to us stands in front of what is behind it.
  for (const wall of [...plan.walls].sort((a, b) => a.y + a.dy * a.long - b.y - b.dy * b.long)) {
    const ends = [wall.x, wall.x + wall.dx * wall.long].sort((a, b) => a - b) as [number, number];
    const [first, last] = ends.map((x) => Math.round(x / stage.wide)) as [number, number];
    const front = isFront(wall);
    for (let col = first; col <= last; col++) {
      const gone = clamp(((col + 0.5) * stage.wide - wall.x) / (wall.dx || 1e-6), 0, wall.long);
      const left = noise((wall.from + gone) / stretch, seed, 97) - lost;
      if (left < 0) continue;
      const foot = Math.floor((wall.y + wall.dy * gone) / stage.tall);
      // It slopes down to where it is gone.
      const top = Math.round(high * clamp(left * 5) - 0.9 * stage.dice(col, seed + 98));
      const pane = (((col - first) % windows) + windows) % windows;
      for (let up = 0; up <= top; up++) {
        const window = pane > 2 && pane < 5 && up > 1 && up < 5;
        if (window) {
          stage.clear(col, foot - up);
          continue;
        }
        const grain = stage.grain(col, foot - up, 99);
        const sill = up === 5 || up === 1;
        const shade = (front ? 0.02 : 0.42) + 0.24 * grain;
        stage.set(col, foot - up, up === top ? '%' : sill ? '=' : '#', dimmed(stone, shade));
      }
    }
  }
}

/** A winding stair: rows high, columns to each side, and how far it turns from step to step. */
const STAIR = { high: 17, reach: 5.4, turn: 0.5 };
/** One that stands on its own, where the floors that it led to are gone. */
export function stair(stage: Stage, x: number, y: number) {
  const [middle, foot] = [Math.round(x / stage.wide), Math.round(y / stage.tall)];
  const { high, reach, turn } = STAIR;
  for (let up = 0; up < high; up++) {
    const [out, near] = [Math.cos(up * turn) * reach, Math.sin(up * turn)];
    const end = Math.round(out);
    // The steps that come toward us are in the light, those on its far side are not.
    const ink = mix(0x5c4a34, 0xfff0d0, 0.5 + 0.5 * near);
    for (let col = Math.min(0, end); col <= Math.max(0, end); col++)
      stage.set(middle + col, foot - up, near > 0 ? '#' : '=', ink);
    // Its post, and a rail over the end of each step.
    if (near < 0.3) stage.set(middle, foot - up, 'H', 0xe8d4a8);
    if (Math.abs(end) > 1)
      stage.set(middle + end + Math.sign(end), foot - up - 1, near > 0 ? '|' : ':', ink);
  }
}

/** m from a place to the nearest wall, below 0 inside. */
function gapTo({ walls }: Footprint, x: number, y: number) {
  let near = Infinity;
  let within = false;
  for (const { x: ax, y: ay, dx, dy, long } of walls) {
    const gone = clamp((x - ax) * dx + (y - ay) * dy, 0, long);
    near = Math.min(near, Math.hypot(ax + dx * gone - x, ay + dy * gone - y));
    const by = ay + dy * long;
    if (ay > y !== by > y && x < ax + (dx / dy) * (y - ay)) within = !within;
  }
  return within ? -near : near;
}
/** Where a heap lies if nobody says: near the walls, to the lower left before any other side. */
export function besides(stage: Stage, plan: Footprint): [number, number] {
  const room = heapReach(stage) + stage.tall * 3.4;
  const at = (turn: number): [number, number] => {
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    let far = 0;
    while (far < plan.reach * 2 + room && gapTo(plan, plan.x + cos * far, plan.y + sin * far) < room) far += stage.wide; // prettier-ignore
    return [plan.x + cos * far, plan.y + sin * far];
  };
  return at(Math.PI * 0.78);
}
/** The place on the walls that is the nearest to one, `out` m from them. */
export function nearest(
  plan: Footprint,
  [x, y]: readonly [number, number],
  out: number,
): [number, number] {
  // prettier-ignore
  let [best, near] = [[x, y] as [number, number], Infinity];
  for (const { x: ax, y: ay, dx, dy, nx, ny, long } of plan.walls) {
    const gone = clamp((x - ax) * dx + (y - ay) * dy, long * 0.2, long * 0.8);
    const [px, py] = [ax + dx * gone, ay + dy * gone];
    const off = Math.hypot(px - x, py - y);
    if (off < near) [best, near] = [[px + nx * out, py + ny * out], off];
  }
  return best;
}
