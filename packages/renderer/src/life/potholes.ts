/**
 * Potholes (SPEC.md §4 "Potholes"): the rain fills them, whoever drives with care slows down for them
 * or steers round (pothole-lanes.ts), and a wheel that goes through a full one splashes whoever walks
 * beside it (pothole-hits.ts). Where they are is decided in pothole-sites.ts, by when the repair crew
 * comes: from the hour it is done they are gone, under its new asphalt.
 */
import { MERCATOR_METERS, type PotholesConfig, type RepairsConfig } from '@atlas/shared';
import type { LifeViewContext } from './births';
import { showerOver } from './cloudburst';
import { PotholeHits, type HitWorld } from './pothole-hits';
import { HoleLanes } from './pothole-lanes';
import { holesOn, type Pothole } from './pothole-sites';
import { PASSERS, PotholeWalks, type PasserWorld } from './pothole-walks';
import type { LngLatBounds } from './procession';
import { drawSeedOf, sample } from './random';
import { onMap } from './crew-look';
import { REPAIR, REPAIR_LABELS, type RepairWorld, type RoadRepair } from './road-repair';
import { lookedAround, REPAIR_SITES, type KeptClear } from './road-repair-sites';
import type { TileLife, VisibleAgent } from './simulate';
import type { WorksEnv } from './street-works';

export const POTHOLES = {
  /** From this zoom on they show: a character is smaller than most of them from about 19 on. */
  near: 17.8,
  /** How long hard rain takes to fill one, and how long one that is full takes to dry, s: the deeper, the longer. */
  fills: [15, 50],
  dries: [300, 900],
  /** And one that wheels have emptied to fill as far as it stays without rain, as the water runs back, s. */
  returns: 60,
  /**
   * In months at least so wet, of 1 for the wettest, they don't dry out between two showers: how
   * full the wettest leaves them, 0-1.
   */
  damp: 0.6,
  stands: 0.75,
  /** How long what a wheel did to one still shows, s. */
  hit: 1.6,
} as const;

/** What a wheel did to a hole: when, by the world's own clock, s, how fast, m/s, and which way. */
export type HoleHit = {
  at: number;
  speed: number;
  /** Which way it went, against the lane's own: a car that overtakes comes through the other way. */
  way: 1 | -1;
  /** How full the hole was, 0-1: it splashes, or only stones fly. */
  full: number;
  /** How far to each side of the hole's middle the water goes where nothing covers it, m. */
  reach: number;
  /** How far to the left and the right of that middle the vehicle reaches, m: see `flungTo`. */
  sides?: readonly [left: number, right: number];
};
export type Hole = Pothole & {
  /** How full of water it is, 0-1. */
  level: number;
  /** A crew works on it now: nobody drives there, and there is nothing to be seen of it. */
  shut: boolean;
  hit?: HoleHit | undefined;
};

/** What the potholes need of the world (life/simulate.ts `LifeWorld`). */
export type PotholeWorld = Omit<RepairWorld, 'narrows' | 'closes'> &
  PasserWorld & {
    /** For what the wheels do. */
    readonly holed: HitWorld;
  };

type Settled = {
  key: string;
  kept: KeptClear;
  holes: Hole[];
};
const monthOf = (day: number) => new Date(day * 86_400_000).getUTCMonth();

/** Nobody drives round holes there any more. */
function withoutHoles(life: TileLife) {
  life.holes = undefined;
  life.memos.changed();
}

export class Potholes {
  private readonly tiles = new Map<TileLife, Settled>();
  private readonly hits: PotholeHits;
  private readonly walks: PotholeWalks;
  /** How full an ordinary one is, for those that come in with a tile. */
  private level?: number;
  /** How full they stay without rain, for this month. */
  private rest = 0;

  constructor(
    private readonly config: Pick<RepairsConfig, 'share'> & {
      potholes: Pick<PotholesConfig, 'months'>;
    },
    private readonly world: PotholeWorld,
    private readonly repairs: Pick<RoadRepair, 'finished' | 'digging'>,
  ) {
    this.hits = new PotholeHits(world.holed);
    this.walks = new PotholeWalks(world);
  }

