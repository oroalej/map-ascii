import { describe, expect, it } from 'vitest';
import { charScale, INK } from './ink';
import { ROOF_LETTERS, roofType } from './roof-letters';

/** Metres a CSS px covers at a zoom, at the equator. */
const metres = (zoom: number) => 40_075_017 / (256 * 2 ** zoom);
const at = (zoom: number) => {
  const target = INK.char.size[0] * charScale(zoom) * ROOF_LETTERS.size;
  return { target, type: roofType(target, metres(zoom)) };
};

describe('roof letters', () => {
  it('stay readable and never get large, whatever the zoom', () => {
    for (let zoom = 15; zoom <= 22; zoom += 0.01) {
      const { target, type } = at(zoom);
      const px = type.wide.map((m) => m / metres(zoom)) as [number, number];
      const shown = type.next < 0.5 ? px[0] : px[1];
      const reach = Math.sqrt(ROOF_LETTERS.step) * 1.001;
      expect(shown).toBeGreaterThan((target / reach) * 0.96);
      expect(shown).toBeLessThan(target * reach);
      expect(shown).toBeGreaterThan(6.5);
      expect(shown).toBeLessThan(16);
    }
  });

  it('are larger close in than far out', () => {
    expect(at(20).target).toBeGreaterThan(at(16).target * 1.3);
  });

  it('stand still on the roof between sizes, and hand over without a jump', () => {
    let last = at(17).type;
    let changes = 0;
    for (let zoom = 17; zoom <= 19; zoom += 0.002) {
      const { type } = at(zoom);
      if (type.wide[0] !== last.wide[0]) {
        // The next size had all come in, and carries on as this one.
        expect(type.wide[0]).toBeCloseTo(last.wide[1], 10);
        expect(last.next).toBeGreaterThan(0.95);
        expect(type.next).toBe(0);
        changes++;
      } else expect(type.next).toBeGreaterThanOrEqual(last.next);
      last = type;
    }
    expect(changes).toBeGreaterThanOrEqual(2);
  });
});
