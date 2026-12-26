import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import type { LngLat } from '@atlas/shared';
import { CityHills, CityMeta, CityRelief } from '@atlas/shared/schemas';
import type { FeatureCollection, Geometry } from 'geojson';
import { copiesElsewhere } from './lib/checkouts';
import { downloadDem } from './lib/dem';
import { readJson, writeJson } from './lib/io';
import { CROWNS, hillsOf, UNDER } from './lib/hills';
import { reliefOf } from './lib/relief';
import { readDemGrid } from './lib/terrain';
import { bufferBbox } from './lib/geo';
import { blurred, readHeights, smoothed } from './lib/runoff-heights';
import { streamsOf } from './lib/streams';
import { valleysOf } from './lib/valleys';
import { files, paths, type Step } from './step';

/** The elevation model's own pixel, degrees. */
const DEM_PIXEL = 1 / 1200;
/**
 * How far around the map the land is looked at for what the sun comes up behind, km, and how finely,
 * cells to a degree and m of height: about 550 m by 20 m, which is little where it lies that far away.
 */
const AROUND = { km: 14, cells: 200, unit: 20 };
/** How far past the map's edge its valleys are followed to where they come from, km. */
const UPSTREAM = 4;

/** The lines of all running water that is mapped. */
const waterwaysIn = (features: FeatureCollection<Geometry>['features']) =>
  features.flatMap(({ geometry, properties }) => {
    if (!['stream', 'river'].includes(properties?.['waterway'] as string)) return [];
    if (geometry.type === 'LineString') return [geometry.coordinates as LngLat[]];
    return geometry.type === 'MultiLineString' ? (geometry.coordinates as LngLat[][]) : [];
  });

// Build <city>.relief.json: how high the ground lies, for a city with a mountain that clouds gather
// on. For a city with mornings of fog it also finds the valleys that cold air runs down. And
// <city>.hills.json: the same mountain finer, for the light and shade on its slopes, with the streams
// in its ravines that step 02's OSM data lacks.
export const step: Step = {
  name: '09-relief',
  async run({ city, rawDir, buildDir, outDir, offline }) {
    if (!city.climate?.mountain) {
      console.log('  no mountain');
      return;
    }
    const { regionBounds } = CityMeta.parse(await readJson(join(outDir, `${city.slug}.meta.json`)));
    const around = bufferBbox(regionBounds, AROUND.km);
    const from = { offline, copies: copiesElsewhere(paths.raw) };
    const dem = await downloadDem(around, join(rawDir, files.rawDem), from);
    const land = await readHeights(
      await downloadDem(
        bufferBbox(regionBounds, UPSTREAM + 0.5),
        join(rawDir, files.rawStreetDem),
        { ...from, spacing: 30 },
      ),
      bufferBbox(regionBounds, UPSTREAM),
    );
    const valleys = city.climate.mist && valleysOf(smoothed(land), regionBounds);
    const relief = CityRelief.parse({
      ...reliefOf(await readDemGrid(dem, regionBounds, DEM_PIXEL), regionBounds),
      around: reliefOf(
        await readDemGrid(dem, around, DEM_PIXEL),
        around,
        AROUND.cells,
        AROUND.unit,
      ),
      ...(valleys && { valleys }),
    });
    await writeJson(join(outDir, `${city.slug}.relief.json`), relief);
    const { foot } = city.climate.mountain;
    const slopes = blurred(land, CROWNS);
    const { features } = await readJson<FeatureCollection<Geometry>>(join(buildDir, files.osm));
    const lies = hillsOf(slopes, regionBounds, foot);
    const streams = streamsOf(slopes, lies.bounds, foot - UNDER, waterwaysIn(features));
    const hills = CityHills.parse({ ...lies, streams });
    await writeJson(join(outDir, `${city.slug}.hills.json`), hills);
    console.log(
      `  ${hills.cols} × ${hills.rows} cells of its slopes, ${streams.length} streams; ${gzipSync(JSON.stringify(hills)).length} bytes gzip`,
    );
    console.log(
      `  ${relief.cols} × ${relief.rows} cells, up to ${Math.max(...relief.heights) * relief.unit} m, ${relief.valleys?.length ?? 0} valleys; ${gzipSync(JSON.stringify(relief)).length} bytes gzip`,
    );
  },
};
