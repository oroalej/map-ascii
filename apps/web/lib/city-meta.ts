import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { normalizeCredits, type CityMeta } from '@atlas/shared';
import { isCityMeta } from './guards';

export type MetaState =
  | { status: 'ready'; meta: CityMeta }
  | { status: 'missing' }
  | { status: 'invalid'; message: string };

/** Pinned tiles are fetched before export; only an absent file is a valid missing-data state. */
export async function readCityMeta(
  slug: string,
  read: (path: string, encoding: 'utf8') => Promise<string> = readFile,
): Promise<MetaState> {
  let source: string;
  try {
    source = await read(join(process.cwd(), 'public', 'tiles', `${slug}.meta.json`), 'utf8');
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT')
      return { status: 'missing' };
    throw error;
  }
  const meta: unknown = JSON.parse(source);
  if (!isCityMeta(meta) || meta.slug !== slug) throw new Error(`Invalid city meta for ${slug}`);
  return { status: 'ready', meta };
}

/** A city's meta without its credits, and those by themselves: they go packed (inline-runtime.ts). */
export function apartFromCredits(state: MetaState): {
  metaState: MetaState;
  credits?: readonly string[];
} {
  if (state.status !== 'ready') return { metaState: state };
  const { attribution: credits, ...meta } = state.meta;
  return { metaState: { status: 'ready', meta: { ...meta, attribution: [] } }, credits };
}

/** The credits of files that are shipped beside the tiles, whose own credits are in their meta. */
export function withCredits(
  state: MetaState,
  ...credits: readonly (string | undefined)[]
): MetaState {
  const given = credits.filter((credit) => credit !== undefined);
  if (state.status !== 'ready' || !given.length) return state;
  const { meta } = state;
  return {
    status: 'ready',
    meta: { ...meta, attribution: normalizeCredits([...meta.attribution, ...given]) },
  };
}
