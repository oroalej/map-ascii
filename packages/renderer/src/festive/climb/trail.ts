/** A mountain's trail in meters east and south of its camp, and the free places beside it. */
import type { RuntimeClimb } from '@atlas/shared';
import { lngLatOf, metersOf, type Meters } from '../../yards';
import type { LngLat } from '../types';

/** So near to the trail nobody pitches a tent, m. */
const PATH = 3.2;
/** Places round a middle are looked for ring by ring: from how far out to how far, m, and how many in each. */
const RINGS = { from: 7, to: 44, each: 2.6, ways: 14 } as const;

export type Step = { x: number; y: number; angle: number };

export class Trail {
  /** How long it is, and where on it the camp is, m from its foot. */
  readonly length: number;
  readonly camp: number;
  private readonly points: readonly Meters[];
  private readonly ends: readonly number[];
  private readonly at: { at: [number, number] };

  constructor({ trail, camp }: RuntimeClimb) {
    this.at = { at: camp };
    this.points = trail.map((place) => metersOf(this.at, place));
    const ends = [0];
    let nearest = Infinity,
      along = 0;
    for (let i = 1; i < this.points.length; i++) {
      const [a, b] = [this.points[i - 1]!, this.points[i]!];
      const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const { far, share } = off(a, b, 0, 0);
      if (far < nearest) [nearest, along] = [far, ends[i - 1]! + share * long];
      ends.push(ends[i - 1]! + long);
    }
    this.ends = ends;
    this.length = ends.at(-1)!;
    this.camp = along;
  }

  /** Where one is so many m from its foot, and the way up from there, radians clockwise from east. */
  after(gone: number): Step {
    const { points, ends } = this;
    let [low, high] = [1, points.length - 1];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (ends[middle]! < gone) low = middle + 1;
      else high = middle;
    }
    const [a, b] = [points[low - 1]!, points[low]!];
    const long = ends[low]! - ends[low - 1]! || 1;
    const share = Math.min(1, Math.max(0, (gone - ends[low - 1]!) / long));
    return {
      x: a[0] + (b[0] - a[0]) * share,
      y: a[1] + (b[1] - a[1]) * share,
      angle: Math.atan2(b[1] - a[1], b[0] - a[0]),
    };
  }

  lngLat(x: number, y: number): LngLat {
    return lngLatOf(this.at, [x, y]);
  }
  meters(at: LngLat): Meters {
    return metersOf(this.at, at);
  }

  /** How far a place is from the trail, m. */
  private beside(x: number, y: number) {
    let least = Infinity;
    for (let i = 1; i < this.points.length; i++)
      least = Math.min(least, off(this.points[i - 1]!, this.points[i]!, x, y).far);
    return least;
  }

  /**
   * Up to `count` places round one, `apart` m from each other, clear of the trail and of the trees:
   * the nearest first.
   */
  clearings(
    [x0, y0]: Meters,
    count: number,
    apart: number,
    isOpen: (at: LngLat) => boolean,
    from: number = RINGS.from,
  ): Meters[] {
    const out: Meters[] = [];
    for (let ring = 0; from + ring * RINGS.each < RINGS.to; ring++)
      for (let way = 0; way < RINGS.ways; way++) {
        if (out.length === count) return out;
        const far = from + ring * RINGS.each;
        // Turned from ring to ring, so that they stand in no rows.
        const angle = ((way + ring * 0.38) / RINGS.ways) * 2 * Math.PI;
        const [x, y] = [x0 + far * Math.cos(angle), y0 + far * Math.sin(angle)];
        if (out.some(([a, b]) => Math.hypot(a - x, b - y) < apart)) continue;
        if (!isOpen(this.lngLat(x, y)) || this.beside(x, y) < PATH) continue;
        out.push([x, y]);
      }
    return out;
  }
}

/** How far a place is from a line from `a` to `b`, and how far along that it is nearest, 0-1. */
function off(a: Meters, b: Meters, x: number, y: number) {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const long = dx * dx + dy * dy;
  const share = long ? Math.min(1, Math.max(0, ((x - a[0]) * dx + (y - a[1]) * dy) / long)) : 0;
  return { far: Math.hypot(a[0] + share * dx - x, a[1] + share * dy - y), share };
}
