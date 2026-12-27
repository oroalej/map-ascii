/**
 * Streets, sidewalks, paving and what stands on them, as ASCII drawings (drawings.ts): the ground
 * first (`drawStreets`), and once the roofs are drawn, the small things (`drawFurniture`).
 */
import type { CameraState } from '@atlas/shared';
import { bandOf, isFar, ramp } from '../characters';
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
import { showerUniforms } from '../life/cloudburst';
import type { StreetFixture } from '../life/fixtures';
import { floodUniforms } from '../life/flood';
import { ownOf, sweepOf, SWEPT, tarpOf } from '../life/sweep';
import { selectBuntingRows } from '../life/bunting-junctions';
import { LampState } from '../life/lights';
import { fogLight } from '../life/fog-light';
import { mistUniforms } from '../life/mist';
import { mossiness } from '../life/moss';
import { muddyUniforms, riverTone } from '../life/river-look';
import { isSeasonalFixture } from '../life/seasonal';
import { strawUniforms } from '../life/year';
import { laterProgram, optionalProgram, type AheadLink } from '../optional-programs';
import { ROAD_STRIDE, RoadRank } from '../raster/road-records';
import { lngLatToTile, metersPerUnit } from '../raster/tile-space';
import { roadPlace, type RoadTarget } from '../roads';
import { SCENE } from '../scene';
import {
  farFragment,
  farVertex,
  fairGroundFragment,
  From,
  Ground,
  groundFragment,
  Hung,
  Mark,
  markFragment,
  markVertex,
  Moves,
  NEAR,
  WEATHER,
} from '../shaders/drawings/streets';
import { signalPool } from '../fixture-pass';
import { rippleUniforms } from '../passes';
import { fullscreenVertex } from '../shaders/fullscreen';
import { ROAD_LOOK } from '../shaders/roads';
import type { TileId } from '../tiles';
import { drawBridges } from './bridges';
import { dustUniforms } from './dust';
import { drawingUniforms, Marked, windUniforms, type Drawing, type DrawingFrame } from './frame';
import { calmShown } from './calm';
import { quarterPlace, quarterUniforms } from './quarters';
import { castShelter, shelterUniforms } from './shelter';
import { castShore, shoreUniforms } from './shore';
import { signalsAt } from './signals';
import { createPoles, leansOver, raisePoles, raiseSignals } from './poles';
import { sunshine } from './shade';
import { drawUprights, tileAround } from './upright';
import { LOOKS, SHEET, stampIndex, stampSheet, stampSize, type StampKind } from './furniture';
import { tiltUniforms } from './tilt';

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
  [Ground.bed, ['river_bed']],
  [Ground.spot, ['furniture', 'monument', 'entrance', 'barrier']],
  [Ground.seat, ['seating']],
  [Ground.field, ['farmland']],
];
export const made = new Int32Array(MAX_CLASSES);
for (const [ground, names] of MADE) for (const name of names) made[classId(name)] = ground;
made[0] = Ground.earth;

const { texels, places } = stampSheet();
const stampVertex = markVertex(places[0].length / 3);
/** What `placeGlsl` asks for: the streets' strips, and how far the streetlights are on. */
export function placeUniforms(
  { texture }: Pick<RoadTarget, 'texture'>,
  targets: CellTargets,
  frame: DrawingFrame,
) {
  const { view, lighting } = frame;
  return {
    ...drawingUniforms(targets, frame),
    u_made: made,
    u_subAttr: (frame.crowned ? targets.sub : targets.subBase).attrTex,
    u_lamps: lighting.u_lampShow * Math.min(1, Math.max(0, 1.5 - 2 * lighting.u_lampDay)),
    u_road: texture,
    u_outside: (ROAD_LOOK.outside * view.dpr) / SCENE,
    u_scale: (ROAD_LOOK.scale * view.dpr) / SCENE,
  };
}

/** What `signalPoolGlsl` asks for: which light each cell has, and their colors. */
const poolUniforms = (targets: CellTargets, { view, theme }: DrawingFrame) => ({
  u_fixtures: targets.fixtureTex,
  u_signalLight: targets.signalLightTex,
  u_signals: theme.uniforms.fixtures.slice(3 * 3, 6 * 3),
  u_pool: signalPool(view),
});

