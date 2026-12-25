/**
 * Whoever moves, in a file of its own that comes after late.ts (late-loader.ts): the simulation
 * starts once the map stands still, and the drawings that show them come after the first frame
 * (atlas/modules.ts). So neither the first picture nor the full shaders wait for it.
 */
export { drawLife } from './atlas/draw-life';
export { buildLifeGlyphs, packLife } from './life/draw';
export { createInlineHostLazy, createWorkerHost } from './life/host';
export { captureTap } from './life/tap-capture';
export { throng } from './life/throng';
