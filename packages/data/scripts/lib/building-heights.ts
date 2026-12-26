/**
 * Heights for the buildings nobody measured, from the satellite pictures of Google's Open Buildings
 * 2.5D Temporal (`building_heights` in the city config). The pictures are off by some meters
 * against the map and blur a small house into the ground around it, so each building is read where
 * that year's picture has it, and only in the cells the picture is surest of.
 */
import type { ContentBundle } from '@atlas/content';
import { isRoofBuilding, type BBox, type LngLat } from '@atlas/shared';
import type { MultiPolygon, Polygon } from 'geojson';
import type { AtlasFeature } from '../03-normalize';
import { buildingHeight } from './classify';
import { inZone, measureShifts, PRESENT, type BuildingCells, type Shift } from './first-seen';
import {
  cellAt,
  savedGrid,
  temporalGrids,
  toUtm,
  utmEpsg,
  utmZone,
  valueAt,
  type Band,
  type TemporalGrid,
} from './first-seen-rasters';
import { bboxContains } from './geo';
import { isStandingBuilding } from './obstacles';
import { onTheMap } from './seen-houses';

const BANDS = ['presence', 'height'] as const satisfies readonly Band[];
export type HeightGrids = Record<(typeof BANDS)[number], TemporalGrid>;

/** Room around the city for the pictures' shift, and for buildings that stand on its edge. */
const MARGIN_M = 100;
/** Whatever is lower is the ground's blur, not a roof people walk under. */
export const LOWEST_M = 2.5;
/** Finer would only store the model's noise: it is off by 1.5 m on average. */
const STEP_M = 0.5;
/** Cells (square meters) that a height rests on, at least. */
const MIN_CELLS = 4;
/** The share of a footprint's best presence that a cell needs to count as the building. */
const SURE = 0.8;
/** A tall building is hard to miss: with less presence than this, one above `DIM_M` is a mistake. */
const CLEAR = 0.6;
const DIM_M = 10;
/** What reads so many times as high as it is wide is a small lot under part of a tall block. */
const SLENDER = 3.5;
/**
 * Storeys count as 3 m, and those of a hall or a mall are higher: a picture that shows more than
 * this many times as much is right.
 */
const HIGH_STOREYS = 1.5;

/** A map rectangle in the meters of a UTM zone, with a margin. */
export function utmBbox([west, south, east, north]: BBox, zone: number, isSouth: boolean): BBox {
  const middle = [(west + east) / 2, (south + north) / 2] as const;
  // Its edges bend in UTM, so the corners alone can miss a few meters.
  const points = [west, middle[0], east].flatMap((lng) =>
    [south, middle[1], north].map((lat) => toUtm([lng, lat], zone, isSouth)),
  );
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  return [
    Math.min(...xs) - MARGIN_M,
    Math.min(...ys) - MARGIN_M,
    Math.max(...xs) + MARGIN_M,
    Math.max(...ys) + MARGIN_M,
  ];
}

/** A map rectangle where the pictures have it. */
const pictured = (bbox: BBox) => {
  const [zone, south] = [utmZone((bbox[0] + bbox[2]) / 2), bbox[1] + bbox[3] < 0];
  return { epsg: utmEpsg(zone, south), area: utmBbox(bbox, zone, south) };
};

/** Save a year's heights over `bbox`, and the presence that says where they mean a building. */
export async function fetchBuildingHeights(
  bbox: BBox,
  year: number,
  dir: string,
  options: { offline: boolean; refresh?: boolean },
): Promise<void> {
  const { epsg, area } = pictured(bbox);
  for (const band of BANDS)
    for await (const grid of temporalGrids(band, area, epsg, [year], dir, options))
      console.log(`  building ${band} in ${year}: ${grid.width} × ${grid.height} m`);
}

/** What `fetchBuildingHeights` saved, which must cover `bbox`: outside it all would look hidden. */
export async function readBuildingHeights(
  bbox: BBox,
  year: number,
  dir: string,
): Promise<HeightGrids> {
  const { epsg, area } = pictured(bbox);
  const [presence, height] = await Promise.all(
    BANDS.map((band) =>
      savedGrid(
        dir,
        band,
        year,
        (header) => header.epsg === epsg && bboxContains(header.bbox, area),
      ),
    ),
  );
  if (!presence || !height)
    throw new Error(`No saved building heights for ${year} covering the city; rerun from step 01`);
  return { presence, height };
}

