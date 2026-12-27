/**
 * How the plots lie on the ground (SPEC.md §4 "Rice plots"). Each field goes by the nearest road or
 * creek of the city's lay (shared/lay.ts): its rows start at that and bend along with it, and where the
 * reach of one line meets that of the next there is a dike between plots that lie another way. Land that
 * no line is near to, or all of it in a city without a lay, is divided straight, along the map.
 *
 * A strip is one side of a line, with coordinates of its own, m: `u` along the line, `v` away from it.
 *
 * Where the pack says so (`climate.crops.strips`) a whole rectangle of the land goes by no line, but has
 * long blocks that all lie the same way: an area. It is a strip by itself, `u` the way its farms run.
 */
import {
  alongArc,
  alongStrips,
  arcsOf,
  LAY,
  LONG_BLOCK,
  onArc,
  stripsArea,
  type Lay,
  type LayArc,
  type StripsArea,
  type StripsConfig,
} from '@atlas/shared';
import { sample } from '../life/exhaust';
import { SKY } from '../life/sky';
import { Spare } from './spare';

/** A block's side, m; and how many of the straight ones go round before their texels are used again. */
export const BLOCK = SKY.wrap / 80;
export const ROUND = 80;
/** The strip of the land that goes by no line. */
export const OPEN = -1;
/** So many arcs are looked at round a place at most, and from no farther off than this, m. */
export const NEAR = { arcs: 8, reach: 420 } as const;
/** How many blocks there may be away from a line, and past its ends. */
export const ROWS = Math.ceil(NEAR.reach / BLOCK);
/** The left side's blocks do not start where the right side's do, m. */
export const LEFT = 37;
/** A square's arcs are asked for at so many places and one, each way. */
const SEEN = 6;
/** How long a block is where the farms are long strips, m; across them it is as wide as any. */
export const LONG = LONG_BLOCK.long;
/** Between the places of a square that say which blocks are in it, m. */
const PROBE = 8;

/** Which block of which strip: along it and away from its line. */
export type Block = readonly [strip: number, i: number, j: number];
/** A number for each of them that no other has. */
export const blockKey = ([strip, i, j]: Block) =>
  ((strip + 1) * 4096 + (i + 2048)) * 4096 + (j + 2048);
export type Strip = { strip: number; u: number; v: number };
/** A place on the ground, m, which way its strip goes there, and to which side `v` grows: 1 or -1. */
export type Bearing = { x: number; y: number; heading: number; side: 1 | -1; stretch: number };

type Line = {
  /** Its arcs, with the two caps. */
  arcs: readonly LayArc[];
  /** It is a river or a creek. */
  water: boolean;
  length: number;
  /** How far along its strip its first block starts before it does, m. */
  phase: number;
  /** Where its blocks are in the plots' texture (plots.ts), and which `i` is the first of them. */
  slot: number;
  first: number;
  cols: number;
};

/** A rectangle of long farms, `slot` and `cols` as for a line. */
export type Area = StripsArea & { slot: number; cols: number };

export class FieldLay {
  readonly lines: readonly Line[];
  readonly areas: readonly Area[];
  readonly arcs: readonly LayArc[];
  /** How many blocks the plots' texture needs room for. */
  readonly slots: number;
  /** The squares' corner, m, and how many there are. */
  readonly corner: readonly [number, number];
  readonly cols: number;
  readonly rows: number;
  private farmed: Uint8Array | undefined;
  private near: (readonly number[] | undefined)[] = [];
  private within: (readonly Block[] | undefined)[] = [];
  private buckets = new Map<number, number[]>();
  /** How much of what is new there is time for (`blocks`, `ready`). */
  readonly spare = new Spare();
  /** The last box that `blocks` was asked for: a frame asks for the same one again and again. */
  private asked: { box: readonly number[]; blocks: readonly Block[] } | undefined;

