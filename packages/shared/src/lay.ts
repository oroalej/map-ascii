/**
 * How a city's fields lie (`<city>.lay.json`, DATA.md): the lines that their plots go by, roads and
 * creeks smoothed until a row of plots can bend along them, and which squares of the ground have any
 * farmland. Zod-free: the browser reads it with `decodeLay`, which throws on anything else.
 */
import { packVarints, unpackVarints } from './varints';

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
export type LayFile = { lines: string; corner: [number, number]; cols: number; rows: number; farmed: string; water?: string }; // prettier-ignore

export const LAY = { arc: 48, square: 64 } as const;
/** What the whole numbers in the file count: degrees, radians and 1/m. */
const UNITS = { place: 1e-5, heading: 1e-3, bend: 1e-4 } as const;
/** No arc bends more sharply than this, 1/m, or plots inside the bend would have no room. */
export const SHARPEST = 1 / 100;
/**
 * What the shader's textures have room for (fields/drawing.ts), 2048 a side at the least: `arcs` with
 * the two at each line's ends, `blocks` of plots along all the lines, and squares.
 */
const MOST = { arcs: 60_000, blocks: 5900, cols: 1024, rows: 2048 } as const;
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

export function encodeLay({ lines, corner, cols, rows, farmed }: Lay): LayFile {
  const whole = (v: number, unit: number) => Math.round(v / unit);
  let [x, y] = corner.map((v) => whole(v, UNITS.place)) as [number, number];
  const numbers = lines.flatMap(({ from, heading, bends }) => {
    const [east, north] = from.map((v) => whole(v, UNITS.place)) as [number, number];
    const start = [east - x, north - y];
    [x, y] = [east, north];
    return [
      ...start,
      whole(heading, UNITS.heading),
      bends.length,
      ...bends.map((bend) => whole(bend, UNITS.bend)),
    ];
  });
  // Runs of squares, without and with farmland by turns.
  const runs: number[] = [];
  let [run, on] = [0, 0];
  for (const square of farmed) {
    if (square !== on) {
      runs.push(run);
      [run, on] = [0, square];
    }
    run++;
  }
  runs.push(run);
  const water = lines.flatMap(({ water }, i) => (water ? [i] : []));
  return { lines: packVarints(numbers), water: packVarints(water), corner: corner.map(layUnits.place) as [number, number], cols, rows, farmed: packVarints(runs) }; // prettier-ignore
}

/** The outer shape, all that the page looks at: whoever draws the fields decodes it. */
export const isLayShape = (value: unknown): value is LayFile => {
  if (!value || typeof value !== 'object') return false;
  const { lines, corner, cols, rows, farmed, water = '' } = value as Partial<LayFile>;
  return typeof water === 'string' && typeof lines === 'string' && typeof farmed === 'string' && Array.isArray(corner) && corner.length === 2 && corner.every(Number.isFinite) && Number.isInteger(cols) && Number.isInteger(rows); // prettier-ignore
};

export function decodeLay(value: unknown): Lay {
  const fail = (what: string): never => {
    throw new Error(`lay: ${what}`);
  };
  if (!isLayShape(value)) return fail('not one');
  const { lines: packed, corner, cols, rows, farmed: runs } = value;
  if (!(cols > 0 && rows > 0) || cols > MOST.cols || rows > MOST.rows) return fail('squares');

  const lines: LayLine[] = [];
  const numbers = unpackVarints(packed);
  let [x, y] = corner.map((v) => Math.round(v / UNITS.place)) as [number, number];
  let [arcs, blocks] = [0, 0];
  for (let at = 0; at < numbers.length;) {
    const [east, north, heading, count] = numbers.slice(at, at + 4) as [number, number, number, number]; // prettier-ignore
    at += 4;
    if (!(count > 0) || at + count > numbers.length) return fail('a line that ends early');
    [arcs, blocks] = [arcs + count + 2, blocks + blocksOf(count)];
    if (arcs > MOST.arcs || blocks > MOST.blocks) return fail('more lines than there is room for');
    [x, y] = [x + east, y + north];
    const bends = numbers.slice(at, (at += count)).map((bend) => bend * UNITS.bend);
    if (bends.some((bend) => Math.abs(bend) > SHARPEST * 1.01)) return fail('too sharp a bend');
    lines.push({
      from: [x * UNITS.place, y * UNITS.place],
      heading: heading * UNITS.heading,
      bends,
    });
  }
  for (const line of unpackVarints(value.water ?? '')) {
    if (!lines[line]) return fail('water that is no line');
    lines[line].water = true;
  }
  const farmed = new Uint8Array(cols * rows);
  let square = 0;
  unpackVarints(runs).forEach((run, i) => {
    if (run < 0 || square + run > farmed.length) fail('more squares than there are');
    farmed.fill(i & 1, square, (square += run));
  });
  if (square !== farmed.length) return fail('fewer squares than there are');
  return { lines, corner: corner, cols, rows, farmed };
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
  const arcs: LayArc[] = [{ line, since: 0, x, y, heading, bend: 0, cap: -1 }];
  let since = 0;
  for (const bend of bends) {
    arcs.push({ line, since, x, y, heading, bend, cap: 0 });
    const [along, across, turned] = alongArc(bend, LAY.arc);
    const [cos, sin] = [Math.cos(heading), Math.sin(heading)];
    x += along * cos - across * sin;
    y += along * sin + across * cos;
    heading += turned;
    since += LAY.arc;
  }
  arcs.push({ line, since, x, y, heading, bend: 0, cap: 1 });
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
  { x, y, heading, bend, cap, since }: LayArc,
  px: number,
  py: number,
): { along: number; across: number; off: number } | undefined {
  const [cos, sin] = [Math.cos(heading), Math.sin(heading)];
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
