/**
 * The trees' CPU side (shaders/trees.ts): which looks a city's trees take, and the pass over the
 * tiles' tree records. Part of the surfaces' module (surfaces.ts), so it is outside the
 * startup download; until its program links, and without the layer, the cells draw the crowns.
 */
import { bindFrame } from './scene';
import { TREE_LOOKS, type TreeMix } from '@atlas/shared';
import { classId, MAX_CLASSES } from './classes';
import { setChangedUniforms, type CellTargets, type GL } from './gpu';
import type { Programs, ThemeResources } from './gpu-context';
import type { Grid, GridPlacement, View } from './grid';
import { optionalProgram } from './optional-programs';
import { sunVector, type FrameLighting, type Weather } from './passes';
import type { Sun } from './life/sun';
import { CROWN, CROWN_LAYERS, paintCrown } from './crowns';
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
export const crownOver = (): Int32Array =>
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
export function treeProgram(gl: GL, programs: Programs): ProgramInfo | undefined {
  const leaf = optionalProgram(gl, programs, 'leaves', leafVertex, leafFragment);
  if (!leaf) return undefined;
  if ((programs.crowns?.painted ?? 0) < CROWN_LAYERS) {
    for (let i = 0; i < CROWN.variants; i++)
      programs.crowns = paintCrown(gl, leaf, programs.crowns);
    programs.waiting = true;
  }
  const trees = optionalProgram(gl, programs, 'trees', treeVertex, treeFragment);
  return programs.crowns!.painted < CROWN_LAYERS ? undefined : trees;
}
export type TreeFrame = {
  view: View;
  grid: Grid;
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
  sun: Sun | null;
  /** 0–1: how far the layer has come in. */
  strength: number;
  /** Drawn once the ground is back under the crowns, and before them (shadows.ts). */
  under?: (() => void) | undefined;
  /** Not once the crowns are characters of their own (drawings/trees.ts). */
  crowns: boolean;
  /** The legend has something in focus: the scene's alpha says where it is. */
  focused: boolean;
};

/** What it takes to say where the trees stand (shaders/trees.ts `treePlaceGlsl`), in the view's px. */
export type StandFrame = Pick<
  TreeFrame,
  'view' | 'grid' | 'placement' | 'layers' | 'looks' | 'lighting'
>;

/**
 * The trees on screen: `uniforms` for the vertex shader, and a draw for each stand of them, of so
 * many `corners` a tree. `bushes` and `woods` draw nothing where there are none.
 */
export function treeStands(
  gl: GL,
  programs: Programs,
  program: ProgramInfo,
  targets: CellTargets,
  { view, grid, placement, layers, looks, lighting }: StandFrame,
  corners: number,
) {
  const { u_meterOrigin: origin, u_meterStep: step } = lighting;
  const perMeter = step[0] > 0 ? view.cellDev.w / step[0] : 1;
  const cells: [number, number] = [targets.cols, targets.rows];
  const scatter = (
    u_grow: number,
    { first, size }: ReturnType<typeof lattice>,
    u_apart: number,
    u_come: number,
    u_wooded: Int32Array,
  ) => {
    setChangedUniforms(
      program,
      { u_grow, u_lattice: [...first, size[0]], u_apart, u_come, u_wooded },
      programs.fullUniforms,
    );
    gl.bindVertexArray(programs.emptyVao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, corners, size[0] * size[1]);
  };
  return {
    perMeter,
    uniforms: {
      u_least: LEAST * view.dpr,
      u_mix: looks,
      u_perMeter: perMeter,
      u_baseClass: targets.subBase.classTex,
      u_shift: [grid.shiftX, grid.shiftY],
      u_cell: [view.cellDev.w, view.cellDev.h],
      u_meterOrigin: origin,
      u_meterStep: step,
    },
    mapped() {
      for (const { tile, mesh } of layers.tiles) {
        if (!mesh.trees) continue;
        const u_place = roadPlace(placement.tileMatrix(tile), targets, view, grid);
        setChangedUniforms(program, { u_grow: 0, u_place }, programs.fullUniforms);
        gl.bindVertexArray(mesh.trees.vao);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, corners, mesh.trees.count);
      }
    },
    bushes() {
      const [few, all] = BUSHES.from;
      const come = clamp01((perMeter / view.dpr - few) / (all - few));
      if (come > 0)
        scatter(2, lattice(origin, step, cells, BUSHES.apart), BUSHES.apart, come, OPEN);
    },
    woods() {
      if (![...layers.region, ...layers.tiles].some(({ mesh }) => mesh.woods)) return;
      const woods = woodsLattice(origin, step, cells, perMeter, view.dpr);
      scatter(1, woods, woods.apart, woods.come, WOODED);
    },
  };
}

