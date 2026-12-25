import { describe, expect, it } from 'vitest';
import type { BuildingStage, WorksThing } from '../life/street-works';
import { buildingColors, siteStamp } from './construction';
import { Role, type Stamp } from './stamps';

/** The size of a character, m, at zoom 18, 19, 20 and 21. */
const ZOOMS = [[1.74, 3.19], [1.02, 1.6], [0.51, 0.87], [0.29, 0.47]] as const; // prettier-ignore
const [, MID, NEAR] = ZOOMS;
const LOT: WorksThing = { kind: 'lot', length: 28, width: 23, gate: 9 };
const building = (stage: BuildingStage, floors = 1, amount = 0.6): WorksThing => ({
  ...{ kind: 'building', length: 20, width: 14, look: 0 },
  ...{ stage, amount, high: floors * 3.2 },
});

/** Every character it draws: its column, row, role and glyph. */
const cellsOf = ({ cols, rows, cells }: Stamp) =>
  Array.from({ length: cols * rows }, (_, i) => ({
    ...{ col: i % cols, row: Math.floor(i / cols) },
    ...{ glyph: String.fromCharCode(cells[i * 2]!), role: cells[i * 2 + 1]! },
  })).filter(({ role }) => role > Role.clear);
const span = (values: number[]) => Math.max(...values) - Math.min(...values) + 1;

describe('what is fenced off', () => {
  it('is as large as it really is, whichever way the street goes', () => {
    for (const size of ZOOMS)
      for (const [angle, wide, tall] of [
        [0, 28, 23],
        [Math.PI / 2, 23, 28],
      ] as const) {
        // prettier-ignore
        const cells = cellsOf(siteStamp(LOT, angle, size));
        expect(Math.abs(span(cells.map(({ col }) => col)) - wide / size[0])).toBeLessThanOrEqual(2);
        expect(Math.abs(span(cells.map(({ row }) => row)) - tall / size[1])).toBeLessThanOrEqual(2);
      }
  });

  it('has a fence all round, but for its gate on the side of the street', () => {
    const fence = cellsOf(siteStamp(LOT, 0, NEAR)).filter(({ role }) => role === Role.accent);
    const rows = fence.map(({ row }) => row);
    const gaps = [Math.min(...rows), Math.max(...rows)].map((at) => {
      const cols = fence.filter(({ row }) => Math.abs(row - at) <= 1).map(({ col }) => col);
      return Math.max(...[...cols].sort((a, b) => a - b).map((col, i, all) => col - (all[i - 1] ?? col))); // prettier-ignore
    });
    expect(gaps[0]).toBeGreaterThan(8);
    expect(gaps[1]).toBe(1);
  });
});

describe('a building going up', () => {
  const STAGES = ['clear', 'pit', 'columns', 'deck', 'steel', 'slab', 'rafters', 'sheets', 'done'] as const; // prettier-ignore
  const floorsOf = (stage: BuildingStage) => (['clear', 'pit'].includes(stage) ? 0 : 1);

  it('can be told apart at each stage, from near and far', () => {
    for (const size of ZOOMS) {
      const looks = STAGES.map((stage) => {
        const colors = buildingColors(building(stage));
        const count = new Map<string, number>();
        for (const { glyph, role } of cellsOf(
          siteStamp(building(stage, floorsOf(stage)), 0, size),
        )) {
          const color =
            role === Role.accent ? colors[1] : role >= Role.crown ? colors[2] : colors[0];
          const key = `${glyph}${role}${color}`;
          count.set(key, (count.get(key) ?? 0) + 1);
        }
        return count;
      });
      // At least a fifth of all characters differ between any two.
      for (const [i, a] of looks.entries())
        for (const [j, b] of looks.entries()) {
          if (j <= i) continue;
          const total = [...a.values(), ...b.values()].reduce((sum, n) => sum + n, 0);
          const same = [...a].reduce((sum, [key, n]) => sum + Math.min(n, b.get(key) ?? 0), 0);
          expect((2 * same) / total, `${STAGES[i]} and ${STAGES[j]}`).toBeLessThan(0.8);
        }
    }
  });

  it('shows more of its wall with every floor, down and to the right', () => {
    for (const size of [MID, NEAR]) {
      const walls = [0, 1, 2, 3, 4].map((floors) => {
        const cells = cellsOf(siteStamp(building('columns', floors), 0, size));
        const wall = cells.filter(({ role, glyph }) => role === Role.wall && '#"'.includes(glyph));
        const top = cells.filter(({ role }) => role === Role.accent);
        if (wall.length)
          expect(Math.max(...wall.map(({ row }) => row))).toBeGreaterThan(Math.max(...top.map(({ row }) => row))); // prettier-ignore
        return new Set(wall.map(({ row }) => row)).size && wall.length;
      });
      expect(walls[0]).toBe(0);
      for (const [i, wall] of walls.entries()) if (i) expect(wall).toBeGreaterThan(walls[i - 1]!);
    }
  });

  it('gets further with the work of the day', () => {
    for (const stage of [
      'clear',
      'pit',
      'columns',
      'deck',
      'steel',
      'slab',
      'rafters',
      'sheets',
    ] as const) {
      const [early, late] = [0.2, 0.8].map((amount) =>
        JSON.stringify(cellsOf(siteStamp(building(stage, floorsOf(stage), amount), 0, MID))),
      );
      expect(early, stage).not.toBe(late);
    }
  });
});