const quantile = (values: readonly number[], at: number) =>
  [...values].sort((a, b) => a - b)[Math.floor(at * (values.length - 1))]!;

/**
 * A building's height: the median of the cells that are surely building. A small house has few,
 * and beside them the picture slopes down to the ground; a plain average would sink it.
 * Undefined when the picture doesn't show a building there, or one that can't be this one.
 */
export function measuredHeight(
  { presence, height }: HeightGrids,
  cells: readonly LngLat[],
  [dx, dy]: Shift,
): number | undefined {
  const seen = cells.flatMap(([x, y]) => {
    const sure = valueAt(presence, cellAt(presence, x + dx, y + dy));
    const meters = valueAt(height, cellAt(height, x + dx, y + dy));
    return sure === undefined || meters === undefined ? [] : [{ sure, meters }];
  });
  if (seen.length < MIN_CELLS) return undefined;
  const best = quantile(
    seen.map(({ sure }) => sure),
    0.9,
  );
  const roof = seen.filter(({ sure }) => sure >= Math.max(PRESENT, SURE * best));
  if (roof.length < MIN_CELLS) return undefined;
  const meters = quantile(
    roof.map((cell) => cell.meters),
    0.5,
  );
  if (best < CLEAR && meters > DIM_M) return undefined;
  if (meters > SLENDER * Math.sqrt(cells.length)) return undefined;
  return Math.max(LOWEST_M, Math.round(meters / STEP_M) * STEP_M);
}

/** The buildings whose height the city pack gives. */
export const curatedHeights = ({
  details,
  landmarks,
}: Pick<ContentBundle, 'details' | 'landmarks'>): ReadonlySet<string> =>
  new Set([
    ...details.flatMap((pack) => pack.building_overrides.map(({ osm_id }) => osm_id)),
    ...landmarks.flatMap(({ id, height_m }) => (height_m === undefined ? [] : [id])),
  ]);

type Area = AtlasFeature & { geometry: Polygon | MultiPolygon };

/** Belfries, roof wings, graves and the like: authored shapes with a height of their own. */
const isPart = ({ properties: p }: AtlasFeature) =>
  p.class.startsWith('building') &&
  (!isRoofBuilding(p.class) || p.id.startsWith('detail:')) &&
  (p.height ?? 0) > 0;

const isArea = (feature: AtlasFeature): feature is Area =>
  feature.geometry.type === 'Polygon' || feature.geometry.type === 'MultiPolygon';

const footprint = ({ geometry, properties }: Area) => ({
  id: properties.id,
  polygons: (geometry.type === 'Polygon'
    ? [geometry.coordinates]
    : geometry.coordinates) as LngLat[][][],
});

/** The cells of a grid's zone that standing buildings cover, parts of them left out. */
export const standingCells = (
  features: readonly AtlasFeature[],
  { epsg }: Pick<TemporalGrid, 'epsg'>,
): BuildingCells[] =>
  inZone(
    features
      .filter(isArea)
      .filter((feature) => isStandingBuilding(feature) && !isPart(feature))
      .map(footprint),
    epsg % 100,
    epsg > 32_700,
  );

/** One number per cell: UTM meters stay below 2^20 east and 2^24 north. */
const cellKey = ([x, y]: LngLat) => y * 2 ** 20 + x;

export type BuildingHeightStats = {
  measured: number;
  /** Buildings the picture doesn't show, given the median height of others like them. */
  typical: number;
  /** Buildings that keep their height, by the reason. */
  kept: Record<'mapped' | 'curated' | 'parts' | 'unseen', number>;
  median: number;
  highest: number;
};

/** Measured buildings that a median rests on, at least. */
const MIN_TYPICAL = 20;
/** Buildings between two of these sizes, in square meters, are about as high as each other. */
const SIZES = [150, 400, 2000] as const;
const sizeOf = ({ cells }: BuildingCells) => SIZES.filter((most) => cells.length >= most).length;

