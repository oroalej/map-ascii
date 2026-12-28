/**
 * What is under a tree shows while the mouse is on it: its leaves go aside one after the other, and only
 * its outline and its trunk stay (shaders/drawings/trees.ts). Every crown over the mouse opens, or the
 * next one's leaves would still be in the way, and whoever is under them can be pointed at. On a screen
 * without a mouse a tap opens them for a while.
 */
import type { TreeTile } from '../species';
import { crownTree, mappedKind, TREE_STRIDE } from '../raster/tree-records';
import { PARTED } from '../shaders/cell';
import { clamp } from '../math';
import { growthAt, raisedCrown, type Tilt } from '../tilt';
import { lngLatToTile, metersPerUnit, tileToLngLat } from '../raster/tile-space';
import type { TouchedGround } from './ground';

export const PARTING = {
  /** How long the leaves take to go aside, and to come back, ms. */
  opens: 180,
  closes: 260,
  /** How many mapped trees at once: the ones whose middle is nearest. */
  most: PARTED.trees,
  /** From how many characters from its trunk to its rim on a crown has leaves to put aside. */
  least: 1.2,
  /** An open one stays so to a little past its rim, by its radius, or it would blink at its edge. */
  keeps: 1.1,
  /** How long a tap opens them, ms. */
  stays: 6000,
  /** The mouse has moved on in a wood once it is so far from where it was, m. */
  moved: 0.5,
} as const;

type LngLat = readonly [number, number];
/** A tree whose leaves are aside, or on their way: how far, 0-1. */
export type Parted = {
  /** Its trunk; or, of a wood, whose trees have no records, a place all of whose crowns are open. */
  at: LngLat;
  share: number;
  wood?: true;
};
/** A mapped one. */
export type PartedTree = Parted & {
  /** How far it reaches, m, and how high the middle of its crown counts as (tilt.ts `raisedCrown`). */
  radius: number;
  raised: number;
  /** By what its cells know it (shaders/cell.ts). */
  tree: number;
};
type Own = PartedTree & { key: string; over: boolean };

export type PartingScene = {
  /** Where the mouse is, on the ground right under it. */
  at: LngLat;
  tiles: readonly TreeTile[];
  /** Ground meters across a character. */
  character: number;
  /** How the map leans, and the ground in the middle of the screen. */
  tilt: Tilt | undefined;
  middle: LngLat;
  /** Whether a building is seen there: no tree behind it opens. */
  behind: boolean;
  /** Whether any wood is mapped near by. */
  woods: boolean;
};

/** How many times farther from the middle of the screen the middle of a crown is seen than its trunk. */
const outOf = (tilt: Tilt | undefined, raised: number) => (tilt ? growthAt(tilt, raised) - 1 : 0);

export class Parting {
  private trees: Own[] = [];
  private wood: (Parted & { over: boolean })[] = [];
  private last = -Infinity;
  private tapped: { at: LngLat; until: number } | undefined;

  /** All that are open or on their way. */
  all: readonly Parted[] = [];
  /** The mapped ones. */
  get crowns(): readonly PartedTree[] {
    return this.trees;
  }
  /** Whether leaves are on their way. */
  get moves(): boolean {
    return [...this.trees, ...this.wood].some(({ share, over }) => share !== +over);
  }

  /** A tap, which opens what is over it. */
  tap(at: LngLat, now: number) {
    this.tapped = { at, until: now + PARTING.stays };
  }
  /** Where the last tap still keeps them open. */
  held(now: number): LngLat | undefined {
    if (this.tapped && now >= this.tapped.until) this.tapped = undefined;
    return this.tapped?.at;
  }
  /** The mouse is back. */
  forget() {
    this.tapped = undefined;
  }

  /** Looks up what is over the mouse. Returns whether another tree opens, or it has moved on in a wood. */
  look(scene: PartingScene | undefined): 'tree' | 'wood' | undefined {
    const over = scene ? this.over(scene) : [];
    const before = this.trees;
    for (const tree of before) tree.over = over.some(({ key }) => key === tree.key);
    const more = new Map(over.map((tree) => [tree.key, tree]));
    for (const { key } of before) more.delete(key);
    // Those that close give way to those that open.
    if (more.size)
      this.trees = [...before.filter((tree) => !tree.over), ...before.filter((tree) => tree.over), ...more.values()].slice(-PARTING.most); // prettier-ignore
    const moved = this.lookInWood(scene?.woods ? scene.at : undefined);
    return more.size ? 'tree' : moved ? 'wood' : undefined;
  }

