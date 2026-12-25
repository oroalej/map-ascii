/**
 * The streams as what the shaders draw (shader.ts): a record to each straight stretch of a street
 * that carries water, joined to the next, and to where it leaves the street. In the units of one
 * coarse tile, so they are sent once.
 */
import type { RunoffNetwork } from '@atlas/shared';
import { EXTENT, lngLatToTile, metersPerUnit } from '../raster/tile-space';
import type { TileId } from '../tiles';

/** What a record is: in a street, over the ground from there to the bank, and what it runs into. */
export const Part = { street: 0, ground: 1, water: 2, land: 3, creek: 4 } as const;

/** Floats of a record: four vec4 (shader.ts `runoffVertex`). */
export const STRIDE = 16;

/** How wide a stream of a hectare of ground runs where no kerb holds it, m to a side, and at most. */
const LOOSE = { width: 0.7, most: 2.4 } as const;
/** How far it goes on past the bank, m: for the river may be low, or up on it. */
const BANK = 5;
/** How far a stream of a hectare reaches into the water or over the land, m, and at most; and along a
 * creek, which may bend. */
const FAN = { reach: 6, most: 22, creek: 9 } as const;

type Point = readonly [number, number];

/** A tile that has all of a city near it, and whose units are still a meter or two. */
const ZOOM = 12;
export function homeOf([lng, lat]: Point): TileId {
  const { x, y } = lngLatToTile({ z: ZOOM, x: 0, y: 0 }, lng, lat);
  return { z: ZOOM, x: Math.floor(x / EXTENT), y: Math.floor(y / EXTENT) };
}

const away = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const toward = (a: Point, b: Point, t: number): Point => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
];
const unit = (a: Point, b: Point): Point => {
  const span = away(a, b) || 1;
  return [(b[0] - a[0]) / span, (b[1] - a[1]) / span];
};
/** Across the middle of a bend: whatever is past it belongs to the next stretch. */
const between = (a: Point, b: Point): Point => {
  const sum = Math.hypot(a[0] + b[0], a[1] + b[1]);
  // A hairpin has no middle.
  return sum < 0.2 ? a : [(a[0] + b[0]) / sum, (a[1] + b[1]) / sum];
};
const lengthOf = (line: readonly Point[]) =>
  line.slice(1).reduce((sum, to, i) => sum + away(line[i]!, to), 0);

/** The line without its last `units`; none of it where it is no longer than that. */
function cutShort(line: readonly Point[], units: number): Point[] {
  const out = [...line];
  let left = units;
  while (out.length > 1) {
    const [a, b] = [out.at(-2)!, out.at(-1)!];
    const span = away(a, b);
    if (span > left) {
      out[out.length - 1] = toward(b, a, left / span);
      return out;
    }
    left -= span;
    out.pop();
  }
  return [];
}

