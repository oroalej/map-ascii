/**
 * What stands about where something is built (acts/building.ts), seen from above: the heap it is
 * built from, what waits beside that, a derrick, and a stair that is left of a building.
 */
import type { SceneActOf, ScenePerson } from '@atlas/shared';
import { carve, type Dot } from './crafts';
import type { Footprint } from './footprint';
import { noise } from './noise';
import { person, roomOf } from './people';
import { clamp, dimmed, ease, mix, type Ink, type Stage } from './stage';

export type Look = SceneActOf<'building'>['look'];

/** What a heap is made of: its characters from the light side to the shade, and its colors. */
const HEAPS: Readonly<Record<Look, { body: string; lit: Ink; dark: Ink }>> = {
  bamboo: { body: '#%&=', lit: 0xe8cc7a, dark: 0x6e5a2c },
  stone: { body: '#8%&', lit: 0xf0e2c6, dark: 0x6a5d4c },
  brick: { body: '#%&8', lit: 0xf08a5c, dark: 0x6e3422 },
  modern: { body: '#%&:', lit: 0xf2dca6, dark: 0x6b5a3c },
};
/** How far a heap reaches from its middle at first, m. */
export const HEAP = 3.6;

/** What it is built of, thrown on a round heap, of which `left` 0-1 is still there. */
export function heap(stage: Stage, look: Look, x: number, y: number, left: number) {
  const { body, lit, dark } = HEAPS[look];
  const reach = HEAP * Math.sqrt(left);
  carve(
    stage,
    { x, y, angle: 0 },
    [reach * 2.2, reach * 2.2],
    (u, v) => {
      const far = Math.hypot(u, v) / reach;
      // Its edge runs out in single pieces.
      const grain = noise(u * 2.3, v * 2.3, 81);
      if (far > 0.75 + 0.5 * grain) return undefined;
      const light = clamp(0.55 - (0.4 * u + 0.5 * v) / reach + 0.6 * (grain - 0.5));
      return [body[Math.floor((1 - light) * (body.length - 0.01))]!, mix(dark, lit, light)];
    },
    { flat: true },
  );
}

/** Poles in a bundle and cut stones in rows, m, and the drum that concrete is mixed in. */
const POLES = [6, 1.4] as const,
  STONES = [3.2, 2.4] as const,
  MIXER = 1.1;
/** What waits beside the heap; there is less of it the less is `left`. */
export function stack(stage: Stage, look: Look, x: number, y: number, left: number) {
  const { lit, dark } = HEAPS[look];
  const pose = { x, y, angle: 0 };
  if (look === 'modern') {
    const turn = stage.time * 2;
    const at = (u: number, v: number): Dot | undefined => {
      if (Math.hypot(u, v) > MIXER) return undefined;
      const blade = Math.abs(Math.sin(Math.atan2(v, u) - turn)) < 0.4;
      return blade ? ['=', 0xffffff] : ['#', 0xff9a3a];
    };
    return carve(stage, pose, [MIXER * 2, MIXER * 2], at);
  }
  const [long, broad] = look === 'bamboo' ? POLES : STONES;
  carve(stage, pose, [long, broad * left], (u, v) => {
    if (look === 'bamboo') return [Math.abs(u) > long * 0.44 ? 'O' : '=', mix(lit, dark, noise(9, v * 4, 82) * 0.5)]; // prettier-ignore
    const joint = (u + 40 + (Math.floor(v + 9) & 1) * 0.6) % 1.2 < 0.3;
    return [joint ? '|' : '#', mix(lit, dark, joint ? 0.5 : 0.1)];
  });
}

