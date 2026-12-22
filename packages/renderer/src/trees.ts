/**
 * The trees' CPU side (shaders/trees.ts): which looks a city's trees take, and the pass over the
 * tiles' tree records. Part of the ink layer's module (ink.ts), so it is outside the startup
 * download; until its program links, and without the layer, the cells draw the crowns.
 */
import { TREE_LOOKS, type TreeMix } from '@atlas/shared';
import { classId, MAX_CLASSES } from './classes';
import { setChangedUniforms, type CellTargets, type GL } from './gpu';
import type { Programs, ThemeResources } from './gpu-context';
import type { Grid, GridPlacement, View } from './grid';
import { optionalProgram } from './optional-programs';
import { sunVector, type FrameLighting, type Weather } from './passes';
import type { Sun } from './life/sun';
import { CROWN, CROWN_LAYERS, paintCrown } from './crowns';
import { inkAtlas } from './ink';
import type { ProgramInfo } from './program-info';
import { COVERS, groundFills, roadPlace, type RoadLayers } from './roads';
import { leafFragment, leafVertex } from './shaders/crowns';
import { ROAD_LOOK, RoadCover } from './shaders/roads';
import { TREE_CORNERS, treeFragment, treeVertex } from './shaders/trees';

/** How common each look is among trees the map gives no kind, unless the city's pack says. */
export const TREE_MIX: TreeMix = {
  dome: 5,
  spreading: 3,
  layered: 2,
  flowering: 1.5,
};

/**
 * Mapped woods have no trees of their own: how far apart to draw them, m and least
 * CSS px. A power of two, so that the lattice closes where the meters wrap (life/sky.ts).
 */
const WOODS = { apart: 8, least: 15 } as const;
const WOODED = Int32Array.from({ length: MAX_CLASSES }, (_, id) =>
  Number(id === classId('trees') || id === classId('shrubs')),
);

/** Bushes keep to open ground, a plot of `apart` m each, once a meter is this many CSS px. */
const BUSHES = { apart: 4, from: [7, 11] } as const;
const OPEN = Int32Array.from({ length: MAX_CLASSES }, (_, id) =>
  Number(id === 0 || ['grass', 'park', 'planting'].some((name) => id === classId(name))),
);

/**
 * The lattice that fills woods, fixed to the ground: every other tree of a level is one of the
 * level above, so a zoom adds trees between the ones that stand. `origin` and `step` as in
 * `FrameLighting`, `cells` in the grid.
 */
export function woodsLattice(
  origin: readonly number[],
  step: readonly number[],
  cells: readonly [number, number],
  perMeter: number,
  dpr: number,
): { apart: number; first: [number, number]; size: [number, number]; come: number } {
  const level = Math.max(0, Math.log2((WOODS.least * dpr) / (WOODS.apart * perMeter)));
  const apart = WOODS.apart * 2 ** Math.ceil(level);
  // At the finest level, and as soon as a level has opened by a third, they are all in.
  const come = level === 0 ? 1 : Math.min(1, (Math.ceil(level) - level) * 3);
  return { apart, ...lattice(origin, step, cells, apart), come };
}

/** The sites of a lattice `apart` m wide that cover the grid: the first, and how many. */
function lattice(
  origin: readonly number[],
  step: readonly number[],
  cells: readonly [number, number],
  apart: number,
): { first: [number, number]; size: [number, number] } {
  const axis = (k: 0 | 1): [number, number] => {
    const from = origin[k]!,
      to = from + cells[k] * step[k]!;
    const first = Math.floor(Math.min(from, to) / apart) - 1;
    return [first, Math.ceil(Math.max(from, to) / apart) + 2 - first];
  };
  const x = axis(0),
    y = axis(1);
  return { first: [x[0], y[0]], size: [x[1], y[1]] };
}

/** Trees are at least this many CSS px across from their trunk. */
const LEAST = 2.5;

/** A mix as the shader reads it: up to which share of the dice each look goes. */
export function lookShares(mix: TreeMix = TREE_MIX): number[] {
  const weights = TREE_LOOKS.map((look) => mix[look] ?? 0);
  const total = weights.reduce((sum, w) => sum + w, 0);
  if (!(total > 0)) return lookShares();
  let sum = 0;
  return weights.map((w) => (sum += w) / total);
}

/** What a crown goes under: buildings and markers, but not its own trunk's sign. */
let over: Int32Array | undefined;
const crownOver = (): Int32Array =>
  (over ??= COVERS.map((cover, id) =>
    id === classId('tree') || cover === RoadCover.over
      ? 0
      : cover === RoadCover.standing
        ? 1
        : cover === RoadCover.cell
          ? 2
          : 0,
  ));

/**
 * The program, once it has linked and the trees' pictures are painted (crowns.ts), a look a frame.
 */
export function treeProgram(gl: GL, programs: Programs, font: string): ProgramInfo | undefined {
  const leaf = optionalProgram(gl, programs, 'leaves', leafVertex, leafFragment);
  if (!leaf) return undefined;
  if ((programs.crowns?.painted ?? 0) < CROWN_LAYERS) {
    const atlas = inkAtlas(gl, programs, font);
    for (let i = 0; i < CROWN.variants; i++)
      programs.crowns = paintCrown(gl, leaf, atlas, programs.crowns);
    programs.waiting = true;
  }
  const trees = optionalProgram(gl, programs, 'trees', treeVertex, treeFragment);
  return programs.crowns!.painted < CROWN_LAYERS ? undefined : trees;
}
export type TreeFrame = {
  view: View;
  grid: Grid;
  labelGrid: Grid;
  placement: GridPlacement;
  layers: RoadLayers;
  theme: ThemeResources;
  background: ArrayLike<number>;
  /** `lookShares` of the city's mix. */
  looks: readonly number[];
  time: number;
  moon: number;
  wind: Weather['wind'];
  lighting: FrameLighting;
  onDark: boolean;
  sun: Sun | null;
  /** 0–1: how far the layer has come in. */
  strength: number;
  font: string;
  /** Drawn once the ground is back under the crowns, and before them (shadows.ts). */
  under?: (() => void) | undefined;
};

