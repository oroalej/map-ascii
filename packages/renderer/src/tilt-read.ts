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
import type { Readback } from './readback';
import { HIGH, Shown, SHOWN } from './shaders/tilt';
import type { Tilt } from './tilt';

type Point = readonly [number, number];
type Picture = Pick<PickGrid, 'box' | 'slots' | 'base' | 'offset'> & {
  zoom: number;
  dpr: number;
  key: string;
};
/** It is read at most this often, ms. */
const READ_MS = 250;

export class TiltRead {
  /** The picture on screen, and the one the copy is of. */
  private drawn: Picture | undefined;
  private copy: (Picture & { texels: Uint8Array }) | undefined;
  private stale = false;
  private readAt = -Infinity;

  /** Of every picture of what stands still, with what else may have changed in it as `cells`. */
  drew(
    { box, slots, base, offset }: PickGrid,
    { camera: { zoom }, dpr }: View,
    tilt: Tilt | undefined,
    cells: number,
  ) {
    if (!tilt) {
      this.drawn = this.copy = undefined;
      return;
    }
    const key = [...slots, ...base, ...offset, zoom, dpr, tilt.each, cells].join();
    this.stale ||= this.drawn?.key !== key;
    this.drawn = { box, slots, base, offset, zoom, dpr, key };
  }

  /** Asks for a new copy where there is something new to copy. Call once a frame, after drawing. */
  read(gl: GL, programs: Programs, readback: Pick<Readback, 'request'>, now: number) {
    const { drawn } = this;
    const shown = drawn && shownOf(programs);
    if (!this.stale || !shown || now - this.readAt < READ_MS) return;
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
        if (this.drawn) this.copy = { ...drawn, texels };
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
   * What is seen at a point of the canvas, CSS px: a roof or a wall, and how high up on it, m; leaves;
   * and the point under it, on the ground that the building stands on. Undefined where that isn't known, as before the first read.
   */
  at(point: Point): { built: boolean; leaves: boolean; foot: Point; high: number } | undefined {
    const { drawn, current } = this;
    if (!drawn || !current) return undefined;
    const { box, base, offset, dpr } = drawn;
    const { slots, texels } = current;
    const slot = point.map((at, i) => Math.floor((at * dpr + offset[i]!) / box[i]!));
    const [col, row] = slot.map((at, i) => at + base[i]! - current.base[i]!) as [number, number];
    if (col < 0 || row < 0 || col >= slots[0] || row >= slots[1]) return undefined;
    const [across, down, up, code] = texels.subarray((row * slots[0] + col) * 4);
    const built = (code! & 3) !== Shown.ground;
    const footOf = (i: 0 | 1, by: number) =>
      ((slot[i]! + 0.5 - (by - 128)) * box[i] - offset[i]!) / dpr;
    return {
      built,
      leaves: code! >= SHOWN.leaves,
      foot: built ? [footOf(0, across!), footOf(1, down!)] : point,
      high: built ? up! / HIGH : 0,
    };
  }

  /** Whether a building or a tree hides whoever is on the ground at a point; none without a copy. */
  get hidden(): ((point: Point) => boolean) | undefined {
    if (!this.current) return undefined;
    return (point) => {
      const seen = this.at(point);
      return !!seen && (seen.built || seen.leaves);
    };
  }
}