  constructor(
    lay?: Lay,
    toGround: (at: [number, number]) => readonly [number, number] = (at) => at,
    strips?: Pick<StripsConfig, 'areas'>,
  ) {
    let slot = ROUND * ROUND;
    const all: LayArc[] = [];
    this.lines = (lay?.lines ?? []).map((line, at) => {
      const arcs = arcsOf(line, toGround(line.from), at);
      all.push(...arcs);
      const length = line.bends.length * LAY.arc;
      const phase = Math.round(sample(at + 1, 0, 11) * BLOCK);
      const first = Math.floor((phase - NEAR.reach) / BLOCK);
      const cols = Math.floor((length + NEAR.reach + phase + LEFT) / BLOCK) - first + 1;
      const own = { arcs, water: !!line.water, length, phase, slot, first, cols };
      slot += 2 * ROWS * cols;
      return own;
    });
    this.arcs = all;
    // Among no lines there are no squares to know them by.
    this.areas = (lay && strips ? strips.areas : []).map((area) => {
      const lies = stripsArea(area, toGround(area.middle));
      const own = { ...lies, slot, cols: Math.round(lies.long / LONG) };
      slot += own.cols * Math.round(own.wide / BLOCK);
      return own;
    });
    this.slots = slot;
    this.corner = lay ? toGround(lay.corner) : [0, 0];
    [this.cols, this.rows, this.farmed] = [lay?.cols ?? 0, lay?.rows ?? 0, lay?.farmed];
    all.forEach((arc, i) => {
      const key = bucketOf(arc.x, arc.y);
      const there = this.buckets.get(key);
      if (there) there.push(i);
      else this.buckets.set(key, [i]);
    });
  }

  /** The square a place is in, or none where the lay says that there is no farmland. */
  squareOf(x: number, y: number): number | undefined {
    const [col, row] = [
      Math.floor((x - this.corner[0]) / LAY.square),
      Math.floor((y - this.corner[1]) / LAY.square),
    ];
    if (col < 0 || row < 0 || col >= this.cols || row >= this.rows) return undefined;
    const square = row * this.cols + col;
    return this.farmed![square] ? square : undefined;
  }
  /** The area that a strip is, if it is one. */
  areaOf(strip: number): Area | undefined {
    return this.areas[strip - 2 * this.lines.length];
  }
  /** How long a strip's blocks are, m. */
  longOf(strip: number): number {
    return this.areaOf(strip) ? LONG : BLOCK;
  }
  /**
   * What is near a square, by number: the areas that reach into it, counted on after the arcs, and then
   * the arcs that are the nearest to somewhere in it, those of the most of it first.
   */
  nearTo(square: number): readonly number[] {
    const known = this.near[square];
    if (known) return known;
    const x = this.corner[0] + ((square % this.cols) + 0.5) * LAY.square,
      y = this.corner[1] + (Math.floor(square / this.cols) + 0.5) * LAY.square;
    const found: { arc: number; off: number }[] = [];
    const reach = Math.ceil((NEAR.reach + LAY.arc) / BUCKET);
    for (let i = -reach; i <= reach; i++)
      for (let j = -reach; j <= reach; j++)
        for (const arc of this.buckets.get(bucketOf(x + i * BUCKET, y + j * BUCKET)) ?? []) {
          const off = offArc(this.arcs[arc]!, x, y);
          if (off < NEAR.reach + LAY.square) found.push({ arc, off });
        }
    found.sort((a, b) => a.off - b.off || a.arc - b.arc);
    // Of those, whichever is the nearest to one of some places all over it, and its edges.
    const times = new Map<number, number>();
    for (let row = 0; row <= SEEN; row++)
      for (let col = 0; col <= SEEN; col++) {
        const [px, py] = [x + (col / SEEN - 0.5) * LAY.square, y + (row / SEEN - 0.5) * LAY.square];
        let [best, off] = [-1, NEAR.reach as number];
        for (const near of found) {
          // Nothing farther off than this from the middle can be nearer here.
          if (near.off > off + Math.SQRT1_2 * LAY.square) break;
          const on = onArc(this.arcs[near.arc]!, px, py);
          if (on && on.off < off) [best, off] = [near.arc, on.off];
        }
        if (best >= 0) times.set(best, (times.get(best) ?? 0) + 1);
      }
    const most = [...times].sort(([a, m], [b, n]) => n - m || a - b).map(([arc]) => arc);
    const half = Math.SQRT1_2 * LAY.square;
    const areas = this.areas.flatMap((area, i) => {
      const [u, v] = alongStrips(area, x, y);
      const off = Math.max(-u, u - area.long, -v, v - area.wide);
      return off < half ? [this.arcs.length + i] : [];
    });
    return (this.near[square] = [...areas, ...most].slice(0, NEAR.arcs));
  }

