/**
 * Cattle on a large field (SPEC.md §4 "Open country"): loosely together they eat their way along a line
 * through its middle and back, a step at a time. By night and in a storm they lie where they were.
 *
 * Where they are is a sum over the clock; only a click is remembered.
 */
import type { Ground, Spot } from '../../fields/land';
import { answered, COW, cowOn } from '../../fields/crews/cow';
import { hailReach } from '../../fields/scene';
import { drawSeedOf, sample } from '../../life/random';
import type { VisibleAgent } from '../../life/simulate';
import { apart, mod } from '../../math';
import { inside } from '../../wildlife/plane';
import type { LngLat, Wild, WildScene } from '../../wildlife/scene';
import { around, insideOf } from '../sheet';
import { atWork, tillClock } from '../tilled/lands';
import { alongLine, lengthsOf, off } from '../ways';

const HERD = {
  /** How far apart they stand, m, so that a herd of n is `apart * sqrt(n)` across. */
  apart: 3.4,
  /** How fast it gets on while it eats, m/s; and how far a step takes one, m, and how fast. */
  pace: 0.035,
  step: 0.7,
  goes: 0.4,
  /** How far each may head off the way of the herd, radians. */
  strays: 0.7,
  /** The line has so many corners, at least so far from each other, m. */
  corners: 5,
  leg: 30,
  /** More than so many go in herds of their own, each at its own end of the field. */
  most: 14,
} as const;
const Dice = { corner: 611, step: 612, heads: 613 } as const;
/** A herd fills a circle by this angle from one of them to the next, and none stands on another. */
const GOLDEN = 2.39996;

export type Herd = { seed: number; cows: number; line: readonly Spot[]; far: Float64Array };

/** All of a field's: of several, each keeps to its share of the field's longer side. */
export function herdsOf(ring: readonly Spot[], cows: number, seed: number): Herd[] {
  const count = Math.ceil(cows / HERD.most);
  return Array.from({ length: count }, (_, i) =>
    herdOf(ring, Math.floor((cows + i) / count), i ? drawSeedOf(seed, i) : seed, [
      i / count,
      (i + 1) / count,
    ]),
  );
}
export function herdOf(
  ring: readonly Spot[],
  cows: number,
  seed: number,
  [from, to] = [0, 1],
): Herd {
  const room = HERD.apart * Math.sqrt(cows) + 3;
  let [x0, y0, x1, y1] = around(ring);
  const [wide, tall] = [x1 - x0, y1 - y0];
  // So far from the next herd's share as well.
  const [by, more] = [from ? room : 0, to < 1 ? room : 0];
  if (wide > tall) [x0, x1] = [x0 + from * wide + by, x0 + to * wide - more];
  else [y0, y1] = [y0 + from * tall + by, y0 + to * tall - more];
  const line: Spot[] = [];
  const free = ([x, y]: Spot) => insideOf(ring, x, y) >= room;
  // Straight from one to the next, it keeps off the edge as well.
  const reaches = (a: Spot, b: Spot) => {
    const n = Math.ceil(apart(a, b) / 6);
    return Array.from({ length: n }, (_, i): Spot => [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n]).every(free); // prettier-ignore
  };
  for (let i = 0; i < 160 && line.length < HERD.corners; i++) {
    const at: Spot = [x0 + (x1 - x0) * sample(seed, 2 * i, Dice.corner), y0 + (y1 - y0) * sample(seed, 2 * i + 1, Dice.corner)]; // prettier-ignore
    const last = line.at(-1);
    if (free(at) && (!last || (apart(last, at) > HERD.leg && reaches(last, at)))) line.push(at);
  }
  // A field too small for them has them all in its middle.
  if (!line.length) line.push([(x0 + x1) / 2, (y0 + y1) / 2]);
  // There, and back the same way.
  const way = [...line, ...line.slice(0, -1).reverse()];
  if (way.length === 1) way.push(way[0]!);
  return { seed, cows, line: way, far: lengthsOf(way) };
}

/** Where one of them is at a moment of the herd's clock, s, and which way it heads. */
export function cowAt({ seed, cows, line, far }: Herd, i: number, time: number) {
  const id = drawSeedOf(seed, i);
  // A step, and then it stays there for a while; no two at the same time.
  const phase = sample(id, 0, Dice.step);
  const at = (time * HERD.pace) / HERD.step + phase;
  const steps = Math.floor(at);
  const into = Math.min(1, ((at - steps) * HERD.goes) / HERD.pace);
  const gone = (steps - 1 + into - phase) * HERD.step;
  const long = far.at(-1)!;
  const on = alongLine(line, far, long && mod(gone, long));
  const turn = GOLDEN * (i + 0.5) + seed;
  const out = HERD.apart * Math.sqrt(i + 0.5) * (0.85 + 0.3 * sample(id, 1, Dice.step));
  const heads = Math.atan2(on.way[1], on.way[0]) + (sample(id, 0, Dice.heads) - 0.5) * 2 * HERD.strays; // prettier-ignore
  return {
    id,
    at: [on.at[0] + Math.cos(turn) * out, on.at[1] + Math.sin(turn) * out] as Spot,
    way: [Math.cos(heads), Math.sin(heads)] as Spot,
    moves: into < 1 && long > 0 && i < cows,
  };
}

export class Herds {
  private poked: LngLat | undefined;
  /** When each was clicked, s. */
  private readonly clicked = new Map<number, number>();

  constructor(private readonly ground: Ground) {}

  update(scene: WildScene, herds: readonly Herd[]): Wild {
    const { clock, wide, minutes, bounds, storm, time, midnight } = scene;
    const { ground, clicked } = this;
    const click = this.poked && ground.meters(this.poked);
    this.poked = undefined;
    for (const [id, at] of clicked) if (clock < at || clock > at + COW.minds) clicked.delete(id);
    if (wide > COW.far) return {};
    const out = !storm && atWork(minutes);
    const now = tillClock(time, minutes, midnight);
    const added: VisibleAgent[] = [];
    let nearest = hailReach(wide) + 0.8,
      hit: number | undefined;
    for (const herd of herds)
      for (let i = 0; i < Math.max(2, Math.ceil(herd.cows * Math.min(1, scene.crowd))); i++) {
        const { id, at, way, moves } = cowAt(herd, i, now);
        const [lng, lat] = ground.lngLat(at);
        if (!inside(bounds, [lng, lat], 4)) continue;
        const far = click ? apart(at, click) : Infinity;
        if (far < nearest) [nearest, hit] = [far, id];
        const place = { lng, lat, ahead: ground.lngLat(off(at, way, 1)) };
        added.push(cowOn(place, { id, clock, out, moves: moves && out, looks: clicked.has(id) }));
      }
    if (hit !== undefined) clicked.set(hit, clock);
    return {
      added: added.map((cow) => {
        const at = clicked.get(cow.drawSeed!);
        return at === undefined ? cow : answered(cow, at, minutes);
      }),
    };
  }
  poke(at: LngLat) {
    this.poked = at;
  }
  clear() {
    this.poked = undefined;
    this.clicked.clear();
  }
}
