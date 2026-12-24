/**
 * The rivers that bring a mountain's mud into the city (`<city>.silt.json`, DATA.md §2), followed
 * down OSM's waterways, which are drawn the way they flow: which of them come from the mountain,
 * how far their water has come from its foot, how wide they are, and where one runs into another.
 */
import {
  mixedPart,
  siltSteps,
  type LngLat,
  type Silt,
  type SiltReach,
  type SiltWater,
} from '@atlas/shared';
import type { Feature, Geometry, Position } from 'geojson';
import { localFrame } from './geo';

const RIVER = {
  /** Half the width of a river or a creek that is mapped only as a line, m. */
  half: { river: 4, stream: 2 },
  /** Points along a line are no further apart, m, and it is off by no more than so much. */
  step: 12,
  off: 0.8,
  /** No river here is wider, on either side of its line, m. */
  widest: 120,
  /** Its width at a place is the middle one of those around it, or a creek's mouth would swell it. */
  around: 4,
  /** So many times as wide as a river mostly is, it is in the mouth of another. */
  mouth: 2,
  /** So much of a clear river is told of, above where a muddy one runs into it, m. */
  clear: 200,
  /** The least and most of a river's width that what runs into it takes. */
  share: [0.3, 0.6],
} as const;

type Point = [number, number];
type Tags = Record<string, unknown> | null;
type Water = Feature<Geometry, Tags>;
/** A piece of a waterway between two places where waterways start or end. */
type Piece = { at: Point[]; half: number[]; from: string; to: string };
type Flow = Pick<SiltReach, 'own' | 'joins'>;

const apart = ([ax, ay]: Point, [bx, by]: Point) => Math.hypot(bx - ax, by - ay);
const lengthOf = (at: readonly Point[]) =>
  at.reduce((sum, p, i) => sum + (i ? apart(at[i - 1]!, p) : 0), 0);
const middleOf = (values: readonly number[]) =>
  [...values].sort((a, b) => a - b)[values.length >> 1]!;

/** Whether a point is in water, and how far the bank is from it along a way, m. */
function banks(rings: readonly Point[][]) {
  const inside = ([x, y]: Point) => {
    let odd = false;
    for (const ring of rings)
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [a, b] = [ring[i]!, ring[j]!];
        if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0])
          odd = !odd;
      }
    return odd;
  };
  /** Past where one mapped piece of the water meets the next, which is no bank. */
  const reach = (from: Point, [dx, dy]: Point): number => {
    const hits: number[] = [];
    for (const ring of rings)
      for (let i = 1; i < ring.length; i++) {
        const [a, b] = [ring[i - 1]!, ring[i]!];
        const [ex, ey] = [b[0] - a[0], b[1] - a[1]];
        const det = dx * ey - dy * ex;
        if (!det) continue;
        const [ox, oy] = [a[0] - from[0], a[1] - from[1]];
        const t = (ox * ey - oy * ex) / det,
          u = (ox * dy - oy * dx) / det;
        if (t > 0 && t < RIVER.widest && u >= 0 && u <= 1) hits.push(t);
      }
    hits.sort((a, b) => a - b);
    return (
      hits.find((t) => !inside([from[0] + dx * (t + 0.3), from[1] + dy * (t + 0.3)])) ??
      RIVER.widest
    );
  };
  return { inside, reach };
}

/** Points no further apart than `RIVER.step`. */
const resampled = (line: readonly Point[]): Point[] =>
  line.flatMap((p, i) => {
    const next = line[i + 1];
    if (!next) return [p];
    const parts = Math.max(1, Math.ceil(apart(p, next) / RIVER.step));
    return Array.from({ length: parts }, (_, k): Point => [
      p[0] + ((next[0] - p[0]) * k) / parts,
      p[1] + ((next[1] - p[1]) * k) / parts,
    ]);
  });

/** The points a line needs to be off by no more than `RIVER.off`, in its course and its width. */
function kept(at: readonly Point[], half: readonly number[]): number[] {
  const keep = (from: number, to: number): number[] => {
    let [most, where]: Point = [RIVER.off, -1];
    const span = apart(at[from]!, at[to]!) || 1;
    for (let i = from + 1; i < to; i++) {
      const [dx, dy] = [at[i]![0] - at[from]![0], at[i]![1] - at[from]![1]];
      const [ex, ey] = [(at[to]![0] - at[from]![0]) / span, (at[to]![1] - at[from]![1]) / span];
      const along = Math.max(0, Math.min(span, dx * ex + dy * ey));
      const wide = half[from]! + ((half[to]! - half[from]!) * along) / span;
      const off = Math.max(Math.hypot(dx - along * ex, dy - along * ey), (half[i]! - wide) / 3);
      if (off > most) [most, where] = [off, i];
    }
    return where < 0 ? [from] : [...keep(from, where), ...keep(where, to)];
  };
  return [...keep(0, at.length - 1), at.length - 1];
}