/** Draw the trees over the frame. Leaves blending off, as the passes expect. */
export function treePass(
  gl: GL,
  programs: Programs,
  program: ProgramInfo,
  targets: CellTargets,
  frame: TreeFrame,
): void {
  const { view, grid, labelGrid, placement, lighting, theme } = frame;
  const { layers } = frame;
  const tiles = layers.tiles.filter(({ mesh }) => mesh.trees);
  const wooded = [...layers.region, ...layers.tiles].some(({ mesh }) => mesh.woods);
  if (frame.strength <= 0) return frame.under?.();
  const { tables } = theme.map;
  const { forms, hues } = programs.crowns!;
  const metersPerPx = lighting.u_meterStep[0] / view.cellDev.w;
  const perMeter = metersPerPx > 0 ? 1 / metersPerPx : 1;
  const { u_meterOrigin: origin, u_meterStep: step } = lighting;
  const cells: [number, number] = [targets.cols, targets.rows];
  const woods = woodsLattice(origin, step, cells, perMeter, view.dpr);
  const bushes = lattice(origin, step, cells, BUSHES.apart);
  const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
  const [few, all] = BUSHES.from;
  const bushy = clamp01((perMeter / view.dpr - few) / (all - few));
  const begin = () => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, view.width, view.height);
    gl.useProgram(program.program);
    setChangedUniforms(
      program,
      {
        ...lighting,
        u_size: [view.width, view.height],
        u_least: LEAST * view.dpr,
        u_mix: frame.looks,
        u_perMeter: perMeter,
        u_crown: classId('tree_crown'),
        u_ground: groundFills(tables.fillColors, tables.fills),
        u_over: crownOver(),
        u_background: Array.from(frame.background).slice(0, 3),
        u_road: programs.roads?.texture ?? targets.glyphTex,
        u_hasRoad: !!programs.roads,
        u_outside: ROAD_LOOK.outside * view.dpr,
        u_scale: ROAD_LOOK.scale * view.dpr,
        u_baseClass: targets.subBase.classTex,
        u_subClass: targets.sub.classTex,
        u_subAttr: targets.sub.attrTex,
        u_glyphs: targets.glyphTex,
        u_shade: targets.shadeTex,
        u_overlay: targets.overlayTex,
        u_life: targets.lifeTex,
        u_fixtures: targets.fixtureTex,
        u_light: targets.lightTex,
        u_forms: forms,
        u_hues: hues,
        u_height: view.height,
        u_shift: [grid.shiftX, grid.shiftY],
        u_cell: [view.cellDev.w, view.cellDev.h],
        u_labelShift: [labelGrid.shiftX, labelGrid.shiftY],
        u_labelCell: [view.labelDev.w, view.labelDev.h],
        u_dpr: view.dpr,
        u_sun:
          frame.sun && frame.sun.altitude > 0
            ? sunVector(frame.sun)
            : [-Math.SQRT1_2, -Math.SQRT1_2, 0.7],
        u_accent: theme.uniforms.accent,
        u_noonLift: theme.uniforms.noonLift,
        u_moon: frame.moon,
        u_lamps: lighting.u_lampShow * clamp01((1 - lighting.u_daylight - 0.25) / 0.55),
        u_time: frame.time,
        u_wind: frame.wind?.strength ?? 0,
        u_windDir: frame.wind?.dir ?? [1, 0],
        u_onDark: frame.onDark,
        u_strength: frame.strength,
      },
      programs.fullUniforms,
    );
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
  };
  const scatter = (
    u_grow: number,
    { first, size }: ReturnType<typeof lattice>,
    u_apart: number,
    u_come: number,
    u_wooded: Int32Array,
  ) => {
    setChangedUniforms(
      program,
      { u_clear: false, u_grow, u_lattice: [...first, size[0]], u_apart, u_come, u_wooded },
      programs.fullUniforms,
    );
    gl.bindVertexArray(programs.emptyVao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, TREE_CORNERS.length, size[0] * size[1]);
  };
  const mapped = (u_clear: boolean) => {
    for (const { tile, mesh } of tiles) {
      const u_place = roadPlace(placement.tileMatrix(tile), targets, view, grid);
      setChangedUniforms(program, { u_clear, u_grow: 0, u_place }, programs.fullUniforms);
      gl.bindVertexArray(mesh.trees!.vao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, TREE_CORNERS.length, mesh.trees!.count);
    }
  };
  begin();
  // The ground first, under them all, so that no tree clears another's leaves away.
  mapped(true);
  if (bushy > 0) scatter(2, bushes, BUSHES.apart, bushy, OPEN);
  if (frame.under) {
    frame.under();
    begin();
  }
  if (wooded) scatter(1, woods, woods.apart, woods.come, WOODED);
  mapped(false);
  gl.bindVertexArray(null);
  gl.disable(gl.BLEND);
}
