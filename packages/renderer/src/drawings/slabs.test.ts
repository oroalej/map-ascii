import { describe, expect, it } from 'vitest';
import { isSlab, slabStamp } from './slabs';
import { Role, type Stamp } from './stamps';

const CELL = [0.4, 0.7] as const;
const lane = { length: 18, width: 2.8 };
const textOf = ({ cols, rows, cells }: Stamp) =>
  Array.from({ length: rows }, (_, row) =>
    Array.from({ length: cols }, (_, col) => {
      const at = 2 * (row * cols + col);
      return cells[at + 1] === Role.none ? ' ' : String.fromCharCode(cells[at]!);
    }).join(''),
  );

describe('a lane of new concrete', () => {
  it('fills its lane, whichever way the street goes, and nothing beside it', () => {
    for (const angle of [0, 0.4, Math.PI / 2, 2.5]) {
      const stamp = slabStamp({ kind: 'slab', ...lane, amount: 1 }, angle, CELL);
      const filled = textOf(stamp).join('').replaceAll(' ', '').length * CELL[0] * CELL[1];
      expect(filled).toBeGreaterThan(0.85 * 18 * 2.8);
      expect(filled).toBeLessThan(1.15 * 18 * 2.8);
    }
  });

  it('has a joint after each slab once they are cut, across the lane', () => {
    const cut = textOf(slabStamp({ kind: 'slab', ...lane, amount: 1, look: 1 }, 0, CELL));
    const middle = cut[Math.floor(cut.length / 2)]!;
    const joints = [...middle].flatMap((glyph, i) => (glyph === '|' ? [i * CELL[0]] : []));
    expect(joints).toHaveLength(3);
    expect(joints[1]! - joints[0]!).toBeCloseTo(4.5, 0);
    const poured = slabStamp({ kind: 'slab', ...lane, amount: 0 }, 0, CELL);
    expect(textOf(poured).join('')).not.toContain('|');
  });

  it('is smooth while it is wet, and rough once it is dry', () => {
    const share = (amount: number) => {
      const all = textOf(slabStamp({ kind: 'slab', ...lane, amount }, 0, CELL)).join('');
      return all.replaceAll(/[^=]/g, '').length / all.trim().length;
    };
    expect(share(0)).toBeGreaterThan(0.9);
    expect(share(0.5)).toBeGreaterThan(0.3);
    expect(share(0.5)).toBeLessThan(0.7);
    expect(share(1)).toBe(0);
  });

  it('shows the paw prints of a dog close up', () => {
    const paws = (wide: number) =>
      textOf(slabStamp({ kind: 'slab', ...lane, look: 3 }, 0, [wide, wide * 1.75]))
        .join('')
        .replaceAll(/[^"]/g, '').length;
    expect(paws(0.25)).toBe(9);
    expect(paws(0.8)).toBe(0);
  });

  it('is told apart from the steel, the gravel and the old slabs', () => {
    const all = (['rubble', 'bed', 'mesh'] as const).map((kind) =>
      textOf(slabStamp({ kind, ...lane }, 0, CELL)).join(''),
    );
    expect(all[0]).toMatch(/[%#&]/);
    expect(all[1]).not.toMatch(/[%#&=+|-]/);
    expect(all[2]).toMatch(/\+/);
    expect(isSlab('cone')).toBe(false);
  });
});
