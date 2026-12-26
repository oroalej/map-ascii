/**
 * How the fields lie (`<city>.lay.json`, DATA.md §2). Plots are laid out from a road or a creek and
 * bend along with it, so each field goes by the nearest one: this follows those through all the pieces
 * OSM has them in, smooths them, and keeps the stretches that have farmland beside them.
 */
import {
  alongArc,
  arcsOf,
  inStrips,
  LAY,
  layUnits,
  onArc,
  SHARPEST,
  stripsArea,
  type Lay,
  type LayArc,
  type LayLine,
  type LngLat,
  type StripsConfig,
} from '@atlas/shared';
import type { Feature, Position } from 'geojson';
import { localFrame } from './geo';

type Point = [number, number];
type Kind = 'road' | 'water' | 'rail';
export type LayWay = { kind: Kind; at: Point[] };

const LINES = {
  /** Two ways that meet go on into each other if the way turns no more than this there, radians. */
  onward: 0.6,
  /** Points along a line, m. */
  step: 8,
  /** Over how many m each kind is smoothed: no farmer follows every kink of a creek. */
  smooth: { road: 14, rail: 14, water: 34 },
  /** A line ends at a corner: where it turns more than this within `corner` m, radians. */
  turns: 0.75,
  corner: 40,
  /** The shortest that rows of plots go by, m, and from how far off they do at most. */
  shortest: 110,
  reach: 420,
  /** The least farmland that one is worth having for, m². */
  least: 9000,
  /** And by how much that grows for each of its arcs, as long as there are too many, m². */
  more: 900,
  /** Of how many squares of farmland at most it is asked which line they are nearest to. */
  asked: 20_000,
} as const;
/** Squares that farmland is counted in, m. */
const GRAIN = 16;

const apart = ([ax, ay]: Point, [bx, by]: Point) => Math.hypot(bx - ax, by - ay);
const bearing = ([ax, ay]: Point, [bx, by]: Point) => Math.atan2(by - ay, bx - ax);
const between = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

const KINDS: Readonly<Record<string, Kind>> = {
  road_major: 'road',
  road_mid: 'road',
  road_minor: 'road',
  rail: 'rail',
  water_river: 'water',
  water_stream: 'water',
};
/** What fields lie along, m east and south of a place. */
export function waysOf(features: readonly Feature[], toGround: (at: Position) => Point): LayWay[] {
  return features
    .flatMap(({ geometry, properties }) => {
      const kind = KINDS[properties?.class as string];
      if (!kind) return [];
      const lines =
        geometry.type === 'LineString'
          ? [geometry.coordinates]
          : geometry.type === 'MultiLineString'
            ? geometry.coordinates
            : [];
      return lines.map((line) => ({
        kind,
        at: line.map(toGround).filter((p, i, all) => !i || apart(p, all[i - 1]!) > 0.01),
      }));
    })
    .filter(({ at }) => at.length > 1);
}

