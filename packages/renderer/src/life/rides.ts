/**
 * Small public rides by the area they belong to (SPEC.md §4 "Rides by area"): the colors of tricycles
 * and pedicabs, and where pedicabs keep to. Which area has which color is the city pack's to say.
 */
import type { Livery, RuntimeRides, SubdivisionArea } from '@atlas/shared';
import { dist, type Point } from '../math';
import { lngLatToTile } from '../raster/tile-space';
import { LifeLine } from './geometry';
import { sample } from './random';
import type { Mover, Parked } from './tile/actors';
import { lastVertex } from './tile/lines';
import type { TileLife } from './tile/tile-life';
import { VEHICLES } from './vehicles';
import type { VisibleAgent } from './visible-agent';

const SALT = { drives: 0x7065_6463, stands: 0x7374_616e, color: 0x636f_6c72 } as const;

type Ring = readonly (readonly [number, number])[];
type Box = readonly [west: number, south: number, east: number, north: number];
type Zone = { polygons: readonly (readonly Ring[])[]; box: Box; own: number };

const inRing = (ring: Ring, x: number, y: number) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i]!,
      [bx, by] = ring[j]!;
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
};
const polygonsOf = ({ geometry }: SubdivisionArea) =>
  (geometry.type === 'Polygon'
    ? [geometry.coordinates]
    : geometry.type === 'MultiPolygon'
      ? geometry.coordinates
      : []) as unknown as Zone['polygons'];
function boxOf(polygons: Zone['polygons']): Box {
  let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [outer] of polygons)
    for (const [x, y] of outer ?? []) {
      [west, east] = [Math.min(west, x), Math.max(east, x)];
      [south, north] = [Math.min(south, y), Math.max(north, y)];
    }
  return [west, south, east, north];
}

/** Whoever has the colors of an area: none yet, or null where it is of no area that has any. */
export type Colored = Pick<Mover, 'vehicle' | 'livery'>;

export class Rides {
  private zones: readonly Zone[] | undefined;
  constructor(readonly config: RuntimeRides) {}

  /** Where the city's subdivisions are, once that is known: until then tricycles have any color. */
  setAreas(areas: readonly SubdivisionArea[]) {
    this.zones = areas.flatMap((area) => {
      const own = this.config.tricycles?.findIndex((zone) => zone.areas.includes(area.name)) ?? -1;
      if (own < 0) return [];
      const polygons = polygonsOf(area);
      return [{ polygons, box: boxOf(polygons), own }];
    });
  }

  /** The colors of a tricycle that is from there; `roll` from 0 to 1 is its own. */
  colorsAt(lng: number, lat: number, roll: number): Livery | undefined {
    const zone = this.zones?.find(
      ({ polygons, box: [west, south, east, north] }) =>
        lng >= west &&
        lng <= east &&
        lat >= south &&
        lat <= north &&
        // Within an outer ring, and in none of its holes.
        polygons.some((rings) => rings.filter((ring) => inRing(ring, lng, lat)).length === 1),
    );
    const liveries = zone && this.config.tricycles![zone.own]!.liveries;
    return (liveries?.find(([, upTo]) => roll < upTo) ?? liveries?.at(-1))?.[0];
  }

  /** Gives a tricycle the color of the area where it is first seen. It keeps that wherever it goes. */
  paint(one: Colored, lng: number, lat: number, seed: number): Livery | undefined {
    if (one.vehicle === 'tricycle' && one.livery === undefined && this.zones)
      one.livery = this.colorsAt(lng, lat, sample(Math.floor(seed), 0, SALT.color)) ?? null;
    return one.livery ?? undefined;
  }

  /** Has one be seen in its colors, and called what the city calls it. */
  dress(one: Colored, agent: VisibleAgent, seed: number) {
    const livery = this.paint(one, agent.lng, agent.lat, seed);
    if (livery) agent.livery = livery;
    const { pedicabs } = this.config;
    if (pedicabs && one.vehicle === 'pedicab') agent.craftName = pedicabs.label;
  }
}

