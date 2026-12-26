/**
 * New concrete for a street (SPEC.md §4 "Street works"), one half of it at a time: the old slabs of
 * one lane are broken up, gravel and steel are laid, the lane is poured, and while it hardens it lies
 * there pale and closed for days, and the two ways take turns on the other. Then that one is next.
 * Where that is, is decided in concrete-sites.ts, and how far it is by the day and the hour alone;
 * who is at work there is in concrete-crew.ts, and how traffic gets past in narrows.ts.
 */
import { tileToLngLat, type RuntimeStreetWorks } from '@atlas/shared';
import { paveKey, slabWear } from '../pavement';
import type { LifeViewContext } from './births';
import type { Call } from './depot/calls';
import {
  CONCRETE_SITES,
  halfOf,
  lookForSlabs,
  narrowAt,
  newSlabs,
  POUR,
  slabJob,
  stretchesOf,
  type SlabJob,
} from './concrete-sites';
import { ConcreteCrew } from './concrete-crew';
import { spotIn } from './crew-look';
import { LifeLine } from './geometry';
import { Lookout } from './lookout';
import type { LngLatBounds } from './procession';
import { REPAIR, type RepairWorld } from './road-repair';
import { keyOf, REPAIR_SITES, type KeptClear } from './road-repair-sites';
import type { TileLife, VisibleAgent } from './simulate';
import type { SlabThing, WorksEnv } from './street-works';

export const CONCRETING = {
  /** What they do on each of the first days that a half is closed; on the others it only hardens. */
  days: ['break', 'gravel', 'steel', 'pour', 'cut'],
  /** For so many days it dries, from dark to pale; and a new slab is told from the old for so many. */
  dries: 7,
  fades: 360,
  /** It gets on in steps of so much, m. */
  step: 0.5,
  /** Whoever looks no later than this after they begin sees them come, h. */
  begun: 0.05,
  /** Between a slab and its neighbors, m. */
  seam: 0.1,
} as const;
/** The last day of a half, when the joints are sealed before the traffic is let on it. */
const LAST = CONCRETE_SITES.half - 1;

export type SlabStage = (typeof CONCRETING.days)[number] | 'hardens' | 'seal';
/** What lies there before a stage and after it. */
const BEDS: Partial<Record<SlabStage, readonly [before: SlabThing | undefined, after: SlabThing]>> =
  {
    break: [undefined, 'rubble'],
    gravel: ['rubble', 'bed'],
    steel: ['bed', 'mesh'],
    pour: ['mesh', 'slab'],
  };
export type SlabProgress = {
  stage: SlabStage;
  /** Whether it is between their working hours, when flaggers lead the traffic; and whether there is work. */
  leads: boolean;
  works: boolean;
  /** Whether they are only just coming, on the first morning. */
  begins: boolean;
  /** How much of its length they have done of that, m, and what is there on either side of it. */
  front: number;
  done: SlabThing;
  left?: SlabThing | undefined;
  /** How dry the concrete is, 0-1. */
  dry: number;
};
/** How far a half is on one of its days, at an hour (0-24), from when it is closed until it opens. */
export function slabsAt(
  day: number,
  hour: number,
  { from, to }: { from: number; to: number },
): SlabProgress | undefined {
  const { days, dries, step } = CONCRETING;
  if ((day === 0 && hour < from) || (day >= LAST && hour >= to) || day > LAST) return;
  const stage = days[day] ?? (day === LAST ? 'seal' : 'hardens');
  const share = Math.min(1, Math.max(0, (hour - from) / (to - from)));
  const [left, done] = BEDS[stage] ?? [undefined, 'slab' as const];
  const leads = hour >= from && hour < to;
  const poured = days.indexOf('pour');
  return {
    ...{ stage, done, left },
    ...{ leads, works: leads && stage !== 'hardens' },
    begins: day === 0 && hour < from + CONCRETING.begun,
    front: BEDS[stage] ? Math.round((share * POUR) / step) * step : POUR,
    dry: Math.min(1, Math.max(0, (day - poured + (hour - to) / 24) / dries)),
  };
}

type Plan = {
  life: TileLife;
  day: number;
  kept: KeptClear;
  job?: SlabJob | undefined;
  crew?: ConcreteCrew | undefined;
};
/** Whose narrows theirs are (narrows.ts). */
export const SLABS = 'slabs';

export class Concreting {
  /** By tile, each of those that decide. */
  private readonly plans = new Map<string, Plan>();
  private readonly lookout = new Lookout(lookForSlabs, (life) => this.settle(keyOf(life), life));
  /** Those whose place is fenced off, or not open again yet, by their site. */
  private readonly crews = new Map<string, ConcreteCrew>();
  private fenced = '';
  private time = 0;
  private day = 0;
  /** The slabs that are new, as in `CrewAsphalt.patches`: the same array for as long as they are the same. */
  slabs: readonly number[] = [];
  /** The day they are worked out for, until a tile comes, goes or has another stretch. */
  private laid?: number | undefined;

  constructor(
    private readonly config: NonNullable<RuntimeStreetWorks['concreting']>,
    private readonly world: RepairWorld,
  ) {}