export function runoffRecords(
  { streams, mouths }: Pick<RunoffNetwork, 'streams' | 'mouths'>,
  tile: TileId,
): Float32Array {
  const perMeter = 1 / metersPerUnit(tile);
  const place = (at: Point): Point => {
    const { x, y } = lngLatToTile(tile, ...at);
    return [x, y];
  };
  const lines = streams.map(({ line }) => line.map(place));
  /** Of those that run into a stream, the largest: that is the one it goes on from. */
  const main = new Map<number, number>();
  streams.forEach(({ area, next }, i) => {
    if (next === undefined) return;
    const was = main.get(next);
    if (was === undefined || streams[was]!.area[1] < area[1]) main.set(next, i);
  });
  const mouthOf = new Map(mouths.map((mouth) => [mouth.from, mouth] as const));
  /** How far each has yet to go from its first point, m, so that its edge runs on from bend to bend. */
  const togo: number[] = [];
  streams.forEach((_, i) => {
    const way: number[] = [];
    let at: number | undefined = i;
    while (at !== undefined && togo[at] === undefined) {
      way.push(at);
      at = streams[at]!.next;
    }
    let left = at === undefined ? 0 : togo[at]!;
    for (const k of way.reverse()) {
      const mouth = mouthOf.get(k);
      if (mouth) left = away(lines[k]!.at(-1)!, place(mouth.at)) / perMeter;
      left += lengthOf(lines[k]!) / perMeter;
      togo[k] = left;
    }
  });

  const most = streams.reduce((sum, { line }) => sum + line.length - 1, 2 * mouths.length);
  const records = new Float32Array(most * STRIDE);
  let written = 0;
  const add = (
    ...record: [a: Point, b: Point, lay: number[], joints: [Point, Point], way: number[]]
  ) => {
    const [a, b, lay, [from, to], way] = record;
    records.set([a[0], a[1], b[0], b[1]], written);
    records.set(lay, written + 4);
    records.set([from[0], from[1], to[0], to[1]], written + 8);
    records.set(way, written + 12);
    written += STRIDE;
  };
  // The larger ones over the smaller.
  const order = streams.map((_, i) => i).sort((a, b) => streams[a]!.area[1] - streams[b]!.area[1]);
  for (const i of order) {
    const { area, slope, half, next } = streams[i]!;
    const goesOn = next !== undefined && main.get(next) === i;
    const line =
      next === undefined || goesOn
        ? lines[i]!
        : cutShort(lines[i]!, Math.max(0, streams[next]!.half - 0.6) * perMeter);
    if (line.length < 2) continue;
    const before = main.get(i);
    const spans = line.slice(1).map((b, k) => away(line[k]!, b));
    const whole = spans.reduce((sum, span) => sum + span, 0) || 1;
    const ways = spans.map((_, k) => unit(line[k]!, line[k + 1]!));
    const first = before === undefined ? undefined : lines[before]!;
    const last = goesOn ? lines[next]! : undefined;
    const joins = next !== undefined && !goesOn;
    const areaAt = (at: number) => area[0] + ((area[1] - area[0]) * at) / whole;
    let gone = 0;
    let joint = first ? between(unit(first.at(-2)!, first.at(-1)!), ways[0]!) : ways[0]!;
    ways.forEach((way, k) => {
      const goes = ways[k + 1] ?? (last ? unit(last[0]!, last[1]!) : way);
      const turn = between(way, goes);
      const lay = [half, areaAt(gone), areaAt(gone + spans[k]!), gone / perMeter - togo[i]!];
      const foams = joins && k === ways.length - 1;
      add(
        line[k]!,
        line[k + 1]!,
        lay,
        [joint, turn],
        [slope, Part.street, (i * 0.618) % 1, foams ? 1 : 0],
      );
      joint = turn;
      gone += spans[k]!;
    });
  }
  for (const { from, at, way, area, into } of mouths) {
    const { line, slope } = streams[from]!;
    const [end, bank] = [place(line.at(-1)!), place(at)];
    const width = Math.min(LOOSE.width * area ** 0.375, LOOSE.most);
    const loose = (a: Point, b: Point, s: number, part: number) => {
      const straight = unit(a, b);
      const own = [slope, part, (from * 0.618) % 1, 0];
      add(a, b, [width, area, area, s], [straight, straight], own);
    };
    const span = away(end, bank);
    const back = into === 'water' ? BANK * perMeter : 0;
    // A creek is no wider than a character: past its bank is its other one.
    const far = into === 'creek' ? 0 : BANK * perMeter;
    if (span > 1) loose(end, toward(end, bank, 1 + far / span), -span / perMeter, Part.ground);
    const turn = (way * Math.PI) / 180;
    const most = into === 'creek' ? FAN.creek : FAN.most;
    const reach = Math.min(FAN.reach * area ** 0.375, most) * perMeter;
    const out: Point = [Math.sin(turn), -Math.cos(turn)];
    const past = (units: number): Point => [bank[0] + out[0] * units, bank[1] + out[1] * units];
    loose(past(-back), past(reach), -back / perMeter, Part[into]);
  }
  return records.subarray(0, written);
}
