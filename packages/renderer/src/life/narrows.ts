/**
 * A stretch of street with something in the way over part of its width (SPEC.md §4 "Street works"):
 * a dug-up lane, or whatever else a caller puts there. Vehicles bend round it, and where that takes
 * them into the oncoming lane the two ways take turns. Whoever puts one there also draws it.
 *
 * One appears, moves or goes only while no vehicle is near enough to be shifted by it, or while
 * nobody sees it, so none ever jumps sideways: until then both ways wait before it (`placed`).
 */

export type Narrow = {
  /** Stable for as long as it is the same one, and unlike any other owner's. */
  id: string;
  /** Its middle, on the center line of the street, [lng, lat]. */
  at: readonly [number, number];
  /** Along the street, either way: a unit vector, x east and y south. `across` counts from it. */
  heading: readonly [number, number];
  /** How much of the street's length nobody can use, m. */
  length: number;
  /** From where to where across it, m to the right of the center line as seen along `heading`. */
  across: readonly [from: number, to: number];
  /**
   * How the two ways take turns, s: at least so long for one, and no longer than so long while
   * someone waits on the other side. By default as short as the traffic allows.
   */
  turns?: { least: number; most: number };
};

/** How one is doing, for whoever draws it and the flaggers beside it. */
export type NarrowState = {
  /** Whether it is in the way by now; before that there is nothing to draw, and nobody is stopped. */
  placed: boolean;
  /** Whose turn it is: along `heading` (1), against it (-1), or neither while the last ones clear it. */
  turn: 1 | -1 | 0;
  /** How many wait on either side: those along `heading`, then those against it. */
  waiting: readonly [number, number];
  /** Where the first of them stops, m from the middle along the street: before it and after it. */
  stops: readonly [number, number];
};

export const NARROWS = {
  /** How fast they go past it, m/s. */
  pace: 4,
  turns: { least: 8, most: 25 },
} as const;

export class Narrows {
  private readonly owners = new Map<string, readonly Narrow[]>();

  /** All that `owner` has in the way now, instead of what it had: call it again whenever that changes. */
  set(owner: string, narrows: readonly Narrow[]) {
    if (narrows.length) this.owners.set(owner, narrows);
    else this.owners.delete(owner);
  }
  /** Every one there is, or is to be as soon as the street is clear. */
  *all(): Generator<Narrow, void, void> {
    for (const narrows of this.owners.values()) yield* narrows;
  }
  get(id: string): NarrowState | undefined {
    void id;
    return undefined;
  }
  clear() {
    this.owners.clear();
  }
}
