/**
 * Where a tile's streets, footpaths and tracks go over water, since the archive doesn't say what is a
 * bridge: every stretch of one over a mapped river, and every crossing with a creek that is only a
 * line. Built in the tile worker. How the decks look is drawings/bridges.ts.
 */
import { DECK, DECK_CODE, DeckKind, FAR_END } from './deck-records';
import { ROAD_STRIDE } from './road-records';
import { insidePolygon, type TilePoint } from './tile-space';

const BRIDGES = {
  /** What is over the water for less than this, m, only touches it; and gaps so short are one bridge. */
  least: 2,
  gap: 6,
  /** How far onto the bank the deck reaches, m. */
  bank: 1.6,
  /** How far beside the deck there has to be water on both sides, m: a street along a bank is none. */
  beside: 1.5,
  /** How wide a creek is at least, m, and how far past it its walls go. */
  creek: 2.4,
  wall: 1,
  /** Over a wider one than this, m, there is a bridge with railings. */
  slab: 6,
  /** A way that meets a creek flatter than this runs along it: the sine of the angle between. */
  meets: 0.4,
} as const;

/** What may go over water; `half` is of what is driven or walked on, m. */
export type Crossing = {
  points: readonly TilePoint[];
  half: number;
  kind: DeckKind;
  /** The caller's own, handed back with its decks. */
  tag: number;
};
/** `width` in m. */
export type Creek = { points: readonly TilePoint[]; width: number };
export type Deck = {
  tag: number;
  kind: DeckKind;
  slab: boolean;
  /** Half of it with its walks and railings, and half of what is driven on, m. */
  half: number;
  road: number;
  points: TilePoint[];
  /** Units along the way at each of its points. */
  along: number[];
  /** Whether each end is the bridge's own, and not only where its way or the tile stops. */
  ends: [boolean, boolean];
};

type Box = [west: number, north: number, east: number, south: number];
function boxOf(points: readonly TilePoint[], by = 0): Box {
  const box: Box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { x, y } of points) {
    box[0] = Math.min(box[0], x - by);
    box[1] = Math.min(box[1], y - by);
    box[2] = Math.max(box[2], x + by);
    box[3] = Math.max(box[3], y + by);
  }
  return box;
}
const apart = (a: Box, b: Box) => a[0] > b[2] || b[0] > a[2] || a[1] > b[3] || b[1] > a[3];

/** Where a–b meets c–d, as the share of each; undefined if they don't. */
function meeting(a: TilePoint, b: TilePoint, c: TilePoint, d: TilePoint) {
  const [ux, uy, vx, vy] = [b.x - a.x, b.y - a.y, d.x - c.x, d.y - c.y];
  const over = ux * vy - uy * vx;
  if (!over) return undefined;
  const [wx, wy] = [c.x - a.x, c.y - a.y];
  const t = (wx * vy - wy * vx) / over,
    u = (wx * uy - wy * ux) / over;
  if (t < 0 || t >= 1 || u < 0 || u >= 1) return undefined;
  return { t, sin: Math.abs(over) / Math.hypot(ux, uy) / Math.hypot(vx, vy) };
}

/** A way with how far along it each of its points is. */
function measured(points: readonly TilePoint[]) {
  const along = [0];
  for (let i = 1; i < points.length; i++)
    along.push(along[i - 1]! + Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y)); // prettier-ignore
  const pose = (d: number) => {
    let i = 1;
    while (i < points.length - 1 && along[i]! < d) i++;
    const a = points[i - 1]!,
      b = points[i]!,
      long = along[i]! - along[i - 1]! || 1;
    const t = (d - along[i - 1]!) / long;
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, dx: (b.x - a.x) / long, dy: (b.y - a.y) / long }; // prettier-ignore
  };
  return { along, total: along.at(-1)!, pose };
}

type Span = { from: number; to: number; slab: boolean };

