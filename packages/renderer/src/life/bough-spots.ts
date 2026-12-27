/**
 * Where a branch comes down that a visitor shakes off a tree with one click after the other
 * (touch/strain.ts): on the open ground by the tree, off the street. Places are in meters of the tile.
 */
import { between as lerp } from '../math';
import { SPOT, type Lying, type SpotGround } from './branch-spots';
import type { Point } from './occupancy';
import { sample } from './random';

/** What a click does to a bough of a tree, whose middle is `at` and whose crown is `radius` m wide each way. */
export type Bough = {
  does: 'creaks' | 'breaks';
  at: readonly [lng: number, lat: number];
  radius: number;
  seed: number;
  /** A palm drops a frond. */
  palm?: true;
  /** It has lost its leaves, as every frond has that comes off. */
  dry?: true;
};

export const BOUGH_SPOT = {
  /** How long it is, as a share of its crown's radius, and in between these, m; a frond the same. */
  share: [0.95, 1.25],
  length: [1.1, 5.2],
  frond: { share: [0.9, 1.15], length: [1.4, 3.4], width: 0.95 },
  /** How wide its leaves are, as a share of its length. */
  leafy: 0.5,
  /** So much smaller it may be where there is less room. */
  sizes: [1, 0.72, 0.5],
  /** How many ways round the tree are tried, and how it lies there, rad from away from the tree. */
  ways: 12,
  turns: [0.3, -0.9, 1.5],
  /** How far it lies from under the crown, m. */
  gaps: [0.35, 1, 1.9, 3],
} as const;

/** How it lies on the ground in the end. */
export type Landing = { length: number; width: number; land: Lying };

/** So long and wide is one off this tree. */
export function boughSize({ radius, seed, palm }: Pick<Bough, 'radius' | 'seed' | 'palm'>) {
  const { share, length: ends } = palm ? BOUGH_SPOT.frond : BOUGH_SPOT;
  const long = radius * lerp(share, sample(seed, 0, 155));
  const length = Math.min(ends[1], Math.max(ends[0], long));
  return { length, width: palm ? BOUGH_SPOT.frond.width : length * BOUGH_SPOT.leafy };
}

/**
 * Where it lands: rather `first` of all ways, as large as it is, and where it is seen and `free` of
 * people. Under other crowns if there is no other place, and under its own, where nobody sees it lie, if
 * there is no room at all: between graves, say, or houses.
 */
export function besideTree(
  { at, radius, seed, palm }: { at: Point } & Pick<Bough, 'radius' | 'seed' | 'palm'>,
  first: number,
  ground: Pick<SpotGround, 'lies' | 'fits' | 'open'>,
  free: (at: Point, reach: number) => boolean,
): Landing {
  const size = boughSize({ radius, seed, ...(palm && { palm }) });
  let spare: Landing | undefined, hidden: Landing | undefined;
  for (const share of BOUGH_SPOT.sizes) {
    const [length, width] = [size.length * share, palm ? size.width : size.width * share];
    for (const gap of BOUGH_SPOT.gaps)
      for (let i = 0; i < BOUGH_SPOT.ways; i++) {
        // To one side and the other by turns, further and further round.
        const step = (i % 2 ? 1 : -1) * Math.ceil(i / 2);
        const way = first + (2 * Math.PI * step) / BOUGH_SPOT.ways;
        for (const turn of BOUGH_SPOT.turns) {
          const [hx, hy] = [Math.cos(way + turn), Math.sin(way + turn)];
          const slant = Math.abs(Math.sin(turn));
          const deep = (length * Math.sqrt(1 - slant ** 2) + width * slant) / 2;
          const far = radius + gap + 0.6 * deep;
          const land = { x: at.x + Math.cos(way) * far, y: at.y + Math.sin(way) * far, hx, hy };
          const body = { ...land, length, width: width * SPOT.firm };
          // Not through a house that the crown reaches over.
          const rim = { x: at.x + Math.cos(way) * radius, y: at.y + Math.sin(way) * radius };
          if (!ground.fits(body) || !ground.open(rim, land)) continue;
          const found = { length, width, land };
          if (!ground.lies(body, true)) hidden ??= found;
          else if (free(land, length / 2 + 0.6)) return found;
          else spare ??= found;
        }
      }
  }
  if (spare ?? hidden) return (spare ?? hidden)!;
  const least = BOUGH_SPOT.sizes.at(-1)!;
  return {
    length: size.length * least,
    width: palm ? size.width : size.width * least,
    land: { ...at, hx: Math.cos(first), hy: Math.sin(first) },
  };
}
