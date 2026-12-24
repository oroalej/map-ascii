import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { encodeRunoff, type BBox, type LngLat, type RunoffNetwork } from '@atlas/shared';
import { CityRunoff } from '@atlas/shared/schemas';
import type { FeatureCollection } from 'geojson';
import type { Geography } from './02-convert';
import type { AtlasFeature } from './03-normalize';
import { DEM_ATTRIBUTION } from './lib/dem';
import { detailBounds, localFrame } from './lib/geo';
import { readFeatures, readJson, writeJson } from './lib/io';
import { drain } from './lib/runoff-flood';
import { streetGraph, type OsmTags } from './lib/runoff-graph';
import { groundOf } from './lib/runoff-ground';
import { heightAt, readHeights, smoothed, type Heights } from './lib/runoff-heights';
import { pourAt } from './lib/runoff-mouths';
import { streamsOf } from './lib/runoff-network';
import {
  banksOf,
  buildingShapes,
  nearby,
  openWater,
  outletsAt,
  outlineOf,
} from './lib/runoff-water';
import { inTerritory, Territory } from './lib/territory';
import { files, type Step } from './step';

const CAP = 60 * 1024;

/**
 * The streams that rain makes in the streets within `bounds`, all the way to where they end. `tags`
 * finds what OSM says of a feature; `shown`, whether the map has anything at a place.
 */
export function runoffOf(
  features: readonly AtlasFeature[],
  tags: (feature: AtlasFeature) => OsmTags,
  heights: Heights,
  bounds: BBox,
  shown?: (at: LngLat) => boolean,
): Omit<RunoffNetwork, 'source'> {
  const [west, south, east, north] = bounds;
  const frame = localFrame([(west + east) / 2, (south + north) / 2]);
  const graph = streetGraph(features, tags, frame, bounds);
  const land = graph.at.map(([lng, lat]) => heightAt(heights, lng, lat));
  const water = openWater(features, frame);
  const buildings = buildingShapes(features, frame);
  const walls = nearby(buildings.flatMap(outlineOf));
  const banks = banksOf(graph, nearby(water.stretches), walls);
  const drainage = drain(graph, land, outletsAt(graph, banks, land));
  return streamsOf(graph, drainage, groundOf(graph, water, buildings), {
    heights: land,
    pour: (node) => pourAt(graph, frame, heights, walls, node, banks[node]),
    ...(shown && { shown }),
  });
}

// The streams that hard rain makes in the streets, down the measured land with its hollows filled
export const step: Step = {
  name: '10-runoff',
  async run({ city, rawDir, buildDir, outDir }) {
    const config = city.climate?.runoff;
    if (!config) {
      console.log('  no runoff');
      return;
    }
    const features: AtlasFeature[] = [];
    for await (const feature of readFeatures(join(buildDir, files.merged)))
      features.push(feature as AtlasFeature);
    // What passes over the ground or under it is only told by tags that the map has no use for.
    const osm = await readJson<FeatureCollection>(join(buildDir, files.osm));
    const tags = new Map(osm.features.map((f) => [`osm:${String(f.id)}`, f.properties ?? {}]));
    const geography = await readJson<Geography>(join(buildDir, files.geography));
    const territory = Territory.parse(await readJson(join(buildDir, files.territory)));
    const bounds = detailBounds(city, geography.bounds, geography.regionBounds);
    const dir = join(rawDir, files.rawStreetDem);
    const tiles = (await readdir(dir).catch(() => [] as string[]))
      .filter((file) => file.endsWith('.tif'))
      .sort();
    const heights = smoothed(
      await readHeights(
        tiles.map((file) => join(dir, file)),
        bounds,
      ),
    );
    const { streams, mouths } = runoffOf(
      features,
      (feature) => tags.get(feature.properties.id) ?? feature.properties,
      heights,
      bounds,
      (at) => inTerritory(...at, territory),
    );
    const source = `${config.source} ${DEM_ATTRIBUTION}.`;
    const data = CityRunoff.parse(encodeRunoff({ streams, mouths, source }));
    const bytes = gzipSync(JSON.stringify(data) + '\n').length;
    if (bytes > CAP)
      throw new Error(
        `runoff exceeds 60 KiB gzip (${bytes} bytes); raise LEAST_HA in lib/runoff-network.ts`,
      );
    await writeJson(join(outDir, `${city.slug}.runoff.json`), data);
    console.log(`  ${streams.length} streams, ${mouths.length} mouths; ${bytes} bytes gzip`);
  },
};
