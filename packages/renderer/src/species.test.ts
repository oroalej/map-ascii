import { MOST_TREE_SPECIES, TREE_LOOKS, type ClimateConfig } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { TREE_KINDS } from './classes';
import { EVERGREEN, type YearNow } from './life/year';
import { metersPerUnit, tileToLngLat } from './raster/tile-space';
import { crownTree, packTrees } from './raster/tree-records';
import { castVertex } from './shaders/shadows';
import { inkTreeVertex, leafVertex } from './shaders/drawings/trees';
import {
  BAMBOO,
  BARE,
  bareTrees,
  bloomsWithin,
  cityTrees,
  OLD,
  speciesGlsl,
  speciesUniforms,
  treeAt,
  treeLook,
  treeNow,
} from './species';
import { lookShares } from './species-dice';

const flat = (share: number) => new Array<number>(12).fill(share);
const TREES: NonNullable<ClimateConfig['trees']> = {
  mix: { dome: 5, spreading: 3, flowering: 2 },
  source: 'test',
  kinds: [
    { name: 'Fire tree', source: 'test', look: 'spreading', share: 0.4, flowers: { months: flat(1), color: '#ff4a1f', carpet: 0.5 } }, // prettier-ignore
    { name: 'Acacia', source: 'test', look: 'spreading', share: 0.5 },
    { name: 'Narra', source: 'test', look: 'dome', share: 0.4, flowers: { months: flat(1), color: '#ffd21f', carpet: 1 }, leaves: flat(1) }, // prettier-ignore
    {
      name: 'Talisay',
      source: 'test',
      look: 'layered',
      share: 1,
      turning: { months: flat(1), color: '#e8532a' },
    },
  ],
};
const city = cityTrees(TREES);
const [FIRE, ACACIA, NARRA] = [0, 1, 2];
/** A year in which the kinds stand like this: in flower, in leaf, turned; and in leaf before now. */
const year = (
  ...kinds: [flowers: number, leaves: number, turning: number, lately?: number, before?: number][]
): YearNow => ({
  ...EVERGREEN,
  kinds: kinds.map(([flowers, leaves, turning, lately = leaves, before = lately]) => ({
    flowers,
    leaves,
    turning,
    lately,
    before,
  })),
});
/** Every seed that says something else: the dice for its look, and its own. */
const SEEDS = Array.from({ length: 4096 }, (_, i) => (i % 1024) | (((i * 397) & 1023) << 14));

describe('looks', () => {
  it('share the dice by weight, and leave out what a mix leaves out', () => {
    const shares = lookShares({ dome: 3, palm: 1 });
    expect(shares).toHaveLength(TREE_LOOKS.length);
    expect(shares).toEqual([0.75, 0.75, 0.75, 0.75, 1, 1]);
  });

  it('fall back to the engine’s own mix', () => {
    expect(lookShares({ palm: 0 })).toEqual(lookShares());
    expect(lookShares().at(-1)).toBeCloseTo(1);
  });
});

describe('kinds', () => {
  const shareOf = (kind: number, mapped = 0) =>
    SEEDS.filter((seed) => treeLook(city, seed, mapped).kind === kind).length / SEEDS.length;

  it('are as common as the pack says, among the trees of their look', () => {
    expect(shareOf(FIRE)).toBeCloseTo(0.3 * 0.4, 1);
    expect(shareOf(ACACIA)).toBeCloseTo(0.3 * 0.5, 1);
    expect(shareOf(NARRA)).toBeCloseTo(0.5 * 0.4, 1);
    for (const seed of SEEDS) {
      const { look, kind } = treeLook(city, seed, 0);
      if (kind >= 0) expect(TREE_LOOKS[look]).toBe(TREES.kinds![kind]!.look);
    }
  });

  it('are none of what the map says is a palm or a pine, nor of a city that names none', () => {
    for (let kind = 0; kind < 3; kind++) {
      expect(shareOf(kind, 1)).toBe(0);
      expect(shareOf(kind, 2)).toBe(0);
    }
    for (const seed of SEEDS.slice(0, 1024)) expect(treeLook(cityTrees(), seed, 0).kind).toBe(-1);
  });

  it('are found among mapped broadleaves too, but for those whose dice say palm or conifer', () => {
    const palmy = cityTrees({ ...TREES, mix: { dome: 1, spreading: 1, palm: 1, needle: 1 } });
    for (const seed of SEEDS) {
      const own = treeLook(palmy, seed, 0);
      const [mapped, turned] = [0, 1024].map((bit) => treeLook(palmy, seed | bit, 3));
      if (own.look < 4) expect([mapped, turned]).toEqual([own, own]);
      else expect([mapped, turned]).toEqual([0, 1].map((look) => ({ look, kind: -1 })));
    }
  });

  it('turn one tree after the other, and all of them in full bloom', () => {
    const trees = SEEDS.filter((seed) => treeLook(city, seed, 0).kind === FIRE);
    const inFlower = (share: number) =>
      trees.filter((seed) => treeNow(year([share, 1, 0]), FIRE, seed).flowers > 0.5).length /
      trees.length;
    expect(inFlower(0)).toBe(0);
    expect(inFlower(0.5)).toBeGreaterThan(0.35);
    expect(inFlower(0.5)).toBeLessThan(0.65);
    expect(inFlower(1)).toBe(1);
    const leaves = trees.map((seed) => treeNow(year([0, 0.5, 0]), FIRE, seed).leaves);
    expect(Math.min(...leaves)).toBeLessThan(0.25);
    expect(Math.max(...leaves)).toBeGreaterThan(0.75);
    expect(treeNow(year([0, 1, 0]), FIRE, trees[0]!)).toMatchObject({ leaves: 1, turning: 0 });
    // One of no kind stands in leaf all year.
    expect(treeNow(year([1, 0, 1]), -1, 5)).toEqual({ flowers: 0, leaves: 1, turning: 0, lately: 1, before: 1 }); // prettier-ignore
  });
});