/** Ways that go on into each other, as one: at a junction those that turn least there. */
export function joined(ways: readonly LayWay[]): LayWay[] {
  type End = { way: number; end: 0 | 1 };
  const keyOf = (kind: Kind, [x, y]: Point) => `${kind}/${Math.round(x * 5)}/${Math.round(y * 5)}`;
  const nodes = new Map<string, End[]>();
  ways.forEach(({ kind, at }, way) => {
    for (const end of [0, 1] as const) {
      const key = keyOf(kind, end ? at.at(-1)! : at[0]!);
      nodes.set(key, [...(nodes.get(key) ?? []), { way, end }]);
    }
  });
  /** Which way it leaves that end, away from the way itself. */
  const out = ({ way, end }: End) => {
    const { at } = ways[way]!;
    return end ? bearing(at.at(-2)!, at.at(-1)!) : bearing(at[1]!, at[0]!);
  };
  const next = new Map<string, End>();
  const name = ({ way, end }: End) => `${way}/${end}`;
  for (const ends of nodes.values()) {
    const pairs = ends.flatMap((a, i) =>
      ends.slice(i + 1).map((b) => ({ a, b, turn: Math.abs(between(out(a), out(b) + Math.PI)) })),
    );
    pairs.sort((a, b) => a.turn - b.turn);
    for (const { a, b, turn } of pairs)
      if (turn <= LINES.onward && a.way !== b.way && !next.has(name(a)) && !next.has(name(b))) {
        next.set(name(a), b);
        next.set(name(b), a);
      }
  }
  const done = new Set<number>();
  const follow = (first: End): LayWay => {
    // `first` is the end it is entered at.
    const { kind } = ways[first.way]!;
    const at: Point[] = [];
    for (let now: End | undefined = first; now && !done.has(now.way);) {
      done.add(now.way);
      const way: LayWay = ways[now.way]!;
      const points = now.end ? [...way.at].reverse() : way.at;
      at.push(...(at.length ? points.slice(1) : points));
      now = next.get(name({ way: now.way, end: now.end ? 0 : 1 }));
    }
    return { kind, at };
  };
  const all: LayWay[] = [];
  ways.forEach((_, way) => {
    for (const end of [0, 1] as const)
      if (!done.has(way) && !next.has(name({ way, end }))) all.push(follow({ way, end }));
  });
  // What is left are rings.
  ways.forEach((_, way) => {
    if (!done.has(way)) all.push(follow({ way, end: 0 }));
  });
  return all;
}

/** The same line with a point every so many m. */
function paced(at: readonly Point[], step: number): Point[] {
  const out: Point[] = [at[0]!];
  let left = step;
  for (let i = 1; i < at.length; i++) {
    const [a, b] = [at[i - 1]!, at[i]!];
    const far = apart(a, b);
    for (; left <= far; left += step)
      out.push([a[0] + ((b[0] - a[0]) * left) / far, a[1] + ((b[1] - a[1]) * left) / far]);
    left -= far;
  }
  return out;
}
/** Each point drawn to those around it; the ends stay where they are, mirrored past themselves. */
function smoothed(at: readonly Point[], over: number): Point[] {
  const reach = Math.ceil((2.5 * over) / LINES.step);
  const last = at.length - 1;
  const point = (i: number): Point => {
    if (i >= 0 && i <= last) return at[i]!;
    const [end, inner] = i < 0 ? [at[0]!, at[Math.min(last, -i)]!] : [at[last]!, at[Math.max(0, 2 * last - i)]!]; // prettier-ignore
    return [2 * end[0] - inner[0], 2 * end[1] - inner[1]];
  };
  return at.map((_, i) => {
    let [x, y, sum] = [0, 0, 0];
    for (let j = -reach; j <= reach; j++) {
      const weight = Math.exp(-0.5 * ((j * LINES.step) / over) ** 2);
      const [px, py] = point(i + j);
      x += px * weight;
      y += py * weight;
      sum += weight;
    }
    return [x / sum, y / sum];
  });
}
/** A line in the pieces between its corners. */
function cornered(at: readonly Point[]): Point[][] {
  const reach = Math.round(LINES.corner / 2 / LINES.step);
  const turn = at.map((p, i) =>
    i < reach || i >= at.length - reach
      ? 0
      : Math.abs(between(bearing(at[i - reach]!, p), bearing(p, at[i + reach]!))),
  );
  const pieces: Point[][] = [];
  let from = 0;
  turn.forEach((by, i) => {
    if (by < LINES.turns || turn.slice(Math.max(0, i - reach), i + reach + 1).some((other, j) => other > by || (other === by && j < reach))) return; // prettier-ignore
    pieces.push(at.slice(from, i + 1));
    from = i;
  });
  pieces.push(at.slice(from));
  return pieces;
}

