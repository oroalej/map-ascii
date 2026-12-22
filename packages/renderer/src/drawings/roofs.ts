/** Roofs, as ASCII drawings (drawings.ts, shaders/drawings/roofs.ts). */
import { classId, MAX_CLASSES, roofClasses, type RenderClass } from '../classes';
import { setChangedUniforms, type GL } from '../gpu';
import { DEFAULT_SUN } from '../glyphs/select';
import { isFar } from '../characters';
import type { Sun } from '../life/sun';
import { optionalProgram } from '../optional-programs';
import { sunVector } from '../passes';
import { roadPlace } from '../roads';
import {
  Built,
  roofFragment,
  stampId,
  stampSheet,
  wallFragment,
  wallVertex,
  type Stamp,
} from '../shaders/drawings/roofs';
import { fullscreenVertex } from '../shaders/fullscreen';
import { drawingUniforms, type Drawing } from './frame';

/** The most m a character covers and still has a roof's own color. */
const FARTHEST = 9;

const BUILT = new Int32Array(MAX_CLASSES);
const build = (names: readonly RenderClass[], built: number) => {
  for (const name of names) BUILT[classId(name)] = built;
};
build(['terrain', 'grass', 'park', 'planting', 'pitch', 'farmland'], Built.ground);
BUILT[0] = Built.ground;
build(['road_major', 'road_mid', 'road_minor', 'path'], Built.street);
build(roofClasses, Built.roof);
// Big and mostly level, whatever slope their footprint would give them.
build(['building_market', 'building_hospital', 'building_station'], Built.slab);
build(['building_part', 'building_woodwork'], Built.part);

/** What tells a building apart at its middle. */
const MARKS: Partial<Record<RenderClass, Stamp>> = {
  marker_religious: 'cross',
  marker_school: 'flag',
  marker_hospital: 'aid',
  marker_market: 'shop',
  marker_station: 'train',
  monument: 'statue',
};
const STANDING = new Int32Array(MAX_CLASSES);
for (const [name, stamp] of Object.entries(MARKS)) STANDING[classId(name)] = stampId(stamp) + 1;
const DOMES = new Int32Array(MAX_CLASSES);
DOMES[classId('building_part')] = -1;
const { sheet, stamps } = stampSheet();

/** Roof paints without a color are bare concrete: such a roof is a slab. A bit each, from 1. */
export function slabPaints(roofs: ArrayLike<number>): number {
  let bits = 0;
  for (let i = 0; i * 3 < roofs.length; i++) {
    const [r, g, b] = [roofs[i * 3]!, roofs[i * 3 + 1]!, roofs[i * 3 + 2]!];
    const most = Math.max(r, g, b);
    if (most - Math.min(r, g, b) < 0.1 * most) bits |= 1 << (i + 1);
  }
  return bits;
}

const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
/** The color the hour gives every character: warm as the sun goes, and cool by night. */
export function airOf(daylight: number): [number, number, number] {
  const dusk = 0.5 * (1 - Math.abs(daylight - 0.5) * 2);
  const night = 0.7 * clamp01((0.7 - daylight) / 0.7);
  return ([1.1, 0.88, 0.7] as const).map(
    (warm, i) => (1 + (warm - 1) * dusk) * (1 + ([0.62, 0.72, 0.95][i]! - 1) * night),
  ) as [number, number, number];
}

/** The way to the sun over the ground, or to where the light comes from without one. */
export function sunward(sun: Sun | null): readonly [number, number] {
  if (!sun || sun.altitude <= 0) return DEFAULT_SUN;
  const [x, y] = sunVector(sun);
  const flat = Math.hypot(x, y) || 1;
  return [x / flat, y / flat];
}

export const drawRoofs: Drawing = (gl: GL, programs, targets, frame) => {
  const { view, grid, lighting, theme } = frame;
  // From afar a house is a block of its roof's color, and from farther still a block is (ascii.ts).
  const far = isFar(view.camera);
  if (frame.box[0] * frame.metersPerPx > FARTHEST) return;
  const roof = optionalProgram(gl, programs, 'ascii-roofs', fullscreenVertex, roofFragment);
  const wall = optionalProgram(gl, programs, 'ascii-walls', wallVertex, wallFragment);
  if (!roof || !wall) return;
  const shared = {
    ...drawingUniforms(targets, frame),
    u_subAttr: targets.sub.attrTex,
    u_subId: targets.sub.idTex,
    u_glyphs: targets.glyphTex,
    u_built: BUILT,
    u_colors: theme.map.tables.colors,
    u_roofs: theme.uniforms.roofs,
    u_sun: sunward(frame.sun),
    u_air: airOf(frame.daylight),
    u_night: clamp01((0.6 - frame.daylight) / 0.5),
    u_slabs: slabPaints(theme.uniforms.roofs),
    u_sheet: sheet,
    u_stamps: stamps,
  };
  gl.useProgram(roof.program);
  setChangedUniforms(
    roof,
    {
      ...shared,
      u_fixtures: targets.fixtureTex,
      u_meterOrigin: lighting.u_meterOrigin,
      u_meterStep: lighting.u_meterStep,
      u_far: far,
    },
    programs.fullUniforms,
  );
  gl.bindVertexArray(programs.emptyVao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  if (far) return gl.bindVertexArray(null);

  gl.useProgram(wall.program);
  setChangedUniforms(
    wall,
    { ...shared, u_slots: frame.slots, u_awnings: theme.uniforms.awnings },
    programs.fullUniforms,
  );
  // The domes, then the walls round them, then what stands at the buildings' middles.
  for (const u_marks of [DOMES, null, STANDING]) {
    setChangedUniforms(
      wall,
      { u_points: !!u_marks, ...(u_marks && { u_marks }) },
      programs.fullUniforms,
    );
    for (const { tile, mesh } of frame.layers.tiles) {
      const records = u_marks ? mesh.points : mesh.walls;
      if (!records?.count) continue;
      const u_place = roadPlace(frame.placement.tileMatrix(tile), targets, view, grid);
      setChangedUniforms(wall, { u_place }, programs.fullUniforms);
      gl.bindVertexArray(records.vao);
      if (u_marks) gl.drawArrays(gl.POINTS, 0, records.count);
      else gl.drawArraysInstanced(gl.LINES, 0, 2, records.count);
    }
  }
  gl.bindVertexArray(null);
};