/** All decks of a tile. `waters` are polygons, `creeks` lines that nothing is mapped round. */
export function findDecks(
  ways: readonly Crossing[],
  waters: readonly (readonly (readonly TilePoint[])[])[],
  creeks: readonly Creek[],
  unitMeters: number,
): Deck[] {
  if (!waters.length && !creeks.length) return [];
  const wet = waters.map((rings) => ({ rings, box: boxOf(rings[0]!) }));
  const lines = creeks.map((creek) => ({ ...creek, box: boxOf(creek.points) }));
  const decks: Deck[] = [];
  for (const { points, half, kind, tag } of ways) {
    if (points.length < 2) continue;
    const box = boxOf(points);
    const near = wet.filter((water) => !apart(box, water.box)),
      small = lines.filter((creek) => !apart(box, creek.box));
    if (!near.length && !small.length) continue;
    const { along, total, pose } = measured(points);
    const over = (p: TilePoint) => near.some(({ rings }) => insidePolygon(rings, p));
    const units = (meters: number) => meters / unitMeters;

    const cuts = [0, total];
    const slabs: Span[] = [];
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]!,
        b = points[i]!,
        long = along[i]! - along[i - 1]!;
      const own = boxOf([a, b]);
      for (const { rings, box: water } of near) {
        if (apart(own, water)) continue;
        for (const ring of rings)
          for (let k = 0, j = ring.length - 1; k < ring.length; j = k++) {
            const met = meeting(a, b, ring[j]!, ring[k]!);
            if (met) cuts.push(along[i - 1]! + met.t * long);
          }
      }
      for (const { points: creek, width, box: water } of small) {
        if (apart(own, water)) continue;
        for (let k = 1; k < creek.length; k++) {
          const met = meeting(a, b, creek[k - 1]!, creek[k]!);
          if (!met || met.sin < BRIDGES.meets) continue;
          const at = along[i - 1]! + met.t * long;
          const reach = units(Math.max(width, BRIDGES.creek) / 2 / met.sin + BRIDGES.wall);
          slabs.push({ from: at - reach, to: at + reach, slab: width <= BRIDGES.slab });
        }
      }
    }
    cuts.sort((a, b) => a - b);
    const spans: Span[] = [];
    for (let i = 1; i < cuts.length; i++) {
      const [from, to] = [cuts[i - 1]!, cuts[i]!];
      if (to - from < 1 || !over(pose((from + to) / 2))) continue;
      const last = spans.at(-1);
      if (last && from - last.to < units(BRIDGES.gap)) last.to = to;
      else spans.push({ from, to, slab: false });
    }
    const extra = kind === DeckKind.road ? DECK.walk : 0;
    const bridges = spans.filter(({ from, to }) => {
      if (to - from < units(BRIDGES.least)) return false;
      const off = units(half + extra + BRIDGES.beside);
      return [0.5, 0.25, 0.75].some((share) => {
        const { x, y, dx, dy } = pose(from + (to - from) * share);
        return [off, -off].every((by) => over({ x: x - dy * by, y: y + dx * by }));
      });
    });
    const all = [
      ...bridges.map(({ from, to }) => ({ from: from - units(BRIDGES.bank), to: to + units(BRIDGES.bank), slab: false })), // prettier-ignore
      // A creek that runs into the river under the bridge has none of its own.
      ...slabs.filter((slab) => !bridges.some(({ from, to }) => slab.to > from && slab.from < to)),
    ];
    for (const { from, to, slab } of all) {
      const [start, end] = [Math.max(0, from), Math.min(total, to)];
      const at = [start, ...along.filter((d) => d > start + 1 && d < end - 1), end];
      decks.push({
        tag,
        kind,
        slab,
        half: half + (kind !== DeckKind.road ? 0 : slab ? DECK.slab : DECK.walk),
        road: half,
        points: at.map(pose).map(({ x, y }) => ({ x, y })),
        along: at,
        ends: [from >= 0, to <= total],
      });
    }
  }
  // A walk that is mapped beside the street is on the street's own bridge.
  const streets = decks.filter(({ kind }) => kind === DeckKind.road);
  return decks.filter((deck) => {
    if (deck.kind !== DeckKind.foot) return true;
    const { pose, total } = measured(deck.points);
    const middle = pose(total / 2);
    return !streets.some(({ points, half }) => distanceTo(points, middle) * unitMeters < half + deck.half); // prettier-ignore
  });
}

function distanceTo(points: readonly TilePoint[], { x, y }: TilePoint): number {
  let least = Infinity;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!,
      b = points[i]!;
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const t = Math.max(
      0,
      Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)),
    );
    least = Math.min(least, Math.hypot(a.x + dx * t - x, a.y + dy * t - y));
  }
  return least;
}