describe('the shaders', () => {
  it('are given a slot for every kind there may be, and none matches where there is no kind', () => {
    const { u_mix, u_species, u_dyes, u_sprouts } = speciesUniforms(
      cityTrees({ ...TREES, kinds: [{ ...TREES.kinds![0]!, young: '#e2745c' }] }),
      year([0.3, 0.6, 0, 0.2, 0.5]),
    );
    expect(u_mix).toHaveLength(6);
    expect(u_species).toHaveLength(4 * MOST_TREE_SPECIES);
    expect(u_dyes).toHaveLength(4 * MOST_TREE_SPECIES);
    expect(u_species.slice(0, 4)).toEqual([1, 1.4, 0.3, 0.6]);
    expect(u_dyes.slice(0, 4)).toEqual([0xff4a1f, 0, 0, 0.5]);
    expect(u_species.slice(-4)).toEqual([-1, -1, 0, 1]);
    expect(u_sprouts).toHaveLength(4 * MOST_TREE_SPECIES);
    expect(u_sprouts.slice(0, 4)).toEqual([0.2, 0.5, 0xe2745c, 0]);
    expect(u_sprouts.slice(-4)).toEqual([1, 1, 0, 0]);
  });

  it('pick a tree’s kind and its time as the functions here do', () => {
    const body = (name: string, end: string) =>
      speciesGlsl.slice(speciesGlsl.indexOf(name)).split(end)[0]!;
    const [, apart] =
      /clamp\(share \+ ([\d.]+) \* \(dice - 0\.5\) \* share \* \(1\.0 - share\), 0\.0, 1\.0\)/.exec(
        body('float ownShare', '\n'),
      )!;
    const ownShare = (share: number, dice: number) =>
      Math.min(1, Math.max(0, share + Number(apart) * (dice - 0.5) * share * (1 - share)));
    for (const seed of SEEDS.slice(0, 200)) {
      const dice = ((seed >> 14) & 1023) / 1023;
      const now = treeNow(year([0.4, 0.35, 0.7]), FIRE, seed);
      expect(ownShare(0.35, dice)).toBeCloseTo(now.leaves);
      expect(ownShare(0.7, 1 - dice)).toBeCloseTo(now.turning);
      const past = treeNow(year([0, 1, 0, 0.6, 0.35]), FIRE, seed);
      expect(ownShare(0.6, dice)).toBeCloseTo(past.lately);
      expect(ownShare(0.35, dice)).toBeCloseTo(past.before);
    }
    const look = body('ivec2 treeLook', '\n}');
    expect(look).toContain('float(seed & 1023u) / 1024.0');
    expect(look).toContain('if (dice >= u_mix[i]) { look = i + 1; from = u_mix[i]; }');
    expect(look).toContain('if (at >= u_species[i].x && at < u_species[i].y) kind = i;');
    expect(look).toContain('mapped == 3 && look > 3) return ivec2(int(seed >> 10u & 1u), -1);');
    expect(body('vec4 treeNow', '\n}')).toContain('float(seed >> 14u & 1023u) / 1023.0');
  });

  it('read a seed as it is, since a half added to a large one makes it the next', () => {
    expect(Math.fround(0xabcdef + 0.5)).toBe(0xabcdf0);
    for (const shader of [inkTreeVertex, leafVertex, castVertex]) {
      expect(shader).toMatch(/uint seed = uint\(a_(kind|more)\.x\);/);
      expect(shader).not.toMatch(/a_(kind|more)\.x \+ 0\.5/);
    }
  });

  it('make bananas and bamboo of what is left of a look only where the city has kinds of it', () => {
    const { u_species } = speciesUniforms(city);
    const looks = u_species.filter((_, i) => i % 4 === 0).map(Math.trunc);
    expect(looks).toEqual([1, 1, 0, 2, ...Array<number>(MOST_TREE_SPECIES - 4).fill(-1)]);
    expect(inkTreeVertex).toContain('rest = rest || int(u_species[i].x) == tree.look;');
  });
});

