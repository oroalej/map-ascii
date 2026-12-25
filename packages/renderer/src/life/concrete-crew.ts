/**
 * Who rebuilds one half of a street of concrete (concreting.ts), and what lies there: three with
 * tools and a flagger at each end by day, and cones with a lamp on them that stay there all night.
 * Like the repair crews (road-repair.ts) they are only drawn, always inside what is fenced off.
 */
import { MERCATOR_METERS, tileToLngLat } from '@atlas/shared';
import { CONCRETE_SITES, FENCED, POUR, SHIFTED, type Stretch } from './concrete-sites';
import type { SlabProgress } from './concreting';
import { doorNear } from './crew-door';
import { apart, give, handAt, stepHand, type Hand, type Spot, type Task } from './crew-hands';
import { CONES, coneSpots, handAgent, onMap, worksAgent } from './crew-look';
import { WADE } from './flood';
import type { Narrow, NarrowState } from './narrows';
import type { LngLatBounds } from './procession';
import { drawSeedOf, sample } from './random';
import { REPAIR, REPAIR_LABELS } from './road-repair';
import type { TileLife, VisibleAgent } from './simulate';
import type { WorksThing } from './street-works';
import { Paint } from './vehicles';

/** What stands or lies where, m along the lane from the middle of the slabs, and how large it is. */
const PLACE = {
  /** What is left free beside the slabs: at the center line and at the curb. */
  beside: 0.1,
  /** The heap of gravel that they spread, so far ahead of where they are. */
  heap: { ahead: 1.9, length: 1.8 },
  /** The mixer, and the sand and gravel for it: behind the last slab. */
  mixer: 1.1,
  sand: { at: 2.7, length: 1.6 },
  flagger: 1,
} as const;
/** How likely the wet concrete gets the paw prints of a dog in the first night. */
const PAWS = 0.4;

export const SLAB_LABELS = {
  rubble: 'Broken concrete (simulated)',
  bed: 'Gravel bed (simulated)',
  mesh: 'Steel bars (simulated)',
  slab: 'New concrete (simulated)',
  gravel: 'Gravel (simulated)',
  mixer: 'Concrete mixer (simulated)',
  cone: 'Traffic cone (simulated)',
} as const;

const AHEAD: Spot = [1, 0];
const BACK: Spot = [-1, 0];
const ASIDE: Spot = [0, -1];
const FLAGGERS = 3;
/** From where on their `drawSeed`s are counted, and those of what lies there. */
const ORDINALS = { hands: 2, things: 10, cones: 20 } as const;

export class ConcreteCrew {
  progress?: SlabProgress;
  private hands: Hand[] = [];
  private door: Spot = [0, 0];
  private wet = false;
  /** The middle of the lane, right of the center line, and how wide the slabs are, m. */
  private readonly lane: number;
  private readonly width: number;
  private readonly cones: readonly Spot[];
  private readonly at: readonly [number, number];

  constructor(
    readonly half: Stretch,
    readonly narrow: Narrow,
    readonly life: TileLife,
  ) {
    const { beside } = PLACE,
      curb = half.width / 2;
    this.width = curb - 2 * beside;
    this.lane = beside + this.width / 2;
    this.cones = coneSpots(FENCED, half.width).map(([along, across]) => [along + SHIFTED, across]);
    this.at = tileToLngLat(life.tile, half);
  }

