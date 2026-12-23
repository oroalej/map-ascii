import { runtimeHistory } from '@atlas/content';
import { loadCity, loadRegistry } from '@/lib/cities';

/**
 * Each city's timeline data as a static file, `/history/<slug>.json`, apart from the city page
 * because it is only read once someone looks at another year.
 */
export const dynamic = 'force-static';
export const dynamicParams = false;

/** A static export fails on a route with no paths; no city can have this slug. */
const NONE = '_none';

export async function generateStaticParams() {
  const slugs = (await loadRegistry())
    .filter((pack) => runtimeHistory(pack))
    .map((p) => p.city.slug);
  return (slugs.length ? slugs : [NONE]).map((slug) => ({ file: `${slug}.json` }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const pack = await loadCity((await params).file.replace(/\.json$/, ''));
  return Response.json((pack && runtimeHistory(pack)) ?? null);
}
