import { expect, it } from 'vitest';
import { chipLift } from './follow-chip';

const chip = { left: 400, right: 700, top: 600, bottom: 630 };

it('stays put beside obstacles, hidden ones, and ones far above', () => {
  expect(chipLift(chip, [])).toBe(0);
  expect(chipLift(chip, [{ left: 12, right: 380, top: 400, bottom: 700 }])).toBe(0);
  expect(chipLift(chip, [{ left: 0, right: 0, top: 0, bottom: 0 }])).toBe(0);
  expect(chipLift(chip, [{ left: 400, right: 700, top: 100, bottom: 130 }])).toBe(0);
});

it('clears an obstacle, and then the one stacked on it', () => {
  const card = { left: 300, right: 800, top: 500, bottom: 640 };
  const resume = { left: 500, right: 600, top: 460, bottom: 492 };
  expect(chipLift(chip, [card])).toBe(138);
  expect(chipLift(chip, [resume, card])).toBe(178);
});
