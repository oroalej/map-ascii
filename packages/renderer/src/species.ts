/**
 * Which of a city's kinds of tree (the pack's `climate.trees`) each tree is, and how it stands
 * today: in flower, bare or turned. All of it comes from the tree's seed, so whatever draws it, casts
 * its shadow or shakes it agrees: in GLSL here for the shaders (`speciesGlsl`), and as functions for
 * the legend (in-view.ts) and the taps (touch/tree.ts). Part of the surfaces' module.
 */
import {
  MOST_TREE_SPECIES,
  OLD_TREE_LOOKS,
  TREE_LOOKS,
  treeKinds,
  type ClimateConfig,
  type TreeMix,
} from '@atlas/shared';
import type { LngLatBounds } from './life/procession';
import { EVERGREEN, TURN, turned, turnedGlsl, type KindNow, type YearNow } from './life/year';
import { lngLatToTile, metersPerUnit, tileToLngLat } from './raster/tile-space';
import { mappedKind, ownDice, TREE_STRIDE, treeDust } from './raster/tree-records';
import type { TileId } from './tiles';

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

export type TreeKind = {
  name: string;
  /** Its part of a look's dice: the number of the look, and how far into its own share, 0–1. */
  from: number;
  to: number;
  /** Colors, 0xRRGGBB; and how thickly its petals lie, 0–1. */
  flowers: number | undefined;
  carpet: number;
  /** They are the fluff of its pods: white tufts here and there on its bare boughs. */
  fluff?: boolean;
  turning: number | undefined;
  young: number;
};
/** What new leaves come out in, where a pack says nothing else. */
const YOUNG = 0x74ff24;
/** Which looks a city's trees take (`lookShares`), and of which kinds they are. */
export type CityTrees = { looks: readonly number[]; kinds: readonly TreeKind[] };

export function cityTrees(trees?: ClimateConfig['trees']): CityTrees {
  const taken = TREE_LOOKS.map(() => 0);
  const hex = (color?: string) => (color ? parseInt(color.slice(1), 16) : undefined);
  return {
    looks: lookShares(trees?.mix),
    kinds: treeKinds(trees).map(({ name, look, share, flowers, turning, young }) => {
      const at = lookOf(look);
      // What the map or the worker names is of its one kind, whatever its dice.
      const from = at < BAMBOO ? at + taken[at]! : at;
      const to = at < BAMBOO ? at + Math.min(1, (taken[at]! += share)) : at + 1;
      return {
        ...{ name, from, to },
        flowers: hex(flowers?.color),
        carpet: flowers?.carpet ?? 0,
        ...(flowers?.fluff && { fluff: true }),
        turning: hex(turning?.color),
        young: hex(young) ?? YOUNG,
      };
    }),
  };
}

/**
 * The look of what the map says is bamboo (classes.ts `TREE_KINDS`), after all those that a tree may have
 * by its dice: where it is among the kinds of crown (shaders/drawings/trees.ts).
 */
export const BAMBOO = 9;
/** And that of the first of the old giants (`OLD_TREE_LOOKS`), which come after it. */
export const OLD = BAMBOO + 1;
/** What a mapped kind's number (`TREE_KINDS` + 1) is past its look, from bamboo's on. */
const MAPPED = BAMBOO - 4;
const lookOf = (look: ReturnType<typeof treeKinds>[number]['look']): number =>
  look === 'bamboo'
    ? BAMBOO
    : (TREE_LOOKS as readonly string[]).includes(look)
      ? (TREE_LOOKS as readonly string[]).indexOf(look)
      : OLD + (OLD_TREE_LOOKS as readonly string[]).indexOf(look);

