/** A band of ground along a road, every place of which knows how far along it is and how far to its right. */
import type { Spot } from '../fields/land';
import { less, plus, unit, type Way } from '../fields/way';

/** How long its pieces are at most, m: where it bends they hide that each is straight. */
const PIECE = 24;

export class Ribbon {
  /** Two triangles a piece, and for each corner its place, how far along and aside it is, and the room on either side, m. */
  readonly corners: Float32Array;

  constructor(
    way: Way,
    half: number,
    /** How much room there is on its left and right so far along: the same for all of a stretch of `PIECE` m. */
    room: (along: number) => readonly [number, number] = () => [0, 0],
  ) {
    const { far, spots, length } = way;
    const cuts = Array.from({ length: Math.ceil(length / PIECE) }, (_, i) => i * PIECE);
    const all = [...new Set([...far, ...cuts])].sort((a, b) => a - b);
    // Along each corner it lies halfway between the two ways that meet there.
    const across = (along: number): Spot => {
      const i = far.indexOf(along);
      const [before, after] = i < 0 ? [along - 0.5, along + 0.5] : [far[Math.max(0, i - 1)]!, far[Math.min(far.length - 1, i + 1)]!]; // prettier-ignore
      const at = i < 0 ? way.spot(along) : spots[i]!;
      const [into, out] = [before, after].map((other, n) => (other === along ? undefined : unit(n ? less(way.spot(other), at) : less(at, way.spot(other))))); // prettier-ignore
      const on = unit(plus(into ?? out!, out ?? into!));
      return [-on[1], on[0]];
    };
    const list: number[] = [];
    const edges = all.map((along) => ({ along, at: way.spot(along), aside: across(along) }));
    for (let i = 1; i < edges.length; i++) {
      const [a, b] = [edges[i - 1]!, edges[i]!];
      if (b.along - a.along < 0.01) continue;
      const free = room((a.along + b.along) / 2);
      for (const [{ along, at, aside }, side] of [
        [a, -1],
        [a, 1],
        [b, -1],
        [b, -1],
        [a, 1],
        [b, 1],
      ] as const)
        // prettier-ignore
        list.push(...plus(at, aside, side * half), along, side * half, ...free);
    }
    this.corners = Float32Array.from(list);
  }
}
