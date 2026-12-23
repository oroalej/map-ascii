import { describe, expect, it } from 'vitest';
import { mistAt, mistGlsl, mistPart, TRAIL, type TrailPoint } from './mist';
import { SKY, type Meters } from './sky';

const COLS = 110,
  ROWS = 50;
/** Characters 7 by 12 px large, 1.4 m wide: some 150 by 120 m of water, south of `from`. */
const box = [7, 12] as const;
const step: Meters = [1.4, 2.4];
type Mist = Parameters<typeof mistPart>[1];
const at = (col: number, row: number) => [(col + 0.5) * box[0], (row + 0.5) * box[1]] as const;
const partOf = (col: number, row: number, mist: Mist, from: Meters = [0, 0]) =>
  mistPart(
    {
      site: [col, row],
      at: at(col, row),
      box,
      meters: [from[0] + (col + 0.5) * step[0], from[1] + (row + 0.5) * step[1]],
      step,
    },
    mist,
  );
const picture = (mist: Mist, from?: Meters) =>
  Array.from({ length: ROWS }, (_, row) =>
    Array.from({ length: COLS }, (_, col) => partOf(col, row, mist, from)?.glyph ?? ' ').join(''),
  );
const hidden = (rows: readonly string[]) =>
  rows.join('').replaceAll(' ', '').length / (rows.length * rows[0]!.length);
/** The same over several places, since a bank or two more or less is a lot of one. */
const places: readonly Meters[] = Array.from({ length: 5 }, (_, i) => [i * 977, i * 1433]);
const share = (amount: number) =>
  places.reduce((sum, from) => sum + hidden(picture({ amount }, from)), 0) / places.length;

describe('the banks', () => {
  it('hide most of the water on a thick morning, a fifth on a thin one, and none without mist', () => {
    expect(share(0.75)).toBeGreaterThan(0.58);
    expect(share(0.75)).toBeLessThan(0.78);
    expect(share(0.25)).toBeGreaterThan(0.12);
    expect(share(0.25)).toBeLessThan(0.3);
    expect(share(0.03)).toBeLessThan(0.02);
    expect(share(0)).toBe(0);
  });

  it('lie in rows: what is beside a character is far more like it than what is below', () => {
    const rows = picture({ amount: 0.6 });
    const same = (dx: number, dy: number) => {
      let alike = 0,
        all = 0;
      for (let y = 0; y < ROWS - dy; y++)
        for (let x = 0; x < COLS - dx; x++) {
          if (rows[y]![x] === ' ') continue;
          all++;
          if (rows[y]![x] === rows[y + dy]![x + dx]) alike++;
        }
      return alike / all;
    };
    expect(same(1, 0)).toBeGreaterThan(0.6);
    expect(same(1, 0)).toBeGreaterThan(1.4 * same(0, 1));
  });

  it('thicken from their rims to their middle, and curl round the clear water there', () => {
    const seen = new Map<string, number[]>();
    let beside = 0;
    for (const from of places.slice(0, 2))
      for (let row = 0; row < ROWS; row++)
        for (let col = 0; col < COLS; col++) {
          const part = partOf(col, row, { amount: 0.7 }, from);
          if (part) seen.set(part.glyph, [...(seen.get(part.glyph) ?? []), part.thick]);
          if (part?.glyph === '(' && col)
            beside = Math.max(beside, partOf(col - 1, row, { amount: 0.7 }, from)?.thick ?? 0);
        }
    expect(beside).toBeLessThan(0.45);
    // A lone small "o" would be a person.
    expect([...seen.keys()].sort().join('')).toBe('"\'(),-.=~');
    const mean = (glyph: string) => {
      const all = seen.get(glyph)!;
      return all.reduce((sum, thick) => sum + thick) / all.length;
    };
    const thin = ['.', '-', '~', '='].map(mean);
    expect(thin).toEqual([...thin].sort((a, b) => a - b));
    expect(mean('(')).toBeLessThan(mean('-'));
  });

  it('drift without a jump, even where the sky comes round again', () => {
    const [x, y]: Meters = [1234, 567];
    const there = mistAt([x, y], [0, 0], 0.5);
    expect(mistAt([x + 40, y + 9], [40, 9], 0.5)).toBeCloseTo(there, 6);
    expect(mistAt([x, y], [SKY.wrap, SKY.wrap], 0.5)).toBeCloseTo(there, 6);
    // Half a second of a breeze changes few characters, and only by a step of the ramp.
    const before = picture({ amount: 0.6 }),
      after = picture({ amount: 0.6, offset: [0.4, 0.3] });
    const changed = before
      .join('')
      .split('')
      .filter((glyph, i) => glyph !== after.join('')[i]);
    expect(changed.length / (COLS * ROWS)).toBeLessThan(0.2);
  });
});

describe('the way of the cursor', () => {
  /** Straight across the thickest mist, from 30 to 80 characters, half way down. */
  const row = 25;
  const way = (age: number, older = 0): TrailPoint[] => [
    [...at(30, row), age + older, -21],
    [...at(80, row), age, 21],
  ];
  const across = (trail: TrailPoint[], where = row) =>
    picture({ amount: 1, trail }, [300, 300])[where]!.slice(32, 78);
  const left = (trail: TrailPoint[]) => across(trail).replaceAll(' ', '').length;
  const full = left([]);

  it('opens within a third of a second, stays open and has closed after ten', () => {
    expect(full).toBeGreaterThan(40);
    expect(left(way(TRAIL.open))).toBe(0);
    expect(left(way(TRAIL.hold))).toBe(0);
    expect(across(way(TRAIL.gone))).toBe(across([]));
  });

  it('comes back in wisps, from its older end', () => {
    const half = across(way(6));
    expect(left(way(6))).toBeGreaterThan(0.2 * full);
    expect(left(way(6))).toBeLessThan(0.95 * full);
    // Whole strokes of it, not single characters.
    expect(half.trim().split(/ +/).length).toBeLessThan(8);
    const from = across(way(3, 6));
    const count = (part: string) => part.replaceAll(' ', '').length;
    expect(count(from.slice(0, 23))).toBeGreaterThan(count(from.slice(23)));
  });

  it('piles the mist up beside it, curled over its rim', () => {
    // Two rows off its middle is the first beside it.
    const above = across(way(1), row - 2),
      below = across(way(1), row + 2);
    expect(above).toMatch(/^['" ]+$/);
    expect(below).toMatch(/^[., ]+$/);
    const thick = (trail: TrailPoint[]) =>
      partOf(55, row - 3, { amount: 1, trail }, [300, 300])!.thick;
    expect(thick(way(1))).toBeGreaterThan(thick([]));
    expect(thick(way(TRAIL.gone))).toBe(thick([]));
  });

  it('keeps apart what no way connects', () => {
    const [from, to] = way(1);
    const apart: TrailPoint[] = [from!, [to![0], to![1], to![2], -to![3]]];
    expect(across(apart).slice(15, 30)).toBe(across([]).slice(15, 30));
  });
});

it('looks at no noise and no way in the shader without mist or a way', () => {
  expect(mistGlsl).toContain('float lies = u_mist > 0.0 ? mistAt(meters) : -1.0;');
  expect(mistGlsl).toContain('i < u_trailCount');
  expect(mistGlsl).toContain(`uniform vec4 u_trail[${TRAIL.most}];`);
});
