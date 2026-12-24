import { describe, expect, it } from 'vitest';
import type { RuntimeRoutes } from '@atlas/shared';
import { RouteCalls } from './route-calls';

const routes: RuntimeRoutes = {
  ends: [
    { id: 'middle', at: [0, 0] },
    { id: 'east', at: [0.1, 0] },
    { id: 'north', at: [0, 0.1] },
  ],
  lines: [
    { modes: ['jeepney'], ends: ['middle', 'east'] },
    { modes: ['jeepney'], ends: ['middle', 'north'] },
    { modes: ['bus'], ends: ['east', 'north'] },
  ],
};
const drivers = Array.from({ length: 200 }, (_, i) => ({ rank: i / 200 }));

describe('what a waiting driver calls out', () => {
  it('is where they are heading, and nothing without a route for what they drive', () => {
    const calls = new RouteCalls(routes);
    const east = drivers.map((m) => calls.bound(m, 'jeepney', [0.05, 0.05], [0.0501, 0.05]));
    expect(east.filter((id) => id === 'east').length).toBeGreaterThan(150);
    expect(calls.bound({ rank: 0.5 }, 'tricycle', [0.05, 0.05], [0.0501, 0.05])).toBeUndefined();
  });
  it('stays on the same route, and turns round at its end', () => {
    const calls = new RouteCalls(routes);
    for (const m of drivers) {
      const out = calls.bound(m, 'jeepney', [0.02, 0], [0.0201, 0])!;
      const ends = ['middle', out];
      for (const [x, ahead] of [
        [0.05, 0.0499],
        [0.07, 0.0701],
        [0.03, 0.0299],
      ] as const)
        if (out === 'east') expect(ends).toContain(calls.bound(m, 'jeepney', [x, 0], [ahead, 0]));
      if (out !== 'east') continue;
      expect(calls.bound(m, 'jeepney', [0.05, 0], [0.0499, 0])).toBe('middle');
      // Still headed east, but already there.
      expect(calls.bound(m, 'jeepney', [0.099, 0], [0.0991, 0])).toBe('middle');
    }
  });
});
