import { expect, it } from 'vitest';
import { farmsOn, farmWith } from './testing';
import { JOBS } from './farms';

it('has a farm for every job on one day', () => {
  const farms = farmsOn();
  for (const job of JOBS) expect(farmWith(job, 0, farms).order.length).toBeGreaterThan(0);
});
