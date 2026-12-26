import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { encodeLay, hasRoom, type Lay } from '@atlas/shared';
import { CityLay, CityMeta } from '@atlas/shared/schemas';
import type { Feature } from 'geojson';
import { readFeatures, readJson, writeJson } from './lib/io';
import { OPEN } from './lib/greens';
import { layOf } from './lib/lay';
import { files, type Step } from './step';

/** The most that the file may weigh, gzipped: a little under its budget (ARCHITECTURE.md §8). */
const ROOM = 7900;
const weightOf = (lay: Lay) => gzipSync(JSON.stringify(encodeLay(lay))).length;

// Build <city>.lay.json: which roads and creeks the plots of its fields lie along, for a city whose
// pack asks for it. It needs step 04's features and the fields of step 13, and changes no other output.
export const step: Step = {
  name: '14-lay',
  async run({ city, buildDir, outDir }) {
    if (!city.climate?.crops?.lay) {
      console.log('  no fields that follow the land');
      return;
    }
    const { regionBounds } = CityMeta.parse(await readJson(join(outDir, `${city.slug}.meta.json`)));
    const [west, south, east, north] = regionBounds;
    const features: Feature[] = [];
    for await (const feature of readFeatures(join(buildDir, files.merged)))
      if (/^(farmland|rail$|road_|water_)/.test(String(feature.properties?.class))) features.push(feature); // prettier-ignore
    if (city.greens)
      for await (const feature of readFeatures(join(buildDir, files.greens)))
        // Open country (`grounds/`) has no plots, so nothing in it lies along a road.
        if (feature.properties?.class === 'farmland' && !String(feature.properties.id).startsWith(OPEN)) features.push(feature); // prettier-ignore
    const lay = layOf(features, [(west + east) / 2, (south + north) / 2], (lay) => hasRoom(lay) && weightOf(lay) < ROOM, city.climate.crops.strips?.areas); // prettier-ignore
    if (!lay) throw new Error('lay: the city has no farmland');
    const file = CityLay.parse(encodeLay(lay));
    await writeJson(join(outDir, `${city.slug}.lay.json`), file);
    const arcs = lay.lines.reduce((sum, { bends }) => sum + bends.length, 0);
    console.log(
      `  ${lay.lines.length} lines, ${arcs} arcs; ${gzipSync(JSON.stringify(file)).length} bytes gzip`,
    );
  },
};
