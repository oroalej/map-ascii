/**
 * Trees, as ASCII drawings (drawings.ts): each one its own, by its kind and its seed, from a mark
 * for a crown of two characters to clumps, fronds and blossom (shaders/drawings/trees.ts). Under
 * them is what grows low: beds and crops, bushes, and rows of plants along the houses.
 */
import type { CameraState } from '@atlas/shared';
import { bandOf, isFar, PLANTS, treesShow } from '../characters';
import { classId } from '../classes';
import { createTexture, setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { optionalProgram, type AheadLink } from '../optional-programs';
import { floorUniforms } from '../life/woods';
import { strawUniforms } from '../life/year';
import type { ProgramInfo } from '../program-info';
import {
  bedFragment,
  inkTreeFragment,
  inkTreeVertex,
  kindUniforms,
  LEAF_CORNERS,
  LEAF_WIND,
  leafFragment,
  leafVertex,
  SHAKEN,
} from '../shaders/drawings/trees';
import { PARTED } from '../shaders/cell';
import { fullscreenVertex } from '../shaders/fullscreen';
import { clearProgram, crownOver, FLOOR, lampGlow, OPEN, sunOver, treeStands } from '../trees';
import { dustUniforms, stripUniforms } from './dust';
import { formPart, SHEET, stampPart, type Part } from './foliage';
import { copyPicks, drawingUniforms, windUniforms, type Drawing, type DrawingFrame } from './frame';
import { tiltUniforms } from './tilt';

const TREE = classId('tree');
/** How much petals color a line of the street they lie on, near and from afar. */
const TINT = { near: 0.4, far: 0.85 } as const;
const NO_LEAVES = [0, 0, 0, 0] as const;
/** From how close a storm has enough leaves of its own (storm/litter.ts `zooms`), zoom. */
const STORM_LEAVES = 18.2;
/** How many shapes a frame paints. */
const PAINTED = { forms: 6, ms: 6 } as const;

/** What the trees are drawn from, and how many of its forms are painted. */
type Foliage = { texture: WebGLTexture; painted: number };
const foliage = new WeakMap<Programs, Foliage>();

/** The shapes, some of them a frame, until they are all there. */
function paint(gl: GL, programs: Programs, most: number = PAINTED.forms): boolean {
  const { width, height, forms } = SHEET;
  let held = foliage.get(programs);
  if (held?.painted === forms) return true;
  const put = ({ x, y, width, height, texels }: Part) =>
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, width, height, gl.RGBA, gl.UNSIGNED_BYTE, texels);
  if (held) gl.bindTexture(gl.TEXTURE_2D, held.texture);
  else {
    held = { texture: createTexture(gl, gl.RGBA8, gl.RGBA, width, height), painted: 0 };
    foliage.set(programs, held);
    put(stampPart());
  }
  const until = performance.now() + PAINTED.ms;
  for (let i = 0; i < most && held.painted < forms; i++) {
    if (i && performance.now() > until) break;
    put(formPart(held.painted++));
  }
  return held.painted === forms;
}

const inkProgram = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'ink-trees', inkTreeVertex, inkTreeFragment);

/**
 * Paints and asks for all that trees take (`linkDrawings`), and says whether it is there. The
 * shapes are painted while the programs compile, so that neither waits for the other.
 */
export function linkTrees(gl: GL, programs: Programs, camera: CameraState): boolean {
  if (!treesShow(camera)) return true;
  const painted = paint(gl, programs);
  return [inkProgram(gl, programs), clearProgram(gl, programs)].every(Boolean) && painted;
}

/** The same for a view that has none yet (`linkAhead`): one shape a frame, as nobody waits for them. */
export const AHEAD: readonly AheadLink[] = [
  (gl, programs) => paint(gl, programs, 1),
  (gl, programs) => inkProgram(gl, programs),
  (gl, programs) => clearProgram(gl, programs),
];

/** Whether trees draw themselves in this frame, rather than the cells their crowns. */
export const treesReady = (gl: GL, programs: Programs, camera: CameraState): boolean =>
  treesShow(camera) &&
  foliage.get(programs)?.painted === SHEET.forms &&
  [inkProgram(gl, programs), clearProgram(gl, programs)].every(Boolean);

export const linkBeds = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'ink-beds', fullscreenVertex, bedFragment);

export const linkLeaves = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'ink-leaves', leafVertex, leafFragment);

/** Where the visitor shakes a tree (touch/tree.ts), canvas px, and how far it leans by now. */
function shaken({ touches = [], placement, grid, view }: DrawingFrame): number[] {
  const now = touches.flatMap(({ at, age, shake }) => {
    if (!shake) return [];
    const [col, row] = placement.toCell(...at);
    return [[col * view.cellDev.w - grid.shiftX, row * view.cellDev.h - grid.shiftY, shake(age)]];
  });
  return Array.from({ length: SHAKEN }, (_, i) => now.at(-1 - i) ?? [0, 0, 0]).flat();
}

/** The trees whose leaves are aside (touch/parting.ts), where `shaken` has them; below 0, a place in a wood. */
function parted({ parted = [], placement, grid, view }: DrawingFrame): number[] {
  return Array.from({ length: PARTED.all }, (_, i) => {
    const one = parted[i];
    if (!one) return [0, 0, 0, 0];
    const [col, row] = placement.toCell(...one.at);
    return [col * view.cellDev.w - grid.shiftX, row * view.cellDev.h - grid.shiftY, one.wood ? -one.share : one.share, 0]; // prettier-ignore
  }).flat();
}

