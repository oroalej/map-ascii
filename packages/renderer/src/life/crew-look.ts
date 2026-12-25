/**
 * How those who close a lane look (road-repair.ts, concrete-crew.ts, checkpoint.ts), with their cones:
 * where each is on the map, and as what it is drawn.
 */
import { tileToLngLat } from '@atlas/shared';
import { HANDS, type Hand, type Spot } from './crew-hands';
import { walkFlap, type PersonLook } from './people';
import { REPAIR_SITES, type Section } from './road-repair-sites';
import type { TileLife, VisibleAgent } from './simulate';
import type { WorksThing } from './street-works';

/** A place in a street that spots are counted from: tile units, and its way. */
export type Place = Pick<Section, 'x' | 'y' | 'hx' | 'hy'>;
export const spotIn = ({ x, y, hx, hy }: Place, { perMeter }: TileLife, [along, across]: Spot) => ({
  x: x + (along * hx - across * hy) * perMeter,
  y: y + (along * hy + across * hx) * perMeter,
});
/** Where a spot is on the map, with a point 1 m ahead of it and one to its right. */
export function onMap(life: TileLife, place: Place, [along, across]: Spot, [ahead, right]: Spot) {
  const at = (...spot: Spot): [number, number] =>
    tileToLngLat(life.tile, spotIn(place, life, spot));
  const [lng, lat] = at(along, across);
  return {
    ...{ lng, lat },
    ahead: at(along + ahead, across + right),
    side: at(along - right, across + ahead),
  };
}

/** The cones: the slant at both ends, how far apart they are beside it, and how big, m. */
export const CONES = { slant: 1.2, every: 3.6, size: 0.4 } as const;
/** How long one step of whoever walks there is, m. */
const STRIDE = 0.7;

/**
 * Where the cones stand round what is fenced off, `length` m along a street so wide: a slant at both
 * ends, from the curb out, then a row along the open lane.
 */
export function coneSpots(length: number, width: number): Spot[] {
  const inner = REPAIR_SITES.inner + CONES.size / 2,
    outer = width / 2 - CONES.size / 2,
    first = length / 2 - CONES.size / 2;
  const cones: Spot[] = [-1, 1].flatMap((by) =>
    [0, 0.5, 1].map((share): Spot => [
      by * (first - CONES.slant * share),
      outer + (inner - outer) * share,
    ]),
  );
  const side = 2 * (first - CONES.slant),
    apart = Math.ceil(side / CONES.every);
  for (let i = 1; i < apart; i++) cones.push([side * (i / apart - 0.5), inner]);
  return cones;
}

/** What lies or stands there, as it is drawn. */
export const worksAgent = (works: WorksThing, fieldLabel: string) => ({
  ...{ kind: 'person' as const, flap: 0, prop: 'works' as const },
  ...{ fieldLabel, works },
});

type Looks = Pick<PersonLook, 'kind' | 'paint'> & { label: string; drawSeed: number };
/** One of them, as far as they have got. */
export function handAgent(
  life: TileLife,
  site: Place,
  { at, way, walks, busy, walked, worked, task }: Hand,
  { kind, paint, label, drawSeed }: Looks,
  wet = false,
): VisibleAgent {
  const { work, carries, throws } = task;
  const flap = walks ? walkFlap(walked, STRIDE) : 0;
  const { side: _side, ...place } = onMap(life, site, at, [Math.cos(way), Math.sin(way)]);
  return {
    ...{ ...place, drawSeed, kind: 'person', flap, stays: true, fieldLabel: label },
    people: [{ figure: 'adult', paint, lateral: 0, back: 0, flap, kind }],
    ...(work && busy ? { work, worked } : { carries: work ?? carries }),
    ...(throws && {
      throws: { ...throws, to: tileToLngLat(life.tile, spotIn(site, life, throws.to)) },
    }),
    // It stands as high round them as round anyone else in the street.
    ...(wet && { speed: walks ? HANDS.walk : 0 }),
  };
}
