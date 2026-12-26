/**
 * The streets' CPU side (shaders/roads.ts): draws the tiles' road records (raster/roads.ts) into a
 * screen-size target when the view changes, for the characters drawn from it (drawings/streets.ts),
 * and gives the scene's streets the light of what they are made of. Loaded with the surfaces
 * (surfaces.ts), after the first frame, so it is outside the startup download.
 */
import type { CameraState } from '@atlas/shared';
import { clamp } from './math';
import type { TileId } from './tiles';
import type { ProgramInfo } from './program-info';
import { classId, groundClasses, markerClasses, MAX_CLASSES, type RenderClass } from './classes';
import {
  createTexture,
  roadRecords,
  setChangedUniforms,
  type CellTargets,
  type GL,
  type RoadBuffer,
} from './gpu';
import type { Programs } from './gpu-context';
import { metersPerCssPx, type Grid, type GridPlacement, type View } from './grid';
import { KEEP_SHIFT } from './life/config';
import type { GlyphTables } from './glyphs/select';
import { optionalProgram } from './optional-programs';
import { EXTENT, lngLatToTile, metersPerUnit } from './raster/tile-space';
import type { GlyphCover, TileDraw } from './passes';
import {
  GRAY,
  PATCH_STRIDE,
  paveStreet,
  pavingOf,
  slabWear,
  wearByte,
  wearOn,
  type CrewAsphalt,
  type Paving,
} from './pavement';
import { ROAD_STRIDE, roadCode, RoadShape } from './raster/road-records';
import { ROAD_LOOK, RoadCover, roadStripFragment, roadStripVertex } from './shaders/roads';

export { shadowPass, shadowPrograms, shadowStrength, treeShadows } from './shadows';

export const ROADS = {
  /** The streets' light comes in over these zooms: sooner than the surfaces. */
  zoom: [15, 15.25],
} as const;

const ROAD_CLASSES: readonly RenderClass[] = ['road_minor', 'road_minor', 'road_mid', 'road_major'];

/**
 * What streets are made of: concrete and two of asphalt. Picked by rank for looks (SPEC.md §4): it
 * says nothing about the real surface.
 */
const STUFF: readonly (readonly [RenderClass, readonly number[]])[] = [
  ['road_minor', [0.5, 0.46, 0.4]],
  ['road_mid', [0.33, 0.38, 0.46]],
  ['road_major', [0.3, 0.3, 0.4]],
];

/** What each class does to a road under it. */
export function roadCovers(): Int32Array {
  const covers = new Int32Array(MAX_CLASSES);
  const set = (names: readonly RenderClass[], cover: number) => {
    for (const name of names) covers[classId(name)] = cover;
  };
  set(groundClasses, RoadCover.standing);
  set(['building_part', 'building_woodwork'], RoadCover.standing);
  set(['tree_crown'], RoadCover.over);
  set([...markerClasses, 'monument', 'tree', 'furniture', 'entrance'], RoadCover.cell);
  return covers;
}
export const COVERS = roadCovers();
/** The same once trees draw themselves over the streets (trees.ts). */
export const UNDER_TREES = COVERS.map((cover) => (cover === RoadCover.over ? 0 : cover));
export const ROAD_IDS = ROAD_CLASSES.map(classId);

/** The surfaces' cell bits, with none of the streets' own glyphs kept: they are drawn as they are. */
const bitsOf = new WeakMap<Int32Array, Int32Array>();
export function roadCellBits(bits: Int32Array): Int32Array {
  let out = bitsOf.get(bits);
  if (!out) {
    out = bits.map((value, id) =>
      ROAD_IDS.includes(id) ? value & ((1 << KEEP_SHIFT) - 1) : value,
    );
    bitsOf.set(bits, out);
  }
  return out;
}

/** 0–1: how strongly the layer draws at a camera zoom. */
export const roadStrength = (zoom: number) =>
  clamp((zoom - ROADS.zoom[0]) / (ROADS.zoom[1] - ROADS.zoom[0]));

/** The glyph pass's fills (shaders/glyph.ts `fillOf`) in one array: pigment, then share. */
export function groundFills(fillColors: ArrayLike<number>, fills: ArrayLike<number>): Float32Array {
  const out = new Float32Array(MAX_CLASSES * 4);
  for (let id = 0; id < MAX_CLASSES; id++) {
    for (let c = 0; c < 3; c++) out[id * 4 + c] = fillColors[id * 3 + c] ?? 0;
    out[id * 4 + 3] = fills[id] ?? 0;
  }
  return out;
}

type Fills = Required<Pick<GlyphCover, 'fillColors' | 'fills'>>;
let streets: { from: Float32Array; strength: number; fills: Fills } | undefined;

