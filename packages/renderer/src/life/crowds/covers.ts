/** Where people of a crowd get out of the rain besides doorways: waiting sheds and big trees. */
import { dist, type Point } from '../../math';
import { ROAD_TREE_STRIDE } from '../../raster/road-trees';
import { inTile, SITE_STRIDE } from '../geometry';
import type { CrowdGround } from './ground';
import type { Plan, StreetTile } from './streets';
import type { Trail } from './trails';

export const COVERS = {
  /** A crown smaller than this lets the rain through, m from its middle. */
  crown: 3,
  /** How far from their way they go for one, m, and how many stand under it. */
  reach: 13,
  tree: 8,
  shed: 14,
  /** How much of a crown keeps them dry, and how far a shed's roof reaches, m. */
  dry: 0.62,
  roof: 2.1,
  apart: 0.62,
} as const;

/** `radius`: how far from its middle it is dry, m. */
export type Cover = Point & { radius: number; most: number };
/** One by a way: where they leave the way for it, m along. */
export type Aside = Cover & { at: number };

export function coversIn(plan: Plan, tiles: Iterable<StreetTile>): Cover[] {
  const all: Cover[] = [];
  for (const { tile, geo } of tiles) {
    const { roadTrees, sites } = geo;
    for (let i = 0; roadTrees && i < roadTrees.length; i += ROAD_TREE_STRIDE) {
      const crown = roadTrees[i + 2]!;
      if (crown < COVERS.crown) continue;
      const at = plan.from(tile, { x: roadTrees[i]!, y: roadTrees[i + 1]! });
      all.push({ ...at, radius: crown * COVERS.dry, most: COVERS.tree });
    }
    for (let i = 0; i < sites.length; i += SITE_STRIDE) {
      const p = { x: sites[i]!, y: sites[i + 1]! };
      if (sites[i + 4] && inTile(p))
        all.push({ ...plan.from(tile, p), radius: COVERS.roof, most: COVERS.shed });
    }
  }
  return all;
}

/** Those beside a way that one gets to without crossing a street, the first first. */
export function coversBy(trail: Trail, covers: readonly Cover[], ground: CrowdGround): Aside[] {
  const { xs, ys, along } = trail,
    found: Aside[] = [];
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < xs.length; i++) {
    [x0, x1] = [Math.min(x0, xs[i]!), Math.max(x1, xs[i]!)];
    [y0, y1] = [Math.min(y0, ys[i]!), Math.max(y1, ys[i]!)];
  }
  const { reach } = COVERS;
  for (const cover of covers) {
    const { x, y } = cover;
    if (x < x0 - reach || x > x1 + reach || y < y0 - reach || y > y1 + reach) continue;
    let best = -1,
      least: number = reach;
    for (let i = 0; i < xs.length; i += 2) {
      const far = dist(cover, { x: xs[i]!, y: ys[i]! });
      if (far < least) [best, least] = [i, far];
    }
    if (best < 0) continue;
    const from = { x: xs[best]!, y: ys[best]! },
      steps = Math.ceil(least / 0.8);
    let open = true;
    // The first step may be off the street's own edge; and nobody goes through the trunk.
    for (let i = 2; open && i < steps; i++) {
      const t = i / steps;
      const lie = ground.at({
        x: from.x + (cover.x - from.x) * t,
        y: from.y + (cover.y - from.y) * t,
      });
      open = lie === 'open';
    }
    if (open) found.push({ ...cover, at: along[best]! });
  }
  return found.sort((a, b) => a.at - b.at);
}

/** Where the `i`th stands under it: round the middle, the first ones next to it. */
export function under({ x, y, radius }: Cover, i: number): Point {
  const angle = i * 2.399963,
    off = Math.min(radius, COVERS.apart * Math.sqrt(i + 0.8));
  return { x: x + Math.cos(angle) * off, y: y + Math.sin(angle) * off };
}
