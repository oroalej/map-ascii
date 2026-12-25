/**
 * What the first picture does without, in a file of its own (late-loader.ts), so that the map's first
 * download has room: the full select and glyph shaders, which the boot shaders stand in for until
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
export { fireworksFragment, fireworksVertex } from './shaders/fireworks';
export { folkloreFragment, folkloreVertex } from './shaders/folklore';
export { glyphFragmentFor } from './shaders/glyph';
export { selectFragment, selectLiteFragment } from './shaders/select';