/** Arcs that go through a smooth line's points: each is bent so that it comes to where the next begins. */
export function bendsAlong(
  at: readonly Point[],
  toLngLat: (at: Point) => LngLat,
  toGround: (at: Position) => Point,
): LayLine {
  const from = toLngLat(at[0]!).map(layUnits.place) as Point;
  const per = LAY.arc / LINES.step;
  const ahead = (i: number) => at[Math.min(at.length - 1, i)]!;
  const heading = layUnits.heading(bearing(at[0]!, ahead(per / 2)));
  let [x, y] = toGround(from);
  let way = heading;
  const bends: number[] = [];
  for (let i = per; i < at.length + per / 2; i += per) {
    // Aimed a little past its own end, or the arcs would swing about the line.
    const [tx, ty] = ahead(Math.min(at.length - 1, i + per / 2));
    const far = Math.hypot(tx - x, ty - y);
    const off = far < LAY.arc / 3 ? 0 : between(way, Math.atan2(ty - y, tx - x));
    const bend = layUnits.bend(Math.min(SHARPEST, Math.max(-SHARPEST, (2 * Math.sin(off)) / Math.max(far, LAY.arc)))); // prettier-ignore
    bends.push(bend);
    const [along, across, turned] = alongArc(bend, LAY.arc);
    x += along * Math.cos(way) - across * Math.sin(way);
    y += along * Math.sin(way) + across * Math.cos(way);
    way += turned;
  }
  return { from, heading, bends };
}

/** Which arc is nearest to a place, among those in the squares around it. */
export function nearestArc(arcs: readonly LayArc[]) {
  const size = 256;
  const near = new Map<string, LayArc[]>();
  const reach = LINES.reach + LAY.arc;
  for (const arc of arcs)
    for (let i = Math.floor((arc.x - reach) / size); i <= Math.floor((arc.x + reach) / size); i++)
      for (
        let j = Math.floor((arc.y - reach) / size);
        j <= Math.floor((arc.y + reach) / size);
        j++
      ) {
        const key = `${i}/${j}`;
        const there = near.get(key);
        if (there) there.push(arc);
        else near.set(key, [arc]);
      }
  return ([x, y]: Point) => {
    let best: (NonNullable<ReturnType<typeof onArc>> & { arc: LayArc }) | undefined;
    for (const arc of near.get(`${Math.floor(x / size)}/${Math.floor(y / size)}`) ?? []) {
      const on = onArc(arc, x, y);
      if (on && on.off < (best?.off ?? LINES.reach)) best = { ...on, arc };
    }
    return best;
  };
}

/** The middles of the squares of `GRAIN` m that are in an area, m. */
function squaresIn(rings: readonly Point[][]): Point[] {
  const ys = rings[0]!.map(([, y]) => y);
  const out: Point[] = [];
  for (
    let row = Math.ceil(Math.min(...ys) / GRAIN - 0.5);
    (row + 0.5) * GRAIN <= Math.max(...ys);
    row++
  ) {
    // prettier-ignore
    const y = (row + 0.5) * GRAIN;
    const crossings = rings
      .flatMap((ring) =>
        ring.flatMap((b, i) => {
          const a = ring[(i || ring.length) - 1]!;
          return a[1] > y === b[1] > y ? [] : [a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0])];
        }),
      )
      .sort((a, b) => a - b);
    for (let i = 0; i + 1 < crossings.length; i += 2)
      for (
        let col = Math.ceil(crossings[i]! / GRAIN - 0.5);
        (col + 0.5) * GRAIN < crossings[i + 1]!;
        col++
      )
        // prettier-ignore
        out.push([(col + 0.5) * GRAIN, y]);
  }
  return out;
}

/**
 * `fits`: whether there is room for all of its lines; else those with the least farmland make way.
 * `strips`: areas whose fields lie along no line, so none is kept for them.
 */
