import { expect, it } from 'vitest';
import { BankKind } from '../life/river-look';
import { bankKind } from './bank-kinds';

/** How often each kind comes, 0-1, along so many banks with the same bend. */
const shares = (bend: number) => {
  const found = [0, 0, 0, 0];
  for (let i = 0; i < 4000; i++) found[bankKind(bend, i * 37, (i % 61) * 53)]! += 1 / 4000;
  return found;
};

it('cuts the outer side of a sharp bend steep, and never the inner one', () => {
  expect(shares(-1)[BankKind.cut]).toBeCloseTo(1);
  const inner = shares(1);
  expect(inner[BankKind.cut]! + inner[BankKind.stone]!).toBe(0);
  expect(inner[BankKind.grass]).toBeGreaterThan(0.2);
  expect(inner[BankKind.earth]).toBeGreaterThan(0.2);
});

it('has all four in turn along a straight river, grass more than any other', () => {
  const straight = shares(0);
  for (const share of straight) expect(share).toBeGreaterThan(0.03);
  expect(Math.max(...straight)).toBe(straight[BankKind.grass]);
});

it('stays the same for tens of meters', () => {
  let changes = 0;
  for (let x = 0; x < 6000; x += 5) if (bankKind(0, x, 40) !== bankKind(0, x + 5, 40)) changes++;
  expect(changes).toBeGreaterThan(20);
  expect(6000 / changes).toBeGreaterThan(18);
});