type Records = { vao: WebGLVertexArrayObject | null; count: number };
/** What the marks keep on the GPU: the stamps' pictures, and the street hardware's records. */
type Held = Records & {
  stamps: WebGLTexture;
  buffer: WebGLBuffer | null;
  tile?: TileId;
  fixtures?: readonly StreetFixture[];
  decked?: boolean | undefined;
  /** Those of them that are marks. */
  flat: readonly StreetFixture[];
  /** On a map that leans, what stands up instead: what stays as it is, and the signals. */
  poles?: ReturnType<typeof createPoles> | undefined;
  signals?: ReturnType<typeof createPoles> | undefined;
  leans?: boolean;
  /** The records of all but the signals, and when these were last sent, counting or not. */
  still: number[];
  clock?: number;
  counting?: boolean;
  /** The palay's own, which changes with every picture while somebody is at it. */
  grain?: Records & { buffer: WebGLBuffer | null; sent: readonly number[] };
};
const holds = new WeakMap<Programs, Held>();
function held(gl: GL, programs: Programs): Held {
  let out = holds.get(programs);
  if (!out) {
    const stamps = createTexture(gl, gl.RGBA8, gl.RGBA, SHEET, texels.length / 4 / SHEET, texels);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    out = { stamps, buffer, vao: roadRecords(gl), count: 0, still: [], flat: [] };
    holds.set(programs, out);
  }
  return out;
}

type Point = readonly [number, number];
/** The records (`markVertex`) of what stands on the street and hangs over it, but for the signals. */
export function standing(
  fixtures: readonly StreetFixture[],
  tile: TileId,
  decked = false,
): number[] {
  const { place, line, stand, move, records } = recorder(tile);
  const seasonal = fixtures.filter(isSeasonalFixture);
  const strings = selectBuntingRows(seasonal, {
    // Rows as close as this, m, at a junction would run into each other.
    toCell: (...at) => place(at).map((units) => units * metersPerUnit(tile)) as [number, number],
  });
  // What hangs is over the street, and under its lamps.
  for (const fixture of fixtures)
    if (fixture.kind === 'utility-span' && !('out' in fixture))
      line(Mark.wire, fixture.span.from.at, fixture.span.to.at);
  for (const fixture of seasonal)
    if (!decked && fixture.kind === 'season-bunting' && strings.has(fixture)) {
      const { from, to, style, seed } = fixture;
      line(Mark.string, from, to, style ? Hung.feast : Hung.pennants, 0, seed & 31);
    }
  for (const fixture of fixtures)
    if (fixture.kind === 'streetlight') {
      const { out, glow = 0, tint, style, state, base, tip, seed } = fixture;
      const on = out ? -1 : glow;
      if (style === 'lantern') stand(fixture.site ? 'lantern' : 'globe', base, on, tint);
      else if (state !== LampState.dead) {
        line(Mark.arm, base, tip);
        stand(
          style === 'bulb' ? 'bulb' : 'lamp',
          tip,
          on,
          tint ?? (style === 'bulb' ? seed >> 3 : 0),
        );
      }
    } else if (fixture.kind === 'flagpole') move('flag', fixture.base, Moves.flies, fixture.seed);
    else if (fixture.kind === 'utility-pole') stand('pole', fixture.pole.at);
    else if (fixture.kind === 'season-lantern')
      if (fixture.out) stand('parol', fixture.lamp.forward, -1);
      else move('parol', fixture.lamp.forward, Moves.glows, fixture.lamp.seed);
    else if (fixture.kind === 'season-candle') stand('candle', fixture.at);
    else if (fixture.kind === 'season-installation') {
      const { record } = fixture;
      if (record.kind === 'christmas-tree')
        if (fixture.out) stand('fir', record.at, -1);
        else move('fir', record.at, Moves.runs, record.seed);
      else if (record.kind === 'light-string')
        line(
          Mark.string,
          record.from,
          record.to,
          record.palette === 'christmas' ? Hung.christmas : Hung.warm,
          // Along a roof's edge, or over the crowns.
          Number(!!record.mount),
          0,
          Number(!!fixture.out),
        );
    }
  return records;
}

/** How many sacks of palay stand beside its heap for the night. */
const SACKS = 4;
/** The records of the palay that lies along the roads in this frame. */
export function drying(fixtures: readonly StreetFixture[], tile: TileId): number[] {
  const { line, records } = recorder(tile);
  for (const fixture of fixtures)
    if (fixture.kind === 'palay' && fixture.now) {
      const { from, to, now, raked } = fixture;
      // Bagged once it is in one heap, a sack at a time.
      const sacks = now.sacks ? Math.round(SACKS * ramp(now.share, [SWEPT, 1])) : 0;
      const over = tarpOf(now.share) + 2 * sacks;
      line(Mark.palay, from, to, sweepOf(now.share), over, ownOf(fixture), raked ? raked.at : -1);
    }
  return records;
}

