/**
 * The names on a turned map (turned.ts). They are laid out north-up with the rest (label-layout.ts),
 * and each turns round with its place while its letters stay level; a street's go along the street,
 * and never upside down. Those that come to lie over each other take turns: the one that shows stays.
 */
import { turnBy } from '../camera';
import { LABEL_BOX, labelCellShows } from '../labels';
import { ROTATED_HALO_HEIGHT, uprightStreetAngle, type LabelLayout } from '../label-layout';

const NAMES = {
  /** How long a name takes to come or go, ms. */
  fadeMs: 200,
  /** How far past upright a street's name goes on turning before it is the other way round, radians. */
  holds: 0.35,
} as const;

/** Where the names are laid out, and how that is turned. */
export type NamesView = {
  /** A character of the names, device px. */
  cell: { w: number; h: number };
  /** How far into their grid the board begins, device px. */
  shift: readonly [number, number];
  /** The middle of the canvas on the board, and the canvas, device px. */
  center: readonly [number, number];
  canvas: readonly [number, number];
  /** The way that is up, radians clockwise from north. */
  bearing: number;
  now: number;
};

/** A box on the canvas, device px: its middle, the way it lies, and half its width and height. */
type Box = { x: number; y: number; cos: number; sin: number; w: number; h: number };
type Name = Box & {
  layout: LabelLayout;
  angle: number;
  /** Whether there is room for it, and how much of it shows by now, 0-1. */
  on: boolean;
  shown: number;
};

/** Whether two boxes touch: they don't where any of their sides has all of the other beyond it. */
export function touching(a: Box, b: Box): boolean {
  const [x, y] = [b.x - a.x, b.y - a.y];
  if (Math.hypot(x, y) >= Math.hypot(a.w, a.h) + Math.hypot(b.w, b.h)) return false;
  const [cos, sin] = [
    Math.abs(a.cos * b.cos + a.sin * b.sin),
    Math.abs(a.cos * b.sin - a.sin * b.cos),
  ];
  const apart = (one: Box, other: Box) =>
    Math.abs(x * one.cos + y * one.sin) >= one.w + other.w * cos + other.h * sin ||
    Math.abs(y * one.cos - x * one.sin) >= one.h + other.w * sin + other.h * cos;
  return !apart(a, b) && !apart(b, a);
}

/** Numbers a corner of a quad has: where it is, where in its character, which, and what it leaves. */
export const NAME_STRIDE = 6;
const CORNERS = [0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1] as const;

export class TurnedNames {
  private names = new Map<number, Name>();
  private at: number | undefined;
  private data = new Float32Array(4096);
  private used = 0;

  /** Turns the names of `layouts`, the most important first, and sees which have room. */
  place(layouts: Iterable<LabelLayout>, view: NamesView): void {
    const { cell, shift, center, canvas, bearing, now } = view;
    const step = this.at === undefined ? 1 : Math.max(0, now - this.at) / NAMES.fadeMs;
    this.at = now;
    const before = this.names;
    this.names = new Map();
    for (const layout of layouts) {
      const { label, collision } = layout;
      const [x, y] = turnBy(
        [
          (label.col + 0.5) * cell.w - shift[0] - center[0],
          (label.row + 0.5) * cell.h - shift[1] - center[1],
        ],
        -bearing,
      );
      const was = before.get(label.id);
      const name: Name = {
        layout,
        x: x + canvas[0] / 2,
        y: y + canvas[1] / 2,
        angle: 0,
        cos: 1,
        sin: 0,
        w: (collision.width * cell.w) / 2,
        h: (collision.height * cell.h) / 2,
        on: was?.on ?? false,
        shown: was?.shown ?? 0,
      };
      if (layout.slot === -1) {
        name.angle = uprightStreetAngle(layout.angle - bearing);
        // As it was, while that is not too far over.
        if (was && Math.cos(name.angle - was.angle) < 0) {
          const other = name.angle - Math.sign(name.angle) * Math.PI;
          if (Math.abs(other) < Math.PI / 2 + NAMES.holds) name.angle = other;
        }
        name.cos = Math.cos(name.angle);
        name.sin = Math.sin(name.angle);
        name.w = ((layout.chars.length + 2) * cell.w) / 2;
        name.h = (ROTATED_HALO_HEIGHT * cell.h) / 2;
      } else {
        // On whole px, where its letters are sharp.
        const [left, top] = [collision.left - label.col - 0.5, collision.top - label.row - 0.5];
        name.x = Math.round(name.x + left * cell.w) + name.w;
        name.y = Math.round(name.y + top * cell.h) + name.h;
      }
      this.names.set(label.id, name);
    }
    const all = [...this.names.values()];
    const kept: Name[] = [];
    for (const names of [all.filter(({ on }) => on), all.filter(({ on }) => !on)])
      for (const name of names) {
        name.on = !kept.some((other) => touching(name, other));
        if (name.on) kept.push(name);
        name.shown = Math.min(1, Math.max(0, name.shown + (name.on ? step : -step)));
      }
  }

