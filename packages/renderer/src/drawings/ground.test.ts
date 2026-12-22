import { expect, it, vi } from 'vitest';
import type * as GpuModule from '../gpu';
import { uploadLife, uploadLifeParts, type CellTargets, type GL } from '../gpu';
import type { ThemeResources } from '../gpu-context';
import { buildLifeGlyphs } from '../life/draw';
import type { VisibleAgent } from '../life/simulate';
import { LIFE_AGENT_MASK } from '../life/turn-signals';
import { lifePass, lifeRaster, type GridPlacement, type View } from '../passes';
import { themes } from '../theme';

vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  uploadLife: vi.fn(),
  uploadLifeParts: vi.fn(),
  uploadCrowdMask: vi.fn(),
}));

const targets = { cols: 128, rows: 96 } as CellTargets;
const resources = {
  map: { atlas: { index: () => 1 }, lifeGlyphs: buildLifeGlyphs(() => 1) },
} as unknown as ThemeResources;
const placement: GridPlacement = {
  grid: { originCol: 0, originRow: 0, shiftX: 0, shiftY: 0 },
  tileMatrix: () => [],
  toCell: (x, y) => [x * 2, y],
};
const view: View = {
  camera: { lng: 0, lat: 0, zoom: 20 },
  dpr: 1,
  cellDev: { w: 6, h: 12 },
  labelDev: { w: 6, h: 12 },
  detailZoom: 20,
  width: 768,
  height: 1152,
};
const car: VisibleAgent = {
  kind: 'vehicle',
  vehicle: 'car',
  lng: 32,
  lat: 48,
  ahead: [33, 48],
  side: [32, 49],
  paint: 0,
  flap: 0,
};
/** The texels uploaded: how many hold an agent, and how many anything else (a shadow). */
const upload = (bodies: boolean) => {
  const none = undefined;
  lifePass(
    {} as GL,
    targets,
    resources,
    themes.dark,
    view,
    placement,
    [car],
    { altitude: 40, azimuth: 120 },
    none,
    none,
    none,
    none,
    none,
    none,
    none,
    true,
    false,
    bodies,
  );
  const texels = vi.mocked(uploadLife).mock.lastCall![2];
  const counts = { agents: 0, ground: 0 };
  for (let at = 0; at < texels.length; at += 4)
    if (texels[at + 2]! & LIFE_AGENT_MASK) counts.agents++;
    else if (texels[at] || texels[at + 1]) counts.ground++;
  return counts;
};

it('leaves only their shadows on the ground of whoever is drawn in characters', () => {
  const painted = upload(true);
  expect(painted.agents).toBeGreaterThan(4);
  expect(painted.ground).toBeGreaterThan(0);
  expect(upload(false)).toEqual({ agents: 0, ground: painted.ground });
  expect(vi.mocked(uploadLifeParts).mock.lastCall![2]).toBeUndefined();
  // What is under the pointer is still known (index.ts).
  expect(lifeRaster(targets)!.owners.filter(Boolean)).toHaveLength(painted.agents);
});