/** The glyph pass's fills, with the streets' in the light of what they are made of: `strength` of it. */
export function streetFills(
  tables: Pick<GlyphTables, 'fillColors' | 'fills'>,
  background: ArrayLike<number>,
  strength: number,
): Fills {
  if (streets?.from === tables.fillColors && streets.strength === strength) return streets.fills;
  const fillColors = tables.fillColors.slice(),
    fills = tables.fills.slice();
  for (const [name, stuff] of STUFF) {
    const id = classId(name),
      share = fills[id]!;
    for (let c = 0; c < 3; c++)
      fillColors[id * 3 + c] =
        background[c]! * (1 - share) +
        fillColors[id * 3 + c]! * share +
        stuff[c]! * 0.45 * strength;
    fills[id] = 1;
  }
  streets = { from: tables.fillColors, strength, fills: { fillColors, fills } };
  return streets.fills;
}

/** Tile units to device pixels, from a placement's tile matrix: scale and offset. */
export function roadPlace(
  matrix: ArrayLike<number>,
  targets: Pick<CellTargets, 'cols' | 'rows'>,
  view: Pick<View, 'cellDev'>,
  grid: Grid,
): [number, number, number, number] {
  const w = (targets.cols * view.cellDev.w) / 2,
    h = (targets.rows * view.cellDev.h) / 2;
  return [
    matrix[0]! * w,
    matrix[5]! * h,
    (matrix[12]! + 1) * w - grid.shiftX,
    (matrix[13]! + 1) * h - grid.shiftY,
  ];
}

export type RoadLayers = { region: readonly TileDraw[]; tiles: readonly TileDraw[] };
export type RoadTarget = {
  width: number;
  height: number;
  texture: WebGLTexture;
  framebuffer: WebGLFramebuffer;
  /** What it was last drawn for. */
  drawn?: { layers: RoadLayers; lng: number; lat: number; zoom: number } & Pavement;
  /** The crews' own asphalt, and what it was made for. */
  patches?: RoadBuffer & { tile: TileId; of: CrewAsphalt };
};
/**
 * How old the streets' asphalt is to be: that of a day (since 1970), without one gray, and on the
 * crews' streets as they have left it.
 */
export type Pavement = { day?: number | undefined; crews?: CrewAsphalt | undefined };

const pavings = new WeakMap<Uint32Array, readonly (Paving | undefined)[]>();
/** Tells each of a tile's records how worn its street is, once for each day. */
function wearDown(gl: GL, roads: RoadBuffer, { day, crews }: Pavement) {
  const wear = (roads.wear ??= wearBuffer(gl, roads));
  const known = `${day}/${crews?.streets.join()}`;
  if (wear.for === known) return;
  wear.for = known;
  const worn = new Uint8Array(roads.count).fill(wearByte(GRAY, false));
  if (roads.keys && day !== undefined) {
    const { keys, concrete } = roads;
    let all = pavings.get(keys);
    if (!all) {
      const each = new Map<number, Paving | undefined>([[0, undefined]]);
      for (const key of keys) if (!each.has(key)) each.set(key, pavingOf(key));
      pavings.set(keys, (all = Array.from(keys, (key) => each.get(key))));
    }
    const kept = new Set(crews?.streets.map(paveStreet));
    all.forEach((paving, i) => {
      if (paving && !kept.has(paveStreet(keys[i]!))) worn[i] = wearByte(wearOn(paving, day), false);
    });
    concrete?.forEach((is, i) => {
      if (is) worn[i] = wearByte(is === 2 ? 0 : slabWear(keys[i]!, day), true);
    });
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, wear.buffer);
  gl.bufferData(gl.ARRAY_BUFFER, worn, gl.DYNAMIC_DRAW);
}
function wearBuffer(gl: GL, { vao }: RoadBuffer): NonNullable<RoadBuffer['wear']> {
  const buffer = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.enableVertexAttribArray(3);
  gl.vertexAttribPointer(3, 1, gl.UNSIGNED_BYTE, true, 0, 0);
  gl.vertexAttribDivisor(3, 1);
  gl.bindVertexArray(null);
  return { buffer };
}

/** The crews' asphalt as records, in the units of the tile that the camera is over. */
function crewPatches(gl: GL, target: RoadTarget, crews: CrewAsphalt, { lng, lat }: CameraState) {
  if (target.patches?.of === crews) return target.patches;
  const world = lngLatToTile({ z: 16, x: 0, y: 0 }, lng, lat);
  const tile = { z: 16, x: Math.floor(world.x / EXTENT), y: Math.floor(world.y / EXTENT) };
  const { patches } = crews,
    count = patches.length / PATCH_STRIDE,
    records = new Float32Array(count * ROAD_STRIDE),
    worn = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const [west, south, east, north, width, wear, concrete] = patches.subarray(i * PATCH_STRIDE);
    const [from, to] = [lngLatToTile(tile, west!, south!), lngLatToTile(tile, east!, north!)];
    const half = width! / 2;
    records.set([from.x, from.y, to.x, to.y, half, half, roadCode(RoadShape.patch)], i * ROAD_STRIDE); // prettier-ignore
    worn[i] = wearByte(wear!, concrete === 1);
  }
  const buffer = target.patches?.buffer ?? gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, records, gl.DYNAMIC_DRAW);
  const unitMeters = metersPerUnit(tile);
  const drawn: RoadBuffer = target.patches ?? { buffer, vao: roadRecords(gl), count, unitMeters };
  const wear = drawn.wear ?? wearBuffer(gl, drawn);
  gl.bindBuffer(gl.ARRAY_BUFFER, wear.buffer);
  gl.bufferData(gl.ARRAY_BUFFER, worn, gl.DYNAMIC_DRAW);
  return (target.patches = { ...drawn, wear, count, unitMeters, tile, of: crews });
}

