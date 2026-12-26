import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import {
  type CeremonyConfig,
  type City,
  type CityGatherings,
  type ClimbConfig,
  type LngLat,
  type RuntimeClimb,
  type SchoolYard,
  isRoofBuilding,
} from '@atlas/shared';
import { CityGatheringsFile, CityMeta } from '@atlas/shared/schemas';
import type { Feature, FeatureCollection, Geometry, Position } from 'geojson';
import { clearanceWidth, simplifyLine } from './lib/geo';
import { readFeatures, readJson, writeJson } from './lib/io';
import { yardOf, type Obstacles, type SchoolGrounds } from './lib/yards';
import { files, type Step } from './step';

type Props = { id?: string; class?: string; kind?: string; height?: number; crown?: number; width?: number }; // prettier-ignore

/** How far round a wall, a tree and a fence pupils keep, m; a tree's crown would hide whoever is under it. */
const ROUND = { building: 2.5, tree: 3, line: 1 } as const;
/** What grows or stands on the ground of a school, where nobody lines up. */
const TAKEN = new Set(['trees', 'shrubs', 'planting', 'water_area', 'seating', 'parking', 'building_woodwork']); // prettier-ignore

/** Every school's grounds, and what stands on any ground, of a city's merged features. */
export async function groundsFrom(
  features: AsyncIterable<Feature> | Iterable<Feature>,
  /** See `CeremonyConfig`. */
  also: NonNullable<CeremonyConfig['also']> = [],
) {
  const named = new Map(also.map(({ school, near }) => [school, near]));
  const schools: SchoolGrounds[] = [];
  const rings: { ring: Position[]; building: boolean; round: number }[] = [];
  const lines: { line: Position[]; round: number }[] = [];
  const dots: { at: Position; round: number }[] = [];
  for await (const { geometry, properties } of features) {
    const {
      id,
      class: name = '',
      kind,
      height = 0,
      crown = 0,
      width,
    } = (properties ?? {}) as Props;
    const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : []; // prettier-ignore
    const outer = polygons.map(([ring]) => ring!);
    if (id && (kind === 'amenity=school' || named.has(id)) && outer.length && !(height > 0))
      schools.push({ id, rings: outer, near: named.get(id) });
    else if (isRoofBuilding(name) && height > 0)
      for (const ring of outer) rings.push({ ring, building: true, round: ROUND.building });
    else if (TAKEN.has(name))
      for (const ring of outer) rings.push({ ring, building: false, round: 1 });
    else if (name === 'tree' && geometry.type === 'Point')
      dots.push({ at: geometry.coordinates, round: Math.max(ROUND.tree, crown / 2) });
    else if (geometry.type === 'LineString') {
      const road = /^(road_|path$)/.test(name);
      const round = road
        ? clearanceWidth({ class: name, ...(width && { width }) }) / 2
        : ROUND.line;
      if (road || /^(water_|barrier$|rail$)/.test(name))
        lines.push({ line: geometry.coordinates, round });
    }
  }
  return { schools, obstacles: { rings, lines, dots } };
}

/** Where each school lines up, and in what, if that is known. */
export const yardsOf = (
  schools: readonly SchoolGrounds[],
  obstacles: Obstacles,
  { uniforms = [] }: Pick<CeremonyConfig, 'uniforms'>,
): SchoolYard[] =>
  schools.flatMap((school) => {
    const yard = yardOf(school, obstacles);
    if (!yard) return [];
    const own = uniforms.find((one) => one.school === school.id);
    const ink = (color: string) => parseInt(color.slice(1), 16);
    return own ? { ...yard, wears: [ink(own.shirt), ink(own.legs)] as [number, number] } : yard;
  });

/** How far the line of a trail may be from the mapped one, m, and to how many decimals: about 1 m. */
const TRAIL = { off: 0.8, decimals: 5 } as const;
/** The trail of those who climb, out of the OSM features, as it is mapped: from its foot to the top. */
export function climbFrom(
  { title: _, sources: __, trail, ...climb }: ClimbConfig,
  features: Iterable<Feature<Geometry | null>>,
): RuntimeClimb {
  const id = trail.replace(/^osm:/, '');
  for (const { geometry, properties } of features) {
    if (properties?.['id'] !== id || geometry?.type !== 'LineString') continue;
    const line = simplifyLine(geometry.coordinates as LngLat[], TRAIL.off);
    return {
      ...climb,
      trail: line.map(([lng, lat]) => [+lng.toFixed(TRAIL.decimals), +lat.toFixed(TRAIL.decimals)]),
    };
  }
  throw new Error(`no trail ${trail}`);
}

/** What the browser needs of the pack's own words, with the yards and the trail that were found. */
export function gatheringsFrom(
  { calendar, ceremony, venues = [] }: NonNullable<City['gatherings']>,
  yards: CityGatherings['yards'],
  climb?: RuntimeClimb,
): CityGatherings {
  const { terms, holidays } = calendar;
  return {
    version: 1,
    calendar: { terms, holidays },
    ...(ceremony && {
      ceremony: { weekday: ceremony.weekday, at: ceremony.at, flag: ceremony.flag },
    }),
    venues: venues.map(({ sources: _, title: __, ...venue }) => venue),
    yards,
    ...(climb && { climb }),
  };
}

// Build <city>.gatherings.json: the school calendar, its sports complexes, and where each school's
// pupils line up, and the trail to the camp on its mountain. It changes no other output, so `--from 17` runs over the published tiles' meta.
export const step: Step = {
  name: '17-gatherings',
  async run({ city, buildDir, outDir }) {
    if (!city.gatherings) {
      console.log('  no gatherings');
      return;
    }
    const { bounds } = CityMeta.parse(await readJson(join(outDir, `${city.slug}.meta.json`)));
    const { schools, obstacles } = await groundsFrom(
      readFeatures(join(buildDir, files.merged)),
      city.gatherings.ceremony?.also,
    );
    const { ceremony, climb } = city.gatherings;
    const yards = ceremony ? yardsOf(schools, obstacles, ceremony) : [];
    // A yard that somebody has asked for by its place is not lost silently.
    for (const { school } of ceremony?.also ?? [])
      if (!yards.some((yard) => yard.school === school)) throw new Error(`no room for a yard at ${school}`); // prettier-ignore
    const osm = climb && (await readJson<FeatureCollection>(join(buildDir, files.osm))).features;
    const file = CityGatheringsFile.parse(
      gatheringsFrom(city.gatherings, yards, climb && climbFrom(climb, osm!)),
    );
    await writeJson(join(outDir, `${city.slug}.gatherings.json`), file);
    const here = yards.filter(({ at: [lng, lat] }) => lng > bounds[0] && lng < bounds[2] && lat > bounds[1] && lat < bounds[3]); // prettier-ignore
    console.log(
      `  yards at ${yards.length} of ${schools.length} schools, ${here.length} of them in the city's bounds; ` +
        `${file.venues.length} venues; ${file.climb?.trail.length ?? 0} points of a trail; ${gzipSync(JSON.stringify(file)).length} bytes gzip`,
    );
  },
};
