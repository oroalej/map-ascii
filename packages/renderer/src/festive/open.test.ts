import { expect, it } from 'vitest';
import { openAt } from './open';

const season = (hours?: [number, number]) =>
  ({ installations: [{ id: 'fair', ...(hours && { hours }) }] }) as unknown as Parameters<
    typeof openAt
  >[0];

it('is open in its hours, also over midnight, and always without any', () => {
  expect(openAt(season(), 'fair', 180)).toBe(1);
  expect(openAt(season([840, 0]), 'other', 180)).toBe(1);
  const late = season([1080, 60]);
  expect([1079, 1080, 1439, 0, 59, 60].map((at) => openAt(late, 'fair', at))).toEqual([
    0, 1, 1, 1, 1, 0,
  ]);
});

it('fills after it opens, and empties before it closes', () => {
  const at = (minutes: number) => openAt(season([840, 0]), 'fair', minutes, 40);
  expect([at(839), at(840) > 0, at(860) < 1, at(900), at(1420), at(0)]).toEqual([0, true, true, 1, 0.5, 0]); // prettier-ignore
});