/** Whether a city says of which kinds its trees are, and not only what grows on its banks or has grown old. */
const namesKinds = ({ kinds }: CityTrees) => kinds.some(({ from }) => from < BAMBOO);
/** How differently one kind's trees go through its year, and from how little left they are bare. */
const APART = 4;
export const BARE = 0.45;
const float = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`);

/** A color from 0xRRGGBB, for shaders. */
export const dyeGlsl = /* glsl */ `vec3 dyeOf(float hex) {
  int c = int(hex);
  return vec3(c >> 16, c >> 8 & 255, c & 255) / 255.0;
}`;

/** For shaders: the looks and the kinds, and how each kind stands today (`speciesUniforms`). */
export const speciesGlsl = /* glsl */ `
uniform float u_mix[6];                // up to which share of the dice each look goes
uniform vec4 u_species[${MOST_TREE_SPECIES}];             // each kind's part of its look's dice; how many are in flower; their leaves
uniform vec4 u_dyes[${MOST_TREE_SPECIES}];                // its flowers' color, and what its leaves turn; how many have; its petals, below 0 its fluff
${turnedGlsl}
// A tree's look and, or -1, its kind: by the low dice of its seed, unless the map says what it is.
// Blossom and palms are rarer in the woods than in town, and so are the kinds. A mapped broadleaf
// is any of the leafy looks; one whose dice say palm or conifer takes another, and is of no kind.
ivec2 treeLook(uint seed, int mapped, bool wood) {
  float dice = float(seed & 1023u) / 1024.0, from = 0.0;
  int look = 0;
  for (int i = 0; i < 5; i++)
    if (dice >= u_mix[i]) { look = i + 1; from = u_mix[i]; }
  float into = min((dice - from) / max(u_mix[look] - from, 0.0001), 0.9999);
  if (wood && look > 2 && (seed >> 10u & 3u) > 0u) look = int(seed >> 12u & 1u);
  if (mapped > 3) { look = mapped + ${MAPPED}; into = 0.5; }
  else if (mapped == 1) look = 4;
  else if (mapped == 2) look = 5;
  else if (mapped == 3 && look > 3) return ivec2(int(seed >> 10u & 1u), -1);
  if (wood && (seed >> 14u & 3u) > 0u) return ivec2(look, -1);
  float at = float(look) + into;
  int kind = -1;
  for (int i = 0; i < ${MOST_TREE_SPECIES}; i++) if (at >= u_species[i].x && at < u_species[i].y) kind = i;
  return ivec2(look, kind);
}
float ownShare(float share, float dice) { return clamp(share + ${float(APART)} * (dice - 0.5) * share * (1.0 - share), 0.0, 1.0); }
// How a tree of a kind stands today, 0-1 each: in flower, its leaves, those that have turned, and the
// petals under it. Each has its own time.
vec4 treeNow(int kind, uint seed) {
  if (kind < 0) return vec4(0.0, 1.0, 0.0, 0.0);
  float own = float(seed >> 14u & 1023u) / 1023.0;
  float bloom = turned(u_species[kind].z, own);
  return vec4(bloom, ownShare(u_species[kind].w, own), ownShare(u_dyes[kind].z, 1.0 - own), bloom * abs(u_dyes[kind].w));
}
// As the function of that name does: the kinds of the looks come first.
bool namesKinds() { return u_species[0].y > 0.0 && u_species[0].x < ${float(BAMBOO)}; }
// Whether its flowers are fluff, which hides nothing.
bool fluffy(int kind) { return kind >= 0 && u_dyes[kind].w < 0.0; }
${dyeGlsl}
`;

/**
 * For the trees' shader alone, after `speciesGlsl`: `u_sprouts`, and how many of its leaves a tree had
 * a month ago and before that. A leaf that was not on then is new.
 */
export const sproutGlsl = /* glsl */ `
uniform vec4 u_sprouts[${MOST_TREE_SPECIES}];             // each kind's leaves lately, and before; the color of its new ones
vec2 leavesPast(int kind, uint seed) {
  if (kind < 0) return vec2(1.0);
  float own = float(seed >> 14u & 1023u) / 1023.0;
  return vec2(ownShare(u_sprouts[kind].x, own), ownShare(u_sprouts[kind].y, own));
}
`;

const nowOf = (year: YearNow, kind: number): KindNow =>
  year.kinds[kind] ?? { flowers: 0, leaves: 1, turning: 0, lately: 1, before: 1 };

/** What `speciesGlsl` and `sproutGlsl` ask for. Slots without a kind match no tree. */
export function speciesUniforms({ looks, kinds }: CityTrees, year: YearNow = EVERGREEN) {
  const u_species: number[] = [],
    u_dyes: number[] = [],
    u_sprouts: number[] = [];
  for (let i = 0; i < MOST_TREE_SPECIES; i++) {
    const kind = kinds[i];
    const { flowers, leaves, turning, lately, before } = nowOf(year, i);
    u_species.push(...(kind ? [kind.from, kind.to] : [-1, -1]), flowers, leaves);
    u_dyes.push(
      kind?.flowers ?? 0,
      kind?.turning ?? 0,
      turning,
      kind?.fluff ? -Math.max(kind.carpet, 0.001) : (kind?.carpet ?? 0),
    );
    u_sprouts.push(lately, before, kind?.young ?? 0, 0);
  }
  return { u_mix: looks, u_species, u_dyes, u_sprouts };
}

/** `treeLook`, for a tree that stands by itself. `stored`: its record's kind, with its dust. */
export function treeLook({ looks, kinds }: CityTrees, seed: number, stored: number) {
  const mapped = mappedKind(stored);
  const dice = (seed & 1023) / 1024;
  let look = 0,
    from = 0;
  for (let i = 0; i < 5; i++) if (dice >= looks[i]!) [look, from] = [i + 1, looks[i]!];
  let into = Math.min((dice - from) / Math.max(looks[look]! - from, 0.0001), 0.9999);
  if (mapped > 3) [look, into] = [mapped + MAPPED, 0.5];
  else if (mapped === 1) look = 4;
  else if (mapped === 2) look = 5;
  else if (mapped === 3 && look > 3) return { look: (seed >> 10) & 1, kind: -1 };
  const at = look + into;
  return { look, kind: kinds.findIndex(({ from, to }) => at >= from && at < to) };
}

const ownShare = (share: number, dice: number) =>
  Math.min(1, Math.max(0, share + APART * (dice - 0.5) * share * (1 - share)));
/** `treeNow`, but for its petals on the ground. */
export function treeNow(year: YearNow, kind: number, seed: number): KindNow {
  const { flowers, leaves, turning, lately, before } = nowOf(year, kind);
  const own = ((seed >> 14) & 1023) / 1023;
  return {
    flowers: turned(flowers, own),
    leaves: ownShare(leaves, own),
    turning: ownShare(turning, 1 - own),
    lately: ownShare(lately, own),
    before: ownShare(before, own),
  };
}
/** How much of its crown is new leaves, 0–1. */
export const newLeaves = ({ leaves, lately }: KindNow) => Math.max(0, leaves - lately);

/**
 * The trees too bare to hide anyone, for the pass that says where the crowns are (shaders/cell.ts):
 * for each kind, the part of all look dice that is its, and between which of its trees' own dice
 * neither flowers nor leaves stand. Empty while no kind has any.
 */
export function bareTrees({ looks, kinds }: CityTrees, year: YearNow): number[] {
  const out = kinds.flatMap(({ from, to, fluff }, i) => {
    const now = nowOf(year, i);
    const look = Math.floor(from);
    // Fluff hides nothing, and the culms of bamboo do without their leaves.
    const [flowers, leaves] = [fluff ? 0 : now.flowers, look === BAMBOO ? 1 : now.leaves];
    const dice = ownDice(look - MAPPED);
    const [first, last] =
      look < BAMBOO ? [looks[look - 1] ?? 0, looks[look]!] : [dice / 1024, (dice + 8) / 1024];
    // Where a tree's own share of leaves (`ownShare`) and of flowers (`turned`) pass `BARE`.
    const least = flowers * (1 + TURN) - TURN * BARE;
    const most =
      leaves >= 1 ? 0 : leaves <= 0 ? 2 : 0.5 + (BARE - leaves) / (APART * leaves * (1 - leaves));
    return [
      first + (from - look) * (last - first),
      first + (to - look) * (last - first),
      least,
      most,
    ];
  });
  if (!out.some((most, i) => i % 4 === 3 && most > Math.max(0, out[i - 1]!))) return [];
  return Array.from({ length: 4 * MOST_TREE_SPECIES }, (_, i) => out[i] ?? 0);
}

/** A tile with its trees' records, as they were uploaded (raster/tree-records.ts). */
export type TreeTile = {
  tile: TileId;
  mesh: { trees?: { records?: Float32Array }; homes?: Float32Array };
};

/** From this share of its trees on, a kind is said to be in flower: some always are early or late. */
const SEASON = 0.2;
/** And from this share of its crown on, one is said to have new leaves. */
const SPROUTS = 0.2;
/** Whether some kind of the city's trees is coming into leaf. */
export const sprouting = ({ kinds }: YearNow) => kinds.some((now) => newLeaves(now) >= SPROUTS);
type Where = [tiles: readonly TreeTile[], bounds: LngLatBounds, city: CityTrees, year: YearNow];
/** Which kinds are in flower somewhere within bounds. */
export const bloomsWithin = (...where: Where): TreeKind[] =>
  kindsWithin(
    where,
    ({ flowers }, now) => flowers !== undefined && now.flowers >= SEASON,
    ({ flowers }) => flowers >= 0.5,
  );
/** Which kinds have new leaves there. */
export const sproutsWithin = (...where: Where): TreeKind[] =>
  kindsWithin(
    where,
    (_, now) => newLeaves(now) >= SPROUTS,
    (now) => newLeaves(now) >= SPROUTS,
  );
/** Which kinds have come to something, and have a tree within bounds that has. */
function kindsWithin(
  [tiles, [west, south, east, north], city, year]: Where,
  has: (kind: TreeKind, now: KindNow) => boolean,
  shows: (tree: KindNow) => boolean,
): TreeKind[] {
  const left = new Set(city.kinds.keys());
  for (const i of left) if (!has(city.kinds[i]!, nowOf(year, i))) left.delete(i);
  const found = new Set<number>();
  for (const { tile, mesh } of tiles) {
    const records = mesh.trees?.records;
    if (!records || !left.size) continue;
    const from = lngLatToTile(tile, west, north),
      to = lngLatToTile(tile, east, south);
    for (let i = 0; i < records.length && left.size; i += TREE_STRIDE) {
      const [x, y, r, seed] = [records[i]!, records[i + 1]!, records[i + 2]!, records[i + 4]!];
      if (x + r < from.x || x - r > to.x || y + r < from.y || y - r > to.y) continue;
      const { kind } = treeLook(city, seed, records[i + 5]!);
      if (!left.has(kind) || !shows(treeNow(year, kind, seed))) continue;
      left.delete(kind);
      found.add(kind);
    }
  }
  return city.kinds.filter((_, i) => found.has(i));
}

/**
 * The tree over a place: its seed, and, if it is of one of the city's kinds, how that stands. The
 * trees of a mapped wood have no records, so of those it only says whether the city names kinds.
 */
export type TreeThere = {
  seed: number;
  named: boolean;
  kind?: TreeKind;
  now: KindNow;
  /** How dusty a dirt road near by makes it in the dry months, 0-1 (life/dust.ts). */
  dusty?: number;
  /** It is bamboo, which has neither fruit nor flowers to drop. */
  bamboo?: true;
  /** Its trunk, how far it reaches and how high it is, m, and whether it is a palm. */
  stands?: { at: readonly [number, number]; radius: number; high: number; palm: boolean };
};
export function treeAt(
  tiles: readonly TreeTile[],
  [lng, lat]: readonly [number, number],
  city: CityTrees,
  year: YearNow,
): TreeThere {
  let there: TreeThere | undefined;
  for (const { tile, mesh } of tiles) {
    const { records = [] } = mesh.trees ?? {};
    const { x, y } = lngLatToTile(tile, lng, lat);
    // The taller ones come last, and are over the others.
    for (let i = records.length - TREE_STRIDE; i >= 0 && !there; i -= TREE_STRIDE) {
      if (Math.hypot(records[i]! - x, records[i + 1]! - y) > 1.15 * records[i + 2]!) continue;
      const seed = records[i + 4]!;
      const { look, kind } = treeLook(city, seed, records[i + 5]!);
      there = {
        seed,
        named: namesKinds(city),
        kind: city.kinds[kind],
        now: treeNow(year, kind, seed),
        dusty: treeDust(records[i + 5]!),
        ...(look === BAMBOO && { bamboo: true }),
        stands: {
          at: tileToLngLat(tile, { x: records[i]!, y: records[i + 1]! }),
          radius: records[i + 2]! * metersPerUnit(tile),
          high: records[i + 3]!,
          palm: TREE_LOOKS[look] === 'palm',
        },
      };
    }
  }
  return there ?? { seed: 0, named: namesKinds(city), now: nowOf(year, -1) };
}
