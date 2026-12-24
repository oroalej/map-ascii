/**
 * Where dirt roads come to paved streets (life/mud.ts): the mouths that mud lies in, and the ways that
 * whoever drives out of one takes, for the tracks of those who did so before anybody looked. Meters
 * east and south of a place, on the map's own projection, so the shader needs no other
 * (shaders/drawings/mud.ts).
 */
import { DEFAULT_ROAD_WIDTH_M, MERCATOR_METERS } from '@atlas/shared';
import { laneOffset } from '../life/config';
import { LifeLine, vertexKey, type LifeGeometry } from '../life/geometry';
import { hashString } from '../life/random';
import type { LifeTile } from '../life/simulate';
import { EXTENT, lngLatToTile } from '../raster/tile-space';
import { TRACK_M } from '../raster/dirt';
import type { LngLat } from './scene';

export type Spot = { x: number; y: number };
const GLOBE = { z: 0, x: 0, y: 0 };

/** The ground about a place, m east and south of it, as flat as the map. */
export class Plane {
  private readonly origin: Spot;
  private readonly scale: number;
  /** How long a degree of longitude is there beside one of latitude. */
  readonly squeeze: number;
  constructor(readonly anchor: LngLat) {
    this.origin = lngLatToTile(GLOBE, ...anchor);
    this.squeeze = Math.cos((anchor[1] * Math.PI) / 180);
    this.scale = (MERCATOR_METERS * this.squeeze) / EXTENT;
  }
  at(place: LngLat): Spot {
    const { x, y } = lngLatToTile(GLOBE, ...place);
    return { x: (x - this.origin.x) * this.scale, y: (y - this.origin.y) * this.scale };
  }
  lngLat({ x, y }: Spot): [number, number] {
    const [far, turn] = [2 ** -12, Math.PI / 180];
    const at = { x: this.origin.x + x / this.scale, y: this.origin.y + y / this.scale };
    const north = Math.PI * (1 - 2 * at.y * far);
    return [at.x * far * 360 - 180, Math.atan(Math.sinh(north)) / turn];
  }
  /** The same for a tile's own units. */
  of({ z, x, y }: LifeTile['tile']): (ux: number, uy: number) => Spot {
    const unit = 2 ** -z;
    return (ux, uy) => ({
      x: ((x * EXTENT + ux) * unit - this.origin.x) * this.scale,
      y: ((y * EXTENT + uy) * unit - this.origin.y) * this.scale,
    });
  }
}

/** A street from a mouth on, as far as anybody's tracks may go. */
export type Arm = {
  way: Spot[];
  width: number;
  /** Which way traffic goes on it: 1 away from the mouth, -1 toward it, 0 both. */
  oneway: number;
};
export type Mouth = {
  key: string;
  seed: number;
  at: Spot;
  dirt: Arm[];
  paved: Arm[];
  /** What lies on the edge of the street there: half how long along it, half how deep, and which way, m. */
  heaps: (Spot & { long: number; deep: number; turn: number })[];
};

/** How far a street is followed from a mouth, m, and what is straight on at its end (the cosine of 40°). */
const FOLLOWS = { most: 85, straight: 0.77 } as const;

const far = (a: Spot, b: Spot) => Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);
/** The way from one place to another, 1 m of it. */
const toward = (a: Spot, b: Spot): Spot => {
  const long = far(a, b) || 1;
  return { x: (b.x - a.x) / long, y: (b.y - a.y) / long };
};

