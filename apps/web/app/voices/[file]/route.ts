import { voicesOf } from '@atlas/shared/schemas';
import { loadCity, loadRegistry } from '@/lib/cities';

/**
 * What the bubbles of each city say, as a static file, `/voices/<slug>.json`, apart from the city
 * page because it is only read once someone is near enough to be heard.
 */
export const dynamic = 'force-static';
export const dynamicParams = false;

export async function generateStaticParams() {
  return (await loadRegistry()).map((pack) => ({ file: `${pack.city.slug}.json` }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const pack = await loadCity((await params).file.replace(/\.json$/, ''));
  return Response.json(voicesOf(pack?.dialogue, pack?.moodWords));
}