/** What flows in a piece, by its end. */
const further = ({ own, joins }: Flow, by: number): Flow => ({
  ...(own && { own: { ...own, from: own.from + by } }),
  ...(joins && { joins: { ...joins, from: joins.from + by, since: joins.since + by } }),
});
/** All of that as one water; `undefined` if none of it is the mountain's. */
function mixed({ own, joins }: Flow): SiltWater | undefined {
  if (!joins) return own;
  const part = joins.part * mixedPart(joins.share);
  if (!own) return { from: joins.from, part };
  return { from: Math.min(own.from, joins.from), part: Math.max(own.part, part) };
}

/**
 * `features` are OSM's waterways and water. `rises` tells how far a place is from the mountain, m: 0
 * on it, and nothing where a waterway that starts there has none of its water.
 */
export function siltOf(
  features: readonly Water[],
  center: LngLat,
  rises: (at: LngLat) => number | undefined,
): Silt {
  const { toMeters, toLngLat } = localFrame(center);
  const meters = (line: readonly Position[]) => line.map((p) => toMeters(p) as Point);
  const water = banks(
    features.flatMap(({ geometry, properties }) => {
      if (properties?.['natural'] !== 'water' && properties?.['waterway'] !== 'riverbank')
        return [];
      if (geometry.type === 'Polygon') return geometry.coordinates.map(meters);
      return geometry.type === 'MultiPolygon' ? geometry.coordinates.flat().map(meters) : [];
    }),
  );
  const pieces = piecesOf(features, meters, water);
  const [into, out] = [new Map<string, Piece[]>(), new Map<string, Piece[]>()];
  for (const piece of pieces) {
    into.set(piece.to, [...(into.get(piece.to) ?? []), piece]);
    out.set(piece.from, [...(out.get(piece.from) ?? []), piece]);
  }
  /** How much of a piece lies on the mountain, m, before it leaves that. */
  const aloft = ({ at }: Piece): number => {
    const below = at.findIndex((p) => rises(toLngLat(p)) !== 0);
    return lengthOf(below < 0 ? at : at.slice(0, below));
  };
  const flows = new Map<Piece, Flow>();
  const flowIn = (piece: Piece): Flow => {
    const known = flows.get(piece);
    if (known) return known;
    // Until it is known: ditches that run in a circle bring nothing.
    flows.set(piece, {});
    const [main, ...others] = (into.get(piece.from) ?? []).sort((a, b) => wide(b) - wide(a));
    const flow = main ? past(piece, main, others) : headOf(piece);
    // On the mountain it has not set out yet.
    if (flow.own && flow.own.from <= 0) flow.own = { ...flow.own, from: -Math.round(aloft(piece)) };
    flows.set(piece, flow);
    return flow;
  };
  const headOf = ({ at }: Piece): Flow => {
    const away = rises(toLngLat(at[0]!));
    return away === undefined ? {} : { own: { from: Math.round(away), part: 1 } };
  };
  const atEnd = (piece: Piece) => {
    const flow = further(flowIn(piece), Math.round(lengthOf(piece.at)));
    return flow.own ? { ...flow, own: { ...flow.own, from: Math.max(0, flow.own.from) } } : flow;
  };
  /** Of what comes out of `main` and `others`, what goes on into a piece. */
  const past = (piece: Piece, main: Piece, others: readonly Piece[]): Flow => {
    const flow = atEnd(main);
    const all = mixed(flow);
    // Where it parts, the narrower arm has some of what came down to there.
    const widest = Math.max(...out.get(piece.from)!.map(wide));
    if (wide(piece) < widest) return all ? { own: all } : {};
    const other = others.find((from) => mixed(atEnd(from)));
    if (!other) return flow;
    const joins = mixed(atEnd(other))!;
    const share = wide(other) / (wide(other) + wide(main));
    return {
      ...(all && { own: all }),
      joins: {
        ...joins,
        bank: bankOf(other, main, piece),
        share: Math.round(Math.min(RIVER.share[1], Math.max(RIVER.share[0], share)) * 100) / 100,
        since: 0,
      },
    };
  };
  return {
    reaches: pieces.flatMap((piece): SiltReach[] => {
      const { own, joins } = flowIn(piece);
      const clear = !own && !joins;
      if (clear && !out.get(piece.to)?.some((on) => flowIn(on).joins?.since === 0)) return [];
      // Of a clear river only what is near the mouth of a muddy one.
      const from = clear
        ? piece.at.findIndex((_, i) => lengthOf(piece.at.slice(i)) <= RIVER.clear)
        : 0;
      // What runs into a wider river ends at its bank, and not in its middle.
      const next = out.get(piece.to)?.map(wide) ?? [];
      const shore = Math.max(0, ...next.filter((half) => half > 1.5 * wide(piece)));
      const end = piece.at.at(-1)!;
      const to = Math.max(
        from + 1,
        piece.at.findLastIndex((p) => apart(p, end) >= shore),
      );
      const shown = kept(piece.at.slice(from, to + 1), piece.half.slice(from, to + 1)).map(
        (i) => from + i,
      );
      return [
        {
          line: siltSteps(shown.map((i) => toLngLat(piece.at[i]!))),
          half: shown.map((i) => Math.round(piece.half[i]! * 10)),
          ...(own && { own }),
          ...(joins && { joins }),
          ...(!next.length && { ends: true as const }),
        },
      ];
    }),
  };
}

