import type { HistoryPosition, SceneAct } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { LETTERS } from '../shaders/ascii';
import { lightning } from './lightning';
import { play } from './play';
import { On, Stage, type StageView } from './stage';

const [COLS, ROWS] = [120, 60];
/** Characters of 1.5 by 3 m, and a degree is a meter from the middle: the tests think in meters. */
const VIEW: StageView = {
  cols: COLS,
  rows: ROWS,
  wide: 1.5,
  tall: 3,
  base: [0, 0],
  project: (x, y) => [COLS / 2 + x / 1.5, ROWS / 2 - y / 3],
};
function played(acts: SceneAct[], time: number, still = false) {
  const stage = new Stage();
  play(stage, VIEW, { still: time, acts }, time, still);
  const cells = [];
  for (let i = 0; i < COLS * ROWS; i++) {
    const mark = stage.marks[i * 4 + 3]!;
    // A blank keeps the ground clear; it isn't something one sees.
    if (!mark || LETTERS[mark - 1] === ' ') continue;
    const x = ((i % COLS) + 0.5 - COLS / 2) * 1.5;
    cells.push({ x, glyph: LETTERS[mark - 1]!, rule: stage.rules[i]! });
  }
  return { stage, cells };
}
const middleOf = (cells: readonly { x: number }[]) =>
  cells.reduce((sum, { x }) => sum + x, 0) / cells.length;

describe('drive', () => {
  it.each(['tricycle', 'motorcycle', 'bicycle'] as const)('takes a %s down the street', (craft) => {
    const path: HistoryPosition[] = [
      [-60, 0],
      [60, 0],
    ];
    const [early, late] = [4, 9].map((time) => played([{ kind: 'drive', craft, path, count: 1, speed: 10 }], time).cells); // prettier-ignore
    expect(early!.length).toBeGreaterThan(8);
    expect(middleOf(late!) - middleOf(early!)).toBeCloseTo(50, -1);
  });
});

describe('bunting', () => {
  it('hangs its flags between the ends of its string, and they flutter', () => {
    const act: SceneAct = { kind: 'bunting', strings: [[[-40, 10], [40, 10]]] }; // prettier-ignore
    const [now, then] = [2, 2.3].map((time) => played([act], time).cells);
    expect(Math.min(...now!.map(({ x }) => x))).toBeGreaterThan(-43);
    expect(Math.max(...now!.map(({ x }) => x))).toBeLessThan(43);
    expect(now!.filter(({ glyph }) => glyph === '#').length).toBeGreaterThan(30);
    const drawn = (cells: typeof now) => cells!.map(({ glyph }) => glyph).join('');
    expect(drawn(now)).not.toBe(drawn(then));
  });
});

describe('lights', () => {
  it('goes dark block by block in a power cut', () => {
    const cut = { at: 2, seconds: 4, toward: 90 };
    const act: SceneAct = { kind: 'lights', of: 'windows', at: [0, 0], radius: 80, count: 80, seconds: 0.5, cut }; // prettier-ignore
    const [before, during, dark] = [1.9, 4, 8].map((time) => played([act], time).cells);
    expect(during!.length).toBeLessThan(before!.length);
    // It goes out toward the east, so what is left of it is there.
    expect(middleOf(during!)).toBeGreaterThan(middleOf(before!) + 10);
    expect(dark).toEqual([]);
  });
});

describe('flood', () => {
  it('brings everyone from a roof to the boat, one after the other', () => {
    const along: HistoryPosition[] = [
      [-85, 85],
      [-85, -85],
    ];
    const act: SceneAct = { kind: 'flood', along, reach: 60, seconds: 1, rescues: [{ roof: [20, 0], boat: [70, 0], from: 3 }] }; // prettier-ignore
    // The water doesn't come as far as that roof: whatever stands there are people.
    const waiting = (time: number) =>
      played([act], time).cells.filter(({ x, rule }) => Math.abs(x - 20) < 12 && !(rule & On.water)).length; // prettier-ignore
    const counts = [2, 5, 8, 14].map(waiting);
    expect(counts[1]).toBeLessThan(counts[0]!);
    expect(counts[2]).toBeLessThan(counts[1]!);
    expect(counts[3]).toBe(0);
  });
});

describe('trees', () => {
  it('come down once, and stay where they fell', () => {
    const act: SceneAct = { kind: 'trees', of: 'palms', spots: [[0, 0]], winds: [{ from: 0, toward: 90, strength: 1 }], falls: { count: 1, from: 3, every: 1 } }; // prettier-ignore
    const [up, down, later] = [2, 6, 40].map((time) => middleOf(played([act], time).cells));
    expect(down! - up!).toBeGreaterThan(4);
    expect(Math.abs(later! - down!)).toBeLessThan(2);
  });
});

describe('lightning', () => {
  it('never comes twice within 4 s, and not at all for whoever wants no motion', () => {
    for (let seed = 0; seed < 6; seed++) {
      const flashes: number[] = [];
      for (let time = 0, lit = false; time < 90; time += 0.05) {
        const stage = new Stage();
        stage.open({ ...VIEW, cols: 40, rows: 20 }, time, 0.5, false);
        const before = stage.light.slice();
        lightning(stage, time, seed);
        const bright = stage.light.some((value, i) => value > before[i]! + 1);
        if (bright && !lit) flashes.push(time);
        lit = bright;
      }
      expect(flashes.length).toBeGreaterThan(5);
      flashes.slice(1).forEach((time, i) => expect(time - flashes[i]!).toBeGreaterThan(4));
    }
    const storm: SceneAct = { kind: 'storm', strength: 1, toward: 200 };
    const [moving, still] = [false, true].map(
      (calm) =>
        Array.from({ length: 24 }, (_, i) => played([storm], i / 2, calm).stage.light).filter(
          (light) => light.some((value, i) => i % 4 < 3 && value > 0 && value !== light[i % 4]),
        ).length,
    );
    expect(moving).toBeGreaterThan(0);
    expect(still).toBe(0);
  });
});
