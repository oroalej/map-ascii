/** Where crowds go to and come from, found in the map. */
import type { RuntimeRides } from '@atlas/shared';
import { dist, type Point } from '../../math';
import { lngLatToTile } from '../../raster/tile-space';
import { inTile, PLACE_STRIDE, placeCode } from '../geometry';
import { SHOP_STRIDE } from '../lights';
import type { CrowdNet } from './net';
import type { Place, Plan, Streets, StreetTile, WayTo } from './streets';
import { waysTo } from './streets';

/**
 * `work`: shops and markets; `plaza`: monuments and fountains as well; `rank`: a corner where pedicabs
 * wait, and `stand`: one of the pack's own, which nobody else is on their way to.
 */
export type GoalKind = 'school' | 'work' | 'plaza' | 'church' | 'station' | 'rank' | 'stand';
/** Those that are found in the map. */
type Found = Exclude<GoalKind, 'rank' | 'stand'>;
export type Goal = Point & {
  kind: GoalKind;
  /** How far it reaches, m. */
  radius: number;
  /** Where one gets to it from the street. */
  place: Place;
  /** Of which of the pack's areas the pedicabs there are. */
  area?: number;
  /** Which of the pack's own stands it is. */
  stand?: number;
};
export type PedicabAreas = NonNullable<RuntimeRides['pedicabs']>['areas'];

export const GOALS = {
  /** A place farther than this from any street, m, is no goal, and those so near each other are one. */
  street: 90,
  same: { school: 70, work: 45, plaza: 60, church: 40, station: 60 },
  /** How far anybody walks to one, m. */
  reach: 700,
  /** Pedicabs wait at no more than so many corners of an area, so far from each other, m. */
  ranks: 3,
  apart: 180,
} as const;

/** All of them in the loaded tiles, each once. */
export function goalsIn(plan: Plan, streets: Streets, tiles: Iterable<StreetTile>): Goal[] {
  const goals: Goal[] = [];
  const add = (kind: Found, at: Point, radius: number) => {
    if (goals.some((one) => one.kind === kind && dist(one, at) < GOALS.same[kind])) return;
    const place = streets.nearest(at, GOALS.street + radius);
    if (place) goals.push({ ...at, kind, radius, place });
  };
  const kinds = new Map<number, Found>([
    [placeCode('school'), 'school'],
    [placeCode('worship'), 'church'],
    [placeCode('monument'), 'plaza'],
    [placeCode('fountain'), 'plaza'],
  ]);
  for (const { tile, geo } of tiles) {
    const meters = (units: number) =>
      dist(plan.from(tile, { x: 0, y: 0 }), plan.from(tile, { x: units, y: 0 }));
    const each = (
      list: Float32Array,
      stride: number,
      visit: (i: number) => { kind: Found; radius: number } | undefined,
    ) => {
      for (let i = 0; i + 1 < list.length; i += stride) {
        const p = { x: list[i]!, y: list[i + 1]! },
          goal = inTile(p) && visit(i);
        if (goal) add(goal.kind, plan.from(tile, p), goal.radius);
      }
    };
    each(geo.places, PLACE_STRIDE, (i) => {
      const kind = kinds.get(geo.places[i + 2]!);
      return kind && { kind, radius: meters(geo.places[i + 3]!) };
    });
    each(geo.stations, 2, () => ({ kind: 'station', radius: 20 }));
    each(geo.markets, 2, () => ({ kind: 'work', radius: 25 }));
    each(geo.shops, SHOP_STRIDE, (i) => ({ kind: 'work', radius: meters(geo.shops[i + 2]!) }));
  }
  return goals;
}

/**
 * The corners of each area where its side streets come out into a main one, those nearest to its middle
 * first; where none does, its busiest corner.
 */
export function ranksIn({ plan, streets }: CrowdNet, areas: PedicabAreas): Goal[] {
  const world = { z: 0, x: 0, y: 0 };
  return areas.flatMap(({ at: [lng, lat], reach }, area) => {
    const middle = plan.from(world, lngLatToTile(world, lng, lat));
    const near = streets.corners
      .map((corner) => ({ corner, far: dist(corner, middle) }))
      .filter(({ far, corner }) => far < reach && corner.links.some(({ main }) => !main))
      .sort((a, b) => a.far - b.far)
      .map(({ corner }) => corner);
    const out = near.filter(({ links }) => links.some(({ main }) => main));
    const goals: Goal[] = [];
    for (const { x, y } of out.length ? out : near.filter(({ links }) => links.length > 2)) {
      if (goals.length >= (out.length ? GOALS.ranks : 1)) break;
      const place = streets.nearest({ x, y }, 1);
      if (place && goals.every((one) => dist(one, { x, y }) >= GOALS.apart))
        goals.push({ x, y, kind: 'rank', radius: 0, place, area });
    }
    return goals;
  });
}

/** The ways to each of them, found the first time that somebody wants to go there. */
export class Ways {
  private readonly known = new Map<Place, WayTo>();
  to({ place }: Goal): WayTo {
    let way = this.known.get(place);
    if (!way) this.known.set(place, (way = waysTo(place, GOALS.reach)));
    return way;
  }
}