  /** What the three with tools do. Whoever has nothing to do, or gets wet, waits at the curb. */
  private tasks({ stage, front }: SlabProgress, time: number, rains: boolean): readonly Task[] {
    const { half, lane, width } = this,
      f = front - POUR / 2,
      shift = Math.floor(time / REPAIR.shift);
    const own = (tag: number) => sample(half.seed, shift, tag);
    const waits = (i: number, carries: Task['carries'] = 'dig'): Task => ({
      ...{ at: [f - 1.5 + 1.5 * i, half.width / 2 + 0.35], faces: ASIDE, carries },
    });
    if (rains) return [waits(0), waits(1), waits(2, 'rake')];
    // One of them rests now and then, never two at once.
    const rests = [0, 1, 2].find((i) => own(11 + i) < REPAIR.leans);
    const does = (i: number, task: Task): Task => (i === rests ? { ...task, work: 'lean' } : task);
    const side = (width / 2 - 0.5) * (shift & 1 ? 1 : -1);
    if (stage === 'break')
      return [
        // To and fro across the lane, and the next bit falls.
        { at: [f + 0.7, lane + side], faces: BACK, work: 'drill' },
        does(1, { at: [f - 1.6, lane - 0.5], faces: [-1, 0.6], work: 'dig' }),
        does(2, { at: [f - 3.4, lane + 0.5], faces: [-1, -0.4], work: 'rake' }),
      ];
    if (stage === 'gravel') {
      const { ahead } = PLACE.heap;
      return [
        does(0, {
          ...{ at: [f + ahead + 1.4, lane - 0.3], faces: BACK, work: 'dig' },
          throws: { to: [f, lane], what: 'gravel' },
        }),
        does(1, { at: [f - 0.9, lane + 0.6], faces: AHEAD, work: 'rake' }),
        does(2, { at: [f - 1.4, lane - 0.7], faces: AHEAD, work: 'rake' }),
      ];
    }
    if (stage === 'steel')
      return [
        does(0, { at: [f - 0.6, lane - width / 4], faces: [1, 0.5], work: 'hammer' }),
        does(1, { at: [f + 0.9, lane + width / 4], faces: BACK, work: 'hammer' }),
        does(2, { at: [f - 3, lane + 0.2], faces: AHEAD, work: 'hammer' }),
      ];
    if (stage === 'pour') {
      const mixer = POUR / 2 + PLACE.mixer;
      return [
        {
          ...{ at: [mixer + 1, lane - 0.6], faces: [-1, 0.5], work: 'dig' },
          throws: { to: [mixer, lane], what: 'gravel' },
        },
        does(1, { at: [f + 0.9, lane - 0.6], faces: BACK, work: 'rake' }),
        does(2, { at: [f + 1.1, lane + 0.7], faces: BACK, work: 'rake' }),
      ];
    }
    // The joints, one after the other: one cuts or fills them, and one sweeps up behind.
    const joint = CONCRETE_SITES.slab * (1 + (shift % (CONCRETE_SITES.slabs - 1))) - POUR / 2;
    return [
      { at: [joint, lane + 0.5], faces: ASIDE, work: 'hammer' },
      { at: [joint - 2.2, lane], faces: AHEAD, work: 'sweep' },
      waits(1, 'rake'),
    ];
  }

  /** Everyone's, those with tools first, and then the flaggers. */
  private all(progress: SlabProgress, time: number, rains: boolean, turn: number): Task[] {
    // Nobody leaves what is fenced off.
    const tasks = (progress.works ? this.tasks(progress, time, rains) : []).map((task) => ({
      ...task,
      at: [Math.max(SHIFTED + 0.8 - FENCED / 2, task.at[0]), task.at[1]] as const,
    }));
    while (tasks.length < FLAGGERS) tasks.push({ at: this.door, faces: BACK, carries: 'dig' });
    for (const by of [-1, 1] as const) {
      const now = Math.floor(time / REPAIR.stands + by / 4);
      const off = (tag: number) => REPAIR.shuffles * (sample(this.half.seed, now, tag + by) - 0.5);
      const end = SHIFTED + by * (FENCED / 2 - PLACE.flagger);
      tasks.push(
        progress.leads
          ? {
              ...{ at: [end + off(21), this.lane + 0.2 + off(24)], faces: [by, 0] },
              // Whoever goes along the street waits at its start, and the others at its end.
              work: turn === -by ? 'go' : 'stop',
            }
          : { at: this.door, faces: BACK, carries: 'stop' },
      );
    }
    return tasks;
  }