const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

/** 0-1: how far the lamps are lit, for a crown's leaves. */
export const lampGlow = ({ u_lampShow, u_daylight }: FrameLighting) =>
  u_lampShow * clamp01((1 - u_daylight - 0.25) / 0.55);

/** Toward the sun, or from the northwest as maps are lit without one. */
export const sunOver = (sun: Sun | null): [number, number, number] =>
  sun && sun.altitude > 0 ? sunVector(sun) : [-Math.SQRT1_2, -Math.SQRT1_2, 0.7];

/** Draw the trees over the frame. Leaves blending off, as the passes expect. */
export function treePass(
  gl: GL,
  programs: Programs,
  program: ProgramInfo,
  targets: CellTargets,
  frame: TreeFrame,
): void {
  const { view, lighting, theme } = frame;
  if (frame.strength <= 0) return frame.under?.();
  const { tables } = theme.map;
  const { forms, hues } = programs.crowns!;
  const stands = treeStands(gl, programs, program, targets, frame, TREE_CORNERS.length);
  const begin = () => {
    bindFrame(gl, view);
    gl.useProgram(program.program);
    setChangedUniforms(
      program,
      {
        ...lighting,
        ...stands.uniforms,
        u_clear: false,
        u_size: [view.width, view.height],
        u_crown: classId('tree_crown'),
        u_ground: groundFills(tables.fillColors, tables.fills),
        u_over: crownOver(),
        u_background: Array.from(frame.background).slice(0, 3),
        u_road: programs.roads?.texture ?? targets.glyphTex,
        u_hasRoad: !!programs.roads,
        u_outside: ROAD_LOOK.outside * view.dpr,
        u_scale: ROAD_LOOK.scale * view.dpr,
        u_subClass: targets.sub.classTex,
        u_subAttr: targets.sub.attrTex,
        u_glyphs: targets.glyphTex,
        u_shade: targets.shadeTex,
        u_life: targets.lifeTex,
        u_fixtures: targets.fixtureTex,
        u_light: targets.lightTex,
        u_forms: forms,
        u_hues: hues,
        u_height: view.height,
        u_dpr: view.dpr,
        u_sun: sunOver(frame.sun),
        u_accent: theme.uniforms.accent,
        u_noonLift: theme.uniforms.noonLift,
        u_moon: frame.moon,
        u_lamps: lampGlow(lighting),
        u_time: frame.time,
        u_wind: frame.wind?.strength ?? 0,
        u_windDir: frame.wind?.dir ?? [1, 0],
        u_strength: frame.strength,
      },
      programs.fullUniforms,
    );
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
  };
  begin();
  // The ground first, under them all, so that no tree clears another's leaves away.
  setChangedUniforms(program, { u_clear: true }, programs.fullUniforms);
  // Trees that draw themselves say themselves whether they are in focus; the ground here is not.
  if (!frame.crowns && frame.focused)
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ZERO);
  stands.mapped();
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
  setChangedUniforms(program, { u_clear: false }, programs.fullUniforms);
  if (frame.crowns) stands.bushes();
  if (frame.under) {
    frame.under();
    if (frame.crowns) begin();
  }
  if (frame.crowns) {
    stands.woods();
    stands.mapped();
  }
  gl.bindVertexArray(null);
  gl.disable(gl.BLEND);
}