  step(dt: number, { today, minutes, rain, flying = false }: WorksEnv, view?: LifeViewContext) {
    if (today === undefined || minutes === undefined) return this.clear();
    const { world, plans, crews, config } = this;
    this.time += dt;
    this.day = today;
    const hour = minutes / 60;
    this.plan(view);
    const there = new Set<string>();
    // While the days fly by nobody stays anywhere: only what is new gets more.
    if (flying) crews.clear();
    else
      for (const { crew, job, life } of plans.values()) {
        if (!crew || !job || !world.owns(life, crew.half)) continue;
        const progress = slabsAt(job.day, hour, config.hours);
        if (!progress) continue;
        crew.progress = progress;
        crews.set(crew.narrow.id, crew);
        there.add(crew.narrow.id);
      }
    this.fence([...there]);
    for (const [id, crew] of crews) {
      const state = world.narrows.get(id);
      // Until the last cars are round it, a place stays as it is.
      if (!there.has(id) && !state?.placed) crews.delete(id);
      else crew.step(dt, this.time, rain >= REPAIR.rain, state);
    }
    this.lay(today + +(hour >= config.hours.to));
  }

  /** What there is to do in each tile today. */
  private plan(view: LifeViewContext | undefined) {
    const { plans, world, day } = this;
    const loaded = new Set<string>();
    const unknown: TileLife[] = [];
    for (const life of world.tiles.values()) {
      if (life.tile.z !== REPAIR_SITES.tileZoom) continue;
      const key = keyOf(life);
      loaded.add(key);
      if (stretchesOf(life)) this.settle(key, life);
      // What there is room for shows once the streets are open again, the same for everyone.
      else if (world.closes(life)) plans.delete(key);
      else unknown.push(life);
    }
    for (const [key, plan] of plans)
      // One that comes in anew keeps its crew until it is looked round.
      if (!loaded.has(key) || plan.day !== day) {
        plans.delete(key);
        this.laid = undefined;
      }
    this.lookout.step(unknown, view);
  }

  private settle(key: string, life: TileLife) {
    if (!stretchesOf(life)?.length) return;
    const { plans, day, config, world } = this,
      { eventRoutes: routes, emergencyRouter } = world,
      targets = emergencyRouter?.targets;
    const old = plans.get(key),
      same = old?.life === life;
    if (same && old.day === day && old.kept.routes === routes && old.kept.targets === targets)
      return;
    const kept = { routes, targets };
    const job = slabJob(life, day, { share: config.share, kept });
    const half = job && halfOf(job.stretch, job.half);
    this.laid = undefined;
    // It keeps its place for as long as a half is closed.
    const id = job && `slabs/${key}/${job.round}/${job.half}`;
    plans.set(key, {
      ...{ life, day, kept, job },
      crew:
        half && id
          ? same && old.crew?.narrow.id === id
            ? old.crew
            : new ConcreteCrew(half, narrowAt(life, half, id), life)
          : undefined,
    });
  }

  private fence(ids: readonly string[]) {
    const fenced = ids.join();
    if (fenced === this.fenced) return;
    this.fenced = fenced;
    this.world.narrows.set(
      SLABS,
      ids.map((id) => this.crews.get(id)!.narrow),
    );
  }

  /** The new slabs in all tiles that show where those are, as they fade into the street. */
  private lay(day: number) {
    const { plans, config } = this;
    if (day === this.laid) return;
    this.laid = day;
    const { fades, seam } = CONCRETING;
    const out: number[] = [];
    for (const { life, kept } of plans.values()) {
      const { geo } = life;
      for (const { stretch, days } of newSlabs(life, day, { share: config.share, kept }, fades)) {
        const width = stretch.width / 2 - 2 * seam;
        const end = (along: number) =>
          tileToLngLat(life.tile, spotIn(stretch, life, [along, seam + width / 2]));
        const main = geo.kinds[stretch.line]! < LifeLine.roadMinor;
        const old = slabWear(paveKey(geo.lineIds?.[stretch.line] ?? 0, main), day);
        out.push(...end(-POUR / 2), ...end(POUR / 2), width, (old * days) / fades, 1);
      }
    }
    if (out.length !== this.slabs.length || out.some((value, i) => value !== this.slabs[i]))
      this.slabs = out;
  }

  /** Who needs a truck: the old slabs have to go, and gravel comes for the ground and the mixer. */
  *calls(): Generator<Call> {
    for (const [id, { half, life, progress }] of this.crews) {
      const stage = progress?.stage;
      const takes = stage === 'break';
      if (!takes && stage !== 'gravel' && stage !== 'pour') continue;
      if (this.world.narrows.get(id)?.placed)
        yield {
          ...{ id, at: tileToLngLat(life.tile, half), beside: [-half.hx, -half.hy] },
          ...{ hauls: takes ? 'soil' : 'gravel', takes },
        };
    }
  }

  show(admitted: VisibleAgent[], zoom: number, bounds: LngLatBounds | undefined) {
    const { world, crews } = this;
    if (zoom < REPAIR.shown || !crews.size) return;
    const loaded = new Set(world.tiles.values());
    for (const [id, crew] of crews) {
      const { life, half } = crew;
      if (!loaded.has(life) || !world.owns(life, half) || !crew.within(bounds)) continue;
      if (world.narrows.get(id)?.placed) admitted.push(...crew.agents(zoom));
    }
  }

  clear() {
    this.lookout.stop();
    this.plans.clear();
    this.crews.clear();
    this.fenced = '';
    this.laid = undefined;
    this.slabs = [];
    this.world.narrows.drop(SLABS);
  }
}
