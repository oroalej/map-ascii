import { expect, it } from 'vitest';
import { RINGS } from '../life/rings';
import { dropsIn, POURS, rainFragment, SPLASHES } from './rain';

const DRIZZLE = 0.18,
  STEADY = 0.47,
  DOWNPOUR = 0.95;
/** The share of the characters of a wide water that rings are over, by how large each is and how many. */
const covered = (rain: number) =>
  POURS.reduce((bare, drops) => {
    const { block, lasts, widest } = drops;
    // Its rim is a character wide, and on the way it is every size once.
    const rim = (2 * Math.PI * (widest / 2)) / RINGS.aspect;
    return bare * (1 - (dropsIn(drops, rain) * lasts * rim) / 2 ** (block[0] + block[1]));
  }, 1);

it('is sparse in a drizzle, and all over the water in a downpour', () => {
  for (const drops of POURS) expect(dropsIn(drops, 0)).toBe(0);
  const [drizzle, steady, downpour] = [DRIZZLE, STEADY, DOWNPOUR].map((rain) => 1 - covered(rain));
  expect(drizzle).toBeGreaterThan(0.005);
  expect(drizzle).toBeLessThan(0.05);
  expect(steady).toBeGreaterThan(2.5 * drizzle!);
  expect(downpour).toBeGreaterThan(1.5 * steady!);
  // With what splashes up between them it is half of it at any moment.
  expect(downpour! + SPLASHES.share[2]).toBeGreaterThan(0.5);
});

it('opens wide rings in a drizzle, and breaks them up as it rains harder', () => {
  const [wide, ...small] = POURS;
  const most = (rain: number) => Math.max(...small.map((drops) => dropsIn(drops, rain)));
  expect(dropsIn(wide!, DRIZZLE)).toBeGreaterThan(2 * most(DRIZZLE));
  expect(most(DOWNPOUR)).toBeGreaterThan(2 * dropsIn(wide!, DOWNPOUR));
  expect(wide!.widest).toBeGreaterThan(Math.max(...small.map(({ widest }) => widest)));
});

it('never cuts a ring off, which would show the blocks they are laid out in', () => {
  for (const { block, widest, lasts } of POURS) {
    // The character that the rim is in, too.
    expect(widest + 0.5).toBeLessThanOrEqual(2 ** (block[0] - 1));
    expect(widest / RINGS.aspect + 0.5).toBeLessThanOrEqual(2 ** (block[1] - 1) + 0.15);
    expect(lasts).toBeLessThan(1);
  }
  // A call for each of them, and the numbers as GLSL has them.
  expect(rainFragment.match(/^ {2}rings\(at/gm)).toHaveLength(POURS.length);
});