  /** Which strip a place on the ground is in, and where in it. Twin of `layGlsl`. */
  find(x: number, y: number): Strip | undefined {
    if (!this.farmed) return { strip: OPEN, u: x, v: y };
    const square = this.squareOf(x, y);
    if (square === undefined) return undefined;
    let [best, off]: [Strip | undefined, number] = [undefined, NEAR.reach];
    for (const at of this.nearTo(square)) {
      const arc = this.arcs[at];
      if (!arc) {
        const area = this.areas[at - this.arcs.length]!;
        const [u, v] = alongStrips(area, x, y);
        if (u < 0 || v < 0 || u >= area.long || v >= area.wide) continue;
        return { strip: 2 * this.lines.length + at - this.arcs.length, u, v };
      }
      const on = onArc(arc, x, y);
      if (!on || on.off >= off) continue;
      off = on.off;
      const left = on.across < 0;
      best = { strip: arc.line * 2 + +left, u: on.along, v: Math.abs(on.across) };
    }
    return best ?? { strip: OPEN, u: x, v: y };
  }
  /** Where along its strip a block of `i` starts, m. */
  startOf(strip: number, i: number): number {
    if (strip === OPEN || this.areaOf(strip)) return i * this.longOf(strip);
    return i * BLOCK - this.lines[strip >> 1]!.phase - (strip & 1 ? LEFT : 0);
  }
  blockOf({ strip, u, v }: Strip): Block {
    const i = Math.floor((u - this.startOf(strip, 0)) / this.longOf(strip));
    return [strip, i, Math.floor(v / BLOCK)];
  }
  /** The ground at a place in a strip. */
  place(strip: number, u: number, v: number): Bearing {
    if (strip === OPEN) return { x: u, y: v, heading: 0, side: 1, stretch: 1 };
    const area = this.areaOf(strip);
    if (area) {
      const { x, y, cos, sin, heading } = area;
      return { x: x + u * cos - v * sin, y: y + u * sin + v * cos, heading, side: 1, stretch: 1 };
    }
    const { arcs, length } = this.lines[strip >> 1]!;
    const arc = arcs[u < 0 ? 0 : u >= length ? arcs.length - 1 : 1 + Math.floor(u / LAY.arc)]!;
    const [along, over, turned] = alongArc(arc.bend, u - arc.since);
    const side = strip & 1 ? -1 : 1;
    const across = side * v;
    const { cos, sin } = arc;
    const heading = arc.heading + turned;
    return {
      x: arc.x + along * cos - over * sin - across * Math.sin(heading),
      y: arc.y + along * sin + over * cos + across * Math.cos(heading),
      heading,
      side,
      // On the inner side of a bend there is less ground to a meter of the line.
      stretch: Math.max(0.1, 1 - arc.bend * across),
    };
  }