/** How long the derrick takes to fetch a load and to come back for the next, s. */
const FETCHES = 7;
/** How far its boom reaches back over its foot, how large that and a load are, m. */
const BACK = 3,
  FOOT = 2,
  LOAD = 1.5;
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
  const turn = (time / FETCHES) % 1;
  const swing = ease(0.12, 0.42, turn) - ease(0.6, 0.92, turn);
  // It turns about its mast: over the near side, not through it.
  const [a, b] = [from, to].map(([x, y]) => [x - foot[0], y - foot[1]] as const) as [readonly [number, number], readonly [number, number]]; // prettier-ignore
  const long = (Math.hypot(...a) + (Math.hypot(...b) - Math.hypot(...a)) * swing) * (0.3 + 0.7 * up); // prettier-ignore
  const [start, end] = [Math.atan2(a[1], a[0]), Math.atan2(b[1], b[0])];
  const way = ((((end - start) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
  const angle = start + way * swing;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const tip = [foot[0] + cos * long, foot[1] + sin * long] as const;
  stage.line([foot[0] - cos * BACK, foot[1] - sin * BACK], foot, dimmed(STEEL, 0.4), {
    glyph: '#',
  });
  // A lattice, so every other character of it is an X.
  stage.line(foot, tip, dimmed(STEEL, 0.25));
  const steps = Math.floor(long / stage.wide / 2);
  for (let i = 0; i <= steps; i++) {
    const share = i / Math.max(1, steps);
    stage.mark(foot[0] + cos * long * share, foot[1] + sin * long * share, 'X', STEEL);
  }
  carve(stage, { x: foot[0], y: foot[1], angle: 0 }, [FOOT, FOOT], () => ['#', STEEL]);
  // What hangs from it swings on a little when it stops.
  const sways = 0.6 * Math.sin(time * 2.4) * (ease(0.1, 0.3, turn) - 0.6 * ease(0.5, 0.9, turn));
  const hook = { x: tip[0] - sin * sways, y: tip[1] + cos * sways, angle: 0 };
  if (turn > 0.02 && turn < 0.5) carve(stage, hook, [LOAD, LOAD], () => ['#', load]);
  else stage.mark(hook.x, hook.y, 'o', 0xe8e2d0);
}

/** Some who go to and fro between the heap and the walls, laden on the way there. */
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
  const lap = (2 * long) / 1.6;
  const room = roomOf(stage);
  for (let n = 0; n < count; n++) {
    const turn = (time / lap + n / count) % 1;
    const there = turn < 0.5;
    const share = there ? turn * 2 : 2 - turn * 2;
    // They keep to the right of each other.
    const aside = (there ? 1 : -1) * 0.5;
    const [x, y] = [from[0] + dx * share - (dy / long) * aside * room[0], from[1] + dy * share + (dx / long) * aside * room[1]]; // prettier-ignore
    person(stage, who, seed * 512 + 300 + n, x, y, Math.atan2(there ? dy : -dy, there ? dx : -dx), {
      walks: stage.beat(4, n / count) & 3,
      ...(there && { with: 'bundle' }),
    });
  }
}

/** A winding stair: how far it reaches from its post, m, and how many steps a turn of it has. */
const STAIR = { reach: 1.7, steps: 12 };
/** One that stands on its own, where the floors that it led to are gone: from above a fan of steps. */
export function stair(stage: Stage, x: number, y: number) {
  const { reach, steps } = STAIR;
  carve(
    stage,
    { x, y, angle: 0 },
    [reach * 2, reach * 2],
    (u, v) => {
      if (Math.hypot(u, v) > reach) return undefined;
      const step = Math.floor((Math.atan2(v, u) / (2 * Math.PI) + 0.5) * steps);
      return [step & 1 ? '#' : '=', mix(0x5c4a34, 0xfff0d0, (step + 1) / steps)];
    },
    { flat: true },
  );
  stage.mark(x, y, '@', 0xe8d4a8);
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
/** How much room there is between a heap and the walls, m. */
const CLEAR = 5;
/** Where a heap lies if nobody says: near the walls, to the lower left before any other side. */
export function besides(plan: Footprint): [number, number] {
  const room = HEAP + CLEAR;
  const [cos, sin] = [Math.cos(Math.PI * 0.78), Math.sin(Math.PI * 0.78)];
  let far = 0;
  while (far < plan.reach * 2 + room && gapTo(plan, plan.x + cos * far, plan.y + sin * far) < room) far += 1; // prettier-ignore
  return [plan.x + cos * far, plan.y + sin * far];
}
/** The place on the walls that is the nearest to one, `out` m from them. */
export function nearest(
  plan: Footprint,
  [x, y]: readonly [number, number],
  out: number,
): [number, number] {
  let [best, near] = [[x, y] as [number, number], Infinity];
  for (const { x: ax, y: ay, dx, dy, nx, ny, long } of plan.walls) {
    const gone = clamp((x - ax) * dx + (y - ay) * dy, long * 0.2, long * 0.8);
    const [px, py] = [ax + dx * gone, ay + dy * gone];
    const off = Math.hypot(px - x, py - y);
    if (off < near) [best, near] = [[px + nx * out, py + ny * out], off];
  }
  return best;
}