/** The trees' program with what a frame gives it, and where they stand. */
function planted(
  gl: GL,
  programs: Programs,
  program: ProgramInfo,
  targets: CellTargets,
  frame: DrawingFrame,
) {
  const { theme, lighting } = frame;
  const stands = treeStands(gl, programs, program, targets, frame);
  gl.useProgram(program.program);
  setChangedUniforms(
    program,
    {
      ...lighting,
      ...drawingUniforms(targets, frame),
      ...stands.uniforms,
      ...windUniforms(frame),
      ...kindUniforms,
      ...tiltUniforms(targets, frame),
      ...strawUniforms(frame.weather.year),
      ...floorUniforms(frame.weather.year),
      ...dustUniforms(frame),
      ...stripUniforms(programs, targets, frame),
      u_shaken: shaken(frame),
      u_parted: parted(frame),
      u_slots: frame.slots,
      u_forms: foliage.get(programs)!.texture,
      u_over: crownOver(),
      u_baseAttr: targets.subBase.attrTex,
      u_glyphs: targets.glyphTex,
      u_fixtures: targets.fixtureTex,
      u_light: targets.lightTex,
      u_sun: sunOver(frame),
      u_noonLift: theme.uniforms.noonLift,
      u_moon: frame.moon,
      u_lamps: lampGlow(lighting),
      u_band: bandOf(frame.view.camera),
      u_held: ((frame.held[TREE >>> 5]! >>> (TREE & 31)) & 1) === 1,
      u_stamp: PLANTS.filter((most) => frame.box[0] * frame.metersPerPx > most).length,
      u_litter: false,
      u_petals: 0,
      u_picks: frame.picks,
    },
    programs.fullUniforms,
  );
  return stands;
}

/** Whether trees whose petals fall are in flower. */
const petalsFall = ({ species, weather }: DrawingFrame) =>
  species.kinds.some(({ carpet }, i) => carpet * (weather.year?.kinds[i]?.flowers ?? 0) > 0.02);

/** Petals on the ground about the trees in flower, or leaves that a storm has `shed`, over the characters it has so far. */
function strew(
  gl: GL,
  programs: Programs,
  program: ProgramInfo,
  stands: ReturnType<typeof treeStands>,
  frame: DrawingFrame,
  u_petals: number,
  u_shed: readonly number[] = NO_LEAVES,
) {
  copyPicks(gl, frame);
  setChangedUniforms(program, { u_petals, u_shed, u_wooded: FLOOR }, programs.fullUniforms);
  stands.mapped();
  setChangedUniforms(program, { u_petals: 0, u_shed: NO_LEAVES }, programs.fullUniforms);
}

/** Fields, flower beds, hedges, what lies under the trees and grows low: all under whoever walks. */
export const drawBeds: Drawing = (gl, programs, targets, frame) => {
  if (isFar(frame.view.camera)) return;
  const beds = linkBeds(gl, programs);
  if (beds) {
    gl.useProgram(beds.program);
    setChangedUniforms(
      beds,
      {
        ...drawingUniforms(targets, frame),
        ...windUniforms(frame),
        ...strawUniforms(frame.weather.year),
        ...floorUniforms(frame.weather.year),
        u_life: targets.lifeTex,
      },
      programs.fullUniforms,
    );
    gl.bindVertexArray(programs.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  const program = !frame.crowned && inkProgram(gl, programs);
  if (!program) return;
  const stands = planted(gl, programs, program, targets, frame);
  setChangedUniforms(program, { u_litter: true, u_wooded: OPEN }, programs.fullUniforms);
  stands.mapped();
  setChangedUniforms(program, { u_litter: false }, programs.fullUniforms);
  if (petalsFall(frame)) strew(gl, programs, program, stands, frame, TINT.near);
  const { shed } = frame.weather;
  if (shed) strew(gl, programs, program, stands, frame, TINT.near, shed);
  stands.low();
};

/** The same petals from afar, over streets and lots alike. */
export const drawFarPetals: Drawing = (gl, programs, targets, frame) => {
  if (!isFar(frame.view.camera) || frame.crowned || !petalsFall(frame)) return;
  const program = inkProgram(gl, programs);
  if (!program) return;
  strew(gl, programs, program, planted(gl, programs, program, targets, frame), frame, TINT.far);
};

export const drawTrees: Drawing = (gl, programs, targets, frame) => {
  const program = !frame.crowned && inkProgram(gl, programs);
  if (!program) return;
  const stands = planted(gl, programs, program, targets, frame);
  if (!isFar(frame.view.camera)) stands.woods();
  stands.mapped();
};

/**
 * Leaves that a gust has taken off a crown, over streets and roofs alike, under the trees and whoever
 * moves. In a calm there are none, nor where motion is reduced.
 */
export const drawLeaves: Drawing = (gl, programs, targets, frame) => {
  const { weather, time, crowned, view, theme, lighting } = frame;
  if (crowned || !time || (weather.wind?.strength ?? 0) < LEAF_WIND || isFar(view.camera)) return;
  // Those of a storm glide; these go from one character to the next, and would look stiff beside them.
  if (weather.littered && view.camera.zoom > STORM_LEAVES) return;
  const program = linkLeaves(gl, programs);
  if (!program) return;
  const stands = treeStands(gl, programs, program, targets, frame);
  gl.useProgram(program.program);
  setChangedUniforms(
    program,
    {
      ...drawingUniforms(targets, frame),
      ...stands.uniforms,
      ...windUniforms(frame),
      u_slots: frame.slots,
      u_noonLift: theme.uniforms.noonLift,
      u_daylight: lighting.u_daylight,
      u_moon: frame.moon,
    },
    programs.fullUniforms,
  );
  stands.loose(LEAF_CORNERS);
};
