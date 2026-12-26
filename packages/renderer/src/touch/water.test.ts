import { expect, it } from 'vitest';
import { sample } from '../life/exhaust';
import { letter } from '../shaders/drawings';
import { GroundKind } from '../raster/grounds';
import { groundFrom, marksAt, pictureAt, sceneOf, type Mark } from './testing';
import { splash } from './water';

const LAKE = Array.from({ length: 41 }, () => 'w'.repeat(61));
/** A stream two meters wide, from the left to the right. */
const STREAM = LAKE.map((row, y) => (y === 20 || y === 21 ? row : '.'.repeat(61)));
const SEEDS = Array.from({ length: 24 }, (_, i) => i * 7919);
const AGES = Array.from({ length: 50 }, (_, i) => i * 0.05);

const click = (rows: readonly string[], seed: number, again = 0) =>
  splash(groundFrom(rows), sceneOf({ zoom: 19.6, again, chance: (tag) => sample(seed, tag, 0) }))
    .touches;
/** Fish are silver or orange for as long as they do not dive; the rings and drops are blue. */
const swimming = (marks: readonly Mark[]) =>
  marks.filter(({ color }) => color === 0xe4edf5 || color === 0xff9a3c);
/** How many fish there are, by their bodies. */
const fishIn = (marks: readonly Mark[]) =>
  swimming(marks).filter(({ glyph }) => glyph === '0').length;

it('opens rings one after the other, which break up as they widen', () => {
  const late = click(LAKE, 1, 1).map((touch) => ({ ...touch }));
  expect(pictureAt(late, 0.2, [3, 2])).toContain('.');
  const widths = [0.35, 0.8, 1.4].map((age) => {
    const xs = marksAt(late, age)
      .filter(({ down, glyph }) => down === 0 && '()'.includes(glyph))
      .map(({ across }) => Math.abs(across));
    return Math.max(...xs);
  });
  expect(widths[0]).toBeLessThan(widths[1]!);
  expect(widths[1]).toBeLessThan(widths[2]!);
  expect(widths[2]).toBeLessThanOrEqual(5);
});

it('sends fish off every way, first fast and then slower, and all of each stays on water', () => {
  let off = -Infinity;
  for (const [rows, bank] of [
    [LAKE, Infinity],
    [STREAM, 1],
  ] as const)
    for (const seed of SEEDS)
      for (const age of AGES)
        // The stream is from 0 to 2 m south of the row of the click, a character 1.26 m.
        off = Math.max(
          off,
          ...swimming(marksAt(click(rows, seed), age)).map(({ down }) => Math.abs(down) - bank),
        );
  expect(off).toBeLessThanOrEqual(0);
  const counts = SEEDS.map((seed) => fishIn(marksAt(click(LAKE, seed), 0.7)));
  expect(Math.min(...counts)).toBeGreaterThanOrEqual(3);
  expect(Math.max(...counts)).toBeLessThanOrEqual(6);
  const far = [0.12, 0.6, 1.1].map((age) =>
    Math.max(...swimming(marksAt(click(LAKE, 0), age)).map(({ across }) => Math.abs(across))),
  );
  expect(far[1]! - far[0]!).toBeGreaterThan(far[2]! - far[1]!);
});

it('splashes to every side, and has fish swim head first, all as seen from above', () => {
  const drops = marksAt(click(LAKE, 1, 5), 0.3).filter(({ color }) => color === 0xf2f8ff);
  for (const side of ['across', 'down'] as const) {
    expect(Math.min(...drops.map((drop) => drop[side]))).toBeLessThan(0);
    expect(Math.max(...drops.map((drop) => drop[side]))).toBeGreaterThan(0);
  }
  for (const seed of SEEDS) {
    const fish = swimming(marksAt(click(LAKE, seed), 0.9));
    for (const { glyph, across, down } of fish) {
      if ('<>'.includes(glyph)) expect(Math.sign(across)).toBe(glyph === '>' ? 1 : -1);
      if (!'^v'.includes(glyph)) continue;
      expect(Math.sign(down)).toBe(glyph === 'v' ? 1 : -1);
      const back = down + (glyph === 'v' ? -1 : 1);
      expect(fish).toContainEqual(expect.objectContaining({ glyph: '0', across, down: back }));
    }
  }
});

it('has hardly a fish left when it is clicked again, but the same rings', () => {
  const left = Array.from({ length: 200 }, (_, seed) => fishIn(marksAt(click(LAKE, seed, 1), 0.7)));
  expect(Math.max(...left)).toBe(1);
  expect(left.filter(Boolean).length).toBeLessThan(100);
  expect(marksAt(click(LAKE, 0, 5), 1).length).toBeGreaterThan(15);
});

it('is over in its time, in characters the map can print', () => {
  for (const seed of SEEDS) {
    const touches = click(LAKE, seed);
    const glyphs = AGES.flatMap((age) => marksAt(touches, age).map(({ glyph }) => glyph));
    for (const glyph of new Set(glyphs)) expect(() => letter(glyph)).not.toThrow();
    expect(touches).toHaveLength(1);
    expect(touches[0]).toMatchObject({ layer: 'water' });
    expect(marksAt([{ ...touches[0]!, seconds: 99 }], touches[0]!.seconds)).toEqual([]);
  }
});

it('hides the fish in a river brown with mud, which says so', () => {
  const at = (mud: number) =>
    splash(groundFrom(LAKE), sceneOf({ zoom: 19.6, mud, chance: () => 0.5 }));
  const [clear, brown] = [at(0), at(0.8)];
  expect(clear.reply).toEqual({ kind: 'water' });
  expect(clear.touches).toHaveLength(1);
  expect(brown.reply).toEqual({ kind: 'water', muddy: true });
  expect(brown.touches[1]!.bubble).toMatchObject({ subject: 'water', mood: 'muddy' });
  for (const age of AGES) expect(fishIn(marksAt([brown.touches[0]!], age))).toBe(0);
});

it('has no fish in a pool that people bathe in, only the rings', () => {
  const ground = groundFrom(LAKE);
  const pool = {
    ...ground,
    feature: { ...ground.feature, kind: GroundKind.pool },
  } as typeof ground;
  for (const seed of SEEDS) {
    const { touches } = splash(
      pool,
      sceneOf({ zoom: 19.6, chance: (tag) => sample(seed, tag, 0) }),
    );
    expect(fishIn(marksAt(touches, 0.5))).toBe(0);
    expect(marksAt(touches, 0.8).length).toBeGreaterThan(0);
  }
});
