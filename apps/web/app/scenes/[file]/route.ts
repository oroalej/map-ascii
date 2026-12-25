import { dialogueChoices } from '@atlas/shared';
import { loadCity, loadRegistry } from '@/lib/cities';

/**
 * What the people of each city can say, and when, as a static file, `/scenes/<slug>.json`. The
 * simulation starts with it, so it is apart from the words (`/voices/<slug>.json`), which are many
 * times larger, and from the city page, which would grow with every new line.
 */
export const dynamic = 'force-static';
export const dynamicParams = false;

export async function generateStaticParams() {
  return (await loadRegistry()).map((pack) => ({ file: `${pack.city.slug}.json` }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const pack = await loadCity((await params).file.replace(/\.json$/, ''));
  return Response.json(pack?.dialogue ? dialogueChoices(pack.dialogue) : []);
}