const mouths = new WeakMap<LifeGeometry, { plane: Plane; all: readonly Mouth[] }>();
const NONE: readonly Mouth[] = [];
/** A tile's mouths; those in its margin are the next tile's. */
export function mouthsOf({ tile, life }: LifeTile, plane: Plane): readonly Mouth[] {
  if (!life.dirtLineIds?.length) return NONE;
  const known = mouths.get(life);
  if (known?.plane === plane) return known.all;
  const { kinds, starts, coords, widths, oneway, lineIds } = life;
  const dirt = new Set(life.dirtLineIds),
    place = plane.of(tile);
  const spot = (v: number) => place(coords[v * 2]!, coords[v * 2 + 1]!);
  type Vertex = { line: number; v: number; dirt: boolean };
  const nodes = new Map<number, Vertex[]>();
  for (let line = 0; line < kinds.length; line++) {
    const isDirt = dirt.has(lineIds?.[line] ?? -1);
    // A farm track is a path to the life layer, and has a mouth like any other.
    if (kinds[line]! > (isDirt ? LifeLine.path : LifeLine.roadMinor)) continue;
    for (let v = starts[line]!; v < starts[line + 1]!; v++) {
      const key = vertexKey(coords[v * 2]!, coords[v * 2 + 1]!);
      const at = nodes.get(key);
      if (at) at.push({ line, v, dirt: isDirt });
      else nodes.set(key, [{ line, v, dirt: isDirt }]);
    }
  }
  /** Along a street from one of its vertices, and on into the next one where it ends. */
  const follow = ({ line, v, dirt: isDirt }: Vertex, step: number): Arm | undefined => {
    const ends = () => (step > 0 ? starts[line + 1]! - 1 : starts[line]!);
    if (v === ends()) return undefined;
    const width = widths[line] || (kinds[line] === LifeLine.path ? TRACK_M : DEFAULT_ROAD_WIDTH_M);
    const flow = (oneway?.[line] ?? 0) * step;
    const way = [spot(v)];
    for (let long = 0; long < FOLLOWS.most;) {
      if (v === ends()) {
        const from = toward(way.at(-2)!, way.at(-1)!);
        const next = nodes
          .get(vertexKey(coords[v * 2]!, coords[v * 2 + 1]!))
          ?.filter((other) => other.line !== line && other.dirt === isDirt)
          .flatMap((other) =>
            [1, -1].flatMap((turn) => {
              const last = turn > 0 ? starts[other.line + 1]! - 1 : starts[other.line]!;
              if (other.v === last) return [];
              const to = toward(spot(other.v), spot(other.v + turn));
              return { ...other, turn, on: from.x * to.x + from.y * to.y };
            }),
          )
          .sort((a, b) => b.on - a.on)[0];
        if (!next || next.on < FOLLOWS.straight) break;
        [line, v, step] = [next.line, next.v, next.turn];
      }
      v += step;
      const to = spot(v);
      long += far(way.at(-1)!, to);
      way.push(to);
    }
    return { way, width, oneway: flow };
  };
  const all: Mouth[] = [];
  for (const [key, at] of nodes) {
    if (!at.some((one) => one.dirt) || at.every((one) => one.dirt)) continue;
    const [ux, uy] = [coords[at[0]!.v * 2]!, coords[at[0]!.v * 2 + 1]!];
    if (ux < 0 || uy < 0 || ux >= EXTENT || uy >= EXTENT) continue;
    const arms = (isDirt: boolean) =>
      at
        .filter((one) => one.dirt === isDirt)
        .flatMap((one) => [follow(one, 1), follow(one, -1)].filter((arm) => arm !== undefined));
    const id = `${tile.z}/${tile.x}/${tile.y}/${key}`,
      [roads, streets] = [arms(true), arms(false)];
    all.push({
      ...{ key: id, seed: hashString(id) % 1024, at: spot(at[0]!.v) },
      ...{ dirt: roads, paved: streets, heaps: roads.map((road) => heapAt(road, streets)) },
    });
  }
  mouths.set(life, { plane, all });
  return all;
}

/** So far right of the way from one place to another, m. */
const beside = (at: Spot, way: Spot, right: number): Spot => ({
  x: at.x - way.y * right,
  y: at.y + way.x * right,
});

/** Out of a mouth: how far from it a turn starts and ends beside the edge of the other street, m. */
const TURN = { room: 3, least: 4, most: 13, steps: 6, sharpest: -0.8 } as const;

/** Which way it leaves the mouth, whatever small bend it begins with. */
const leads = ({ way }: Arm) =>
  toward(way[0]!, way.find((at) => far(way[0]!, at) > TURN.least) ?? way.at(-1)!);

