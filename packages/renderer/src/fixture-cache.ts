import type { screenArea } from './grid';
import type { CellTargets } from './gpu';
import type { ThemeResources } from './gpu-context';
import type { FixturePackingScratch, PackedFixtures, StreetFixture } from './life/fixtures';

/** What the fixtures' pass (fixture-pass.ts) last packed, and for what. */
export type FixtureCache = {
  packed: PackedFixtures;
  fixtures: readonly StreetFixture[];
  atlas: ThemeResources['map']['atlas'];
  zoom: number;
  dpr: number;
  cellWidth: number;
  cellHeight: number;
  lightTexels: Uint8Array;
  lightScores: Float32Array;
  cols: number;
  rows: number;
  scratch: FixturePackingScratch;
  seasonal: boolean;
  /** Palay was packed, so the shader needs it. */
  palay: boolean;
  viewport: ReturnType<typeof screenArea>;
  /** Per cell, what a fixture written there reports when visible (`FixtureSight` bits). */
  sight: Uint16Array;
  palayKey: string;
};
/** By the targets it uploaded them to. The glyph pass (passes.ts) only looks at what there is. */
export const fixturesOf = new WeakMap<CellTargets, FixtureCache>();
