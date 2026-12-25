import { expect, it } from 'vitest';
import { VINES } from '../life/vines';
import { isEmpty } from './homes';

it('leaves about one house in forty-five empty, but none where all is well kept', () => {
  const empty = Array.from({ length: 9000 }, (_, seed) => isEmpty(seed, 'town')).filter(Boolean);
  expect(empty).toHaveLength(9000 / VINES.empty);
  expect(isEmpty(1, 'waterside')).toBe(true);
  expect(isEmpty(1, 'estate') || isEmpty(1, 'center')).toBe(false);
});
