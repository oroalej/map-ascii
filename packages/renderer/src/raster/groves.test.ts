import { expect, it } from 'vitest';
import { GROVE, plantedSeed } from './groves';
import { EXTENT } from './tile-space';

const TILE = { z: 16, x: 55_247, y: 30_252 };
const hashOf = (i: number) => (Math.imul(i + 1, 0x9e3779b9) ^ (i << 7)) >>> 0;
const look = (seed: number) => seed & 0x3ff;

it('gives most trees of a grove one kind, and leaves the rest and all else their own', () => {
  const stand = Array.from({ length: 400 }, (_, i) => hashOf(i));
  // All within a few meters of each other.
  const seeds = stand.map((hash, i) => plantedSeed(hash, TILE, { x: 2000 + (i % 7), y: 2000 }));
  const count = new Map<number, number>();
  for (const seed of seeds) count.set(look(seed), (count.get(look(seed)) ?? 0) + 1);
  const most = Math.max(...count.values()) / seeds.length;
  expect(most).toBeGreaterThan(0.6);
  expect(most).toBeLessThan(0.75);
  // Also in a row whose hashes follow each other, no two are alike.
  const row = Array.from({ length: 20 }, (_, i) =>
    plantedSeed(9_000_000 + i, TILE, { x: 9, y: 9 }),
  );
  for (const all of [seeds, row]) expect(new Set(all.map((seed) => seed >>> 14)).size).toBeGreaterThan(0.75 * all.length); // prettier-ignore
});

it('has groves as wide as a short street, each with dice of its own', () => {
  const place = (x: number) => ({ x, y: 100 });
  // One that goes with its grove, wherever it stands.
  const hash = [1, 2, 3, 4, 5].find((h) => look(plantedSeed(h, TILE, place(0))) !== (h & 0x3ff))!;
  const at = (x: number) => look(plantedSeed(hash, TILE, place(x)));
  const along = Array.from({ length: 60 }, (_, i) => at(i * 60));
  const changes = along.filter((dice, i) => i && dice !== along[i - 1]).length;
  expect(changes).toBeGreaterThanOrEqual(4);
  expect(changes).toBeLessThanOrEqual(Math.ceil((60 * 60) / GROVE.side));
  expect(new Set(along).size).toBe(changes + 1);
});

it('is the same for a tree in every tile that has it', () => {
  for (let i = 0; i < 40; i++) {
    const [x, y] = [EXTENT - 40 + 3 * i, 700 + 97 * i];
    const here = plantedSeed(i, TILE, { x, y });
    // Over the seam, and in the tile above it.
    expect(plantedSeed(i, { ...TILE, x: TILE.x + 1 }, { x: x - EXTENT, y })).toBe(here);
    const parent = { z: 15, x: TILE.x >> 1, y: TILE.y >> 1 };
    const [px, py] = [((TILE.x & 1) * EXTENT + x) / 2, ((TILE.y & 1) * EXTENT + y) / 2];
    expect(plantedSeed(i, parent, { x: px, y: py })).toBe(here);
  }
});