/**
 * The way the middle of a vehicle so wide takes from a dirt road onto a street, `aside` m off its
 * lane, and how much of it is before the street; none if the traffic there goes the other way only.
 */
export function wayOut(
  from: Arm,
  to: Arm,
  width: number,
  aside = 0,
): { way: Spot[]; before: number } | undefined {
  if (from.oneway > 0 || to.oneway < 0) return undefined;
  const [mouth, out] = [from.way[0]!, leads(from)];
  const into: Spot = { x: -out.x, y: -out.y };
  const on = leads(to);
  const [cos, sin] = [into.x * on.x + into.y * on.y, into.x * on.y - into.y * on.x];
  if (cos < TURN.sharpest) return undefined;
  const off = (arm: Arm) => laneOffset(arm.width, width, 0.5, false, arm.oneway);
  const [a, b] = [off(from), off(to) + aside];
  // Where the two lanes meet, how far that is from the mouth along either; about the same way they
  // never do, and it drifts over from one to the other.
  const meets = Math.abs(sin) > 0.3;
  const [back, ahead] = meets ? [(b - a * cos) / sin, (a - b * cos) / sin] : [0, 0];
  const room = (half: number) =>
    Math.min(TURN.most, Math.max(TURN.least, (half + TURN.room) * (meets ? 1 : 1.5)));
  const [enter, leave] = [room(to.width / 2), room(from.width / 2)];
  const along = (at: Spot, way: Spot, by: number): Spot => ({ x: at.x + way.x * by, y: at.y + way.y * by }); // prettier-ignore
  const start = beside(along(mouth, into, -back - enter), into, a);
  const end = beside(along(mouth, on, ahead + leave), on, b);
  const corner = meets
    ? beside(along(mouth, into, -back), into, a)
    : { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  const way = [beside(along(mouth, into, -back - enter - 4), into, a)];
  for (let i = 0; i <= TURN.steps; i++) {
    const t = i / TURN.steps,
      u = 1 - t;
    way.push({
      x: u * u * start.x + 2 * u * t * corner.x + t * t * end.x,
      y: u * u * start.y + 2 * u * t * corner.y + t * t * end.y,
    });
  }
  // And on down its lane, round the bends of the street.
  let passed = 0;
  for (let i = 1; i < to.way.length; i++) {
    const [was, at, next] = [to.way[i - 1]!, to.way[i]!, to.way[i + 1]];
    passed += far(was, at);
    if (passed < ahead + leave + 1) continue;
    const [m, n] = [toward(was, at), toward(at, next ?? at)];
    const turn = next ? toward({ x: 0, y: 0 }, { x: m.x + n.x, y: m.y + n.y }) : m;
    way.push(beside(at, turn, b));
  }
  return { way, before: 4 + Math.max(0, enter + back - to.width / 2) };
}

/** Where the mud lies that comes out of a dirt road: on the edge of the street, and drawn out along it. */
function heapAt({ way, width }: Arm, paved: readonly Arm[]): Mouth['heaps'][number] {
  const [at, on] = [way[0]!, toward(way[0]!, way[1]!)];
  // As far out as any of the paved ones that come there is still under it.
  let edge = 0;
  const under = (arm: Arm) =>
    apartFrom(arm.way[0]!, arm.way[1]!, { x: at.x + on.x * edge, y: at.y + on.y * edge }) <
    arm.width / 2;
  while (edge < 12 && paved.some(under)) edge += 0.25;
  const deep = Math.min(3, 1 + 0.5 * edge),
    out = edge - 0.45 * deep;
  return {
    ...{ x: at.x + on.x * out, y: at.y + on.y * out, turn: Math.atan2(on.y, on.x) + Math.PI / 2 },
    ...{ long: width / 2 + 2.6, deep },
  };
}
/** How far a place is from the straight way between two others. */
function apartFrom(a: Spot, b: Spot, { x, y }: Spot) {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const on = ((x - a.x) * dx + (y - a.y) * dy) / Math.max(dx * dx + dy * dy, 1e-6);
  const t = Math.min(1, Math.max(0, on));
  return Math.sqrt((x - a.x - dx * t) ** 2 + (y - a.y - dy * t) ** 2);
}
