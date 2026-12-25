/**
 * The trees' CPU side: where they stand, and the pass that takes the cells' crowns out of the scene
 * again once trees draw themselves (drawings/trees.ts). Part of the surfaces' module (surfaces.ts),
 * so it is outside the startup download; until then, and from afar, the cells draw the crowns.
 */
import { clamp } from './math';
import { bindFrame } from './scene';
import { Stuff, STUFFS } from './characters';
import { classId, MAX_CLASSES, renderClasses } from './classes';
import { setChangedUniforms, type CellTargets, type GL } from './gpu';
import type { Programs, ThemeResources } from './gpu-context';
import type { Grid, GridPlacement, View } from './grid';
import { optionalProgram } from './optional-programs';
import { sunVector, type FrameLighting, type Weather } from './passes';
import type { ProgramInfo } from './program-info';
import { COVERS, groundFills, roadPlace, type RoadLayers } from './roads';
import { ROAD_LOOK, RoadCover } from './shaders/roads';
import { clearFragment, clearVertex, Grow } from './shaders/trees';
import { speciesUniforms, type CityTrees } from './species';
import { lightWay } from './sunlight';

/**
 * Mapped woods have no trees of their own: how far apart to draw them, m and least
 * CSS px. A power of two, so that the lattice closes where the meters wrap (life/sky.ts).
 */
const WOODS = { apart: 8, least: 15 } as const;

