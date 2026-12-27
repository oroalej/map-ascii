/**
 * What the first picture does without, in a file of its own (late-loader.ts), so that the map's first
 * download has room: the full select and glyph shaders and the cells' light, which the boot shaders stand in for until
 * they have linked (gpu-context.ts `Boot`), and what draws only once those are in use. A pass that
 * needs the full shaders belongs here, or in a file that atlas/modules.ts fetches after the first frame.
 */
export {
  bloomCompositePass,
  bloomExtractPass,
  bloomPrograms,
  bloomStrength,
  createBloomTarget,
  releaseBloom,
  sparkViewport,
} from './bloom';
// What stands along the streets, its decorations and the palay that dries there (atlas/street.ts).
export { fixturePass } from './fixture-pass';
export { palayFixtures, palayStateOf, tileFixtures } from './life/fixtures';
export { createSeasonalFixtureCache } from './life/seasonal';
export { burningIn, candleLamps } from './life/seasonal-candles';
export { installationLamps } from './life/seasonal-installations';
export { createUtilityFixtureCache } from './life/utilities';
export { fireworksFragment, fireworksVertex } from './shaders/fireworks';
export { folkloreFragment, folkloreVertex } from './shaders/folklore';
export { glyphFragmentFor } from './shaders/glyph';
export { cellLightFragment } from './shaders/cell-light';
export { selectFragment } from './shaders/select';
