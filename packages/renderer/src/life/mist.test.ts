import { describe, expect, it } from 'vitest';
import {
  BANKS,
  FOG_BANKS,
  fogFrom,
  LOW,
  mistAt,
  mistGlsl,
  mistPart,
  TRAIL,
  type TrailPoint,
} from './mist';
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

  it('lie in rows: beside a character of it there is more of it far more often than below', () => {
    const rows = picture({ amount: 0.6 });
    const same = (dx: number, dy: number) => {
      let alike = 0,
        all = 0;
      for (let y = 0; y < ROWS - dy; y++)
        for (let x = 0; x < COLS - dx; x++) {
          if (rows[y]![x] === ' ') continue;
          all++;
          if (rows[y + dy]![x + dx] !== ' ') alike++;
        }
      return alike / all;
    };
    const gone = (dx: number, dy: number) => 1 - same(dx, dy);
    expect(same(1, 0)).toBeGreaterThan(0.75);
    expect(gone(0, 1)).toBeGreaterThan(1.2 * gone(1, 0));
  });

  it('rise and sink across their rows, which are never ruled like a page', () => {
    const rows = picture({ amount: 0.6 });
    const runs = rows.flatMap((row) => row.match(/([-~=])\1*/g) ?? []).map(({ length }) => length);
    expect(Math.max(...runs)).toBeLessThan(16);
    const low = rows.join('').match(/[.,]/g)!.length,
      high = rows.join('').match(/['"]/g)!.length;
    expect(low).toBeGreaterThan(100);
    expect(high).toBeGreaterThan(100);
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
    expect([...seen.keys()].sort().join('')).toBe('"\'(),-.=_~');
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

describe('the fog over the fields', () => {
  const lay = FOG_BANKS;
  /** More places than on the water, since its banks are larger. */
  const fields: readonly Meters[] = Array.from({ length: 12 }, (_, i) => [i * 977, i * 1433]);
  const covered = (amount: number, low = 1) =>
    fields.reduce((sum, from) => sum + hidden(picture({ amount, lay, low }, from)), 0) /
    fields.length;

  it('hides most of the fields on a thick morning, and burns off to nothing', () => {
    const shares = [0.72, 0.45, 0.2, 0.03, 0].map((amount) => covered(amount));
    expect(shares[0]).toBeGreaterThan(0.65);
    expect(shares[0]).toBeLessThan(0.92);
    expect(shares[1]).toBeGreaterThan(0.4);
    expect(shares[1]).toBeLessThan(0.7);
    expect(shares[2]).toBeGreaterThan(0.15);
    expect(shares[2]).toBeLessThan(0.45);
    expect(shares[3]).toBeLessThan(0.05);
    expect(shares[4]).toBe(0);
  });

  it('thins toward the edge of low ground, where it goes first', () => {
    expect(covered(0.45, 0.5)).toBeLessThan(0.8 * covered(0.45));
  });

  it('opens in holes that only grow: what is still hidden was so before', () => {
    const [before, after] = [0.6, 0.3].map((amount) => picture({ amount, lay }, [977, 1433]));
    expect(hidden(after!)).toBeGreaterThan(0.05);
    const fresh = after!
      .join('')
      .split('')
      .filter((glyph, i) => glyph !== ' ' && before!.join('')[i] === ' ');
    expect(fresh).toEqual([]);
  });

  it('is of the same characters, and creeps without a jump where the sky comes round again', () => {
    const glyphs = new Set(picture({ amount: 0.6, lay }, [977, 1433]).join('').replaceAll(' ', ''));
    expect([...glyphs].filter((glyph) => !'"\'(),-.=_~'.includes(glyph))).toEqual([]);
    const there = mistAt([1234, 567], [0, 0], 0.5, lay);
    expect(mistAt([1234, 567], [SKY.wrap, SKY.wrap], 0.5, lay)).toBeCloseTo(there, 6);
  });

  it('gives way to the cursor as the river’s does', () => {
    const way = (age: number): TrailPoint[] => [
      [...at(30, 25), age, -21],
      [...at(80, 25), age, 21],
    ];
    const across = (trail: TrailPoint[]) =>
      picture({ amount: 1, trail, lay }, [300, 300])[25]!.slice(32, 78);
    const left = (trail: TrailPoint[]) => across(trail).replaceAll(' ', '').length;
    expect(left([])).toBeGreaterThan(30);
    expect(left(way(TRAIL.open))).toBe(0);
    expect(across(way(TRAIL.gone))).toBe(across([]));
  });

  it('is only its banks from afar, and none from farther still', () => {
    expect(fogFrom(0.5)).toEqual({ lay, left: 1, reach: LOW.most * 0.5 });
    expect(fogFrom(3)).toMatchObject({ lay, left: 1, reach: LOW.reach });
    expect(fogFrom(8).left).toBe(1);
    expect(fogFrom(8).lay.share).toBeGreaterThan(lay.share);
    expect(fogFrom(12).left).toBeLessThan(0.5);
    expect(fogFrom(20).left).toBe(0);
  });
});

it('looks at no noise and no way in the shader without mist or a way', () => {
  for (const glsl of [mistGlsl(BANKS), mistGlsl(FOG_BANKS)]) {
    expect(glsl).toContain('float lies = u_mist > 0.0 ? mistAt(meters) : -1.0;');
    expect(glsl).toContain('i < u_trailCount');
    expect(glsl).toContain(`uniform vec4 u_trail[${TRAIL.most}];`);
  }
});
