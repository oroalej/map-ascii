import { expect, it } from 'vitest';
import { sample } from '../life/random';
import { type Shows, Together } from './calm';
import { Flashes, type Seen } from './testing';

const gray = (level: number) => Math.round(level * 255) * 0x010101;

it('gets no place brighter more than twice a second, whatever it is told, with or without gaps', () => {
  let held = 0;
  for (let seed = 0; seed < 1500; seed++) {
    const [together, flashes] = [new Together(), new Flashes()];
    const dice = (frame: number, tag: number) => sample(seed, frame, tag);
    // Some jump, some creep, and in half of them there is nothing now and then.
    const [step, gaps] = [0.05 + 0.6 * dice(0, 1), seed % 2 ? 0.25 : 0];
    let level = dice(0, 2);
    for (let frame = 0; frame < 80; frame++) {
      const seen: Seen[] = [];
      level = Math.min(1, Math.max(0, level + step * (2 * dice(frame, 3) - 1)));
      const put = dice(frame, 4) >= gaps;
      if (put) together.put(3, -5, '#', gray(level), true);
      together.show(1, frame / 12, 0, (spot) => seen.push(spot));
      if (put && seen[0]?.color !== gray(level)) held++;
      flashes.see(seen, frame / 12);
    }
    expect(flashes.worst, `${seed}`).toBeLessThanOrEqual(2);
  }
  expect(held).toBeGreaterThan(1000);
});

it('shows one character to a place, the last that was put there, and nothing it was not told', () => {
  const together = new Together();
  const shown = () => {
    const all: (Shows & { col: number; row: number })[] = [];
    together.show(1, 5, 0, (spot) => all.push(spot));
    return all.map(({ glyph, col, row }) => `${glyph} ${col} ${row}`);
  };
  together.put(1, -2, 'a', 1, false);
  together.put(1, -2, 'b', 1, false);
  together.put(-1, 2, 'c', 1, false);
  expect(shown()).toEqual(['b 1 -2', 'c -1 2']);
  expect(shown()).toEqual([]);
});

it('starts over where the clock is set back', () => {
  const together = new Together();
  const at = (time: number, level: number) => {
    let color: number | undefined;
    together.put(0, 0, '#', gray(level), true);
    together.show(1, time, 0, (spot) => (color = spot.color));
    return color;
  };
  for (const [i, level] of [0, 1, 0, 1, 0].entries()) at(500 + i / 10, level);
  expect(at(500.5, 1)).toBe(gray(0));
  expect(at(3, 1)).toBe(gray(1));
});