  /** The trees of a wood open where the mouse is, and close where it was. */
  private lookInWood(at: LngLat | undefined): boolean {
    const now = this.wood.find(({ over }) => over);
    if (now ? at && meters(now.at, at) < PARTING.moved : !at) return false;
    // Those it has left close one by one, unless some still do.
    if (now && this.wood.length === 1) this.wood = [{ ...now, over: false }];
    else this.wood = this.wood.filter(({ over }) => !over);
    if (at) this.wood.push({ at, share: now?.share ?? 0, over: true, wood: true });
    return true;
  }

  private over({ at, tiles, character, tilt, middle, behind }: PartingScene): Own[] {
    const found: { tree: Own; off: number }[] = [];
    for (const { tile, mesh } of tiles) {
      const { records } = mesh.trees ?? {};
      if (!records) continue;
      const { x, y } = lngLatToTile(tile, ...at);
      const mid = lngLatToTile(tile, ...middle);
      const unit = metersPerUnit(tile);
      for (let i = 0; i < records.length; i += TREE_STRIDE) {
        const [east, south, reach] = [records[i]!, records[i + 1]!, records[i + 2]!];
        const raised = raisedCrown(records[i + 3]!);
        const out = outOf(tilt, raised);
        const off =
          Math.hypot(east + (east - mid.x) * out - x, south + (south - mid.y) * out - y) / reach;
        if (off >= PARTING.keeps || reach * unit < PARTING.least * character) continue;
        const tree = crownTree(0, records[i + 4]!, mappedKind(records[i + 5]!)) / 4;
        const trunk = tileToLngLat(tile, { x: east, y: south });
        const key = `${tree}/${trunk.map((d) => d.toFixed(5)).join()}`;
        if (!this.trees.some((one) => one.over && one.key === key) && (off >= 1 || behind))
          continue;
        found.push({
          off,
          tree: { at: trunk, share: 0, radius: reach * unit, raised, tree, key, over: true },
        });
      }
    }
    return found
      .sort((a, b) => a.off - b.off)
      .slice(0, PARTING.most)
      .map(({ tree }) => tree);
  }

  /** The leaves a frame later, at once with `still`. Returns whether some tree has closed. */
  step(now: number, still: boolean): boolean {
    const past = still ? Infinity : Math.min(100, now - this.last);
    this.last = now;
    const all = this.trees.length;
    for (const one of [...this.trees, ...this.wood])
      one.share = clamp(one.share + past / (one.over ? PARTING.opens : -PARTING.closes));
    this.trees = this.trees.filter(({ share, over }) => over || share > 0);
    this.wood = this.wood.filter(({ share, over }) => over || share > 0);
    this.all = [...this.trees, ...this.wood];
    return this.trees.length < all;
  }
}

const METERS_PER_DEGREE = 111_320;
/** So many meters east and south of a place another one is. */
const from = ([lng, lat]: LngLat, to: LngLat) =>
  [
    (to[0] - lng) * METERS_PER_DEGREE * Math.cos((lat * Math.PI) / 180),
    (lat - to[1]) * METERS_PER_DEGREE,
  ] as const;
const meters = (a: LngLat, b: LngLat) => Math.hypot(...from(a, b));

/**
 * What was clicked under a tree that is open, where nobody and no light took the click: the tree, as
 * when it is closed, although its cells say what is under it.
 */
export function crownGround(at: LngLat, { at: trunk, radius }: PartedTree): TouchedGround {
  const [x, y] = from(at, trunk);
  const inside = (east: number, south: number) => Math.hypot(east - x, south - y) < radius;
  return {
    kind: 'crown',
    at,
    feature: null,
    kindAt: (east, south) => (inside(east, south) ? 'crown' : undefined),
    classAt: (east, south) => (inside(east, south) ? 'tree_crown' : undefined),
    sameAt: inside,
    readAt: () => true,
  };
}
