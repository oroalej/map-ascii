/** What every ASCII drawing is given (drawings.ts), and what its shader asks for. */
import type { CellTargets, GL } from '../gpu';
import type { Programs, ThemeResources } from '../gpu-context';
import type { Grid, GridPlacement, View } from '../grid';
import type { StreetFixture } from '../life/fixtures';
import type { SignalOffsets } from '../life/signals';
import type { VisibleAgent } from '../life/simulate';
import type { Sun } from '../life/sun';
import type { FrameLighting, Weather } from '../passes';
import type { RoadLayers } from '../roads';
import type { SceneTarget } from '../scene';

/** The characters of a frame: how large, how many, and where on the ground (ascii.ts). */
export type PickGrid = {
  scene: SceneTarget;
  box: readonly [number, number];
  slots: readonly [number, number];
  base: readonly number[];
  offset: readonly number[];
  /** Ground meters in a canvas px. */
  metersPerPx: number;
};

export type DrawingFrame = PickGrid & {
  /** The canvas's own, not the scene's. */
  view: View;
  grid: Grid;
  placement: GridPlacement;
  /** The tiles' records: streets, tracks, walls and trees. */
  layers: RoadLayers;
  agents: readonly VisibleAgent[];
  /** Lamps, signals, poles, flags and what the season hangs up; and the signals' clock. */
  fixtures: readonly StreetFixture[];
  clock: { at: number; offsets?: SignalOffsets | undefined };
  theme: ThemeResources;
  lighting: FrameLighting;
  weather: Weather;
  sun: Sun | null;
  daylight: number;
  time: number;
  focused: boolean;
};

/** Draws into the picks, which are bound, one fragment a character. Leaves blending off. */
export type Drawing = (
  gl: GL,
  programs: Programs,
  targets: CellTargets,
  frame: DrawingFrame,
) => void;

/** What `drawingGlsl` asks for. */
export function drawingUniforms(targets: CellTargets, frame: DrawingFrame) {
  const { view, grid, scene } = frame;
  return {
    u_scene: scene.texture,
    u_subClass: targets.sub.classTex,
    u_size: [scene.width, scene.height],
    u_box: frame.box,
    u_offset: frame.offset,
    u_base: frame.base.map((at) => at & 4095),
    u_shift: [grid.shiftX, grid.shiftY],
    u_cell: [view.cellDev.w, view.cellDev.h],
    u_perMeter: 1 / frame.metersPerPx,
    u_focus: frame.focused,
    u_accent: frame.theme.uniforms.accent,
  };
}