/**
 * Give each building that only has its class's default height the one its year's picture shows.
 * A mapped or curated height wins, but for mapped storeys that the picture shows to be high ones. A
 * building with authored parts on it, no lower than itself, keeps the height they were drawn
 * against: theirs count from the ground, so a new one could swallow them. A building too new, too
 * small or too hidden for the picture, or that it is known to misread, gets the median of those of
 * its class and size here, which is a better guess than a default made for every city.
 */
export function applyBuildingHeights(
  features: readonly AtlasFeature[],
  grids: HeightGrids,
  {
    curated,
    mistyped = [],
    misread = [],
  }: {
    curated: ReadonlySet<string>;
    mistyped?: readonly string[];
    misread?: readonly string[];
  },
): { stats: BuildingHeightStats; warnings: string[] } {
  const { epsg, year } = grids.height;
  const cellsOf = (areas: readonly Area[]) =>
    inZone(areas.map(footprint), epsg % 100, epsg > 32_700);
  const authored = features.filter(isArea).filter(isPart);
  /** How high the authored parts stand, by cell. */
  const parts = new Map<number, number>();
  cellsOf(authored).forEach((part, i) => {
    const height = authored[i]!.properties.height!;
    for (const key of part.cells.map(cellKey))
      parts.set(key, Math.max(height, parts.get(key) ?? 0));
  });
  const buildings = features
    .filter(isArea)
    .filter((feature) => isStandingBuilding(feature) && !isPart(feature));
  const cells = cellsOf(buildings);
  const shiftOf = measureShifts(onTheMap(cells), grids.presence);

  const kept: BuildingHeightStats['kept'] = { mapped: 0, curated: 0, parts: 0, unseen: 0 };
  const all: number[] = [];
  /** Measured heights by class, and by class and size. */
  const alike = new Map<string, number[]>();
  const hidden: { properties: AtlasFeature['properties']; size: string }[] = [];
  const unused = { mistyped: new Set(mistyped), misread: new Set(misread) };
  buildings.forEach(({ properties }, i) => {
    const building = cells[i]!;
    const { id, class: cls, start_year = year, end_year = Infinity } = properties;
    let mapped = properties.height_mapped;
    if (mapped && unused.mistyped.delete(id)) {
      mapped = undefined;
      properties.height = buildingHeight({ building: 'yes' }, cls);
    }
    const reason = curated.has(id)
      ? 'curated'
      : mapped === 'height'
        ? 'mapped'
        : building.cells.some(
              (cell) => (parts.get(cellKey(cell)) ?? -1) >= (properties.height ?? 0),
            )
          ? 'parts'
          : undefined;
    if (reason) {
      kept[reason]++;
      return;
    }
    let height =
      start_year <= year && end_year > year
        ? measuredHeight(grids, building.cells, shiftOf(building))
        : undefined;
    if (height !== undefined && unused.misread.delete(id)) height = undefined;
    if (mapped && !(height && height > HIGH_STOREYS * properties.height!)) {
      kept.mapped++;
      return;
    }
    const size = `${cls}/${sizeOf(building)}`;
    if (height === undefined) hidden.push({ properties, size });
    else {
      properties.height = height;
      all.push(height);
      for (const key of [cls, size]) {
        const others = alike.get(key);
        if (others) others.push(height);
        else alike.set(key, [height]);
      }
    }
  });
  const medians = new Map(
    [...alike].flatMap(([key, heights]) =>
      heights.length < MIN_TYPICAL ? [] : [[key, quantile(heights, 0.5)] as const],
    ),
  );
  for (const { properties, size } of hidden) {
    const height = medians.get(size) ?? medians.get(properties.class);
    if (height === undefined) kept.unseen++;
    else properties.height = height;
  }
  return {
    stats: {
      measured: all.length,
      typical: hidden.length - kept.unseen,
      kept,
      median: all.length ? quantile(all, 0.5) : 0,
      highest: all.length ? quantile(all, 1) : 0,
    },
    warnings: [
      ...[...unused.mistyped].map((id) => `mistyped ${id} is no building with a mapped height`),
      ...[...unused.misread].map((id) => `misread ${id} is no building with a measured height`),
    ].map((problem) => `building_heights: ${problem}`),
  };
}
