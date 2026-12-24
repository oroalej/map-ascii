/**
 * Where rainwater runs down a city's streets (`<slug>.runoff.json`, step 10 of the pipeline), and how
 * it is packed. This codec has no schema or Node dependency.
 */
import { packVarints, unpackVarints } from './varints';

type LngLat = [lng: number, lat: number];

/** A street, or a part of one, that carries water from its first point to its last. */
export type RunoffStream = {
  line: LngLat[];
  /** Which stream it runs on into, from that one's first point; none where it ends. */
  next?: number | undefined;
  /** How much ground drains through it at its start and at its end, ha. */
  area: [number, number];
  /** How steeply its street falls, per mille. */
  slope: number;
  /** Half the street's width, m. */
  half: number;
};
/**
 * What a stream leaves its street for: open water, low land that has none, or a creek that is only a
 * line on the map. The file has their numbers.
 */
const INTO = ['water', 'land', 'creek'] as const;
/** Where a stream leaves its street. */
export type RunoffMouth = {
  into: (typeof INTO)[number];
  /** The stream that ends there; the largest, if there are more. */
  from: number;
  /** On the bank, or where it spreads; either can be some way from the street. */
  at: LngLat;
  /** The way it pours, degrees clockwise from north. */
  way: number;
  /** How much ground drains there, by all the streets that end at it, ha. */
  area: number;
};
export type RunoffNetwork = { streams: RunoffStream[]; mouths: RunoffMouth[]; source: string };

export type RunoffData = {
  version: 1;
  origin: LngLat;
  /** Six columns: points, how many streams back the next one is, area twice, slope, half width. */
  streams: string;
  /** Points from the last to the first, in steps of 5e-6 degrees: all east, then all north. */
  lines: string;
  /** Six columns: stream, the way from its end to `at` (two), way, area, what it is (`INTO`). */
  mouths: string;
  source: string;
};

/** Steps of a coordinate in a degree: half a meter. */
const STEP = 2e5;
/** Ground comes in steps of a twelfth of a doubling, from a hundredth of a hectare. */
const inSteps = (area: number) => Math.max(0, Math.round(12 * Math.log2(area / 0.01)));
const fromSteps = (steps: number) => 0.01 * 2 ** (steps / 12);
/** Half a street comes in decimeters, the way of a mouth in five degrees. */
const HALF = 10;
const WAY = 5;
const MOST = 50_000;

const STREAM = 6;
const MOUTH = 6;

/** `rows` as columns, one after the other. */
const columns = (rows: readonly (readonly number[])[], width: number) =>
  Array.from({ length: width }, (_, column) => rows.map((row) => row[column]!)).flat();
const rowsOf = (values: readonly number[], width: number) => {
  const count = values.length / width;
  if (!Number.isInteger(count) || count > MOST) throw new Error('invalid runoff columns');
  return Array.from({ length: count }, (_, i) =>
    Array.from({ length: width }, (_, column) => values[i + column * count]!),
  );
};

/**
 * The streams, each one after the one it runs into, and next to it if it can: whoever draws them
 * upstream only needs what came before. Throws if one of them runs in a circle.
 */
function downstreamFirst(streams: readonly RunoffStream[]): number[] {
  const into = streams.map((): number[] => []);
  const ends: number[] = [];
  streams.forEach(({ next }, i) => (next === undefined ? ends : into[next]!).push(i));
  const order: number[] = [];
  const open = ends.reverse();
  for (let i = open.pop(); i !== undefined; i = open.pop()) {
    order.push(i);
    open.push(...into[i]!);
  }
  if (order.length !== streams.length) throw new Error('runoff runs in a circle');
  return order;
}

