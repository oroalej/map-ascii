/**
 * How a city's fields lie (`<city>.lay.json`, DATA.md): the lines that their plots go by, roads and
 * creeks smoothed until a row of plots can bend along them, and which squares of the ground have any
 * farmland. Zod-free: the browser reads it with `decodeLay`, which throws on anything else.
 */
import { RangeReader, RangeWriter } from './coder';

/** A smooth line: arcs of the same length one after the other, each going on the way the last one ends. */
export type LayLine = {
  /** Where it starts, lng, lat. */
  from: [number, number];
  /** Which way it goes there, radians from east round through south. */
  heading: number;
  /** How sharply each arc bends, 1/m: to the right, looking along it, above 0. */
  bends: number[];
  /** It is a river or a creek. */
  water?: true;
};
export type Lay = {
  lines: LayLine[];
  /** The squares of `LAY.square` m, from the northwest corner east and south, and which have farmland. */
  corner: [number, number];
  cols: number;
  rows: number;
  farmed: Uint8Array;
};
/** `packed`: the lines and then the squares (coder.ts). */
export type LayFile = { corner: [number, number]; cols: number; rows: number; packed: string };

export const LAY = { arc: 48, square: 64 } as const;
/** What the whole numbers in the file count: degrees, radians and 1/m. */
const UNITS = { place: 1e-5, heading: 1e-3, bend: 1e-4 } as const;
/** No arc bends more sharply than this, 1/m, or plots inside the bend would have no room. */
export const SHARPEST = 1 / 100;
/**
 * What the shader's textures have room for (fields/drawing.ts), 2048 a side at the least: `arcs` with
 * the two at each line's ends, `blocks` of plots along all the lines, and squares.
 */
const MOST = { arcs: 60_000, blocks: 5600, cols: 1024, rows: 2048 } as const;
/** The blocks along a line, at the most: they are 102.4 m long, and there are some past its ends. */
const blocksOf = (arcs: number) => Math.ceil((arcs * LAY.arc) / 102.4) + 11;

/** Whether the page has room for so many lines. */
export const hasRoom = ({ lines }: Pick<Lay, 'lines'>) =>
  lines.reduce((sum, { bends }) => sum + bends.length + 2, 0) <= MOST.arcs &&
  lines.reduce((sum, { bends }) => sum + blocksOf(bends.length), 0) <= MOST.blocks;

/** A line as the file has it, so whoever makes one can go on from where it really is. */
export const layUnits = {
  place: (v: number) => Math.round(v / UNITS.place) * UNITS.place,
  heading: (v: number) => Math.round(v / UNITS.heading) * UNITS.heading,
  bend: (v: number) => Math.round(v / UNITS.bend) * UNITS.bend,
};

/** What the numbers in the file are, for `RangeWriter`: a bend goes by the two before it, a square by those around it. */
const Kind = {
  count: 1,
  east: 2,
  north: 3,
  heading: 4,
  bends: 5,
  water: 6,
  bend: 8,
  square: 32,
} as const;
/** How sharp a bend is, from none to the sharpest ones, and past the start of a line. */
const sharp = (bend: number | undefined) =>
  bend === undefined ? 5 : [1, 3, 10, 40].filter((most) => Math.abs(bend) >= most).length;
const bendKind = (bends: readonly number[]) =>
  Kind.bend + Math.max(sharp(bends.at(-1)), bends.length > 1 ? sharp(bends.at(-2)) : 0);
/** Squares that are known before another one: how far they are from it. */
const AROUND = [[-1, 0], [-2, 0], [0, -1], [-1, -1], [1, -1], [2, -1], [-2, -1], [0, -2]] as const; // prettier-ignore
function squareKind(farmed: Uint8Array, cols: number, at: number) {
  const x = at % cols;
  let kind = 0;
  for (const [dx, dy] of AROUND)
    kind = kind * 2 + (x + dx < 0 || x + dx >= cols ? 0 : (farmed[at + dy * cols + dx] ?? 0));
  return Kind.square + kind;
}

export function encodeLay({ lines, corner, cols, rows, farmed }: Lay): LayFile {
  const whole = (v: number, unit: number) => Math.round(v / unit);
  const out = new RangeWriter();
  let [x, y] = corner.map((v) => whole(v, UNITS.place)) as [number, number];
  out.count(lines.length, Kind.count);
  for (const { from, heading, bends, water } of lines) {
    const [east, north] = from.map((v) => whole(v, UNITS.place)) as [number, number];
    out.number(east - x, Kind.east);
    out.number(north - y, Kind.north);
    [x, y] = [east, north];
    out.number(whole(heading, UNITS.heading), Kind.heading);
    out.count(bends.length, Kind.bends);
    out.bit(water ? 1 : 0, Kind.water);
    const done: number[] = [];
    for (const bend of bends) {
      const now = whole(bend, UNITS.bend);
      out.number(now, bendKind(done));
      done.push(now);
    }
  }
  farmed.forEach((square, at) => out.bit(square, squareKind(farmed, cols, at)));
  return { corner: corner.map(layUnits.place) as [number, number], cols, rows, packed: out.text() };
}

