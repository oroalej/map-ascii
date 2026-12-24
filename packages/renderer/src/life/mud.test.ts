import { expect, it } from 'vitest';
import { MUD, openMud, stepMud, type Mud } from './mud';
import { SHOWERS } from './showers';

const after = (was: Mud | undefined, rain: number, seconds: number, shower = 3) => {
  let mud = was;
  for (let i = 0; i < seconds * 10; i++) mud = stepMud(mud, rain, 0.1, shower);
  return mud!;
};

it('softens in the rain and dries again, which takes longer', () => {
  const dry: Mud = { level: 0, shower: 0 };
  expect(after(dry, 1, MUD.rises / 2).level).toBeCloseTo(0.5, 1);
  const soft = after(dry, 1, MUD.rises + 1);
  expect(soft).toEqual({ level: 1, shower: 3 });
  // The next shower's slot of time says nothing as long as it doesn't rain.
  const later = after(soft, 0, MUD.dries / 2, 4);
  expect(later.level).toBeCloseTo(0.5, 1);
  expect(later.shower).toBe(3);
  expect(after(later, 0, MUD.dries, 4).level).toBe(0);
  // Drizzle takes its time, and the last drops do nothing.
  expect(after(dry, 0.5, MUD.rises).level).toBeCloseTo(0.5, 1);
  expect(after(dry, 0.05, MUD.rises).level).toBe(0);
});

it('is neither made nor dried by a drizzle', () => {
  expect(after({ level: 0.4, shower: 2 }, 0.2, 60)).toEqual({ level: 0.4, shower: 2 });
});

it('is the very same while it is dry', () => {
  const dry: Mud = { level: 0, shower: 0 };
  expect(stepMud(dry, 0, 1, 9)).toBe(dry);
});

it('opens as it would be by then', () => {
  expect(stepMud(undefined, 1, 0, 3)).toEqual({ level: 1, shower: 3 });
  expect(stepMud(undefined, 0, 0, 3).level).toBe(0);
  const now = 100 * SHOWERS.slot;
  expect(openMud([], now).level).toBe(0);
  const last = { from: now - 300, to: now - MUD.dries / 4 };
  const mud = openMud([{ from: now - 2000, to: now - 1700 }, last, { from: now + 5, to: now + 9 }], now); // prettier-ignore
  expect(mud).toEqual({ level: 0.75, shower: 99 });
  expect(openMud([{ from: now - 2000, to: now - 1700 }], now).level).toBe(0);
});