export function layOf(
  features: readonly Feature[],
  center: LngLat,
  fits: (lay: Lay) => boolean = () => true,
  strips: StripsConfig['areas'] = [],
): Lay | undefined {
  const frame = localFrame(center);
  const toGround = (at: Position): Point => {
    const [x, y] = frame.toMeters(at);
    return [x, -y];
  };
  const toLngLat = ([x, y]: Point) => frame.toLngLat([x, -y]);
  const areas = features.flatMap(({ geometry, properties }) =>
    properties?.class !== 'farmland'
      ? []
      : geometry.type === 'Polygon'
        ? [geometry.coordinates]
        : geometry.type === 'MultiPolygon'
          ? geometry.coordinates
          : [],
  );
  const rings = areas.map((area) => area.map((ring) => ring.map(toGround)));
  const spots = [...new Map(rings.flatMap(squaresIn).map((at) => [at.join(), at])).values()];
  const corners = rings.flat(2);
  if (!corners.length) return undefined;

  const pad = LAY.square;
  let [west, north, east, south] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of corners) {
    [west, north] = [Math.min(west, x), Math.min(north, y)];
    [east, south] = [Math.max(east, x), Math.max(south, y)];
  }
  const corner = toLngLat([west - pad, north - pad]).map(layUnits.place) as Point;
  const [x0, y0] = toGround(corner);
  const cols = Math.ceil((east + pad - x0) / LAY.square),
    rows = Math.ceil((south + pad - y0) / LAY.square);
  const farmed = new Uint8Array(cols * rows);
  // A field reaches a little past the middles of its squares.
  for (const [x, y] of [...spots, ...corners])
    for (const [dx, dy] of [[-GRAIN, -GRAIN], [GRAIN, -GRAIN], [-GRAIN, GRAIN], [GRAIN, GRAIN]] as const) // prettier-ignore
      farmed[Math.floor((y + dy - y0) / LAY.square) * cols + Math.floor((x + dx - x0) / LAY.square)] = 1; // prettier-ignore

  let lines = joined(waysOf(features, toGround))
    .flatMap(
      ({ kind, at }) =>
      cornered(paced(at, LINES.step)).map((piece) => ({ kind, at: smoothed(piece, LINES.smooth[kind]) })), // prettier-ignore
    )
    .filter(({ at }) => at.length * LINES.step >= LINES.shortest)
    .map(({ kind, at }): LayLine => ({ ...bendsAlong(at, toLngLat, toGround), ...(kind === 'water' && { water: true }) })); // prettier-ignore
  // Those with hardly any farmland go, the least first, and it falls to the others.
  // Some of its squares speak for the others where there are a great many.
  const long = strips.map((area) => stripsArea(area, toGround(area.middle)));
  const lined = spots.filter(([x, y]) => !long.some((area) => inStrips(area, x, y)));
  const every = Math.max(1, Math.ceil(lined.length / LINES.asked));
  const asked = lined.filter((_, i) => i % every === 0);
  const least = LINES.least / GRAIN ** 2 / every;
  /** What it must have for each of its arcs besides, once there is no room for all of them. */
  let more = 0;
  for (;;) {
    const all = lines.flatMap((line, i) => arcsOf(line, toGround(line.from), i));
    const nearest = nearestArc(all);
    const used = lines.map(() => ({ squares: 0, from: Infinity, to: -Infinity }));
    for (const at of asked) {
      const found = nearest(at);
      if (!found) continue;
      const line = used[found.arc.line]!;
      line.squares++;
      line.from = Math.min(line.from, found.along);
      line.to = Math.max(line.to, found.along);
    }
    const poor = used
      .map(({ squares }, i) => ({ worth: squares / (least + more * lines[i]!.bends.length), i }))
      .filter(({ worth }) => worth < 1);
    if (!poor.length) {
      // Of what is left only the stretches beside a field.
      const beside = lines.map((line, i) => {
        const { from, to } = used[i]!;
        const first = Math.max(0, Math.min(line.bends.length - 1, Math.floor(from / LAY.arc) - 1));
        const last = Math.min(line.bends.length, Math.max(first + 1, Math.ceil(to / LAY.arc) + 1));
        const start = arcsOf(line, toGround(line.from))[first + 1]!;
        return {
          ...line,
          from: toLngLat([start.x, start.y]).map(layUnits.place) as Point,
          heading: layUnits.heading(start.heading),
          bends: line.bends.slice(first, last),
        };
      });
      const lay: Lay = { lines: beside, corner, cols, rows, farmed };
      if (fits(lay)) return lay;
      more += LINES.more / GRAIN ** 2 / every;
      continue;
    }
    poor.sort((a, b) => a.worth - b.worth);
    const empty = poor.filter(({ worth }) => !worth).length;
    const gone = new Set(poor.slice(0, Math.max(empty, Math.ceil(poor.length / 3))).map(({ i }) => i)); // prettier-ignore
    lines = lines.filter((_, i) => !gone.has(i));
  }
}
