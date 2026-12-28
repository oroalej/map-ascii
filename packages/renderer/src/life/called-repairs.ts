/**
 * Road repairs that a visitor calls to a street with a click (SPEC.md §4 "Set off"). The same crew
 * as on any working day (life/road-repair.ts), at any hour and in any weather: it closes a lane, but
 * is through with the whole of its day's work in two minutes. What it leaves behind stays.
 */
import { lngLatToTile, MERCATOR_METERS, METERS_PER_DEGREE, tileToLngLat } from '@atlas/shared';
import { spotIn } from './crew-look';
import { inTile, LifeLine } from './geometry';
import { narrowFits, type Narrow, type Narrows } from './narrows';
import type { LngLatBounds } from './procession';
import { Crew, EARLY, laneOf, PIT, REPAIR, repairAt } from './road-repair';
import { lineOf, REPAIR_SITES, seedOf, straightAt, type RepairSite } from './road-repair-sites';
import type { TileLife, VisibleAgent } from './simulate';

export const CALLED_REPAIRS = {
  /** So many crews a visitor can have at a time, each so far from the next, m; and so many places last. */
  most: 3,
  apart: 70,
  kept: 40,
  /** A street is meant that is so near a click, m; and so far along it, or in the next one, they may be. */
  reach: 45,
  farther: 45,
  /** Between two places that are tried, m. */
  every: 4,
  /** How long the dig is, m: shorter than a day's. */
  dig: 4,
  /** How long each part of their work takes, s, in the order of `REPAIR.stages`. */
  takes: { cut: 13, dig: 34, fill: 22, roll: 28 },
  /** Somebody waits for them: so many times as fast as others they come, set out their cones and leave. */
  hurries: 1.9,
  /** How long they wait for the lane to be free, s. */
  patience: 60,
  /**
   * Whether everybody gets past a place takes some steps to find out. One that is no good says nothing
   * for those so near to it, m. After so long, s, there is none.
   */
  skips: 7,
  seeks: 12,
  /** The new asphalt reaches so far past what was dug up, m, and is so far from the line and the curb. */
  past: 0.6,
  seam: 0.1,
} as const;

type LngLat = readonly [number, number];
type Called = {
  site: RepairSite;
  life: TileLife;
  crew: Crew;
  at: LngLat;
  narrow: Narrow;
  /** Since when they are at work, s; and for how long they have been there at all. */
  works: number;
  age: number;
  /** How much of it has its new asphalt by now, 0-1. */
  surfaced: number;
};

export type CalledRepairsWorld = {
  readonly tiles: ReadonlyMap<string, TileLife>;
  readonly narrows: Pick<Narrows, 'set' | 'get' | 'drop'>;
  owns(life: TileLife, p: { x: number; y: number }): boolean;
  closes(life: TileLife): boolean;
};
export type RepairAnswer = { id: string; at: LngLat } | 'none' | 'full';
/** Where a crew could go. */
type Place = { life: TileLife; site: RepairSite; narrow: Narrow };
/** A place is looked for, the nearest first, and this one is tried now. */
type Seek = { places: Generator<Place, void, void>; now?: Place | undefined; age: number };

/** Whose narrows theirs are (narrows.ts). */
const CALLED = 'called-repairs';

const PARTS = ['cut', 'dig', 'fill', 'roll'] as const;
/** How far through a day's work they are after so many s, 0-1. */
export function doneAfter(seconds: number): number {
  const { stages } = REPAIR,
    ends = [stages.dig, stages.fill, stages.roll, stages.open];
  let left = seconds;
  for (const [i, part] of PARTS.entries()) {
    const takes = CALLED_REPAIRS.takes[part];
    if (left < takes) return stages[part] + ((ends[i]! - stages[part]) * left) / takes;
    left -= takes;
  }
  return stages.open;
}

export class CalledRepairs {
  private crews: Called[] = [];
  private seeks: Seek[] = [];
  private count = 0;
  private time = 0;
  /** What they have laid, as in `CrewAsphalt.patches`: another array whenever it changes. */
  patches: readonly number[] = [];
  private laid: number[][] = [];

  constructor(private readonly world: CalledRepairsWorld) {}

  get busy() {
    return this.crews.length > 0;
  }