/** The outer shape, all that the page looks at: whoever draws the fields decodes it. */
export const isLayShape = (value: unknown): value is LayFile => {
  if (!value || typeof value !== 'object') return false;
  const { corner, cols, rows, packed } = value as Partial<LayFile>;
  return typeof packed === 'string' && Array.isArray(corner) && corner.length === 2 && corner.every(Number.isFinite) && Number.isInteger(cols) && Number.isInteger(rows); // prettier-ignore
};

export function decodeLay(value: unknown): Lay {
  const fail = (what: string): never => {
    throw new Error(`lay: ${what}`);
  };
  if (!isLayShape(value)) return fail('not one');
  const { corner, cols, rows, packed } = value;
  if (!(cols > 0 && rows > 0) || cols > MOST.cols || rows > MOST.rows) return fail('squares');

  const lines: LayLine[] = [];
  const farmed = new Uint8Array(cols * rows);
  let [x, y] = corner.map((v) => Math.round(v / UNITS.place)) as [number, number];
  let [arcs, blocks] = [0, 0];
  const from = new RangeReader(packed);
  for (let left = from.count(Kind.count); left > 0; left--) {
    [x, y] = [x + from.number(Kind.east), y + from.number(Kind.north)];
    const heading = from.number(Kind.heading) * UNITS.heading;
    const count = from.count(Kind.bends);
    const water = from.bit(Kind.water);
    if (!count) return fail('a line without an arc');
    [arcs, blocks] = [arcs + count + 2, blocks + blocksOf(count)];
    if (arcs > MOST.arcs || blocks > MOST.blocks) return fail('more lines than there is room for'); // prettier-ignore
    const whole: number[] = [];
    while (whole.length < count) whole.push(from.number(bendKind(whole)));
    const bends = whole.map((bend) => bend * UNITS.bend);
    if (bends.some((bend) => Math.abs(bend) > SHARPEST * 1.01)) return fail('too sharp a bend');
    lines.push({ from: [x * UNITS.place, y * UNITS.place], heading, bends, ...(water && { water: true }) }); // prettier-ignore
  }
  for (let at = 0; at < farmed.length; at++) farmed[at] = from.bit(squareKind(farmed, cols, at));
  from.done();
  return { lines, corner, cols, rows, farmed };
}

/** Where an arc that starts at the origin and heads along x has got after `s` m, and which way it goes. */
export function alongArc(bend: number, s: number): [x: number, y: number, turned: number] {
  const turned = bend * s;
  // The chord: at small angles the plain formula would divide nothing by nothing.
  const half = turned / 2;
  const chord = s * (Math.abs(half) < 1e-4 ? 1 : Math.sin(half) / half);
  return [chord * Math.cos(half), chord * Math.sin(half), turned];
}

/** An arc of a line on the ground, m east and south of wherever its city is measured from. */
export type LayArc = {
  /** Which line it is of, and how far along that it starts, m. */
  line: number;
  since: number;
  x: number;
  y: number;
  heading: number;
  /** The cosine and sine of `heading`: a place is held against dozens of arcs. */
  cos: number;
  sin: number;
  bend: number;
  /** Before a line's first arc and after its last it goes on straight, as long as anything is near. */
  cap: -1 | 0 | 1;
};
/** The arcs of a line that starts there, with those before and after it. */
export function arcsOf(
  { heading, bends }: Pick<LayLine, 'heading' | 'bends'>,
  [x, y]: readonly [number, number],
  line = 0,
): LayArc[] {
  let [cos, sin] = [Math.cos(heading), Math.sin(heading)];
  const arcs: LayArc[] = [{ line, since: 0, x, y, heading, cos, sin, bend: 0, cap: -1 }];
  let since = 0;
  for (const bend of bends) {
    arcs.push({ line, since, x, y, heading, cos, sin, bend, cap: 0 });
    const [along, across, turned] = alongArc(bend, LAY.arc);
    x += along * cos - across * sin;
    y += along * sin + across * cos;
    heading += turned;
    [cos, sin] = [Math.cos(heading), Math.sin(heading)];
    since += LAY.arc;
  }
  arcs.push({ line, since, x, y, heading, cos, sin, bend: 0, cap: 1 });
  return arcs;
}

/** The slack at an arc's ends, m, so that nothing falls between two of them. */
export const ARC_SLACK = 0.01;
/**
 * Where a place is as an arc has it: how far along its line, and how far to the right of it, m, and
 * how far off its nearest point. Nothing where that point is on another arc. Twin of `layGlsl`
 * (fields/shader.ts).
 */
export function onArc(
  { x, y, cos, sin, bend, cap, since }: LayArc,
  px: number,
  py: number,
): { along: number; across: number; off: number } | undefined {
  const u = (px - x) * cos + (py - y) * sin,
    v = (py - y) * cos - (px - x) * sin;
  if (cap) return u * cap < -ARC_SLACK ? undefined : { along: since + u, across: v, off: Math.hypot(u, v) }; // prettier-ignore
  const inner = 1 - bend * v;
  // Past the middle of its circle, the other side of that would be nearer.
  if (inner <= 0) return undefined;
  const along = Math.abs(bend) < 1e-6 ? u : Math.atan2(bend * u, inner) / bend;
  if (along < -ARC_SLACK || along > LAY.arc + ARC_SLACK) return undefined;
  const across = (2 * v - bend * (u * u + v * v)) / (1 + Math.hypot(inner, bend * u));
  return { along: since + along, across, off: Math.abs(across) };
}