describe('bare trees', () => {
  /** Whether the cells leave a crown out (shaders/cell.ts), by what they know of its tree. */
  const leftOut = (seed: number, now: YearNow, mapped = 0, trees = city) => {
    const tree = crownTree(0, seed, mapped);
    const [look, own] = [((tree >> 2) & 2047) / 1024, (tree >> 13) / 1023];
    const bare = bareTrees(trees, now);
    return Array.from({ length: bare.length / 4 }, (_, i) => bare.slice(4 * i, 4 * i + 4)).some(
      ([from, to, least, most]) => look >= from! && look < to! && own > least! && own < most!,
    );
  };

  it('are those with neither leaves nor flowers to hide anyone', () => {
    const now = year([0.3, 0.4, 0], [0, 0.45, 0], [0.9, 0.1, 0], [0, 1, 0]);
    // With palms among its looks, some mapped broadleaves have dice that say palm.
    const palmy = cityTrees({ ...TREES, mix: { ...TREES.mix, layered: 2, palm: 3 } });
    for (const mapped of [0, 3]) {
      let some = 0;
      for (const seed of SEEDS) {
        const { kind } = treeLook(palmy, seed, mapped);
        const { flowers, leaves } = treeNow(now, kind, seed);
        // Right at the edge, rounding may go either way.
        if ([flowers, leaves].some((share) => Math.abs(share - BARE) < 0.01)) continue;
        const bare = kind >= 0 && flowers < BARE && leaves < BARE;
        expect(leftOut(seed, now, mapped, palmy), `${mapped} ${seed}`).toBe(bare);
        some += Number(bare);
      }
      expect(some).toBeGreaterThan(100);
    }
    // What the map says is a palm or a conifer keeps its fronds.
    for (const mapped of [1, 2])
      for (const seed of SEEDS.slice(0, 1024)) expect(leftOut(seed, now, mapped)).toBe(false);
  });

  it('are none while all have their leaves', () => {
    expect(bareTrees(city, EVERGREEN)).toEqual([]);
    expect(bareTrees(city, year([1, 0.9, 0]))).toEqual([]);
    expect(bareTrees(cityTrees(), EVERGREEN)).toEqual([]);
  });
});

describe('old giants', () => {
  const OLD_ONES = cityTrees({
    ...TREES,
    old: {
      share: 1,
      kinds: [
        { name: 'Old balete', source: 'test', look: 'dense', share: 0.5 },
        { name: 'Old kapok', source: 'test', look: 'lofty', share: 0.5, leaves: flat(0), flowers: { months: flat(1), color: '#ffffff', carpet: 0, fluff: true } }, // prettier-ignore
      ],
    },
  });
  const [balete, kapok] = [6, 7];
  const giant = (mapped: number) => treeLook(OLD_ONES, SEEDS[7]!, mapped);

  it('are of the kind that the tile worker says, whatever their dice', () => {
    expect(giant(balete)).toEqual({ look: OLD + 1, kind: 4 });
    expect(giant(kapok)).toEqual({ look: OLD + 2, kind: 5 });
    // One that the pack has none of is of no kind, and no other tree is one.
    expect(giant(5)).toEqual({ look: OLD, kind: -1 });
    expect(SEEDS.every((seed) => treeLook(OLD_ONES, seed, 0).look < OLD)).toBe(true);
  });

  it('leave the other trees their made-up flowers where the city names no kinds of these', () => {
    const { kinds: _, ...unnamed } = TREES;
    const banks = { name: 'Bamboo', look: 'bamboo', share: 1, source: 'test' } as const;
    const tiles = [{ tile: { z: 16, x: 55_247, y: 30_252 }, mesh: {} }];
    const named = (trees: typeof TREES) => treeAt(tiles, [123.4, 13.6], cityTrees(trees), EVERGREEN).named; // prettier-ignore
    expect(named({ ...unnamed, banks })).toBe(false);
    expect(named({ ...TREES, banks })).toBe(true);
    // The shaders tell by the first kind, whose look is none that has dice.
    expect(speciesUniforms(cityTrees({ ...unnamed, banks }), EVERGREEN).u_species[0]).toBe(BAMBOO);
    expect(speciesGlsl).toContain(`u_species[0].x < ${BAMBOO}.0`);
  });

  it('tell the shaders of their fluff, which hides nobody under their bare boughs', () => {
    const now = year(...Array.from({ length: 5 }, (): [number, number, number] => [0, 1, 0]), [1, 0, 0]); // prettier-ignore
    const { u_dyes } = speciesUniforms(OLD_ONES, now);
    expect(u_dyes[4 * 5 + 3]).toBeLessThan(0);
    expect(u_dyes[4 * 4 + 3]).toBeGreaterThanOrEqual(0);
    const at = crownTree(0, SEEDS[7]!, kapok);
    const own = ((at >> 2) & 2047) / 1024;
    const [from, to, least, most] = bareTrees(OLD_ONES, now).slice(4 * 5) as [number, number, number, number]; // prettier-ignore
    expect(own).toBeGreaterThanOrEqual(from);
    expect(own).toBeLessThan(to);
    // Whatever its own dice are.
    expect([least < 0, most > 1]).toEqual([true, true]);
  });
});

