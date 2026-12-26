import type { OverlayCover } from '@atlas/shared';
import { CityOverlayCover } from '@atlas/shared/schemas';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

/** An archive that adds to a city's own (`<slug>.<name>.pmtiles`), and the tiles it has something in. */
export type CityOverlay = { name: string; cover: OverlayCover };

/** The ones there are, in the order that they are laid over the map. */
const OVERLAYS = ['houses', 'beyond'] as const;

/** A city's overlays. Build time only: what each covers goes into the page, so that no view asks for one in vain. */
export async function cityOverlays(
  slug: string,
  directory = join(process.cwd(), 'public', 'tiles'),
): Promise<CityOverlay[] | undefined> {
  const found: CityOverlay[] = [];
  for (const name of OVERLAYS) {
    let source: string;
    try {
      source = await readFile(join(directory, `${slug}.${name}.json`), 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      throw error;
    }
    found.push({ name, cover: CityOverlayCover.parse(JSON.parse(source)) });
  }
  return found.length ? found : undefined;
}
