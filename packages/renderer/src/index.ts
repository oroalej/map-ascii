import { publicApi } from './atlas/api';
import { listen } from './atlas/input';
import { awaitScenes } from './atlas/people';
import { AtlasState, watchMap } from './atlas/state';
import type { Atlas, AtlasOptions } from './atlas/types';

export type { EmojiCue } from './life/emoji';
export type { EmojiInView } from './life/emoji-view';

export { CLASS_LABELS, type ThemeName } from './theme';
export { DEFAULT_CELLS, type CellSchedule } from './density';
export { legendEntries, legendGroup, type LegendEntry, type LegendEntryId } from './legend';
export type { FeatureInfo } from './raster/geometry';
export type { FixtureVisibility } from './life/fixtures';
export type { InView, Seen } from './in-view';
export type { SpeechInView } from './life/speech';
export type { LifeHover } from './life/hover';
export type {
  Interaction,
  SoundingAct,
  SoundingAgent,
  Surroundings,
  Underfoot,
} from './surroundings';
export type { WildCue } from './wildlife/scene';
export type { FestiveSound, FestiveSoundKind, FestiveTapKind } from './festive/types';
export type { ChristmasSound, ChristmasTap } from './festive/christmas';
export type { FiestaSound, FiestaTap } from './festive/fiesta';
export type { NewYearSound, NewYearTap } from './festive/new-year';
export type { ParadeSound, ParadeTap } from './festive/parade';
export type { RiverSound, RiverTap } from './festive/river';
export type { StreetSound, StreetTap } from './festive/street';
export type { AssemblySound, AssemblyTap } from './festive/assembly';
export type { MeetSound, MeetTap } from './festive/meet';
export type { ClimbSound, ClimbTap } from './festive/climb';
export type { PracticeSound, PracticeTap } from './festive/practice';
export type { UndasSound, UndasTap } from './festive/undas';
export type { WeatherSound } from './festive/weather';
export type { FollowState } from './follow';
export type { RenderClass } from './classes';
export type { LifeFocus, LegendFocus } from './focus';
export type { AtlasProfile } from './profile';
export type { QualityChoice, QualityState } from './quality';
export type { TiltChoice } from './tilt';
export type { ShaderTiming } from './gpu-context';
export type { WindChoice } from './life/wind';
export { cityTime, type LocalTime } from './life/clock';

export type { ProcessionRun } from './life/simulate';
export type {
  Atlas,
  AtlasEventMap,
  AtlasEventName,
  AtlasOptions,
  AtlasStats,
  FlyOptions,
  LabelInView,
  LifeSettings,
  RainChoice,
  SeasonState,
  Tool,
  ToolChange,
  ToolSaid,
} from './atlas/types';

/**
 * Create the ASCII atlas on a canvas (ARCHITECTURE.md §3). Each frame:
 * 1. choose the visible tiles and ask the worker for missing ones (tile-cache.ts)
 * 2. cell pass: rasterize tiles into one pixel per cell (class, attributes, feature id)
 * 3. overlay: place labels on the cell grid
 * 4. select pass: pick each cell's glyph from its class and neighbors
 * 5. glyph pass: draw the glyphs at full resolution
 * 6. picking: read the id buffer under the pointer back, asynchronously (picking.ts)
 * Steps 1–3 run only when the camera or tiles change (passes.ts has the passes).
 */
export function createAtlas(canvas: HTMLCanvasElement, options: AtlasOptions): Atlas {
  const atlas = new AtlasState(canvas, options);
  awaitScenes(atlas);
  atlas.observer.observe(canvas);
  atlas.raf = requestAnimationFrame(atlas.frame);
  canvas.addEventListener('webglcontextlost', atlas.onContextLost);
  canvas.addEventListener('webglcontextrestored', atlas.onContextRestored);
  atlas.watch = watchMap(atlas);
  atlas.detachInput = listen(atlas);
  return publicApi(atlas);
}