/** The number that stands for a mover in whatever is worked out for it alone. */
export const seedOf = ({ routing, rank }: Pick<Mover, 'routing' | 'rank'>) =>
  routing?.seed ?? rank * 2 ** 32;

/** The pedicabs of a tile: where each association's streets are, and which way they go on there. */
export class Pedicabs {
  private readonly areas: readonly (Point & { reach: number })[];
  constructor(
    private readonly life: TileLife,
    private readonly config: NonNullable<RuntimeRides['pedicabs']>,
  ) {
    this.areas = config.areas.map(({ at: [lng, lat], reach }) => ({
      ...lngLatToTile(life.tile, lng, lat),
      reach: reach * life.perMeter,
    }));
  }

  /** Whose streets a place is in, tile units: those whose middle is nearest for how far they reach. */
  at(p: Point): number | undefined {
    let best: number | undefined,
      least = 1;
    this.areas.forEach((area, i) => {
      const far = dist(p, area) / area.reach;
      if (far < least) [best, least] = [i, far];
    });
    return best;
  }

  /** Has some of the tricycles of the side streets there be pedicabs instead. */
  replace({ movers, parked }: { movers: readonly Mover[]; parked: readonly Parked[] }) {
    if (!this.areas.length) return;
    const { life, config } = this,
      { routingSeed } = life;
    movers.forEach((m, i) => this.takeOver(m, sample(routingSeed, i, SALT.drives)));
    parked.forEach((car, i) => {
      if (car.vehicle !== 'tricycle' || (car.slot !== 'home' && car.slot !== 'centre')) return; // prettier-ignore
      const area = this.at(car);
      if (area === undefined || sample(routingSeed, i, SALT.stands) >= config.share) return; // prettier-ignore
      car.vehicle = 'pedicab';
      car.livery = config.areas[area]!.livery ?? null;
    });
  }

  /** Makes a pedicab of a tricycle that sets out in a side street there, if its `roll` says so. */
  takeOver(m: Mover, roll: number): boolean {
    const { life, config } = this;
    if (m.vehicle !== 'tricycle' || life.geo.kinds[m.line] !== LifeLine.roadMinor) return false;
    if (roll >= config.share) return false;
    const area = this.at(m);
    if (area === undefined) return false;
    const { tricycle, pedicab } = VEHICLES;
    m.vehicle = 'pedicab';
    m.speed = Math.min((m.speed / tricycle.speed) * pedicab.speed, pedicab.maxSpeed! * life.perMeter); // prettier-ignore
    if (m.v !== undefined) m.v = m.speed;
    m.routing = undefined;
    this.joins(m, area);
    return true;
  }
  /** It is one of that area's. */
  joins(m: Mover, area: number) {
    m.pedals = area;
    m.livery = this.config.areas[area]!.livery ?? null;
  }

  /** Of the roads ahead, those where a pedicab picks people up and lets them off: its side streets. */
  near<T extends { code: number }>(m: Mover, roads: readonly T[]): readonly T[] {
    if (m.vehicle !== 'pedicab') return roads;
    return roads.filter(({ code }) => this.life.geo.kinds[code >> 1] === LifeLine.roadMinor);
  }

  /**
   * Of the ways on, those that a pedicab takes: into side streets of its own area, or else the one
   * that leads back to it the most. It is on a main road only for as long as nothing leads off it.
   */
  open(m: Mover, ways: readonly number[]): readonly number[] {
    if (m.vehicle !== 'pedicab' || ways.length < 2) return ways;
    const { life } = this;
    const side = ways.filter((code) => life.geo.kinds[code >> 1] === LifeLine.roadMinor);
    const area = m.pedals === undefined ? undefined : this.areas[m.pedals];
    if (side.length < 2 || !area) return side.length ? side : ways;
    const { coords } = life.geo;
    const far = (code: number) => {
      const end = code & 1 ? life.first(code >> 1) : lastVertex(life, code >> 1);
      return dist({ x: coords[end * 2]!, y: coords[end * 2 + 1]! }, area);
    };
    const own = side.filter((code) => far(code) < area.reach);
    return own.length ? own : [side.reduce((best, code) => (far(code) < far(best) ? code : best))];
  }
}
