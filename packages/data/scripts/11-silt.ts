import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { reliefAt, type LngLat, type Relief } from '@atlas/shared';
import { CityRelief, CitySilt } from '@atlas/shared/schemas';
import type { FeatureCollection, Geometry } from 'geojson';
import { localFrame } from './lib/geo';
import { readJson, writeJson } from './lib/io';
import { siltOf } from './lib/silt';
import { files, type Step } from './step';

/**
 * How far a place is from ground as high as the mountain's foot, m, and nothing for one that lies too
 * low for its water to be the mountain's. A creek is seldom mapped up to its spring, so one that
 * starts half as high as the foot is taken for one of the mountain's.
 */
export function risesFrom(relief: Relief, foot: number) {
  const [west, south, east, north] = relief.bounds;
  const cells = Array.from({ length: relief.cols * relief.rows }, (_, i): LngLat => {
    const [col, row] = [i % relief.cols, Math.floor(i / relief.cols)];
    return [
      west + ((col + 0.5) / relief.cols) * (east - west),
      north - ((row + 0.5) / relief.rows) * (north - south),
    ];
  }).filter((_, i) => relief.heights[i]! * relief.unit >= foot);
  return (at: LngLat): number | undefined => {
    const high = reliefAt(relief, ...at);
    if (high >= foot) return 0;
    if (high < foot / 2) return undefined;
    const { toMeters } = localFrame(at);
    return Math.min(...cells.map((cell) => Math.hypot(...toMeters(cell))));
  };
}

// Build <city>.silt.json: the rivers that turn brown after rain on the mountain, for a city where it
// rains on one. It needs step 02's OSM data and step 09's relief.
export const step: Step = {
  name: '11-silt',
  async run({ city, buildDir, outDir }) {
    const mountain = city.climate?.mountain;
    if (!mountain?.rain) {
      console.log('  no rain on a mountain');
      return;
    }
    const relief = CityRelief.parse(await readJson(join(outDir, `${city.slug}.relief.json`)));
    const [west, south, east, north] = relief.bounds;
    const { features } = await readJson<FeatureCollection<Geometry>>(join(buildDir, files.osm));
    const silt = CitySilt.parse(
      siltOf(features, [(west + east) / 2, (south + north) / 2], risesFrom(relief, mountain.foot)),
    );
    await writeJson(join(outDir, `${city.slug}.silt.json`), silt);
    const points = silt.reaches.reduce((sum, { half }) => sum + half.length, 0);
    console.log(
      `  ${silt.reaches.length} reaches, ${points} points; ${gzipSync(JSON.stringify(silt)).length} bytes gzip`,
    );
  },
};