  /**
   * Has a crew come to the street where somebody clicked, or right beside it. It is to be asked again
   * in every step until there is an answer.
   */
  call(at: LngLat): () => RepairAnswer | undefined {
    const { most, apart, seeks } = CALLED_REPAIRS;
    if (this.crews.length + this.seeks.length >= most) return () => 'full';
    const seek: Seek = { places: this.placesBy(at), age: 0 };
    this.seeks.push(seek);
    const answers = (answer: RepairAnswer) => {
      this.seeks = this.seeks.filter((one) => one !== seek);
      this.fence();
      return answer;
    };
    return () => {
      if (!this.seeks.includes(seek) || seek.age > seeks) return answers('none');
      const { now } = seek,
        state = now && this.world.narrows.get(now.site.id);
      if (now && state?.fits && state.may) {
        const { site, life } = now,
          there = tileToLngLat(life.tile, site);
        this.crews.push({ ...now, crew: new Crew(site, life), at: there, works: 0, age: 0, surfaced: 0 }); // prettier-ignore
        return answers({ id: site.id, at: there });
      }
      // Nobody has looked at it yet.
      if (now && !state && [...this.world.tiles.values()].includes(now.life)) return;
      const next = seek.places.next();
      if (next.done) return answers('none');
      seek.now = next.value;
      const there = tileToLngLat(next.value.life.tile, next.value.site);
      if (this.crews.some((one) => metres(one.at, there) < apart)) return answers('full');
      this.fence();
      return;
    };
  }

  /** The places near a click where a lane may be closed, the nearest first. */
  private *placesBy([lng, lat]: LngLat): Generator<Place, void, void> {
    const { world } = this,
      { reach, farther, every, dig } = CALLED_REPAIRS,
      length = dig + REPAIR_SITES.around;
    const places: { life: TileLife; line: number; at: number; far: number }[] = [];
    let nearest = Infinity;
    for (const life of world.tiles.values()) {
      const { geo, perMeter: pm } = life,
        p = lngLatToTile(life.tile, lng, lat),
        most = (reach + farther) * pm;
      if (p.x < -most || p.y < -most || p.x > 4096 + most || p.y > 4096 + most) continue;
      if (life.wading || world.closes(life)) continue;
      const dirt = new Set(geo.dirtLineIds),
        open = new Set(geo.openLineIds);
      for (let line = 0; line < geo.kinds.length; line++) {
        const id = geo.lineIds?.[line] ?? -1;
        if (geo.kinds[line]! > LifeLine.roadMinor || geo.navigationOnly?.[line]) continue;
        if (dirt.has(id) || open.has(id)) continue;
        const long = life.lineLength(line) / pm;
        for (let at = every / 2; at < long; at += every) {
          const q = life.pointAt(line, at * pm),
            far = Math.hypot(q.x - p.x, q.y - p.y) / pm;
          if (far > reach + farther || !inTile(q) || !world.owns(life, q)) continue;
          nearest = Math.min(nearest, far);
          places.push({ life, line, at, far });
        }
      }
    }
    if (nearest > reach) return;
    const tried: { life: TileLife; line: number; at: number; side: number }[] = [];
    for (const { life, line, at, far } of places.sort((a, b) => a.far - b.far)) {
      if (far > nearest + farther) break;
      if (![...world.tiles.values()].includes(life)) continue;
      const { geo, perMeter: pm } = life,
        way = straightAt(lineOf(life, line), at, length / 2, pm);
      if (!way) continue;
      const q = life.pointAt(line, at * pm),
        oneway = geo.oneway?.[line];
      // The side that was clicked on comes first.
      const p = lngLatToTile(life.tile, lng, lat),
        right = way.x * (p.y - q.y) - way.y * (p.x - q.x) >= 0 ? 1 : -1;
      for (const side of [right, -right]) {
        if (oneway && oneway !== side) continue;
        const beside = (one: (typeof tried)[number]) =>
          one.life === life && one.line === line && one.side === side && Math.abs(one.at - at) < CALLED_REPAIRS.skips; // prettier-ignore
        if (tried.some(beside)) continue;
        const seed = seedOf(`called/${this.count}/${Math.round(q.x)}/${Math.round(q.y)}`),
          width = geo.widths[line]!;
        const place = { x: q.x, y: q.y, hx: way.x * side, hy: way.y * side, width, dig, seed };
        const site: RepairSite = {
          ...{ ...place, id: `${CALLED}/${this.count}`, length },
          section: { ...place, row: 0, line, at, side: side as 1 | -1 },
        };
        const narrow: Narrow = {
          ...{
            id: site.id,
            at: tileToLngLat(life.tile, site),
            heading: [site.hx, site.hy],
            length,
          },
          across: [REPAIR_SITES.inner, width / 2 + REPAIR_SITES.beyond],
          tight: true,
        };
        if (!narrowFits(life, narrow)) continue;
        this.count++;
        tried.push({ life, line, at, side });
        yield { life, site, narrow };
      }
    }
  }