function roadTarget(gl: GL, programs: Programs, { width, height }: View): RoadTarget {
  const old = programs.roads;
  if (old?.width === width && old.height === height) return old;
  // What the crews have laid is the same at any size.
  const patches = old?.patches;
  if (old) releaseRoads(gl, { ...old, patches: undefined });
  const texture = createTexture(gl, gl.RGBA8, gl.RGBA, width, height);
  // Between its pixels, for the kerbs in characters (drawings/streets.ts).
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  const framebuffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  return (programs.roads = { width, height, texture, framebuffer, ...(patches && { patches }) });
}

export function releaseRoads(gl: GL, target: RoadTarget): void {
  gl.deleteFramebuffer(target.framebuffer);
  gl.deleteTexture(target.texture);
  if (!target.patches) return;
  gl.deleteVertexArray(target.patches.vao);
  gl.deleteBuffer(target.patches.buffer);
  if (target.patches.wear) gl.deleteBuffer(target.patches.wear.buffer);
}

/** The strips' program, once it has linked. */
export const roadProgram = (gl: GL, programs: Programs): ProgramInfo | undefined =>
  optionalProgram(gl, programs, 'road-strips', roadStripVertex, roadStripFragment);

/** How far outside its tile something may reach: a crown, or a shadow at its longest, m. */
const REACH = 60;

/** The tiles that have anything on screen; the cells' own window is larger (grid.ts). */
export function layersInView(
  layers: RoadLayers,
  placement: GridPlacement,
  targets: Pick<CellTargets, 'cols' | 'rows'>,
  view: View,
  grid: Grid,
): RoadLayers {
  const reach = (REACH / metersPerCssPx(view.camera)) * view.dpr;
  const shown = ({ tile }: { tile: TileId }) => {
    const [w, h, x, y] = roadPlace(placement.tileMatrix(tile), targets, view, grid);
    return (
      x < view.width + reach &&
      y < view.height + reach &&
      x + w * EXTENT > -reach &&
      y + h * EXTENT > -reach
    );
  };
  return { region: layers.region.filter(shown), tiles: layers.tiles.filter(shown) };
}

/** Draw every road record into the target, unless it already holds this view of these tiles. */
export function roadStripPass(
  gl: GL,
  programs: Programs,
  program: ProgramInfo,
  targets: CellTargets,
  view: View,
  grid: Grid,
  placement: GridPlacement,
  layers: RoadLayers,
  pavement: Pavement = {},
): RoadTarget {
  const target = roadTarget(gl, programs, view);
  const { lng, lat, zoom } = view.camera,
    { day, crews } = pavement;
  const now = { layers, lng, lat, zoom, day, crews },
    last = target.drawn;
  if (last && (Object.keys(now) as (keyof typeof now)[]).every((part) => last[part] === now[part]))
    return target;
  target.drawn = now;
  const patches = crews && crewPatches(gl, target, crews, view.camera);
  gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
  gl.viewport(0, 0, view.width, view.height);
  gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
  gl.useProgram(program.program);
  const { dpr } = view;
  setChangedUniforms(
    program,
    {
      u_size: [view.width, view.height],
      u_least: ROAD_LOOK.least.map((px) => px * dpr),
      u_outside: ROAD_LOOK.outside * dpr,
      u_scale: ROAD_LOOK.scale * dpr,
    },
    programs.fullUniforms,
  );
  gl.enable(gl.BLEND);
  gl.blendEquation(gl.MAX);
  const draw = (tile: TileId, roads: RoadBuffer) => {
    const place = roadPlace(placement.tileMatrix(tile), targets, view, grid);
    setChangedUniforms(
      program,
      { u_place: place, u_perMeter: place[0] / roads.unitMeters },
      programs.fullUniforms,
    );
    gl.bindVertexArray(roads.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, roads.count);
  };
  for (const layer of ['region', 'tiles'] as const)
    for (const { tile, mesh } of layers[layer]) {
      const roads = layer === 'region' ? mesh.region.roads : mesh.roads;
      if (!roads) continue;
      wearDown(gl, roads, pavement);
      draw(tile, roads);
    }
  if (patches?.count) draw(patches.tile, patches);
  gl.blendEquation(gl.FUNC_ADD);
  gl.disable(gl.BLEND);
  gl.bindVertexArray(null);
  return target;
}
