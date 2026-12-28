/**
 * What each character shows while buildings lean (drawings/tilt.ts), read back for the pointer: a click
 * on a roof is for the house it is on, and nobody behind it can be pointed at. A read is a few frames
 * late, so a place is looked up by its character on the ground, which a pan leaves as it is.
 */
import type { PickGrid } from './drawings/frame';
import { shownOf } from './drawings/tilt';
import type { GL } from './gpu';
import type { Programs } from './gpu-context';
import type { View } from './grid';
import type { NameLift } from './label-controller';
import type { FeatureInfo } from './raster/geometry';
import type { Readback } from './readback';
import { downTo } from './shaders/drawings/low';
import { HIGH, Shown, SHOWN } from './shaders/tilt';
import { liftOf, raisedOf, type Tilt } from './tilt';

type Point = readonly [number, number];
type Picture = Pick<PickGrid, 'box' | 'slots' | 'base' | 'offset'> & {
  zoom: number;
  dpr: number;
  key: string;
  tilt: Tilt;
  /** How low the rivers lie in it, as much as that counts (drawings/low.ts `lowOf`). */
  low: number;
};
/** It is read at most this often, ms. */
const READ_MS = 250;

export class TiltRead {
  /** The picture on screen, and the one the copy is of. */
  private drawn: Picture | undefined;
  private copy: (Picture & { texels: Uint8Array }) | undefined;
  private stale = false;
  private readAt = -Infinity;
  /** The zoom is the last picture's too. */
  private rests = false;
  /** How many copies there have been, for whoever goes by what they say. */
  copies = 0;
  /** Whether all that leaning takes has linked: until then the map is drawn flat. */
  leans = false;

  /** Of every picture of what stands still, with what else may have changed in it as `cells`. */
  drew(
    programs: Programs,
    { box, slots, base, offset }: PickGrid,
    { camera: { zoom }, dpr }: View,
    tilt: Tilt | undefined,
    cells: number,
    low = 0,
  ) {
    this.leans = !!shownOf(programs);
    if (!tilt) {
      this.drawn = this.copy = undefined;
      return;
    }
    const key = [
      ...slots,
      ...base,
      ...offset,
      zoom,
      dpr,
      tilt.each,
      cells,
      low,
      shownOf(programs)?.told,
    ].join();
    this.stale ||= this.drawn?.key !== key;
    this.rests = this.drawn?.zoom === zoom;
    this.drawn = { box, slots, base, offset, zoom, dpr, key, tilt, low };
  }

  /** Asks for a new copy where there is something new to copy. Call once a frame, after drawing. */
  read(gl: GL, programs: Programs, readback: Pick<Readback, 'request'>, now: number) {
    const { drawn } = this;
    const shown = drawn && shownOf(programs);
    // After a zoom nothing is known, so that is not left waiting.
    const soon = this.current || !this.rests;
    if (!this.stale || !shown || (soon && now - this.readAt < READ_MS)) return;
    this.stale = false;
    this.readAt = now;
    const [width, height] = drawn.slots;
    let read = false;
    readback.request(
      shown.framebuffer,
      gl.COLOR_ATTACHMENT0,
      { x: 0, y: 0, width, height },
      (texels) => {
        read = true;
        if (!this.drawn) return;
        this.copy = { ...drawn, texels };
        this.copies++;
      },
      // Others may have pushed it out.
      () => (this.stale ||= !read),
    );
  }

  /** The characters of another zoom are other places. */
  private get current() {
    const { drawn, copy } = this;
    return drawn && copy?.zoom === drawn.zoom && copy.dpr === drawn.dpr ? copy : undefined;
  }

  /**
   * What is seen at a point of the canvas, CSS px: a roof or a wall, leaves, or a `thing` (drawings/upright.ts); how high up that counts as
   * (tilt.ts `raisedOf`), less than 0 for a river under the streets, and the point on the ground where it stands. Undefined where that isn't known, as before the first read.
   */
  at(
    point: Point,
  ): { built: boolean; leaves: boolean; thing: boolean; foot: Point; high: number } | undefined {
    const { drawn, current } = this;
    if (!drawn || !current) return undefined;
    const { box, base, offset, dpr } = drawn;
    const { slots, texels, tilt, low } = current;
    const slot = point.map((at, i) => Math.floor((at * dpr + offset[i]!) / box[i]!));
    const [col, row] = slot.map((at, i) => at + base[i]! - current.base[i]!) as [number, number];
    if (col < 0 || row < 0 || col >= slots[0] || row >= slots[1]) return undefined;
    const [across, down, up, code] = texels.subarray((row * slots[0] + col) * 4);
    const what = code! & 3,
      thing = what === Shown.thing,
      built = !thing && what !== Shown.ground,
      leaves = code! >= SHOWN.leaves;
    const deep = what === Shown.ground && !leaves ? low * downTo((code! >> 2) & (SHOWN.turns - 1)) : 0; // prettier-ignore
    if (deep) {
      const further = (i: 0 | 1) => point[i] + (point[i] - tilt.middle[i] / dpr) * tilt.each * deep; // prettier-ignore
      return { built, leaves, thing, foot: [further(0), further(1)], high: -deep };
    }
    const footOf = (i: 0 | 1, by: number) =>
      ((slot[i]! + 0.5 - (by - 128)) * box[i] - offset[i]!) / dpr;
    return {
      built,
      leaves,
      thing,
      foot: built || leaves || thing ? [footOf(0, across!), footOf(1, down!)] : point,
      high: up! / HIGH,
    };
  }

  /**
   * Whether a building or a tree hides whoever is seen at a point, on the ground or what counts as so
   * `high` up; none without a copy.
   */
  get hidden(): ((point: Point, high?: number) => boolean) | undefined {
    if (!this.current) return undefined;
    return (point, high = 0) => {
      const seen = this.at(point);
      return !!seen && ((seen.built && (!high || seen.high > high)) || seen.leaves);
    };
  }

  /**
   * Where the water of a river under the streets lies that is seen at a point, null where that is the
   * face of its bank or a bridge's side, and undefined off the river; none without a copy.
   */
  get river(): ((point: Point) => Point | null | undefined) | undefined {
    if (!this.current?.low) return undefined;
    return (point) => {
      const seen = this.at(point);
      if (!seen || seen.high >= 0) return undefined;
      return seen.high <= -this.current!.low ? seen.foot : null;
    };
  }
  /** How low the rivers lie in the picture on screen, as much as that counts. */
  get low(): number {
    return this.drawn?.low ?? 0;
  }

  /** Where the names of a view go: a building's is on its roof, and all others are of the ground. */
  nameLift(
    tilt: Tilt | undefined,
    featureOf: (id: number) => FeatureInfo | undefined,
  ): NameLift | undefined {
    if (!tilt || !this.leans) return undefined;
    return (id, at) => {
      const on = featureOf(id);
      return on?.height && on.class.startsWith('building')
        ? liftOf(tilt, at, raisedOf(on.height))
        : undefined;
    };
  }
}