  step(dt: number, time: number, pours: boolean, state: NarrowState | undefined) {
    const { progress, half, life } = this;
    if (!progress) return;
    this.wet = (life.wading?.depth(half.x, half.y) ?? 0) > WADE.wet;
    if (!this.hands.length)
      ({ door: this.door } = doorNear(life, half, [0, half.width / 2], {
        ...{ afar: [-REPAIR.afar, half.width / 2 + 0.8], reach: REPAIR.house },
      }));
    const tasks = this.all(progress, time, pours || this.wet, state?.turn ?? 0);
    if (!this.hands.length)
      this.hands = tasks.map((task, i) => {
        const hand = handAt(drawSeedOf(half.seed, ORDINALS.hands + i), task);
        return progress.begins ? { ...hand, at: this.door, from: this.door } : hand;
      });
    const { hands } = this;
    hands.forEach((hand, i) => {
      const around = hands.flatMap((other) => (other === hand ? [] : [other.at, other.task.at]));
      give(hand, tasks[i]!, around);
      stepHand(hand, dt);
    });
  }

  /** Whether any of it is in view. */
  within(bounds: LngLatBounds | undefined): boolean {
    if (!bounds) return true;
    const [west, south, east, north] = bounds,
      [lng, lat] = this.at,
      margin = ((FENCED / 2 + 2) * 360) / MERCATOR_METERS / Math.cos((lat * Math.PI) / 180);
    return lng > west - margin && lng < east + margin && lat > south - margin && lat < north + margin; // prettier-ignore
  }

  /** What there is to see of it, from the ground up. */
  *agents(zoom: number): Generator<VisibleAgent, void, void> {
    const { progress, lane, half } = this;
    if (!progress) return;
    const { front, done, left, dry, stage } = progress;
    const near = zoom >= REPAIR.near;
    const bed = (kind: typeof done, from: number, to: number, ordinal: number) =>
      this.thing(
        {
          ...{ kind, length: to - from, width: this.width },
          ...(kind === 'slab' && {
            amount: dry,
            // Its joints are cut the day after, and a dog may have walked over it by then.
            look: +(stage !== 'pour') + 2 * +(stage !== 'pour' && sample(half.seed, 0, 9) < PAWS),
          }),
        },
        [(from + to) / 2, lane],
        ordinal,
      );
    if (left && front < POUR) yield bed(left, front - POUR / 2, POUR / 2, 0);
    if (front > 0) yield bed(done, -POUR / 2, front - POUR / 2, 1);
    if (!near) return;
    if (stage === 'gravel') {
      const { ahead, length } = PLACE.heap,
        at = front - POUR / 2 + ahead;
      if (at < POUR / 2) yield this.thing({ kind: 'gravel', length, width: 1.7, amount: 0.7 }, [at, lane], 2); // prettier-ignore
    }
    if (stage === 'pour') {
      const { at, length } = PLACE.sand;
      yield this.thing({ kind: 'gravel', length, width: 1.8, amount: 1 - 0.8 * (front / POUR) }, [POUR / 2 + at, lane], 3); // prettier-ignore
      yield this.thing({ kind: 'mixer', length: 1.4, width: 1.2 }, [POUR / 2 + PLACE.mixer, lane], 4); // prettier-ignore
    }
    for (const [i, at] of this.cones.entries())
      yield this.thing(
        // One has a lamp on it and the next has none.
        { kind: 'cone', length: CONES.size, width: CONES.size, ...(!(i & 1) && { lamp: true }) },
        at,
        ORDINALS.cones - ORDINALS.things + i,
      );
    for (const [i, hand] of this.hands.entries()) {
      if (apart(hand.at, this.door) < 0.05) continue;
      const flags = i >= FLAGGERS;
      yield handAgent(
        ...([this.life, half, hand] as const),
        {
          ...{ kind: 'crew', paint: flags ? Paint.yellow : Paint.orange },
          label: flags ? REPAIR_LABELS.flagger : REPAIR_LABELS.worker,
          drawSeed: drawSeedOf(half.seed, ORDINALS.hands + i),
        },
        this.wet,
      );
    }
  }

  private thing(works: WorksThing, at: Spot, ordinal: number): VisibleAgent {
    const label = SLAB_LABELS[works.kind as keyof typeof SLAB_LABELS];
    return {
      ...onMap(this.life, this.half, at, AHEAD),
      drawSeed: drawSeedOf(this.half.seed, ORDINALS.things + ordinal),
      ...worksAgent(works, label),
    };
  }
}
