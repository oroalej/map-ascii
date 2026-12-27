/**
 * Where the heads of streetlights and traffic lights are seen, for the pointer: as they are drawn, which
 * is at their foot or the end of their arm on a flat map (drawings/streets.ts), and up on their post on
 * one that leans (drawings/poles.ts).
 */
import { type StampKind, STAMPS, stampSize } from './drawings/furniture';
import { LONE_LAMP } from './life/config';
import type { StreetFixture } from './life/fixtures';
import { POLE } from './life/pole-heights';

type Point = readonly [number, number];
type Fixture<Kind extends StreetFixture['kind']> = Extract<StreetFixture, { kind: Kind }>;
type Headed = Fixture<'streetlight' | 'signal' | 'pedestrian-signal'>;

/** Of a head that stands on a line for its post, the rows that are not that post, for each size. */
export const HEAD_ROWS = {
  lantern: [2, 1, 1, 1],
  signal: [5, 1, 1, 1],
  walker: [1, 1, 1],
} as const;

/** The picture on screen, in CSS px. */
export type Sight = {
  /** Where something so many m over a place is seen. */
  seen: (at: Point, high: number) => Point;
  /** A character's box, and the ground in one px, m. */
  box: Point;
  meters: number;
  /** Whether the map leans. */
  leans: boolean;
  /** On one that does: whether something that stands up is what is seen under the pointer, once that is known. */
  stands?: boolean | undefined;
  /** And whether a building that leans is what is seen at a point. */
  hides?: ((at: Point) => boolean) | undefined;
  /** Whether it has the lights for people, which Low quality leaves out. */
  walk: boolean;
};

type Head = { stamp: StampKind; at: Point; high: number; rows?: readonly number[] };
/** What it is drawn with, and where its middle is once the map leans. */
export function headOf(fixture: Headed): Head {
  if (fixture.kind === 'signal')
    return { stamp: 'red', at: fixture.base, high: POLE.signal, rows: HEAD_ROWS.signal };
  if (fixture.kind === 'pedestrian-signal')
    return { stamp: 'walk', at: fixture.base, high: POLE.walker, rows: HEAD_ROWS.walker };
  const { style, site, base, tip } = fixture;
  if (style === 'lantern')
    return { stamp: site ? 'lantern' : 'globe', at: base, high: POLE.lantern, rows: HEAD_ROWS.lantern }; // prettier-ignore
  if (style === 'bulb') return { stamp: 'bulb', at: tip, high: LONE_LAMP.high };
  return { stamp: 'lamp', at: tip, high: POLE.lamp };
}

/** The rows of a stamp in one of its sizes; on a map that leans only its head's, and none is a mark of the farthest. */
export function rowsOf(
  stamp: StampKind,
  size: number,
  only?: readonly number[],
): readonly string[] {
  const rows = (STAMPS[stamp][size + 2] ?? '').split('\n');
  return only ? rows.slice(0, only[size]) : rows;
}

/** No drawing reaches so many rows from its place, so that most of a street is told by that alone. */
const TALLEST = 8;
/**
 * How far a point is from the drawing of a head, CSS px: 0 on it, and `Infinity` for more than `most`,
 * behind a building that leans, and where it has no drawing from so far out.
 */
export function awayFrom([px, py]: Point, fixture: Headed, sight: Sight, most: number): number {
  const [wide, tall] = sight.box;
  const { stamp, at, high, rows: only } = headOf(fixture);
  const [x, y] = sight.seen(at, sight.leans ? high : 0);
  if (Math.max(Math.abs(px - x), Math.abs(py - y)) > most + TALLEST * tall) return Infinity;
  const size = stampSize(sight.meters * wide);
  // Every lantern has the same head there (drawings/poles.ts). A lone lamp shows by its light from any
  // farther than it is drawn on a flat map, and is a mark in the middle of that.
  const drawn = sight.leans
    ? rowsOf(stamp === 'globe' ? 'lantern' : stamp, Math.min(size, 2), only ?? [])
    : rowsOf(stamp, stamp === 'bulb' ? Math.min(size, 2) : size);
  const columns = Math.max(...drawn.map((row) => row.length));
  if (!columns) return Infinity;
  // It is all round its place there, and stands on the middle of its last row on a flat map.
  const above = (sight.leans ? drawn.length / 2 : drawn.length - 0.5) * tall;
  const across = Math.max(0, Math.abs(px - x) - (columns * wide) / 2);
  const down = Math.max(0, y - above - py, py - y - (sight.leans ? above : tall / 2));
  const off = Math.hypot(across, down);
  return off > most || sight.hides?.([x, y]) ? Infinity : off;
}

/** Which of two whose drawings run into each other a point is for: the one whose middle is nearer. */
export function nearer([px, py]: Point, one: Headed, other: Headed, sight: Sight): boolean {
  const [a, b] = [one, other].map((fixture) => {
    const { at, high } = headOf(fixture);
    const [x, y] = sight.seen(at, sight.leans ? high : 0);
    return Math.hypot(px - x, py - y);
  });
  return a! < b!;
}

/**
 * Whether what is so far from a head is right on it. It keeps to whole characters, so it is drawn up to
 * half of one beside its place, and up to one where the map leans, but what is seen there tells.
 */
export const isOn = (off: number, { stands, box: [wide] }: Sight) =>
  stands === undefined ? off <= wide / 2 : stands && off <= wide;