/** A deck's pieces that are in the tile's own square: the next tile draws the rest. */
function eachPiece(
  { points, along }: Deck,
  extent: number,
  piece: (a: TilePoint, b: TilePoint, from: number, to: number) => void,
) {
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!,
      b = points[i]!;
    let [from, to] = [0, 1];
    for (const axis of ['x', 'y'] as const) {
      const d = b[axis] - a[axis];
      if (!d) {
        if (a[axis] < 0 || a[axis] >= extent) to = -1;
        continue;
      }
      const [one, other] = [-a[axis] / d, (extent - a[axis]) / d];
      from = Math.max(from, Math.min(one, other));
      to = Math.min(to, Math.max(one, other));
    }
    if (to <= from) continue;
    const at = (t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    const long = along[i]! - along[i - 1]!;
    piece(at(from), at(to), along[i - 1]! + from * long, along[i - 1]! + to * long);
  }
}

/** Their records (deck-records.ts). `origin` is the tile's corner, units, for what repeats along them. */
export function packDecks(
  decks: readonly Deck[],
  unitMeters: number,
  extent: number,
  origin: TilePoint,
): Float32Array | undefined {
  const out: number[] = [];
  for (const deck of decks) {
    const [first, last] = [deck.along[0]!, deck.along.at(-1)!];
    const code = deck.kind | (deck.slab ? DECK_CODE.slab : 0);
    eachPiece(deck, extent, (a, b, from, to) => {
      // Counted along its own direction from one corner of the map, it is the same in the next tile.
      const long = to - from || 1;
      const phase = ((a.x + origin.x) * (b.x - a.x) + (a.y + origin.y) * (b.y - a.y)) / long;
      out.push(...[a.x, a.y, b.x, b.y, deck.half, deck.road, code]);
      out.push(
        (phase * unitMeters) % 3600,
        (from - first) * unitMeters + (deck.ends[0] ? 0 : FAR_END),
        (last - to) * unitMeters + (deck.ends[1] ? 0 : FAR_END),
      );
    });
  }
  if (out.length % ROAD_STRIDE) throw new Error('A bridge has records as long as a street’s');
  return out.length ? Float32Array.from(out) : undefined;
}

/** Where a road comes onto its bridge and leaves it: the two ends of a line across it, tile units. */
export function deckJoints(
  decks: readonly Deck[],
  unitMeters: number,
  extent: number,
): Float32Array | undefined {
  const out: number[] = [];
  for (const { kind, slab, points, ends, half } of decks) {
    if (kind !== DeckKind.road || slab) continue;
    for (const [own, at, next] of [
      [ends[0], points[0]!, points[1]!],
      [ends[1], points.at(-1)!, points.at(-2)!],
    ] as const) {
      // Of two tiles that both have it, the one it is in.
      if (!own || at.x < 0 || at.y < 0 || at.x >= extent || at.y >= extent) continue;
      const long = Math.hypot(next.x - at.x, next.y - at.y) || 1;
      const [nx, ny] = [-(next.y - at.y) / long, (next.x - at.x) / long].map((n) => (n * half) / unitMeters) as [number, number]; // prettier-ignore
      out.push(at.x - nx, at.y - ny, at.x + nx, at.y + ny);
    }
  }
  return out.length ? Float32Array.from(out) : undefined;
}

/**
 * The ground under a deck beside what is driven on, as polygons for the cells: there it is no water, and
 * whoever goes by on the river goes under it.
 */
export function deckGround(
  { points, half, road, kind }: Deck,
  unitMeters: number,
  polygon: (points: readonly TilePoint[]) => void,
) {
  const bands = kind === DeckKind.road ? [[road - 0.2, half], [-half, 0.2 - road]] : [[-half, half]]; // prettier-ignore
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!,
      b = points[i]!,
      long = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const [nx, ny] = [-(b.y - a.y) / long / unitMeters, (b.x - a.x) / long / unitMeters];
    for (const [inner, outer] of bands as [number, number][])
      polygon([
        { x: a.x + nx * inner, y: a.y + ny * inner },
        { x: a.x + nx * outer, y: a.y + ny * outer },
        { x: b.x + nx * outer, y: b.y + ny * outer },
        { x: b.x + nx * inner, y: b.y + ny * inner },
      ]);
  }
}
