/**
 * Who rebuilds a street, and with what (SPEC.md §4 "Street works"): cones along the lanes that are
 * closed, an excavator on either side that digs the trench for the cables and later fills it, those who
 * lay the ducts and the tiles, and a neighbor who looks on. All of it goes by the day and the clock
 * alone (life/rebuilding/plan.ts), and only on the block that they are at.
 */
import type { Ground, Spot } from '../../fields/land';
import type { VisibleAgent } from '../../life/simulate';
import type { StreetWork, WorksThing } from '../../life/street-works';
import { REBUILD, type Works } from '../../life/rebuilding/plan';
import { Paint } from '../../life/vehicles';
import type { LngLat, Troop, Wild, WildScene } from '../../wildlife/scene';
import { Crew, CREW, turnedInto } from '../crew';
import { besideWay } from '../roadwork/layout';
import { atWork, tillClock } from '../tilled/lands';
import type { Street } from './index';

/** Places are m behind where they dig, and from the curb out: over the street that is less than 0. */
export const REBUILDERS = {
  /** A cone every so many m along the closed lane, just inside of it, every other one with a lamp; and a barrier across it at both ends. */
  cones: { every: 7, off: -2.85, in: 4 },
  /** An excavator stands ahead of what it digs, so far, and needs so much of the block; it swings from there to its heap. */
  digger: { ahead: 3, off: -1.7, room: 9, digs: [1.8, -1.8], heap: [-0.4, 1] },
  /** Of one swing, s: it scrapes, turns, tips, and turns back. */
  swing: { digs: 3.2, turns: 1.9, tips: 1.1 },
  things: [
    ['bars', 19, 0.7, 5, 1, 'Cable ducts'],
    ['sand', 47, 1.6, 2.6, 2, 'Sand'],
    ['blocks', 53, 1.8, 2, 1.4, 'Paving tiles'],
  ],
  hands: [
    { at: [13, -0.4], faces: [0.3, -1], work: 'rake', seconds: 2.2, label: 'Lays cable ducts' },
    { at: [24, -1.8], faces: [1, 0], work: 'hammer', seconds: 1.3, label: 'Joins cable ducts' },
    { at: [43, -0.5], faces: [-0.2, -1], work: 'dig', seconds: 2.4, label: 'Fills the trench' },
    { at: [55, 1], faces: [1, 0.2], work: 'hammer', seconds: 0.9, label: 'Lays tiles' },
    { at: [7, 0.6], faces: [-1, -0.6], work: 'note', seconds: 3, label: 'Foreman' },
  ],
  neighbor: { at: [3, 2.2], leaves: 0.2 },
  shows: { every: 23, lasts: 2.8 },
  wonders: { every: 17, lasts: 2.8 },
} as const satisfies {
  things: readonly (readonly [WorksThing['kind'], number, number, number, number, string])[];
  hands: readonly { at: Spot; faces: Spot; work: StreetWork; seconds: number; label: string }[];
  [more: string]: unknown;
};
const MOODS = {
  crew: ['working', 'thumbs', 'hot', 'working', 'happy'],
  neighbors: ['rebuilding', 'curious', 'rebuilding', 'thumbs'],
} as const;
const TAG = 0x8ce1;

/** Where an excavator's bucket is between what it digs (0) and its heap (1), and whether it is full, `clock` s on. */
export function swingAt(clock: number): { over: number; full: boolean } {
  const { digs, turns, tips } = REBUILDERS.swing;
  const at = clock % (digs + tips + 2 * turns);
  const ease = (t: number) => t * t * (3 - 2 * t);
  if (at < digs) return { over: 0, full: at > 0.7 * digs };
  if (at < digs + turns) return { over: ease((at - digs) / turns), full: true };
  if (at < digs + turns + tips) return { over: 1, full: at < digs + turns + 0.4 * tips };
  return { over: 1 - ease((at - digs - turns - tips) / turns), full: false };
}

export class Rebuilders implements Troop {
  readonly today = true;
  private readonly all: readonly { street: Street; crew: Crew }[];

  constructor(
    streets: readonly Street[],
    private readonly ground: Ground,
    private readonly works: (street: Street) => Works | undefined,
  ) {
    this.all = streets.map((street, i) => ({ street, crew: new Crew(ground, TAG + 2 * i) }));
  }

  update(scene: WildScene): Wild {
    const { wide, bounds } = scene;
    const [west, north] = this.ground.meters([bounds[0], bounds[3]]);
    const [east, south] = this.ground.meters([bounds[2], bounds[1]]);
    const added = this.all.flatMap(({ street, crew }) => {
      const { box } = street;
      const near = wide <= CREW.far && box[0] < east && box[2] > west && box[1] < south && box[3] > north; // prettier-ignore
      crew.begin(scene, near);
      const works = near ? this.works(street) : undefined;
      if (works?.block) this.builds(street, works, crew, scene);
      return crew.added;
    });
    return added.length ? { added } : {};
  }

