import { describe, expect, it } from 'vitest';
import { drawProcedural } from '../glyphs/atlas';
import { MAX_GLYPHS } from '../glyphs/select';
import { mapGlyphs, themes } from '../theme';
import { craftStamp } from '../drawings/stamps';
import {
  walkFlap,
  FIGURE_HAIR,
  FIGURE_MASTERS,
  figureGlyph,
  figureInk,
  figurePixels,
  FIGURE_TONE,
} from './people';
import { FINE_PLANS, lookOf } from './vehicle-plans';
import { VEHICLES, type CraftType } from './vehicles';

/** A thin part, a small letter, has something ahead of it. */
const LETTERS = /^[BRGVQHTDALWEPIXKOYZCFNJsrzxnvhoedm.]*[A-Z.]$/;

describe('close-up plans', () => {
  it('gives every craft a rectangular plan of known letters, about twice as fine', () => {
    for (const craft of Object.keys(VEHICLES) as CraftType[]) {
      const spec = VEHICLES[craft];
      expect(spec.fine, craft).toBeDefined();
      for (const plan of spec.fine!) {
        const width = plan[0]!.length;
        for (const row of plan) {
          expect(row, craft).toMatch(LETTERS);
          expect(row.length, `${craft} ${row}`).toBe(width);
        }
        expect(width, craft).toBeGreaterThanOrEqual(spec.plan[0]!.length * 1.5);
        expect(plan.length, craft).toBeGreaterThanOrEqual(spec.plan.length * 1.3);
      }
    }
    expect(Object.keys(FINE_PLANS).sort()).toEqual(Object.keys(VEHICLES).sort());
  });
});

describe('individual looks', () => {
  it('keeps every craft variant at its dimensions', () => {
    for (const craft of Object.keys(VEHICLES) as CraftType[]) {
      const plans = VEHICLES[craft].fine!;
      for (const plan of plans) {
        expect(plan[0]!.length).toBe(plans[0]![0]!.length);
        expect(plan.length).toBe(plans[0]!.length);
      }
    }
  });

  it('varies cars, trucks, jeepneys and motorcycles from their identity', () => {
    for (const [craft, count] of [
      ['car', 5],
      ['truck', 6],
      ['jeepney', 3],
      ['motorcycle', 2],
    ] as const) {
      const looks = new Set<string>();
      for (let id = 1; id < 200; id++)
        looks.add(craftStamp(craft, lookOf(id), 0, [0.1, 0.1]).cells.join());
      expect(looks.size, craft).toBe(count);
    }
  });
});

describe('figures in close-up', () => {
  const figures = ['adult', 'child', 'rower', 'seated'] as const;
  const inks = (rows: readonly string[]) => new Set(rows.join(''));

  it('has hair at every size', () => {
    for (const figure of figures)
      for (const rows of Object.values(FIGURE_MASTERS[figure]))
        expect(inks(rows).has('h'), figure).toBe(true);
    // Umbrellas and props have no hair of their own.
    for (const rows of Object.values(FIGURE_MASTERS.umbrella))
      expect(inks(rows).has('h')).toBe(false);
  });

  it('draws a true large adult, not the small one doubled', () => {
    const rows = FIGURE_MASTERS.adult[20]!;
    expect(rows).toHaveLength(20);
    for (const row of rows) expect(row).toHaveLength(20);
    const doubledRows = FIGURE_MASTERS.adult[10]!.flatMap((row) => {
      const wide = [...row].map((c) => c + c).join('');
      return [wide, wide];
    });
    expect(rows.join('')).not.toBe(doubledRows.join(''));
    // Turned half round it is itself, as every walking figure is.
    expect([...rows].reverse().map((r) => [...r].reverse().join(''))).toEqual([...rows]);
  });

  it('puts hair in its own coverage band in the atlas', () => {
    const w = 10;
    const h = 18;
    const data = new Uint8Array(w * h * 4);
    const slot = { data, stride: w * 2, x0: 0, y0: 0, w, h };
    for (const at of [0, 1, 2, 3] as const)
      drawProcedural(
        { ...slot, x0: (at & 1) * w, y0: (at >> 1) * h, stride: w * 2 },
        figureGlyph('adult', false, 0, { slice: at }),
      );
    const seen = new Set(data);
    expect(seen.has(FIGURE_HAIR)).toBe(true);
    expect(seen.has(FIGURE_TONE)).toBe(true);
    expect(seen.has(255)).toBe(true);
    const pixel = figurePixels({ figure: 'adult', across: false, frame: 0 }, 20);
    expect(pixel(9, 9)).toBe('h');
  });

  it('reads the same ink through figureInk as the master holds', () => {
    expect(figureInk('adult', 0, 0.5, 0.5, 10)).toBe('h');
  });
});

it('stays within the glyph table in both themes', () => {
  for (const theme of Object.values(themes))
    expect(mapGlyphs(theme).length).toBeLessThanOrEqual(MAX_GLYPHS);
});

describe('walk cycle', () => {
  const stride = 0.7;

  it('goes through four phases, flipping feet where it always did', () => {
    const phases: number[] = [];
    for (let walked = 0; walked < stride * 4; walked += stride / 2)
      phases.push(walkFlap(walked + 0.001, stride));
    expect(phases.slice(0, 4)).toEqual([0, 2, 1, 3]);
    expect(phases.slice(4)).toEqual([0, 2, 1, 3]);
    for (let walked = 0; walked < 10; walked += 0.013) {
      const before = Math.floor(walked / stride) & 1;
      expect(walkFlap(walked, stride) & 1).toBe(before);
      const started = (Math.floor(walked / stride) + 1) & 1;
      expect(walkFlap(walked, stride, 1) & 1).toBe(started);
    }
  });
});
