import type { packLife } from '../src/life/draw';

type Args = Parameters<typeof packLife>;
export type PuffPacking = (
  out: Args[0],
  grid: Args[1],
  agents: Args[2],
  theme: Args[3],
  glyphIndex: Args[4],
  sun?: Args[5],
  glyphs?: Args[6],
  puffs?: Float64Array,
) => number;

/** Select once per frozen graph, before correctness checks or timed samples. */
export function adaptPuffPacking(pack: typeof packLife, source: string): PuffPacking {
  const start = source.indexOf('export function packLife(');
  const end = source.indexOf('): number', start);
  if (start < 0 || end < start) throw new Error('Unrecognized packLife signature');
  const signature = source.slice(start, end);
  // Historical graphs take the puffs as their eighth argument, or after the metadata, or not at all.
  const historical = pack as unknown as (...args: unknown[]) => number;
  if (!/\bpuffs\b/.test(signature))
    return (out, grid, agents, theme, glyphIndex, sun, glyphs) =>
      pack(out, grid, agents, theme, glyphIndex, sun, glyphs);
  const between = /\bmetadata\s*:/.test(signature) ? [undefined] : [];
  return (out, grid, agents, theme, glyphIndex, sun, glyphs, puffs) =>
    historical(out, grid, agents, theme, glyphIndex, sun, glyphs, ...between, puffs);
}
