import type { HistoryScene, SceneAct } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { LETTERS } from '../shaders/ascii';
import { play } from './play';
import { On, Stage } from './stage';

/** A stage of characters 2 m wide and 4 m high; a place is where it is in meters, by 1/1000. */
function staged(acts: SceneAct[], time: number, { cols = 160, rows = 70 } = {}) {
  const stage = new Stage();
  const project = (lng: number, lat: number) => [lng * 500, lat * 250] as const;
  const scene: HistoryScene = { still: 5, acts };
  play(stage, { cols, rows, wide: 2, tall: 4, base: [0, 0], project }, scene, time, false);
  const glyphs = Array.from({ length: cols * rows }, (_, i) => {
    const mark = stage.marks[i * 4 + 3]!;
    return mark ? LETTERS[mark - 1]! : ' ';
  });
  const lines = Array.from({ length: rows }, (_, row) =>
    glyphs.slice(row * cols, (row + 1) * cols).join(''),
  );
  return { stage, lines, count: (glyph: string) => glyphs.filter((g) => g === glyph).length };
}
const MIDDLE = [0.16, 0.14] as const;
/** What a flame looks like as it flickers. */
const FLAMES = "*+'%";

describe('lights', () => {
  const candles: SceneAct = {
    kind: 'lights',
    at: MIDDLE,
    radius: 100,
    of: 'candles',
    count: 15,
    seconds: 10,
    ring: true,
  };
  it('lights every candle, one after the other', () => {
    const flames = (act: SceneAct, time: number) => {
      const { count } = staged([act], time);
      return [...FLAMES].reduce((sum, glyph) => sum + count(glyph), 0);
    };
    const lit = [0, 3, 6, 12].map((time) => flames(candles, time));
    expect(lit[0]).toBe(0);
    expect(lit[1]).toBeGreaterThan(0);
    expect(lit[2]).toBeGreaterThan(lit[1]!);
    expect(lit[2]).toBeLessThan(15);
    expect(lit[3]).toBe(15);
    expect(flames({ ...candles, out: true }, 12)).toBe(0);
  });
  it('lights the ground round a lamp from the start', () => {
    const lamp: SceneAct = { ...candles, of: 'lamps', ring: false, radius: 1, count: 1 };
    const { stage, count } = staged([lamp], 3);
    expect(count('*')).toBe(1);
    // Far more characters than the one it stands on are lit.
    const lit = Array.from(stage.light).filter((value, i) => i % 4 === 3 && value > 0);
    expect(lit.length).toBeGreaterThan(20);
    expect(staged([lamp], 9).lines).toEqual(staged([lamp], 3).lines);
  });
  it('lights windows on roofs only', () => {
    const windows: SceneAct = { ...candles, of: 'windows', ring: false, count: 40 };
    const { stage, count } = staged([windows], 12);
    expect(count('#')).toBeGreaterThan(40);
    stage.rules.forEach((rule, i) => {
      if (stage.marks[i * 4 + 3]) expect(rule).toBe(On.lit | On.roofs);
    });
  });
});

it('shows the same picture for the same time, whatever came before', () => {
  const acts: SceneAct[] = [
    { kind: 'shower', at: MIDDLE, radius: 80, of: 'petals' },
    { kind: 'lights', at: [0.25, 0.2], radius: 60, of: 'candles', count: 9, seconds: 4 },
  ];
  staged(acts, 3);
  const once = staged(acts, 7).lines;
  staged(acts, 21);
  expect(staged(acts, 7).lines).toEqual(once);
  expect(staged(acts, 7.6).lines).not.toEqual(once);
});
