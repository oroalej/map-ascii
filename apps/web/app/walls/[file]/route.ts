import { runtimeFacades } from '@atlas/shared';
import { loadCity, loadRegistry } from '@/lib/cities';

/**
 * What the walls of each city's known buildings look like, as a static file, `/walls/<slug>.json`,
 * apart from the city page because it is only read once someone tilts the map.
 */
export const dynamic = 'force-static';
export const dynamicParams = false;

export async function generateStaticParams() {
  return (await loadRegistry()).map((pack) => ({ file: `${pack.city.slug}.json` }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const pack = await loadCity((await params).file.replace(/\.json$/, ''));
  return Response.json(runtimeFacades(pack?.city.facades ?? []));
}