  step(
    dt: number,
    { today, rain, minutes, flying = false }: WorksEnv,
    view: LifeViewContext | undefined,
    leaps: boolean,
    zoom?: number,
  ) {
    if (today === undefined) return this.clear();
    const { world, tiles, config } = this;
    const { months } = config.potholes;
    this.rest =
      Math.max(0, (months[monthOf(today)]! - POTHOLES.damp) / (1 - POTHOLES.damp)) *
      POTHOLES.stands;
    const pours = rain >= REPAIR.rain;
    this.level = pours ? 1 : (this.level ?? 0);
    const loaded = new Set(world.tiles.values());
    for (const life of tiles.keys())
      if (!loaded.has(life)) {
        withoutHoles(life);
        tiles.delete(life);
      }
    for (const life of loaded) {
      if (life.tile.z !== REPAIR_SITES.tileZoom || !lookedAround(life)) continue;
      const holes = this.settle(life, today);
      const digging = this.repairs.digging(life);
      for (const hole of holes) {
        hole.shut = !!digging && digging === hole.section;
        this.fill(hole, dt, rain, life);
        if (hole.hit && world.holed.clock() - hole.hit.at > POTHOLES.hit) hole.hit = undefined;
      }
      life.holes!.step(holes, leaps || flying);
    }
    if (!pours) this.level = Math.max(0, this.level - dt / POTHOLES.dries[1]);
    // Nobody is where they were when the days fly by.
    if (flying || leaps) return;
    // From afar nobody could tell.
    if (zoom === undefined || zoom >= POTHOLES.near) this.hits.step(dt, this.held());
    if (view?.bounds && zoom !== undefined && zoom >= PASSERS.near)
      this.walks.step(dt, minutes, view.bounds, this.held());
  }

  private *held(): Iterable<readonly [TileLife, readonly Hole[]]> {
    for (const [life, { holes }] of this.tiles) yield [life, holes];
  }

  /** The holes of a tile on a day: those that were there are as full as they were. */
  private settle(life: TileLife, day: number): readonly Hole[] {
    const { world, tiles, config } = this;
    const { eventRoutes: routes, emergencyRouter } = world;
    const targets = emergencyRouter?.targets;
    const key = `${day}/${this.repairs.finished}`;
    const old = tiles.get(life);
    if (old?.key === key && old.kept.routes === routes && old.kept.targets === targets)
      return old.holes;
    const kept = { routes, targets };
    const had = new Map(old?.holes.map((hole) => [hole.id, hole]));
    const { share, potholes } = config;
    const holes = holesOn(life, day, this.repairs.finished, {
      ...{ share, kept, months: potholes.months },
    }).map((hole): Hole => {
      const was = had.get(hole.id);
      return {
        ...hole,
        level: was?.level ?? Math.max(this.level ?? 0, this.floor(hole)),
        shut: was?.shut ?? false,
        hit: was?.hit,
      };
    });
    tiles.set(life, { key, kept, holes });
    life.holes ??= new HoleLanes(life);
    return holes;
  }

  /** How full a hole stays without rain: the deep ones for longest. */
  private floor({ seed, depth }: Pothole): number {
    return Math.min(1, this.rest * (0.35 + 0.65 * depth) * (0.4 + 1.2 * sample(seed, 0, 61)));
  }
  private fill(hole: Hole, dt: number, rain: number, life: TileLife) {
    const { clouds } = life.scenes;
    const pours = clouds.length ? Math.max(rain, showerOver(clouds, hole)) : rain;
    const { fills, dries } = POTHOLES;
    const slow = ([least, most]: readonly [number, number]) => least + (most - least) * hole.depth;
    if (pours > 0.1) {
      if (hole.level < 1) hole.level = Math.min(1, hole.level + (pours * dt) / slow(fills));
      return;
    }
    const floor = this.floor(hole);
    if (hole.level > floor) hole.level = Math.max(floor, hole.level - dt / slow(dries));
    else hole.level = Math.min(floor, hole.level + dt / POTHOLES.returns);
  }

  /** What there is to see of them, under everyone who drives over. */
  show(admitted: VisibleAgent[], zoom: number, bounds: LngLatBounds | undefined) {
    if (zoom < POTHOLES.near) return;
    const [west, south, east, north] = bounds ?? [-180, -90, 180, 90];
    const margin = (4 * 360) / MERCATOR_METERS;
    for (const [life, { holes }] of this.tiles)
      for (const hole of holes) {
        if (hole.shut || !this.world.owns(life, hole)) continue;
        const { length, width, level, seed, hit, depth } = hole;
        const place = onMap(life, hole, [0, 0], [1, 0]);
        const { lng, lat } = place;
        if (lng < west - margin || lng > east + margin) continue;
        if (lat < south - margin || lat > north + margin) continue;
        admitted.push({
          ...place,
          ...{ kind: 'person', flap: 0, prop: 'works', drawSeed: drawSeedOf(seed, 0) },
          fieldLabel: REPAIR_LABELS.pothole,
          works: {
            ...{ kind: 'pothole', length, width, depth, look: seed % 1024 },
            // In steps, so that it isn't drawn anew all the time.
            amount: Math.round(level * 8) / 8,
            ...(hit && { hit }),
          },
        });
      }
  }

  clear() {
    for (const life of this.tiles.keys()) withoutHoles(life);
    this.tiles.clear();
    this.hits.clear();
    this.walks.clear();
    delete this.level;
  }
}