  /** The blocks with ground in a box, m, but for those there is no time for yet. */
  blocks(box: readonly [number, number, number, number]): readonly Block[] {
    if (this.asked?.box.every((at, i) => at === box[i])) return this.asked.blocks;
    const blocks = this.blocksOver(box);
    this.asked = this.spare.late ? undefined : { box, blocks };
    return blocks;
  }
  private blocksOver([x0, y0, x1, y1]: readonly [number, number, number, number]): Block[] {
    if (!this.farmed) {
      const [i0, j0, i1, j1] = [x0, y0, x1, y1].map((at) => Math.floor(at / BLOCK)) as [number, number, number, number]; // prettier-ignore
      const out: Block[] = [];
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) out.push([OPEN, i, j]);
      return out;
    }
    const cell = (at: number, corner: number, most: number) =>
      Math.min(most, Math.max(0, Math.floor((at - corner) / LAY.square)));
    const [left, right] = [x0, x1].map((x) => cell(x, this.corner[0], this.cols - 1)) as [number, number]; // prettier-ignore
    const [top, bottom] = [y0, y1].map((y) => cell(y, this.corner[1], this.rows - 1)) as [number, number]; // prettier-ignore
    const out = new Map<number, Block>();
    for (let row = top; row <= bottom; row++)
      for (let col = left; col <= right; col++)
        for (const block of this.blocksIn(row * this.cols + col)) out.set(blockKey(block), block);
    return [...out.values()];
  }
  private blocksIn(square: number): readonly Block[] {
    if (!this.farmed![square]) return [];
    const known = this.within[square];
    if (known) return known;
    if (!this.spare.left()) return [];
    const x = this.corner[0] + (square % this.cols) * LAY.square,
      y = this.corner[1] + Math.floor(square / this.cols) * LAY.square;
    const blocks = new Map<number, Block>();
    for (let dy = PROBE / 2; dy < LAY.square; dy += PROBE)
      for (let dx = PROBE / 2; dx < LAY.square; dx += PROBE) {
        const block = this.blockOf(this.find(x + dx, y + dy)!);
        blocks.set(blockKey(block), block);
      }
    return (this.within[square] = [...blocks.values()]);
  }
  /** Whether what is near a square is known, or there is time to find out. */
  ready(square: number): boolean {
    return !!this.near[square] || this.spare.left();
  }
  /** The squares in a box that have farmland, for the shader's record of them (drawing.ts). */
  squares([x0, y0, x1, y1]: readonly [number, number, number, number]): number[] {
    const out: number[] = [];
    const from = (at: number, corner: number) =>
      Math.max(0, Math.floor((at - corner) / LAY.square));
    for (
      let row = from(y0, this.corner[1]);
      row < this.rows && this.corner[1] + row * LAY.square <= y1;
      row++
    )
      // prettier-ignore
      for (let col = from(x0, this.corner[0]); col < this.cols && this.corner[0] + col * LAY.square <= x1; col++) // prettier-ignore
        if (this.farmed![row * this.cols + col]) out.push(row * this.cols + col);
    return out;
  }
  /** Which place in the plots' texture a block has, among all of them. */
  slotOf([strip, i, j]: Block): number {
    const round = (at: number) => ((at % ROUND) + ROUND) % ROUND;
    if (strip === OPEN) return round(j) * ROUND + round(i);
    const area = this.areaOf(strip);
    if (area) return area.slot + j * area.cols + i;
    const { slot, first, cols } = this.lines[strip >> 1]!;
    return slot + ((strip & 1) * ROWS + j) * cols + i - first;
  }
}

/** Arcs are kept by the square of so many m that they start in. */
const BUCKET = 128;
const bucketOf = (x: number, y: number) => Math.floor(x / BUCKET) * 65536 + Math.floor(y / BUCKET);

/** How far a place is from an arc, also where its nearest point is one of the arc's ends, m. */
function offArc(arc: LayArc, x: number, y: number): number {
  const on = onArc(arc, x, y);
  if (on) return on.off;
  const start = Math.hypot(x - arc.x, y - arc.y);
  if (arc.cap) return start;
  const [along, over] = alongArc(arc.bend, LAY.arc);
  const { cos, sin } = arc;
  return Math.min(start, Math.hypot(x - arc.x - along * cos + over * sin, y - arc.y - along * sin - over * cos)); // prettier-ignore
}
