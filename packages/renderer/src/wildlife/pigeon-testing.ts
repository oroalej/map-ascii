/** A plaza as the tests of the pigeons lay it out (wildlife/plazas.test.ts, pigeons.test.ts). */
import type { RenderClass } from '../classes';
import type { LifeArea } from '../life/geometry';
import type { LifeTile } from '../life/simulate';
import { lngLatToTile, metersPerUnit } from '../raster/tile-space';
import { placeAt, sceneOn, tileOn } from './frog-testing';
import type { WildScene } from './scene';

/** Meters east and south of the middle of everything. */
type Spot = readonly [number, number];
type Box = readonly [west: number, north: number, east: number, south: number];
type Tree = readonly [x: number, y: number, radius: number];

const inBox = ([x, y]: Spot, [west, north, east, south]: Box) =>
  x > west && x < east && y > north && y < south;

export type Layout = {
  monuments?: readonly Spot[];
  benches?: readonly Spot[];
  paved?: readonly Box[];
  streets?: readonly Box[];
  walls?: readonly Box[];
  trees?: readonly Tree[];
};
/** A paved square of 60 m with a monument in the middle and streets all round it. */
export const SQUARE: Layout = {
  monuments: [[0, 0]],
  paved: [[-30, -30, 30, 30]],
  streets: [[-40, -38, 40, -30], [-40, 30, 40, 38], [-38, -38, -30, 38], [30, -38, 38, 38]], // prettier-ignore
};

/** What the tile knows of it. */
export function plazaTile(layout: Layout): LifeTile {
  const { monuments = [], benches = [], paved = [], streets = [], walls = [], trees = [] } = layout;
  const made = tileOn({
    places: [
      ...monuments.map((at) => ({ kind: 'monument', at: [...at] }) as const),
      ...benches.map((at) => ({ kind: 'bench', at: [...at] }) as const),
    ] as Parameters<typeof tileOn>[0]['places'] & object,
  });
  const { tile, life } = made;
  const unitsAt = (x: number, y: number) => lngLatToTile(tile, ...placeAt(x, y));
  const area = (kind: LifeArea['kind'], ring: Spot[]): LifeArea => ({
    kind,
    rings: [ring.map(([x, y]) => unitsAt(x, y))],
  });
  const box = (kind: LifeArea['kind'], [west, north, east, south]: Box) =>
    area(kind, [[west, north], [east, north], [east, south], [west, south], [west, north]]); // prettier-ignore
  // As the tile worker has it: twice as wide as the crown, for where its branches swing.
  const crown = ([x, y, radius]: Tree): LifeArea => {
    const { x: cx, y: cy } = unitsAt(x, y);
    const reach = (2 * radius) / metersPerUnit(tile);
    const ring = Array.from({ length: 25 }, (_, i) => {
      const way = (i * 2 * Math.PI) / 24;
      return { x: cx + Math.cos(way) * reach, y: cy + Math.sin(way) * reach };
    });
    return { kind: 'parking-exclusion', rings: [ring] };
  };
  life.areas = [
    ...paved.map((one) => box('peddler-exclusion', one)),
    ...streets.map((one) => box('carriageway', one)),
    ...walls.map((one) => box('blocked', one)),
    ...trees.map(crown),
  ];
  return made;
}
/** What of it is on screen at a place. */
export const landOf =
  ({ paved = [], streets = [], walls = [], trees = [] }: Layout) =>
  (x: number, y: number): RenderClass => {
    const at = [x, y] as const;
    if (trees.some(([tx, ty, radius]) => Math.hypot(tx - x, ty - y) < radius)) return 'tree_crown';
    if (walls.some((box) => inBox(at, box))) return 'building';
    if (streets.some((box) => inBox(at, box))) return 'road_minor';
    return paved.some((box) => inBox(at, box)) ? 'paving' : 'terrain';
  };
/** A view of it, 90 by 60 m. */
export const plazaScene = (
  layout: Layout = SQUARE,
  over: Parameters<typeof sceneOn>[1] = {},
): WildScene =>
  sceneOn(landOf(layout), {
    size: [90, 60],
    wide: 0.5,
    minutes: 9 * 60,
    tiles: [plazaTile(layout)],
    ...over,
  });
