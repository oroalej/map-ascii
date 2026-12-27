import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { pack } from '@atlas/shared';
import { CityGrounds } from '@atlas/shared/schemas';
import type { Feature } from 'geojson';
import { groundsOf } from './lib/grounds';
import { readFeatures, writeJson } from './lib/io';
import { files, type Step } from './step';

// Build <city>.grounds.json: the golf course, ponds, landfill, yards of road machines and of the power company, loading yards, what stands at factories and farms, large fields, hot springs, building sites, closed roads, rebuilt streets, lights in a road, power stations, garden, young forest and paved yards that the city's pack has traced, for the
// tile worker to draw beside the published tiles. It needs step 04's features, so that no tree stands
// on a path or in another one, and changes no other output.
export const step: Step = {
  name: '16-grounds',
  async run({ city, content, buildDir, outDir }) {
    if (!content.grounds.length) {
      console.log('  no grounds');
      return;
    }
    const mapped: Feature[] = [];
    // Only what a street is rebuilt between needs to know its houses.
    const needed = content.grounds.some(({ rebuilt }) => rebuilt) ? /^(path$|road_|tree$|building$)/ : /^(path$|road_|tree$)/; // prettier-ignore
    for await (const feature of readFeatures(join(buildDir, files.merged)))
      if (needed.test(String(feature.properties?.class)) && feature.properties?.region !== true) mapped.push(feature); // prettier-ignore
    const grounds = CityGrounds.parse(groundsOf(content.grounds, mapped));
    const file = pack(grounds);
    await writeJson(join(outDir, `${city.slug}.grounds.json`), file);
    const trees = grounds.courses.reduce((sum, course) => sum + course.trees.length, 0);
    console.log(
      `  ${grounds.courses.length} golf courses with ${trees} trees, ${grounds.ponds.length} ponds, ${grounds.landfills?.length} landfills, ${grounds.depots?.length} yards of machines, ${grounds.docks?.length} loading yards, ${grounds.works?.length} factories and farms, ${grounds.tilled?.length} tilled and ${grounds.open?.fields.length} open fields, ${grounds.springs?.length} hot springs, ${grounds.sites?.length} building sites, ${grounds.roads?.length} pieces of closed roads, ${grounds.streets?.length} rebuilt streets, ${grounds.studs?.length} rows of lights in a road, ${grounds.stations?.length} power stations, ${grounds.lines?.length} power lines, ${grounds.gardens?.length} gardens, ${grounds.forests?.length} young forests, ${grounds.yards?.length} paved yards; ${gzipSync(JSON.stringify(file)).length} bytes gzip`,
    );
  },
};