/**
 * The records of the signals as they are at `at` on their clock; `counting`, with the seconds until
 * each changes at the foot of its pole, on the side away from the street and the junction.
 */
export function signaling(
  fixtures: readonly StreetFixture[],
  tile: TileId,
  clock: DrawingFrame['clock'],
  counting = false,
): number[] {
  const { place, stand, count, records } = recorder(tile);
  for (const { fixture, shows, counts, left } of signalsAt(fixtures, clock, counting)) {
    if (shows) stand(shows, fixture.base, 1);
    if (!counts) continue;
    const digits = `${left}`;
    const aside = place(fixture.right)[0] > place(fixture.forward)[0] ? 1 : -digits.length;
    [...digits].forEach((digit, i) => count(counts, fixture.base, Number(digit), aside + i));
  }
  return records;
}

function recorder(tile: TileId) {
  const records: number[] = [];
  const place = (point: Point): [number, number] => {
    const { x, y } = lngLatToTile(tile, ...point);
    return [x, y];
  };
  const line = (
    mark: number,
    from: Point,
    to: Point,
    kind = 0,
    over = 0,
    seed = 0,
    moves = 0,
    looks = 0,
  ) => records.push(...place(from), ...place(to), kind, over, mark << 8, seed, moves, looks);
  /**
   * `on` 1 shines day and night, 0 with the streetlights and by their light, and -1 not at all; its
   * light may have a `tint` (life/lights.ts).
   */
  const stand = (kind: StampKind, at: Point, on = 0, tint = 0) =>
    line(Mark.stamp, at, at, stampIndex(kind), on, tint);
  const move = (kind: keyof typeof LOOKS, at: Point, moves: number, seed: number) =>
    line(Mark.stamp, at, at, stampIndex(kind), 0, seed & 31, moves, LOOKS[kind].length);
  const count = (kind: StampKind, at: Point, digit: number, aside: number) =>
    line(Mark.stamp, at, at, stampIndex(kind), 1, digit, Moves.counts, aside);
  return { records, place, line, stand, move, count };
}

/** A mesh's lines or points an instance each: where, and its class, height, flags and variant. */
function instances(gl: GL, mesh: Mesh, vertices: 1 | 2): Records {
  let vao = mesh.instances;
  if (!vao) {
    // Goes with the tile (gpu.ts `deleteTile`).
    vao = mesh.instances = gl.createVertexArray();
    gl.bindVertexArray(vao);
    mesh.buffers.slice(0, 2).forEach((buffer, index) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.enableVertexAttribArray(index);
      if (index) gl.vertexAttribPointer(index, 4, gl.UNSIGNED_BYTE, true, 4 * vertices, 0);
      else gl.vertexAttribPointer(index, 2 * vertices, gl.SHORT, true, 4 * vertices, 0);
      gl.vertexAttribDivisor(index, 1);
    });
  }
  return { vao, count: mesh.count / vertices };
}

/** The ground without any weather, which comes first. */
export const linkGround = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'ascii-ground', fullscreenVertex, fairGroundFragment);
/** The whole ground, which a map without weather has no hurry for. */
const linkWeather = (gl: GL, programs: Programs, foul: boolean) =>
  (foul ? optionalProgram : laterProgram)(gl, programs, 'ascii-ground-weather', fullscreenVertex, groundFragment); // prettier-ignore
/** The whole ground in its turn, right after the fair one, while there is weather. */
export const linkFoul = (gl: GL, programs: Programs) =>
  !programs.foul || linkWeather(gl, programs, true);
/** The whole ground for a closer look, though nothing falls: the largest there is, so last of all. */
export const WEATHER_AHEAD: readonly AheadLink[] = [
  (gl, programs) => linkWeather(gl, programs, true),
];
/** Whether there is any of what the fair ground leaves out. */
const isFoul = (uniforms: Readonly<Record<string, unknown>>) =>
  Object.keys(WEATHER).some((name) => {
    const much = uniforms[name];
    return Array.isArray(much) ? much[0] > 0 : Number(much ?? 0) > 0;
  });
export const linkMarks = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'ascii-marks', stampVertex, markFragment);

/** Whether the marks are drawn: at Low quality nothing is that stands in the street. */
export const marksDrawn = ({ optional, roads }: Programs) =>
  !!roads && !!optional?.get('ascii-marks')?.info;

export const linkLines = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'ascii-lines', farVertex, farFragment);

