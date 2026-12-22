/**
 * Streets, sidewalks, paving and what stands on them, as ASCII drawings (drawings.ts): the ground
 * first (`drawStreets`), and once the roofs are drawn, the small things (`drawFurniture`).
 */
import { isFar } from '../characters';
import { classId, MAX_CLASSES, roofClasses, type RenderClass } from '../classes';
import {
  createTexture,
  roadRecords,
  setChangedUniforms,
  type CellTargets,
  type GL,
  type Mesh,
} from '../gpu';
import type { Programs } from '../gpu-context';
import type { StreetFixture } from '../life/fixtures';
import { LampState } from '../life/lights';
import { pedestrianState, signalState } from '../life/signals';
import { optionalProgram } from '../optional-programs';
import { ROAD_STRIDE } from '../raster/road-records';
import { EXTENT, lngLatToTile } from '../raster/tile-space';
import { roadPlace, type RoadTarget } from '../roads';
import { SCENE } from '../scene';
import {
  From,
  Ground,
  groundFragment,
  Mark,
  markFragment,
  markVertex,
} from '../shaders/drawings/streets';
import { fullscreenVertex } from '../shaders/fullscreen';
import { ROAD_LOOK } from '../shaders/roads';
import type { TileId } from '../tiles';
import { drawingUniforms, type Drawing, type DrawingFrame } from './frame';
import { SHEET, stampIndex, stampSheet, type StampKind } from './furniture';

/** What each class is, as open ground. */
const MADE: readonly (readonly [number, readonly RenderClass[]])[] = [
  [Ground.earth, ['terrain', 'rail']],
  [Ground.grass, ['grass', 'park', 'planting']],
  [Ground.paving, ['paving']],
  [Ground.walk, ['path']],
  [Ground.parking, ['parking']],
  [Ground.court, ['pitch']],
  [Ground.street, ['road_major', 'road_mid', 'road_minor']],
  [Ground.yard, [...roofClasses, 'building_part', 'building_woodwork']],
  [Ground.water, ['water_river', 'water_area', 'water_sea', 'water_stream']],
  [Ground.spot, ['furniture', 'monument', 'entrance', 'barrier']],
  [Ground.seat, ['seating']],
  [Ground.field, ['farmland']],
];
export const made = new Int32Array(MAX_CLASSES);
for (const [ground, names] of MADE) for (const name of names) made[classId(name)] = ground;
made[0] = Ground.earth;

const { texels, places } = stampSheet();
const stampVertex = markVertex(places[0].length / 3);
/** The most ground a character covers, m, for each size of the stamps; past the last, there are none. */
const SIZES = [0.36, 0.78, 1.5];
const sizeOf = ({ metersPerPx, box }: DrawingFrame) =>
  SIZES.findIndex((most) => metersPerPx * box[0] < most);

/** What both programs read: the streets' strips, and how far the streetlights are on. */
function shared({ texture }: RoadTarget, targets: CellTargets, frame: DrawingFrame) {
  const { view, lighting, daylight } = frame;
  return {
    ...drawingUniforms(targets, frame),
    u_made: made,
    u_subAttr: targets.sub.attrTex,
    u_lamps: lighting.u_lampShow * Math.min(1, Math.max(0, 1.5 - 2 * daylight)),
    u_road: texture,
    u_outside: (ROAD_LOOK.outside * view.dpr) / SCENE,
    u_scale: (ROAD_LOOK.scale * view.dpr) / SCENE,
  };
}

type Records = { vao: WebGLVertexArrayObject | null; count: number };
/** What the marks keep on the GPU: the stamps' pictures, and the street hardware's records. */
type Held = Records & {
  stamps: WebGLTexture;
  buffer: WebGLBuffer | null;
  tile?: TileId;
  fixtures?: readonly StreetFixture[];
  clock?: number;
};
const holds = new WeakMap<Programs, Held>();
function held(gl: GL, programs: Programs): Held {
  let out = holds.get(programs);
  if (!out) {
    const stamps = createTexture(gl, gl.RGBA8, gl.RGBA, SHEET, texels.length / 4 / SHEET, texels);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    out = { stamps, buffer, vao: roadRecords(gl), count: 0 };
    holds.set(programs, out);
  }
  return out;
}

/** The records (`markVertex`) of the street hardware as it is at `at` on the signals' clock. */
export function standing(
  fixtures: readonly StreetFixture[],
  tile: TileId,
  { at, offsets }: DrawingFrame['clock'],
): Float32Array {
  const records: number[] = [];
  const place = (point: readonly [number, number]) => {
    const { x, y } = lngLatToTile(tile, ...point);
    return [x, y];
  };
  /** `on` shines day and night, not only with the streetlights. */
  const stand = (kind: StampKind, point: readonly [number, number], on = 0) => {
    const p = place(point);
    records.push(...p, ...p, stampIndex(kind), on, Mark.stamp << 8, 0, 0, 0);
  };
  for (const fixture of fixtures)
    if (fixture.kind === 'streetlight') {
      if (fixture.style === 'lantern') stand('lantern', fixture.base);
      else if (fixture.state !== LampState.dead) {
        records.push(...place(fixture.base), ...place(fixture.tip), 0, 0, Mark.arm << 8, 0, 0, 0);
        stand('lamp', fixture.tip);
      }
    } else if (fixture.kind === 'signal') {
      const { seed, group, midBlock } = fixture;
      stand(signalState(seed, at, midBlock, offsets)[group], fixture.base, 1);
    } else if (fixture.kind === 'pedestrian-signal') {
      const { seed, group, midBlock } = fixture;
      const state = pedestrianState(seed, at, midBlock, group, offsets);
      // The walking figure blinks once a second while the crossing clears.
      if (state !== 'flash' || !(Math.floor(at * 2) % 2))
        stand(state === 'dont' ? 'wait' : 'walk', fixture.base, 1);
    } else if (fixture.kind === 'flagpole') stand('flag', fixture.base);
    else if (fixture.kind === 'utility-pole') stand('pole', fixture.pole.at);
  return Float32Array.from(records);
}