/** Bushes keep to open ground, a plot of `apart` m each, coming in as a meter gets this many CSS px. */
export const BUSHES = { apart: 4, from: [7, 11] } as const;
export const OPEN = Int32Array.from({ length: MAX_CLASSES }, (_, id) =>
  Number(id === 0 || ['grass', 'park', 'planting'].some((name) => id === classId(name))),
);
/** Bushes come up there, and on the floor of a wood too. */
export const BUSHY = OPEN.map((open, id) => (id === classId('trees') ? 1 : open));
/** Where petals lie: on all ground that is not water. A roof is no ground (`crownOver`). */
const FLOORS: readonly number[] = [
  Stuff.earth,
  Stuff.grass,
  Stuff.road,
  Stuff.lane,
  Stuff.paving,
  Stuff.crop,
  Stuff.roof,
];
export const FLOOR = Int32Array.from({ length: MAX_CLASSES }, (_, id) =>
  Number(FLOORS.includes(STUFFS[renderClasses[id - 1]!] ?? Stuff.earth)),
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
export function lattice(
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

/** What it takes to say where the trees stand (shaders/trees.ts `treePlaceGlsl`), in the view's px. */
export type StandFrame = {
  view: View;
  grid: Grid;
  placement: GridPlacement;
  layers: RoadLayers;
  /** Which trees the city has (species.ts); and the time of its year, or as without one. */
  species: CityTrees;
  weather?: Pick<Weather, 'year'>;
  lighting: FrameLighting;
};

/**
 * The trees on screen: `uniforms` for the vertex shader, and a draw for each stand of them, a quad
 * a tree. They draw nothing where there are none.
 */
export function treeStands(
  gl: GL,
  programs: Programs,
  program: ProgramInfo,
  targets: CellTargets,
  { view, grid, placement, layers, species, weather, lighting }: StandFrame,
) {
  const { u_meterOrigin: origin, u_meterStep: step } = lighting;
  const perMeter = step[0] > 0 ? view.cellDev.w / step[0] : 1;
  const cells: [number, number] = [targets.cols, targets.rows];
  const [few, all] = BUSHES.from;
  const come = clamp((perMeter / view.dpr - few) / (all - few));
  const records = (u_grow: number, kind: 'trees' | 'walls', corners = 0) => {
    for (const { tile, mesh } of layers.tiles) {
      const held = mesh[kind];
      if (!held) continue;
      const u_place = roadPlace(placement.tileMatrix(tile), targets, view, grid);
      setChangedUniforms(program, { u_grow, u_place }, programs.fullUniforms);
      gl.bindVertexArray(held.vao);
      if (corners) gl.drawArraysInstanced(gl.TRIANGLES, 0, corners, held.count);
      else gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, held.count);
    }
  };
  const scatter = (
    u_grow: number,
    { first, size }: ReturnType<typeof lattice>,
    u_apart: number,
    u_come: number,
  ) => {
    setChangedUniforms(
      program,
      { u_grow, u_lattice: [...first, size[0]], u_apart, u_come },
      programs.fullUniforms,
    );
    gl.bindVertexArray(programs.emptyVao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, size[0] * size[1]);
  };
  return {
    uniforms: {
      u_least: LEAST * view.dpr,
      ...speciesUniforms(species, weather?.year),
      u_perMeter: perMeter,
      u_baseClass: targets.subBase.classTex,
      u_shift: [grid.shiftX, grid.shiftY],
      u_cell: [view.cellDev.w, view.cellDev.h],
      u_meterOrigin: origin,
      u_meterStep: step,
    },
    mapped: () => records(Grow.mapped, 'trees'),
    /** What comes loose from the mapped trees: `corners` to a tree, in triangles. */
    loose: (corners: number) => records(Grow.mapped, 'trees', corners),
    /** What grows low: bushes, and rows of plants along the houses' walls. */
    low() {
      if (come <= 0) return;
      const plots = lattice(origin, step, cells, BUSHES.apart);
      setChangedUniforms(program, { u_wooded: BUSHY }, programs.fullUniforms);
      scatter(Grow.bushes, plots, BUSHES.apart, come);
      if (come <= 0.5) return;
      setChangedUniforms(program, { u_wooded: OPEN }, programs.fullUniforms);
      records(Grow.walls, 'walls');
    },
    woods() {
      if (![...layers.region, ...layers.tiles].some(({ mesh }) => mesh.woods)) return;
      const woods = woodsLattice(origin, step, cells, perMeter, view.dpr);
      scatter(Grow.woods, woods, woods.apart, woods.come);
    },
  };
}

/** 0-1: how far the lamps are lit, for a crown's leaves. */
export const lampGlow = ({ u_lampShow, u_lampDay }: FrameLighting) =>
  u_lampShow * clamp((1 - u_lampDay - 0.25) / 0.55);

/** Toward the sun, or from the northwest as maps are lit without one. */
export const sunOver = (frame: Parameters<typeof lightWay>[0]): [number, number, number] => [
  ...lightWay(frame),
  frame.sun && frame.sun.altitude > 0 ? sunVector(frame.sun)[2] : 0.7,
];

/** The clear pass's program. */
export const clearProgram = (gl: GL, programs: Programs): ProgramInfo | undefined =>
  optionalProgram(gl, programs, 'trees', clearVertex, clearFragment);

export type ClearFrame = StandFrame & {
  theme: ThemeResources;
  background: ArrayLike<number>;
  moon: number;
  /** Whether streets are drawn over it (roads.ts), which run on under the crowns. */
  streets: boolean;
  /** The legend has something in focus: the scene's alpha says where it is. */
  focused: boolean;
};

/**
 * Put the ground back where the cells have drawn mapped crowns: trees draw themselves over the
 * scene's characters, and what is under a crown shows through it.
 */
export function clearCrowns(
  gl: GL,
  programs: Programs,
  targets: CellTargets,
  frame: ClearFrame,
): void {
  const program = clearProgram(gl, programs);
  if (!program) return;
  const { view, lighting, theme } = frame;
  const { tables } = theme.map;
  const stands = treeStands(gl, programs, program, targets, frame);
  bindFrame(gl, view);
  gl.useProgram(program.program);
  setChangedUniforms(
    program,
    {
      ...lighting,
      ...stands.uniforms,
      u_size: [view.width, view.height],
      u_crown: classId('tree_crown'),
      u_ground: groundFills(tables.fillColors, tables.fills),
      u_over: crownOver(),
      u_background: Array.from(frame.background).slice(0, 3),
      u_road: programs.roads?.texture ?? targets.glyphTex,
      u_hasRoad: frame.streets && !!programs.roads,
      u_outside: ROAD_LOOK.outside * view.dpr,
      u_scale: ROAD_LOOK.scale * view.dpr,
      u_subClass: targets.sub.classTex,
      u_subAttr: targets.sub.attrTex,
      u_glyphs: targets.glyphTex,
      u_shade: targets.shadeTex,
      u_fixtures: targets.fixtureTex,
      u_height: view.height,
      u_dpr: view.dpr,
      u_noonLift: theme.uniforms.noonLift,
      u_moon: frame.moon,
    },
    programs.fullUniforms,
  );
  // Trees say themselves whether they are in focus; the ground here is not.
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.ONE, gl.ZERO, gl.ZERO, frame.focused ? gl.ZERO : gl.ONE);
  stands.mapped();
  gl.bindVertexArray(null);
  gl.disable(gl.BLEND);
}