/** How wide a piece is, half of it, m: not where it ends, which is in the river that it runs into. */
const wide = ({ half }: Piece) => middleOf(half);

/** From which bank of a river that goes `on` from `main` another one comes, looking downstream. */
function bankOf(from: Piece, main: Piece, on: Piece): -1 | 1 {
  /** The way away from where they meet, as a turn to the left. */
  const turn = (at: readonly Point[]) => {
    const far = at.find((p) => apart(p, at[0]!) > 3 * RIVER.step) ?? at.at(-1)!;
    return Math.atan2(far[1] - at[0]![1], far[0] - at[0]![0]);
  };
  const ahead = turn(on.at);
  const left = (piece: Piece) =>
    (turn([...piece.at].reverse()) - ahead + 4 * Math.PI) % (2 * Math.PI);
  return left(from) < left(main) ? -1 : 1;
}

/** OSM's waterways, cut wherever one of them starts or ends: they share their points there. */
function piecesOf(
  features: readonly Water[],
  meters: (line: readonly Position[]) => Point[],
  water: ReturnType<typeof banks>,
): Piece[] {
  const ways = features.flatMap(({ geometry, properties }) => {
    const kind = properties?.['waterway'];
    if (geometry.type !== 'LineString' || (kind !== 'river' && kind !== 'stream')) return [];
    return [{ line: geometry.coordinates, half: RIVER.half[kind] }];
  });
  const ends = new Set(ways.flatMap(({ line }) => [line[0]!.join(), line.at(-1)!.join()]));
  return ways.flatMap(({ line, half }): Piece[] => {
    const cuts = line.flatMap((p, i) => (ends.has(p.join()) ? [i] : []));
    return cuts.slice(1).map((to, i) => {
      const part = line.slice(cuts[i], to + 1);
      return {
        ...measured(resampled(meters(part)), half, water),
        from: part[0]!.join(),
        to: part.at(-1)!.join(),
      };
    });
  });
}

/** A line put in the middle of its water, with half the width of that; `half` where it has no banks. */
function measured(
  line: readonly Point[],
  half: number,
  { inside, reach }: ReturnType<typeof banks>,
): Pick<Piece, 'at' | 'half'> {
  const sides = line.map((p, i) => {
    if (!inside(p)) return undefined;
    const [a, b] = [line[Math.max(0, i - 1)]!, line[Math.min(line.length - 1, i + 1)]!];
    const long = apart(a, b) || 1;
    const right: Point = [(b[1] - a[1]) / long, -(b[0] - a[0]) / long];
    return { right, to: [reach(p, [-right[0], -right[1]]), reach(p, right)] as Point };
  });
  /** The middle one of a side's reaches around a place. */
  const calm = (i: number, side: 0 | 1) =>
    middleOf(
      sides
        .slice(Math.max(0, i - RIVER.around), i + RIVER.around + 1)
        .flatMap((of) => (of ? [of.to[side]] : [])),
    );
  const halves = sides.map((of, i) => (of ? Math.max(half, (calm(i, 0) + calm(i, 1)) / 2) : half));
  // Where it meets another river, the far bank is that one's.
  const most = RIVER.mouth * middleOf(halves);
  return {
    at: line.map((p, i): Point => {
      const of = sides[i];
      // Its ends stay where the next one starts.
      if (!of || halves[i]! > most || i === 0 || i === line.length - 1) return p;
      const off = (calm(i, 1) - calm(i, 0)) / 2;
      return [p[0] + of.right[0] * off, p[1] + of.right[1] * off];
    }),
    half: halves.map((wide) => Math.min(wide, most)),
  };
}