/** A mesh's lines or points an instance each: where, and its class, height, flags and variant. */
const instanced = new WeakMap<Mesh, WebGLVertexArrayObject | null>();
function instances(gl: GL, mesh: Mesh, vertices: 1 | 2): Records {
  let vao = instanced.get(mesh);
  if (vao === undefined) {
    vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    mesh.buffers.slice(0, 2).forEach((buffer, index) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.enableVertexAttribArray(index);
      if (index) gl.vertexAttribPointer(index, 4, gl.UNSIGNED_BYTE, false, 4 * vertices, 0);
      else gl.vertexAttribPointer(index, 2 * vertices, gl.SHORT, false, 4 * vertices, 0);
      gl.vertexAttribDivisor(index, 1);
    });
    instanced.set(mesh, vao);
  }
  return { vao, count: mesh.count / vertices };
}

/** Set up for the marks; what comes back draws records, whose units are a tile's. */
function marks(gl: GL, programs: Programs, targets: CellTargets, frame: DrawingFrame) {
  const program = optionalProgram(gl, programs, 'ascii-marks', stampVertex, markFragment);
  if (!program || !programs.roads) return undefined;
  const { view, grid, placement, slots } = frame;
  gl.useProgram(program.program);
  setChangedUniforms(
    program,
    {
      ...shared(programs.roads, targets, frame),
      u_stamps: held(gl, programs).stamps,
      u_slots: slots,
      u_places: places[Math.max(0, sizeOf(frame))],
    },
    programs.fullUniforms,
  );
  return (from: number, tile: TileId, { vao, count }: Records) => {
    if (!count) return;
    const u_place = roadPlace(placement.tileMatrix(tile), targets, view, grid);
    setChangedUniforms(program, { u_from: from, u_place }, programs.fullUniforms);
    gl.bindVertexArray(vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
  };
}

export const drawStreets: Drawing = (gl, programs, targets, frame) => {
  const { view, layers, time } = frame;
  // From farther away a street is one line of the ground's own.
  if (isFar(view.camera) || !programs.roads) return;
  const ground = optionalProgram(gl, programs, 'ascii-ground', fullscreenVertex, groundFragment);
  if (!ground) return;
  gl.useProgram(ground.program);
  setChangedUniforms(
    ground,
    { ...shared(programs.roads, targets, frame), u_time: time, u_fixtures: targets.fixtureTex },
    programs.fullUniforms,
  );
  gl.bindVertexArray(programs.emptyVao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);

  const draw = marks(gl, programs, targets, frame);
  if (!draw) return;
  const meshes = [
    ...layers.region.map(({ tile, mesh }) => ({ tile, mesh: mesh.region })),
    ...layers.tiles,
  ];
  for (const { tile, mesh } of meshes) draw(From.lines, tile, instances(gl, mesh.lines, 2));
  for (const { tile, mesh } of meshes) if (mesh.roads) draw(From.records, tile, mesh.roads);
  for (const { tile, mesh } of meshes)
    if (mesh.roads?.rails) draw(From.records, tile, mesh.roads.rails);
};

export const drawFurniture: Drawing = (gl, programs, targets, frame) => {
  const { layers, fixtures, clock, view } = frame;
  const draw = sizeOf(frame) < 0 ? undefined : marks(gl, programs, targets, frame);
  if (!draw) return;
  for (const { tile, mesh } of layers.tiles) draw(From.points, tile, instances(gl, mesh.points, 1));
  const hardware = held(gl, programs);
  // Signals change by the half second at most.
  const at = Math.floor(clock.at * 2);
  if (!hardware.tile || hardware.fixtures !== fixtures || hardware.clock !== at) {
    const world = lngLatToTile({ z: 16, x: 0, y: 0 }, view.camera.lng, view.camera.lat);
    const tile = { z: 16, x: Math.floor(world.x / EXTENT), y: Math.floor(world.y / EXTENT) };
    const records = standing(fixtures, tile, clock);
    gl.bindBuffer(gl.ARRAY_BUFFER, hardware.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, records, gl.DYNAMIC_DRAW);
    Object.assign(hardware, { fixtures, clock: at, tile, count: records.length / ROAD_STRIDE });
  }
  draw(From.records, hardware.tile!, hardware);
};