export function encodeRunoff({ streams, mouths, source }: RunoffNetwork): RunoffData {
  const origin: LngLat = streams[0] ? [...streams[0].line[0]!] : [0, 0];
  const steps = (at: LngLat) => at.map((n, i) => Math.round((n - origin[i]!) * STEP)) as LngLat;
  const order = downstreamFirst(streams);
  const at = new Map(order.map((i, place) => [i, place] as const));
  const lines: [number, number][] = [];
  let was: LngLat = [0, 0];
  const goTo = (to: LngLat) => {
    lines.push([to[0] - was[0], to[1] - was[1]]);
    was = to;
  };
  const rows = order.map((i, place) => {
    const { line, next, area, slope, half } = streams[i]!;
    const back = line.map(steps).reverse();
    if (next !== undefined) {
      const joint = steps(streams[next]!.line[0]!);
      if (joint.some((n, k) => n !== back[0]![k])) throw new Error('runoff stream misses its next');
      was = joint;
    }
    back.slice(next === undefined ? 0 : 1).forEach(goTo);
    const from = inSteps(area[0]);
    return [
      line.length,
      next === undefined ? 0 : place - at.get(next)!,
      from,
      inSteps(area[1]) - from,
      Math.round(slope),
      Math.round(half * HALF),
    ];
  });
  let last = 0;
  const pours = [...mouths]
    .sort((a, b) => at.get(a.from)! - at.get(b.from)!)
    .map(({ into, from, at: bank, way, area }) => {
      const place = at.get(from)!;
      const [end, to] = [steps(streams[from]!.line.at(-1)!), steps(bank)];
      const row = [place - last, to[0] - end[0], to[1] - end[1], Math.round(way / WAY)];
      last = place;
      return [...row, inSteps(area), INTO.indexOf(into)];
    });
  return {
    version: 1,
    origin,
    streams: packVarints(columns(rows, STREAM)),
    lines: packVarints(columns(lines, 2)),
    mouths: packVarints(columns(pours, MOUTH)),
    source,
  };
}

/** Throws on malformed data. */
export function decodeRunoff(data: RunoffData): RunoffNetwork {
  const [lng, lat] = data.origin;
  if (data.version !== 1 || !(Math.abs(lng) <= 180 && Math.abs(lat) <= 85) || !data.source.trim())
    throw new Error('invalid runoff header');
  const place = (x: number, y: number): LngLat => {
    if (Math.abs(x) > 2 * STEP || Math.abs(y) > 2 * STEP) throw new Error('runoff out of reach');
    return [lng + x / STEP, lat + y / STEP];
  };
  const points = unpackVarints(data.lines);
  const count = points.length / 2;
  if (!Number.isInteger(count)) throw new Error('invalid runoff lines');
  /** Each stream's first and last point, in steps. */
  const firsts: LngLat[] = [];
  const lasts: LngLat[] = [];
  let read = 0;
  let was: LngLat = [0, 0];
  const area = (steps: number) => {
    if (steps < 0 || steps > 300) throw new Error('invalid runoff area');
    return fromSteps(steps);
  };
  const streams = rowsOf(unpackVarints(data.streams), STREAM).map((row, i): RunoffStream => {
    const [length, back, from, more, slope, half] = row as [
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    if (length < 2 || back < 0 || back > i || slope < 0 || slope > 1000 || half <= 0 || half > 1000)
      throw new Error('invalid runoff stream');
    const next = back ? i - back : undefined;
    const line: LngLat[] = [];
    if (next !== undefined) {
      was = firsts[next]!;
      line.push(place(...was));
    }
    while (line.length < length) {
      if (read >= count) throw new Error('truncated runoff lines');
      was = [was[0] + points[read]!, was[1] + points[read + count]!];
      read++;
      line.push(place(...was));
      if (line.length === 1) lasts[i] = was;
    }
    lasts[i] ??= firsts[next!]!;
    firsts.push(was);
    return {
      line: line.reverse(),
      next,
      area: [area(from), area(from + more)],
      slope,
      half: half / HALF,
    };
  });
  if (read !== count) throw new Error('invalid runoff lines');
  let from = 0;
  const mouths = rowsOf(unpackVarints(data.mouths), MOUTH).map((row): RunoffMouth => {
    const [skip, x, y, way, ground, what] = row as [number, number, number, number, number, number];
    from += skip;
    const end = lasts[from];
    const into = INTO[what];
    if (skip < 0 || !end || way < 0 || way > 360 / WAY || !into)
      throw new Error('invalid runoff mouth');
    return {
      into,
      from,
      at: place(end[0] + x, end[1] + y),
      way: way * WAY,
      area: area(ground),
    };
  });
  return { streams, mouths, source: data.source };
}

/** Its outer shape, without decoding it: enough for the page, which only hands it on. */
export function isRunoffShape(value: unknown): value is RunoffData {
  if (typeof value !== 'object' || value === null) return false;
  const { version, origin, streams, lines, mouths, source } = value as Partial<RunoffData>;
  return (
    version === 1 &&
    Array.isArray(origin) &&
    origin.length === 2 &&
    origin.every(Number.isFinite) &&
    [streams, lines, mouths, source].every((text) => typeof text === 'string')
  );
}

export function isRunoffData(value: unknown): value is RunoffData {
  if (!isRunoffShape(value)) return false;
  try {
    decodeRunoff(value);
    return true;
  } catch {
    return false;
  }
}
