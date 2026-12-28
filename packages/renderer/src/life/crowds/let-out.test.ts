import { expect, it } from 'vitest';
import { LetOut } from './let-out';
import type { CrowdWalkers } from './walkers';

it('has everyone come out once, however often somebody clicks the same place', () => {
  const lets = new LetOut({} as CrowdWalkers);
  for (let i = 0; i < 10; i++) lets.call('school', { x: 100, y: 100 });
  expect(lets.on).toHaveLength(1);
  lets.call('church', { x: 100, y: 100 });
  lets.call('school', { x: 300, y: 100 });
  expect(lets.on).toHaveLength(3);
});