/** Set up for the marks; what comes back draws records, whose units are a tile's. */
function marks(gl: GL, programs: Programs, targets: CellTargets, frame: DrawingFrame) {
  const program = linkMarks(gl, programs);
  if (!program || !programs.roads) return undefined;
  const { view, grid, placement, slots } = frame;
  const river = frame.weather.year?.river ?? 0;
  gl.useProgram(program.program);
  setChangedUniforms(
    program,
    {
      ...placeUniforms(programs.roads, targets, frame),
      ...floodUniforms(frame.weather.flood),
      ...windUniforms(frame),
      ...poolUniforms(targets, frame),
      ...tiltUniforms(targets, frame),
      ...quarterPlace(gl, program, frame),
      u_stamps: held(gl, programs).stamps,
      u_slots: slots,
      u_places: places[stampSize(frame.metersPerPx * frame.box[0])],
      u_flags: frame.theme.uniforms.fixtures.slice(8 * 3, 11 * 3),
      u_river: river,
      u_riverTone: riverTone(frame.weather.year),
      ...muddyUniforms(frame.mud, frame.scene.texture),
      u_wet: frame.weather.wet ?? 0,
      u_vines: frame.weather.year?.overgrown ?? -1,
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
  const { view, layers, weather, metersPerPx, box } = frame;
  // From farther away a street is one line of the ground's own.
  if (isFar(view.camera) || !programs.roads) return;
  const falls = {
    ...floodUniforms(weather.flood),
    u_rain: weather.rain,
    u_wet: weather.wet ?? 0,
    ...muddyUniforms(frame.mud, frame.scene.texture),
    ...showerUniforms(frame),
    ...mistUniforms(weather, frame.daylight, weather.mist ? fogLight(frame) : undefined),
  };
  programs.foul = isFoul(falls);
  const fair = linkGround(gl, programs);
  if (!fair) return;
  castShelter(gl, programs, targets, frame);
  castShore(gl, programs, targets, frame);
  const place = placeUniforms(programs.roads, targets, frame);
  // The same picture on a fair day, for less: the whole one is only there for when that ends.
  const whole = linkWeather(gl, programs, programs.foul);
  const ground = (programs.foul && whole) || fair;
  gl.useProgram(ground.program);
  setChangedUniforms(
    ground,
    {
      ...place,
      ...falls,
      ...windUniforms(frame),
      u_decked: !!frame.decked,
      ...poolUniforms(targets, frame),
      u_riverTone: riverTone(weather.year),
      u_band: bandOf(view.camera),
      u_mirrors: 1 - (frame.waterLit ?? 0),
      u_fish: !!weather.fish && frame.time > 0,
      ...shelterUniforms(programs, frame, programs.roads.texture),
      ...shoreUniforms(programs, frame, programs.roads.texture),
      u_ripples: rippleUniforms(weather.ripples),
      ...strawUniforms(weather.year),
      u_moss: mossiness(weather.year, metersPerPx * box[0]),
      ...dustUniforms(frame),
      ...quarterUniforms(gl, ground, frame),
    },
    programs.fullUniforms,
  );
  gl.bindVertexArray(programs.emptyVao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);

  let draw = marks(gl, programs, targets, frame);
  const meshes = [
    ...layers.region.map(({ tile, mesh }) => ({ tile, mesh: mesh.region })),
    ...layers.tiles,
  ];
  // Creeks and footpaths are lines of the ground's own, and go under the bridges.
  if (draw)
    for (const { tile, mesh } of meshes) draw(From.lines, tile, instances(gl, mesh.lines, 2));
  // These have programs and textures of their own, so the marks are set up again after them.
  const brooks = !!draw && !frame.focused && frame.brooks?.(gl, programs, targets, frame);
  if (drawBridges(gl, programs, targets, frame, place) || brooks)
    draw = marks(gl, programs, targets, frame);
  if (!draw) return;
  for (const { tile, mesh } of meshes) if (mesh.roads) draw(From.records, tile, mesh.roads);
  if (metersPerPx * box[0] <= NEAR)
    for (const { tile, mesh } of meshes)
      if (mesh.roads?.drives) draw(From.records, tile, mesh.roads.drives);
  for (const { tile, mesh } of meshes)
    if (mesh.roads?.rails) draw(From.records, tile, mesh.roads.rails);
};

export const drawFurniture: Drawing = (gl, programs, targets, frame) => {
  const { layers, fixtures, clock, view, decked = false } = frame;
  const draw = isFar(view.camera) ? undefined : marks(gl, programs, targets, frame);
  if (!draw) return;
  // Marked, for what lies flat on the ground (agents.ts) to keep off: a shadow would put a lamp out.
  const stand = (from: number, tile: TileId, records: Records) => {
    gl.enable(gl.STENCIL_TEST);
    gl.stencilFunc(gl.ALWAYS, Marked.stands, Marked.stands);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
    draw(from, tile, records);
    gl.disable(gl.STENCIL_TEST);
  };
  for (const { tile, mesh } of layers.tiles)
    stand(From.points, tile, instances(gl, mesh.points, 1));
  const hardware = held(gl, programs);
  // Signals change by the half second at most, unless a click has set them to another time.
  const at = Math.floor(clock.at * (clock.offsets ? 10 : 2));
  const counting = clock.runs && stampSize(frame.metersPerPx * frame.box[0]) < 2;
  const leans = !!frame.shown;
  const anew =
    !hardware.tile ||
    hardware.fixtures !== fixtures ||
    hardware.decked !== decked ||
    hardware.leans !== leans;
  if (anew) {
    const tile = tileAround(view.camera);
    const flat = leans ? fixtures.filter((fixture) => !leansOver(fixture)) : fixtures;
    if (leans) {
      const poles = (hardware.poles ??= createPoles());
      hardware.signals ??= createPoles();
      raisePoles(poles, fixtures, tile);
      poles.sort();
    }
    const still = standing(flat, tile, decked);
    Object.assign(hardware, { fixtures, decked, tile, flat, leans, still });
  }
  if (anew || hardware.clock !== at || hardware.counting !== counting) {
    const { flat, still, signals, tile } = hardware;
    if (leans && signals) raiseSignals(signals, signalsAt(fixtures, clock, counting), tile!);
    const records = still.concat(signaling(flat, tile!, clock, counting));
    gl.bindBuffer(gl.ARRAY_BUFFER, hardware.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, Float32Array.from(records), gl.DYNAMIC_DRAW);
    Object.assign(hardware, { clock: at, counting, count: records.length / ROAD_STRIDE });
  }
  // The palay lies on the ground, under all that stands there.
  const strips = drying(fixtures, hardware.tile!);
  if (strips.length) {
    if (!hardware.grain) {
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      hardware.grain = { buffer, vao: roadRecords(gl), count: 0, sent: [] };
    }
    const { grain } = hardware;
    if (strips.length !== grain.sent.length || strips.some((at, i) => at !== grain.sent[i])) {
      gl.bindBuffer(gl.ARRAY_BUFFER, grain.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, Float32Array.from(strips), gl.DYNAMIC_DRAW);
      Object.assign(grain, { sent: strips, count: strips.length / ROAD_STRIDE });
    }
    draw(From.records, hardware.tile!, grain);
  }
  stand(From.records, hardware.tile!, hardware);
  for (const uprights of [hardware.poles, hardware.signals])
    if (leans && uprights) drawUprights(uprights, true, gl, programs, targets, frame);
};

/** Whether the streets are drawn as lines, so the ground's characters leave them out. */
export const streetsLined = (gl: GL, programs: Programs, camera: CameraState): boolean =>
  isFar(camera) && !!linkLines(gl, programs);

/**
 * The streets from afar, the larger ones over the smaller, and all of them over the houses. The small
 * ones give way to the blocks (drawings/blocks.ts), but for those under water.
 */
export const drawFarStreets: Drawing = (gl, programs, targets, frame) => {
  const { view, grid, layers, placement, slots, lighting, weather } = frame;
  const program = isFar(view.camera) ? linkLines(gl, programs) : undefined;
  if (!program) return;
  const u_calm = calmShown(gl, programs, view.camera);
  gl.useProgram(program.program);
  setChangedUniforms(
    program,
    {
      ...drawingUniforms(targets, frame),
      ...floodUniforms(weather.flood),
      u_gustOffset: weather.gustOffset ?? [0, 0],
      u_slots: slots,
      u_meterOrigin: lighting.u_meterOrigin,
      u_meterStep: lighting.u_meterStep,
      u_calm,
      u_glyphs: targets.glyphTex,
      ...quarterPlace(gl, program, frame),
    },
    programs.fullUniforms,
  );
  const main = [RoadRank.mid, RoadRank.major];
  const clears = Math.max(sunshine(frame), u_calm);
  for (const [u_clears, u_ranks] of [
    // On bright ground, and between blocks, the main streets lie in a dark strip.
    ...(clears > 0 ? [[clears, main] as const] : []),
    [0, [RoadRank.service, RoadRank.minor]],
    [0, main],
  ] as const)
    for (const { tile, mesh } of layers.tiles) {
      if (!mesh.roads?.count) continue;
      const u_place = roadPlace(placement.tileMatrix(tile), targets, view, grid);
      setChangedUniforms(program, { u_clears, u_ranks, u_place }, programs.fullUniforms);
      gl.bindVertexArray(mesh.roads.vao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, mesh.roads.count);
    }
};
