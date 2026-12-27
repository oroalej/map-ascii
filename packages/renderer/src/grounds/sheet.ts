/**
 * How far every place of a ground is from the edges of what was laid out there, as a picture for the
 * shaders: four such distances to a texel, each more than nothing inside. It is painted once, when the
 * ground first comes into view, and then stays on the graphics card.
 */
import type { Box, Spot } from '../fields/land';

/** How far from an edge the sheets still know it, m, on either side. */
export const REACH = 16;
export type Channel = 0 | 1 | 2 | 3;
/** An oval as `Grounds` has them, with its middle in m. */
export type OvalAt = readonly [x: number, y: number, long: number, wide: number, way: number];

export class Sheet {
  readonly cols: number;
  readonly rows: number;
  readonly texels: Uint8Array;

  constructor(
    /** What it covers, m, and how much of that a texel is. */
    readonly box: Box,
    private readonly grain: number,
  ) {
    this.cols = Math.ceil((box[2] - box[0]) / grain);
    this.rows = Math.ceil((box[3] - box[1]) / grain);
    this.texels = new Uint8Array(this.cols * this.rows * 4);
  }

  /** Everything within so many m of a line. */
  line(channel: Channel, line: readonly Spot[], half: number) {
    for (let i = 1; i < line.length; i++) {
      const [[ax, ay], [bx, by]] = [line[i - 1]!, line[i]!];
      const [dx, dy] = [bx - ax, by - ay];
      const long = dx * dx + dy * dy || 1;
      this.paint(channel, [Math.min(ax, bx) - half, Math.min(ay, by) - half, Math.max(ax, bx) + half, Math.max(ay, by) + half], (x, y) => {
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / long));
        return half - Math.sqrt((x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2);
      }); // prettier-ignore
    }
  }

  oval(channel: Channel, [cx, cy, long, wide, way]: OvalAt) {
    const [cos, sin] = [Math.cos(way), Math.sin(way)];
    const most = Math.max(long, wide), least = Math.min(long, wide); // prettier-ignore
    this.paint(channel, [cx - most, cy - most, cx + most, cy + most], (x, y) => {
      const [u, v] = [(x - cx) * cos + (y - cy) * sin, (y - cy) * cos - (x - cx) * sin];
      return (1 - Math.sqrt((u / long) ** 2 + (v / wide) ** 2)) * least;
    });
  }

  /** The inside of a ring that is not closed. */
  ring(channel: Channel, ring: readonly Spot[]) {
    const { box, grain, cols, rows } = this;
    const near = new Float32Array(cols * rows).fill(REACH * REACH);
    const cells = ([x0, y0, x1, y1]: Box) =>
      [Math.max(0, Math.floor((x0 - box[0]) / grain)), Math.max(0, Math.floor((y0 - box[1]) / grain)), Math.min(cols, Math.ceil((x1 - box[0]) / grain)), Math.min(rows, Math.ceil((y1 - box[1]) / grain))] as const; // prettier-ignore
    // Each side reaches only what is near it, and a line across the ring says what is inside.
    ring.forEach((b, i) => {
      const a = ring[(i || ring.length) - 1]!;
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]],
        long = dx * dx + dy * dy || 1;
      const [c0, r0, c1, r1] = cells(around([a, b], REACH));
      for (let row = r0; row < r1; row++)
        for (let col = c0; col < c1; col++) {
          const x = box[0] + (col + 0.5) * grain - a[0],
            y = box[1] + (row + 0.5) * grain - a[1];
          const t = Math.max(0, Math.min(1, (x * dx + y * dy) / long));
          const across = x - t * dx,
            down = y - t * dy;
          const far = across * across + down * down;
          if (far < near[row * cols + col]!) near[row * cols + col] = far;
        }
    });
    const [c0, r0, c1, r1] = cells(around(ring, REACH));
    for (let row = r0; row < r1; row++) {
      const y = box[1] + (row + 0.5) * grain;
      const cuts = ring.flatMap(([bx, by], i) => {
        const [ax, ay] = ring[(i || ring.length) - 1]!;
        return ay > y !== by > y ? [ax + ((y - ay) / (by - ay)) * (bx - ax)] : [];
      });
      cuts.sort((a, b) => a - b);
      for (let col = c0, k = 0; col < c1; col++) {
        const x = box[0] + (col + 0.5) * grain;
        while (k < cuts.length && cuts[k]! <= x) k++;
        const far = Math.sqrt(near[row * cols + col]!);
        this.mark(channel, row * cols + col, k & 1 ? far : -far);
      }
    }
  }

  /** Of two in one channel the nearer edge counts, and where they meet they are one. */
  private paint(channel: Channel, [x0, y0, x1, y1]: Box, inside: (x: number, y: number) => number) {
    const { box, grain, cols, rows } = this;
    const [from, to] = [
      [Math.max(0, Math.floor((x0 - REACH - box[0]) / grain)), Math.max(0, Math.floor((y0 - REACH - box[1]) / grain))],
      [Math.min(cols, Math.ceil((x1 + REACH - box[0]) / grain)), Math.min(rows, Math.ceil((y1 + REACH - box[1]) / grain))],
    ] as const; // prettier-ignore
    for (let row = from[1]; row < to[1]; row++)
      for (let col = from[0]; col < to[0]; col++) {
        const far = inside(box[0] + (col + 0.5) * grain, box[1] + (row + 0.5) * grain);
        this.mark(channel, row * cols + col, far);
      }
  }
  private mark(channel: Channel, texel: number, far: number) {
    const byte = Math.round(Math.max(0, Math.min(1, 0.5 + far / (2 * REACH))) * 255);
    const at = texel * 4 + channel;
    if (byte > this.texels[at]!) this.texels[at] = byte;
  }

  /** What the shaders will read there, m: `-REACH` far from anything. */
  at(channel: Channel, [x, y]: Spot): number {
    const col = Math.floor((x - this.box[0]) / this.grain),
      row = Math.floor((y - this.box[1]) / this.grain);
    if (col < 0 || row < 0 || col >= this.cols || row >= this.rows) return -REACH;
    return (this.texels[(row * this.cols + col) * 4 + channel]! / 255 - 0.5) * 2 * REACH;
  }
}

export const around = (places: readonly Spot[], more = 0): Box => {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of places) {
    x0 = Math.min(x0, x - more);
    y0 = Math.min(y0, y - more);
    x1 = Math.max(x1, x + more);
    y1 = Math.max(y1, y + more);
  }
  return [x0, y0, x1, y1];
};

/** How far inside a ring a place is, m; less than nothing outside it. */
export function insideOf(ring: readonly Spot[], x: number, y: number): number {
  let near = Infinity;
  let within = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [[ax, ay], [bx, by]] = [ring[j]!, ring[i]!];
    const [dx, dy] = [bx - ax, by - ay];
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    near = Math.min(near, (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2);
    if (ay > y !== by > y && x < ax + ((y - ay) / dy) * dx) within = !within;
  }
  return within ? Math.sqrt(near) : -Math.sqrt(near);
}
