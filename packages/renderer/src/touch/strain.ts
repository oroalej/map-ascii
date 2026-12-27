/**
 * How long the boughs of a tree hold when a visitor clicks it again and again (SPEC.md §4 "Taps"): some
 * three clicks and some five. The last one before that makes it creak, and then a branch comes off
 * (life/branches.ts).
 */
import type { Bough } from '../life/bough-spots';
import { hashString, sample } from '../life/random';
import type { TreeThere } from '../species';
import type { TouchedGround } from './ground';
import { crownOf } from './tree';

export const STRAIN = {
  /** From which zoom on quick clicks on a single tree shake it, and don't zoom in. */
  zoom: 18.5,
  /** How many clicks the weakest hold, and the strongest; and how many more for each branch they lost. */
  holds: [3, 5],
  longer: 2,
  /** They are forgotten when so long goes by without one, ms. */
  rests: 60_000,
  /** A smaller crown has no bough to lose, m; and one with fewer of its leaves only a dead one, 0-1. */
  least: 0.9,
  bare: 0.3,
  /** So far apart two clicks in a wood, whose trees nobody has counted, are on the same tree, m. */
  same: 4,
} as const;

const METERS_PER_DEGREE = 111_320;
type Tree = Omit<Bough, 'does'>;
type Worn = Tree & { clicks: number; lost: number; last: number };

/** The tree that was clicked, or nothing if it is too small or bamboo, which bends. */
export function treeOf(
  ground: TouchedGround,
  { stands, seed, bamboo, now }: TreeThere,
): (Tree & { mapped: boolean }) | undefined {
  if (bamboo) return;
  const { east, south, radius } = stands ? { east: 0, south: 0, ...stands } : crownOf(ground);
  if (radius < STRAIN.least) return;
  const [lng, lat] = stands?.at ?? ground.at;
  const at = [
    lng + east / (METERS_PER_DEGREE * Math.cos((lat * Math.PI) / 180)),
    lat - south / METERS_PER_DEGREE,
  ] as const;
  const dry = !!stands?.palm || Math.max(now.leaves, now.flowers) < STRAIN.bare;
  return {
    ...{ at, radius, mapped: !!stands },
    seed: stands ? seed : hashString(at.map((d) => d.toFixed(5)).join()) & 0xffffff,
    ...(stands?.palm && { palm: true }),
    ...(dry && { dry: true }),
  };
}

export class Strain {
  private worn: Worn[] = [];

  /** Another click on a tree, and what that does to it, if anything. */
  click({ mapped, ...tree }: Tree & { mapped: boolean }, now: number): Bough | undefined {
    this.worn = this.worn.filter(({ last }) => now - last < STRAIN.rests);
    const reach = mapped ? 0.5 : STRAIN.same;
    let worn = this.worn.find(({ at: [lng, lat] }) => {
      const east = (lng - tree.at[0]) * Math.cos((lat * Math.PI) / 180);
      return Math.hypot(east, lat - tree.at[1]) * METERS_PER_DEGREE < reach;
    });
    if (!worn) this.worn.push((worn = { ...tree, clicks: 0, lost: 0, last: now }));
    worn.last = now;
    worn.clicks++;
    const [least, most] = STRAIN.holds;
    const holds =
      least +
      Math.floor(sample(worn.seed, 0, 156) * (most - least + 1)) +
      STRAIN.longer * worn.lost;
    if (worn.clicks < holds - 1) return;
    const { clicks, lost: _lost, last: _last, ...bough } = worn;
    if (clicks < holds) return { ...bough, does: 'creaks' };
    worn.clicks = 0;
    worn.lost++;
    return { ...bough, does: 'breaks' };
  }
  clear() {
    this.worn.length = 0;
  }
}