  private builds(street: Street, { block, front }: Works, crew: Crew, scene: WildScene) {
    const { way, room, mouth } = street;
    const { time, minutes, midnight, storm } = scene;
    const { from, to } = block!;
    const { cones, digger, things, hands, neighbor } = REBUILDERS;
    const half = street.street.wide / 2;
    const busy = atWork(minutes) && !storm;
    const clock = tillClock(time, minutes, midnight);
    const [workers, neighbors]: VisibleAgent[][] = [[], []];
    for (const side of [-1, 1]) {
      /** So far along the street and out from its curb, facing along it. */
      const at = (along: number, off: number) => besideWay(way, along, side * (half + off));
      const free = (along: number, off: number) => along > from + 1 && along < to - 1 && !mouth(along, side) && off < room(along, side) + 0.4; // prettier-ignore
      const [first, last] = [from + cones.in, to - cones.in];
      const many = Math.max(1, Math.round((last - first) / cones.every));
      for (let i = 0; i <= many; i++) {
        const along = first + ((last - first) * i) / many;
        if (mouth(along, side, 0)) continue;
        crew.thing(at(along, cones.off), { kind: 'cone', length: 0.5, width: 0.5, ...(i % 2 ? {} : { lamp: true }) }, 'Traffic cone'); // prettier-ignore
      }
      for (const along of [first, last])
        crew.thing(at(along, -REBUILD.lane / 2 + 0.1), { kind: 'barrier', length: 0.3, width: REBUILD.lane - 0.6 }, 'Barrier'); // prettier-ignore
      for (const [kind, back, off, length, width, name] of things)
        if (free(front - back, off + width / 2 - 0.4))
          crew.thing(at(front - back, off), { kind, length, width, amount: 0.7 }, name);

      // Once all of the trench is open, it fills where the ducts lie.
      const digs = front + digger.ahead < to - 3;
      const machine = digs
        ? front + digger.ahead
        : Math.min(front - REBUILD.fills, to - digger.room);
      if (machine > from + digger.room && !mouth(machine, side, 3)) {
        const { at: middle, way: on } = at(machine, digger.off);
        const { over, full } = swingAt(clock + (side < 0 ? 0 : 4.1));
        const [hole, heap] = [digger.digs, digger.heap].map(([back, off]) => at(machine - digger.ahead - back, off).at); // prettier-ignore
        const [a, b] = digs ? [hole!, heap!] : [heap!, hole!];
        const to_: Spot = [a[0] + (b[0] - a[0]) * over, a[1] + (b[1] - a[1]) * over];
        crew.place({ at: middle, way: [-on[0], -on[1]] }, {
          ...{ kind: 'vehicle', vehicle: 'excavator', paint: Paint.yellow, ...(!busy && { parked: true }) },
          arm: { to: this.ground.lngLat(busy ? to_ : hole!), high: busy ? Math.sin(Math.PI * over) : 0, full: busy && full },
        }, busy ? 'Excavator' : 'Excavator, parked'); // prettier-ignore
      }
      if (!busy) continue;
      const before = crew.added.length;
      for (const {
        at: [back, off],
        faces,
        ...hand
      } of hands) {
        if (!free(front - back, off)) continue;
        const pose = at(front - back, off);
        crew.hand({ ...hand, pose: { at: pose.at, way: turnedInto(pose.way, [faces[0], side * faces[1]]) } }); // prettier-ignore
      }
      workers!.push(...crew.added.slice(before));
      const [back, off] = neighbor.at;
      if (scene.rain > neighbor.leaves || !free(front - back, off)) continue;
      const { at: there, way: on } = at(front - back, off);
      const one = crew.place({ at: there, way: turnedInto(on, [0.3, -side]) }, {
        ...{ kind: 'person', stays: true },
        people: [{ figure: 'adult', paint: side < 0 ? Paint.sky : Paint.pink, lateral: 0, back: 0, flap: 0 }],
      }, 'Neighbor who looks on'); // prettier-ignore
      if (!one) continue;
      crew.answers(one, there);
      neighbors!.push(one);
    }
    crew.speaks(workers!, REBUILDERS.shows, MOODS.crew);
    crew.speaks(neighbors!, REBUILDERS.wonders, MOODS.neighbors);
  }

  poke(at: LngLat) {
    for (const { crew } of this.all) crew.poke(at);
  }
  clear() {
    for (const { crew } of this.all) crew.clear();
  }
}
