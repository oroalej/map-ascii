/**
 * Which dice of a tree's seed are of which look and kind (species.ts), and which a tree has in the
 * parts of a city that have trees of their own (raster/street-trees.ts). By itself, as the map asks
 * for it before the drawings are there.
 */
import {
  TREE_LOOKS,
  TREE_PLACES,
  type TreeMix,
  type TreesConfig,
  type TreeSpecies,
} from '@atlas/shared';
import type { TreePlaces } from './raster/street-trees';

/** How common each look is among trees the map gives no kind, unless the city's pack says. */
export const TREE_MIX: TreeMix = {
  dome: 5,
  spreading: 3,
  layered: 2,
  flowering: 1.5,
};

/** A mix as the shader reads it: up to which share of the dice each look goes. */
export function lookShares(mix: TreeMix = TREE_MIX): number[] {
  const weights = TREE_LOOKS.map((look) => mix[look] ?? 0);
  const total = weights.reduce((sum, w) => sum + w, 0);
  if (!(total > 0)) return lookShares();
  let sum = 0;
  return weights.map((w) => (sum += w) / total);
}

/** Each kind's part of its look's dice: the number of the look, and how far into its own share, 0–1. */
export function kindDice(kinds: readonly Pick<TreeSpecies, 'look' | 'share'>[] = []) {
  const taken = TREE_LOOKS.map(() => 0);
  return kinds.map(({ look, share }) => {
    const at = TREE_LOOKS.indexOf(look);
    const from = at + taken[at]!;
    return { from, to: at + Math.min(1, (taken[at]! += share)) };
  });
}

/** The dice of the trees of each place, by the kinds and the looks that its pack gives it. */
export function treePlaces({ mix, kinds = [], places = {} }: TreesConfig): TreePlaces {
  const looks = lookShares(mix);
  const dice = kindDice(kinds);
  const out: TreePlaces = {};
  for (const place of TREE_PLACES) {
    const own = places[place];
    if (!own) continue;
    let to = 0;
    out[place] = {
      planted: own.planted ?? 0,
      kinds: Object.entries(own.of).map(([name, share]) => {
        const kind = kinds.findIndex((one) => one.name === name);
        const look = TREE_LOOKS.findIndex((one) => one === (kinds[kind]?.look ?? name));
        const [low, high] = [looks[look - 1] ?? 0, looks[look]!];
        const at = (into: number) => low + (high - low) * into;
        const part = dice[kind] ?? { from: look, to: look + 1 };
        return {
          to: (to += share),
          from: at(part.from - look),
          until: at(part.to - look),
          palm: TREE_LOOKS[look] === 'palm',
        };
      }),
    };
  }
  return out;
}