  step(dt: number) {
    if (this.seeks.length) {
      for (const seek of this.seeks) seek.age += dt;
      // Nobody asks any more.
      const asked = this.seeks.filter(({ age }) => age < 2 * CALLED_REPAIRS.seeks);
      if (asked.length < this.seeks.length) {
        this.seeks = asked;
        this.fence();
      }
    }
    if (!this.crews.length) return;
    const { world } = this;
    this.time += dt;
    let changed = false;
    this.crews = this.crews.filter((one) => {
      const { crew, site } = one,
        flags = world.narrows.get(site.id),
        closes = crew.closes(true);
      one.age += dt;
      if (crew.part === 'works') one.works += dt;
      // Once it is under new asphalt it stays so, whatever becomes of the crew.
      const progress = this.progressOf(one);
      if (progress.surfaced !== one.surfaced) {
        one.surfaced = progress.surfaced;
        this.lay(one);
      }
      const gone =
        crew.gone ||
        ![...world.tiles.values()].includes(one.life) ||
        // The lane never got free.
        (crew.part === 'comes' && one.age > CALLED_REPAIRS.patience);
      if (gone && !flags?.placed) return !(changed = true);
      const pace = crew.part === 'works' ? 1 : CALLED_REPAIRS.hurries;
      crew.step(dt * pace, progress, this.time, false, flags ?? { placed: false, turn: 0 });
      if (crew.closes(true) !== closes) changed = true;
      return true;
    });
    if (changed) this.fence();
  }
  private progressOf({ crew, works }: Called) {
    // They haven't begun before the lane is theirs.
    if (crew.part === 'comes' || crew.part === 'closes') return EARLY;
    return repairAt(doneAfter(works), { from: 0, to: 1 })!;
  }
  /** Which lanes are closed for them. */
  private fence() {
    this.world.narrows.set(CALLED, [
      ...this.crews.filter(({ crew }) => crew.closes(true)).map(({ narrow }) => narrow),
      ...this.seeks.flatMap(({ now }) => (now ? [now.narrow] : [])),
    ]);
  }
  /** Their new asphalt, as far as it goes by now. */
  private lay({ site, life, surfaced }: Called) {
    const { past, seam, kept } = CALLED_REPAIRS,
      { lane, width } = laneOf(site.width),
      from = PIT - site.dig / 2 - past,
      to = PIT + site.dig / 2 + past;
    const end = (along: number) => tileToLngLat(life.tile, spotIn(site, life, [along, lane]));
    const patch = [...end(from), ...end(from + (to - from) * surfaced), width + 2 * seam, 0, 0];
    const own = this.placed.get(site.id) ?? this.laid.length;
    this.placed.set(site.id, own);
    this.laid[own] = patch;
    if (this.laid.length > kept) {
      this.laid.shift();
      for (const [id, at] of this.placed) this.placed.set(id, at - 1);
    }
    this.patches = this.laid.flat();
  }
  private readonly placed = new Map<string, number>();

  show(admitted: VisibleAgent[], zoom: number, bounds: LngLatBounds | undefined) {
    if (zoom < REPAIR.shown || !this.crews.length) return;
    const [west, south, east, north] = bounds ?? [-180, -90, 180, 90],
      margin = (REPAIR.margin * 360) / MERCATOR_METERS;
    for (const one of this.crews) {
      const [lng, lat] = one.at;
      if (lng < west - margin || lng > east + margin) continue;
      if (lat < south - margin || lat > north + margin) continue;
      const placed = !!this.world.narrows.get(one.site.id)?.placed;
      admitted.push(...one.crew.agents(this.progressOf(one), zoom, placed));
    }
  }

  /** Nobody is there any more; `all`: nor what they have laid. */
  clear(all = false) {
    if (this.crews.length || this.seeks.length) this.world.narrows.drop(CALLED);
    this.crews = [];
    this.seeks = [];
    if (!all || !this.laid.length) return;
    this.laid = [];
    this.placed.clear();
    this.patches = [];
  }
}

const metres = (a: LngLat, b: LngLat) =>
  METERS_PER_DEGREE * Math.hypot((a[0] - b[0]) * Math.cos((a[1] * Math.PI) / 180), a[1] - b[1]);
