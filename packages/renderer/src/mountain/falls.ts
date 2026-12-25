/**
 * The falls on the mountain (SPEC.md §4 "Waterfalls"): how much water comes down them, by the month and
 * by the rain up there, and where they are. A trickle in the dry months, a white curtain in the wet
 * ones, and after rain a roar that boils up in the pool and goes over the trees as mist.
 */
import { SPEECH_ZOOM, type CameraState, type MountainFall } from '@atlas/shared';
import { characterMeters, ramp } from '../characters';
import type { DrawingFrame } from '../drawings/frame';
import { drawingUniforms } from '../drawings/frame';
import { setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import type { LngLatBounds } from '../life/procession';
import { optionalProgram } from '../optional-programs';
import { fullscreenVertex } from '../shaders/fullscreen';
import { mudAt, type Fall } from '../silt/flow';
import type { Touch } from '../touch/touches';
import type { LngLat } from '../wildlife/scene';
import { FallsLayer, fallsFragment, type FallsPart } from './falls-shader';
import type { CloudLight } from './light';

export const FALLS = {
  /** How much comes down of all there ever is, with the rivers at their lowest and their highest. */
  least: 0.05,
  most: 0.45,
  /** Rain on the slopes is there after so many s, and gone again so many s after it stops. */
  comes: [4, 20],
  goes: 95,
  /** From here on they thunder, white from bank to bank, and below that they only trickle. */
  roars: 0.6,
  trickles: 0.16,
  /**
   * How far off somebody hears them, m; how near a view has to be, of that, for them to speak up; and
   * how far beside the pool a click is still on them, m.
   */
  heard: 220,
  speak: 0.4,
  beside: 3,
  /** How long they say it, s. */
  says: 3.4,
  /** How much of the gloom under a rain cloud gets to white water, 0–1. */
  gloom: 0.1,
  /** So many m of ground to a character is too much to show the water, and the mist. */
  water: [3, 4.5],
  mist: [9, 14],
} as const;

/** What the falls say they do, which is also how they feel in an emoji. */
export type FallsState = 'trickling' | 'splashing' | 'roaring';
export type FallsNow = { flow: number; mud: number };

/** How much water comes down, 0–1, with the rivers so high for the month, and how muddy it is. */
export function fallsNow(river: number, falls: readonly Fall[], seconds: number): FallsNow {
  const month = Math.min(1, Math.max(0, (river + 1) / 2)) ** 1.3;
  const own = FALLS.least + (FALLS.most - FALLS.least) * month;
  const rain = falls.reduce(
    (most, { from, until }) =>
      Math.max(
        most,
        Math.min(ramp(seconds - from, FALLS.comes), 1 - ramp(seconds - until, [0, FALLS.goes])),
      ),
    0,
  );
  return { flow: own + (1 - own) * rain * rain * (3 - 2 * rain), mud: mudAt(falls, seconds, 0) };
}
export const fallsState = (flow: number): FallsState =>
  flow >= FALLS.roars ? 'roaring' : flow <= FALLS.trickles ? 'trickling' : 'splashing';

const DEGREE = 111_320;
/** Meters east and south of a place. */
const away = (from: LngLat, to: LngLat): [number, number] => [
  (to[0] - from[0]) * DEGREE * Math.cos((from[1] * Math.PI) / 180),
  (from[1] - to[1]) * DEGREE,
];

/** The one nearest to a place, no further from its pool than so many m. */
export function fallNear(
  falls: readonly MountainFall[],
  at: LngLat,
  within: number,
): { fall: MountainFall; off: number } | undefined {
  return falls
    .map((fall) => ({ fall, off: Math.hypot(...away(fall.pool, at)) }))
    .filter(({ off }) => off <= within)
    .sort((a, b) => a.off - b.off)[0];
}

/** What the falls at a place say. */
const speech = ({ pool }: MountainFall, flow: number): Touch => ({
  at: pool,
  key: 'falls',
  layer: 'over',
  seconds: FALLS.says,
  bubble: { subject: 'water', mood: fallsState(flow), from: 0, to: FALLS.says, up: 3 },
});
/** What those say that were clicked, if a place is on any. */
export function fallClicked(
  falls: readonly MountainFall[],
  at: LngLat,
  flow: number,
): Touch | undefined {
  const near = fallNear(falls, at, Infinity);
  return near && near.off <= Math.max(...near.fall.half) + FALLS.beside
    ? speech(near.fall, flow)
    : undefined;
}
/** They speak up when somebody comes near, and again once they swell or shrink. */
export class FallsTalk {
  private said: FallsState | undefined;
  now(
    falls: readonly MountainFall[],
    flow: number,
    bounds: LngLatBounds,
    camera: CameraState,
  ): Touch | undefined {
    const near = fallHeard(falls, bounds, camera) >= FALLS.speak && camera.zoom >= SPEECH_ZOOM;
    const state = near ? fallsState(flow) : undefined;
    const changed = state !== this.said;
    this.said = state;
    return state && changed
      ? speech(fallNear(falls, middleOf(bounds), FALLS.heard)!.fall, flow)
      : undefined;
  }
}

const middleOf = ([west, south, east, north]: LngLatBounds): LngLat => [
  (west + east) / 2,
  (south + north) / 2,
];
/** How near one is to a view's middle, as far as it is heard, 0–1; from high up none is. */
export function fallHeard(
  falls: readonly MountainFall[],
  bounds: LngLatBounds,
  camera: CameraState,
): number {
  const near = fallNear(falls, middleOf(bounds), FALLS.heard);
  return near
    ? (1 - near.off / FALLS.heard) ** 2 * (1 - ramp(characterMeters(camera), FALLS.mist))
    : 0;
}

/** One of `FallsLayer`, into the picks that are bound. */
export function drawFalls(
  gl: GL,
  programs: Programs,
  targets: CellTargets,
  frame: DrawingFrame,
  of: { falls: readonly MountainFall[]; now: FallsNow; light: CloudLight },
  layer: FallsPart,
): void {
  const size = characterMeters(frame.view.camera);
  const left = 1 - ramp(size, layer === FallsLayer.mist ? FALLS.mist : FALLS.water);
  if (left <= 0 || (layer === FallsLayer.mist && of.now.flow < FALLS.most)) return;
  const { view, grid, placement, metersPerPx, weather } = frame;
  const px = (at: LngLat) => {
    const [col, row] = placement.toCell(...at);
    return [col * view.cellDev.w - grid.shiftX, row * view.cellDev.h - grid.shiftY] as const;
  };
  for (const fall of of.falls) {
    const lip = px(fall.lip);
    const [cols, rows] = [frame.slots[0] * frame.box[0], frame.slots[1] * frame.box[1]];
    // Its mist goes no further than this.
    const reach = Math.max(60, 12 * size) / metersPerPx;
    if (lip[0] < -reach || lip[1] < -reach || lip[0] > cols + reach || lip[1] > rows + reach)
      continue;
    const info = optionalProgram(gl, programs, 'ascii-falls', fullscreenVertex, fallsFragment);
    if (!info) return;
    gl.useProgram(info.program);
    const wind = weather.wind?.dir ?? [0, 0];
    setChangedUniforms(
      info,
      {
        ...drawingUniforms(targets, frame),
        u_layer: layer,
        u_lip: lip,
        u_pool: away(fall.lip, fall.pool),
        u_out: away(fall.lip, fall.out),
        u_round: fall.half,
        u_flow: of.now.flow,
        u_mud: of.now.mud,
        u_left: left,
        u_time: frame.time,
        u_wind: wind,
        u_lit: of.light.lit,
        u_dim: of.light.dim,
      },
      programs.fullUniforms,
    );
    gl.bindVertexArray(programs.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
