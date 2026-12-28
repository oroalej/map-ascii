import { expect, it } from 'vitest';
import type { TreeThere } from '../species';
import { STRAIN } from '../touch/strain';
import { treeThere } from './clicks';
import type { AtlasState } from './state';

/** A map whose middle is over that tree. */
const over = (tree: Partial<TreeThere>, zoom = 19, enabled = true) =>
  treeThere(
    {
      modules: { surfaces: { treeAt: () => tree }, touch: { STRAIN } },
      cells: { crownTiles: [] },
      year: { nature: {}, cityTrees: {} },
      life: { enabled },
      canvas: { clientWidth: 100, clientHeight: 100 },
      camera: { lng: 0, lat: 0, zoom },
      view: {},
      parting: {},
      options: {},
    } as unknown as AtlasState,
    [50, 50],
  );
const stands = { at: [0, 0] as const, radius: 3, high: 8, palm: false };

it('takes quick clicks on a single tree for shaking it, but only from close up', () => {
  expect(over({ stands })).toBe(true);
  expect(over({ stands }, STRAIN.zoom - 0.1)).toBe(false);
  // Without Life no branch would fall.
  expect(over({ stands }, 19, false)).toBe(false);
  // Neither bamboo nor a sapling has one to lose, and elsewhere there is no tree.
  expect(over({ stands, bamboo: true })).toBe(false);
  expect(over({ stands: { ...stands, radius: STRAIN.least / 2 } })).toBe(false);
  expect(over({})).toBe(false);
});
