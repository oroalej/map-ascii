/**
 * Creeks as they always are (SPEC.md §4 "Water"): on the flat a thread of water that trickles between
 * its stones, thinner in the dry months, and on the slopes of the mountain rapids, white where the
 * water runs over rocks, with a calm pool here and there. How steep a creek is follows from the lie of
 * the land (`Relief`), so a city without one has calm creeks only; where along it the rocks lie is an
 * impression. In flood creeks.ts draws a torrent over all of it.
 */
import { METERS_PER_DEGREE, reliefAt, type Relief } from '@atlas/shared';
import { isFar } from '../characters';
import { copyPicks, type DrawingFrame } from '../drawings/frame';
import { placeUniforms } from '../drawings/streets';
import { setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { fogHueUniforms } from '../life/fog-hues';
import type { LngLatBounds } from '../life/procession';
import { muddyUniforms, riverTone } from '../life/river-look';
import { ramp } from '../life/sky';
import { optionalProgram } from '../optional-programs';
import { lngLatToTile } from '../raster/tile-space';
import { roadPlace } from '../roads';
import { BROOK, brookFragment, brookVertex } from './brook-shader';
import type { LaidCreeks } from './creeks';
import { records, type Records } from './strips';
import { MARGIN, meet, type Step } from './ways';

export const BROOKS = {
  /** How far up and down its way the land is measured, m: the relief knows no less. */
  span: 150,
  /** From how steep a fall on a creek has rapids, m to a m, to where there is hardly a pool between them. */
  rapids: [0.014, 0.045],
  /** Across the slope the map's line may miss the gully that it runs down: so much of the slope counts at least. */
  across: 0.35,
  /** Half as wide as it is on the flat, m, and more in rapids. */
  half: [1.4, 2.2],
  foams: 1.7,
  /** A stream in a ravine is so many times as wide where it is white. */
  rough: 1.3,
  /** From how much ground a character covers, m, streams of the slopes are seen through the woods, and from how much all of them. */
  through: [1.1, 2.6],
} as const;

/** How far the water of a creek is rapids at a place, 0-1. */
export function rapidsAt(relief: Relief, { at: [lng, lat], east, south }: Step): number {
  const { span } = BROOKS;
  const perLng = METERS_PER_DEGREE * Math.cos((lat * Math.PI) / 180);
  const high = (x: number, y: number) =>
    reliefAt(relief, lng + (x * span) / perLng, lat - (y * span) / METERS_PER_DEGREE);
  const fall = (high(-east, -south) - high(east, south)) / (2 * span);
  const slope = Math.hypot(high(1, 0) - high(-1, 0), high(0, 1) - high(0, -1)) / (2 * span);
  return ramp(Math.max(fall, BROOKS.across * slope), ...BROOKS.rapids);
}

/** What a point has: where in its tile, how far down the creek and on which side; how wide it is there
 * to its left and right, m, how much of it is rapids, and which creek; and which way it goes. */
const POINT = [4, 4, 2] as const;

/** Where a creek's points begin, how many there are, and how much of it is rapids at the most. */
type Strip = [first: number, points: number, steep: number];

/** The points of a tile's creeks, in the tile's own units, and where each begins. */
export function brookPoints({ tile, creeks }: LaidCreeks) {
  const list: number[] = [];
  const strips: Strip[] = [];
  for (const { steps, start, seed, half: own } of creeks) {
    const steep = steps.reduce((most, { share }) => Math.max(most, share), 0);
    strips.push([list.length / 10, steps.length * 2, steep]);
    for (const { at, along, east, south, share, left, right } of steps) {
      const { x, y } = lngLatToTile(tile.tile, ...at);
      // The banks of its flood, on another scale (creeks.ts `CREEKS.half`): they go in and out alike.
      const half = (bank: number) => {
        if (own) return own * (1 + (BROOKS.rough - 1) * share);
        const [least, most] = BROOKS.half;
        return least + (most - least) * ramp(bank, 3, 5.4) + BROOKS.foams * share;
      };
      for (const side of [-1, 1])
        list.push(x, y, start + along, side, half(left), half(right), share, seed, east, south);
    }
  }
  return { list: Float32Array.from(list), strips };
}

type Held = Records & { strips: readonly Strip[] };

/** What lies in the fog is drawn over by that later on, but for what goes over the woods. */
const NO_FOG = { u_foggy: false } as const;

export class Brooks {
  /** By the program set, and so by the context; and there by the creeks that they were laid for. */
  private readonly held = new WeakMap<Programs, Map<LaidCreeks, Held>>();

  /**
   * Among the ground's own characters, under the bridges; whether there were any. `pours` is how hard it
   * rains on the mountain, 0-1. Those of its slopes run on through the `woods`: once more on their floor,
   * for the crowns to hang over, and from afar `over` those, as they part them. Only those within
   * `bounds` are drawn.
   */
  draw(
    gl: GL,
    programs: Programs,
    targets: CellTargets,
    frame: DrawingFrame,
    all: readonly LaidCreeks[],
    {
      bounds,
      pours = 0,
      where,
    }: { bounds: LngLatBounds; pours?: number; where?: 'woods' | 'over' },
  ): boolean {
    const over = where === 'over';
    const through = over ? ramp(frame.box[0] * frame.metersPerPx, ...BROOKS.through) : 0;
    if (over && !through) return false;
    let held = this.held.get(programs);
    if (!held) this.held.set(programs, (held = new Map<LaidCreeks, Held>()));
    for (const [creeks, { vao, buffer }] of held)
      if (!all.includes(creeks)) {
        gl.deleteVertexArray(vao);
        gl.deleteBuffer(buffer);
        held.delete(creeks);
      }
    const far = isFar(frame.view.camera);
    // From afar nothing reads the streets' strips, and there may be none yet: any texture will do.
    const roads = over && far ? { texture: targets.glyphTex } : programs.roads;
    if (!roads) return false;
    const shown = all.flatMap((laid) => {
      if (!laid.creeks.some(({ box }) => meet(box, bounds, MARGIN))) return [];
      let own = held.get(laid);
      if (!own) {
        const { list, strips } = brookPoints(laid);
        held.set(laid, (own = { ...records(gl, POINT, false), strips }));
        gl.bufferData(gl.ARRAY_BUFFER, list, gl.STATIC_DRAW);
      }
      const strips = own.strips.filter(
        ([, , steep], i) =>
          (!where || steep >= BROOK.slopes) && meet(laid.creeks[i]!.box, bounds, MARGIN),
      );
      return strips.length ? [{ tile: laid.tile.tile, vao: own.vao, strips }] : [];
    });
    if (!shown.length) return false;
    const info = optionalProgram(gl, programs, 'brooks', brookVertex, brookFragment);
    if (!info) return false;
    const { view, grid, placement, slots, weather } = frame;
    const fog = over ? fogHueUniforms(frame) : NO_FOG;
    if (fog.u_foggy) copyPicks(gl, frame);
    gl.useProgram(info.program);
    setChangedUniforms(
      info,
      {
        ...placeUniforms(roads, targets, frame),
        ...muddyUniforms(frame.mud, frame.scene.texture),
        u_riverTone: riverTone(weather.year),
        ...fog,
        u_picks: frame.picks,
        u_slots: slots,
        u_time: frame.time,
        u_woods: where === 'woods',
        u_through: through,
        u_afar: over && far,
        u_pours: pours,
        u_dry: Math.max(0, -(weather.year?.river ?? 0)),
        // Only ever doubled, or what drifts would slide as the zoom changes.
        u_unit: 2 ** Math.ceil(Math.log2(Math.max(frame.box[0] * frame.metersPerPx, 0.25))),
      },
      programs.fullUniforms,
    );
    for (const { tile, vao, strips } of shown) {
      gl.bindVertexArray(vao);
      const u_place = roadPlace(placement.tileMatrix(tile), targets, view, grid);
      setChangedUniforms(info, { u_place }, programs.fullUniforms);
      for (const [first, points] of strips) gl.drawArrays(gl.TRIANGLE_STRIP, first, points);
    }
    gl.bindVertexArray(null);
    return true;
  }
}