describe('on the map', () => {
  const tile = { z: 16, x: 55_247, y: 30_252 };
  const seedOf = (kind: number) => SEEDS.find((seed) => treeLook(city, seed, 0).kind === kind)!;
  const records = packTrees([
    [1000, 1000, 30, 8, seedOf(NARRA), 0],
    [1020, 1000, 30, 12, seedOf(FIRE), 0],
    [3000, 3000, 30, 9, seedOf(ACACIA), 0],
    [3500, 3000, 30, 9, seedOf(FIRE), 1 + TREE_KINDS.indexOf('bamboo')],
  ]);
  const tiles = [
    { tile, mesh: {} },
    { tile, mesh: { trees: { records } } },
  ];
  const at = (x: number, y: number) => tileToLngLat(tile, { x, y });
  const now = year([1, 1, 0], [0, 0.6, 0], [1, 1, 0], [0, 1, 0]);

  it('finds the tree over a place, the tallest first', () => {
    expect(treeAt(tiles, at(1010, 1000), city, now).kind?.name).toBe('Fire tree');
    expect(treeAt(tiles, at(975, 1000), city, now).kind?.name).toBe('Narra');
    expect(treeAt(tiles, at(3010, 3000), city, now)).toMatchObject({
      named: true,
      seed: seedOf(ACACIA),
      kind: { name: 'Acacia', flowers: undefined },
    });
    // What the map says is bamboo is none of the city's kinds, whatever its dice.
    const bamboo = treeAt(tiles, at(3500, 3000), city, now);
    expect(bamboo).toMatchObject({ bamboo: true, kind: undefined, stands: { palm: false } });
    expect(treeAt(tiles, at(3010, 3000), city, now).bamboo).toBeUndefined();
    // Where it stands, which is not where the click was, and its size in meters.
    const { stands } = treeAt(tiles, at(3010, 3000), city, now);
    expect(stands).toMatchObject({ high: 9, palm: false });
    expect(stands!.at[0]).toBeCloseTo(at(3000, 3000)[0], 6);
    expect(stands!.radius).toBeCloseTo(30 * metersPerUnit(tile), 1);
    // Those of a wood have no records: in leaf, and in no flower that nobody can name.
    const wood = { seed: 0, named: true, now: treeNow(EVERGREEN, -1, 0) };
    expect(treeAt(tiles, at(2000, 2000), city, now)).toEqual(wood);
    expect(treeAt(tiles, at(2000, 2000), cityTrees(), now)).toEqual({ ...wood, named: false });
  });

  it('tells which kinds are in flower on screen', () => {
    const within = (from: number, to: number, when = now) => {
      const [[west, north], [east, south]] = [at(from, from), at(to, to)];
      return bloomsWithin(tiles, [west, south, east, north], city, when).map(({ name }) => name);
    };
    expect(within(0, 4000)).toEqual(['Fire tree', 'Narra']);
    expect(within(2000, 4000)).toEqual([]);
    expect(within(0, 4000, year([0, 1, 0], [0, 1, 0], [1, 1, 0]))).toEqual(['Narra']);
    expect(within(0, 4000, EVERGREEN)).toEqual([]);
  });
});