  /** The quads of what shows of them, `NAME_STRIDE` numbers a corner. */
  vertices(
    { cell, canvas }: Pick<NamesView, 'cell' | 'canvas'>,
    glyphIndex: (char: string) => number,
  ): Float32Array {
    this.used = 0;
    const question = glyphIndex('?');
    const codeOf = (char: string | undefined) =>
      char === undefined || char === ' ' ? 0 : glyphIndex(char) || question;
    for (const name of this.names.values()) {
      const { layout, w, h } = name;
      const vis = name.shown * (layout.label.vis ?? 1);
      const reach = Math.hypot(w, h);
      if (vis <= 0 || Math.abs(name.x - canvas[0] / 2) > canvas[0] / 2 + reach) continue;
      if (Math.abs(name.y - canvas[1] / 2) > canvas[1] / 2 + reach) continue;
      const { id } = layout.label;
      if (layout.slot === -1) {
        // One blank before and after, a little higher than the letters.
        const over = (ROTATED_HALO_HEIGHT - 1) / 2;
        for (let i = -1; i <= layout.chars.length; i++)
          if (labelCellShows(id, i + 1, vis))
            this.quad(name, (i + 1) * cell.w - w, -h, cell.w, 2 * h, over, codeOf(layout.chars[i]), 0); // prettier-ignore
        continue;
      }
      const { lines, width, collision, box } = layout;
      for (let row = 0; row < collision.height; row++) {
        const line = [...(lines[row + collision.top - box.top] ?? '')];
        const from = box.left - collision.left + Math.floor((width - line.length) / 2);
        for (let col = 0; col < collision.width; col++)
          if (labelCellShows(id, row * collision.width + col, vis))
            this.quad(name, col * cell.w - w, row * cell.h - h, cell.w, cell.h, 0, codeOf(line[col - from]), LABEL_BOX.dim); // prettier-ignore
      }
    }
    return this.data.subarray(0, this.used);
  }

  private quad(
    { x, y, cos, sin }: Box,
    left: number,
    top: number,
    wide: number,
    tall: number,
    over: number,
    code: number,
    dim: number,
  ) {
    if (this.used + 6 * NAME_STRIDE > this.data.length) {
      const less = this.data;
      (this.data = new Float32Array(less.length * 2)).set(less);
    }
    for (let i = 0; i < CORNERS.length; i += 2) {
      const [u, v] = [CORNERS[i]!, CORNERS[i + 1]!];
      const [dx, dy] = [left + u * wide, top + v * tall];
      const at = [x + cos * dx - sin * dy, y + sin * dx + cos * dy];
      this.data.set([...at, u, v * (1 + 2 * over) - over, code, dim], this.used);
      this.used += NAME_STRIDE;
    }
  }

  /** Whether a name is over a point of the canvas, device px. */
  covers(x: number, y: number): boolean {
    for (const { on, x: midX, y: midY, cos, sin, w, h } of this.names.values()) {
      if (!on) continue;
      const [dx, dy] = [x - midX, y - midY];
      if (Math.abs(dx * cos + dy * sin) < w && Math.abs(dy * cos - dx * sin) < h) return true;
    }
    return false;
  }

  /** How much of the canvas each takes up, CSS px, for what goes over the map and keeps off them. */
  boxes(dpr: number): { left: number; top: number; width: number; height: number }[] {
    return [...this.names.values()]
      .filter(({ on }) => on)
      .map(({ x, y, cos, sin, w, h }) => {
        const [wide, tall] = [
          (Math.abs(cos) * w + Math.abs(sin) * h) / dpr,
          (Math.abs(sin) * w + Math.abs(cos) * h) / dpr,
        ];
        return { left: x / dpr - wide, top: y / dpr - tall, width: 2 * wide, height: 2 * tall };
      });
  }
}
