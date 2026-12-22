/** Inactive calendars must leave seeded worlds unchanged; legacy fixture bytes remain pinned. */
import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { makeScenario, completeScenarioState, worldTiles, SCENARIOS } from './testing/scenarios';
import { mapGlyphs, themes } from '../theme';
import { LampState, packLights } from './lights';
import { simulationSeasons } from './seasonal-simulation';
import { SEASONAL_GLYPHS } from './seasonal-glyphs';
import type { SeasonConfig } from '@atlas/shared';
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const inactive: SeasonConfig = {
  id: 'winter',
  title: { en: 'Winter' },
  sources: [{ title: 'Synthetic', url: 'https://example.com/' }],
  window: { from: { month: 12, day: 1 }, to: { month: 1, day: 6 } },
  stalls: { label: 'Carts', near: ['worship'], radius_m: 300, per_tile: 12 },
  installations: [
    {
      id: 'tree',
      kind: 'christmas-tree',
      anchor: 'osm:way/1',
      label: 'Tree',
      radius_m: 5,
      sources: [{ title: 'Synthetic', url: 'https://example.com/' }],
    },
  ],
};
for (const kind of SCENARIOS)
  it(`preserves the unseasoned ${kind} simulation with an inactive calendar`, () => {
    const a = makeScenario(kind, 1),
      b = makeScenario(kind, 1);
    // Bound each actor kind for lifecycle assertions; performance scenarios retain full density.
    for (const { world } of [a, b])
      for (const tile of worldTiles(world).values()) {
        const kinds = [...new Set(tile.movers.map((mover) => mover.kind))];
        const keep = kinds.flatMap((kind) =>
          tile.movers.filter((mover) => mover.kind === kind).slice(0, 12),
        );
        tile.movers.splice(0, tile.movers.length, ...keep);
        tile.gatherers.splice(12);
      }
    b.world.setSeasons(simulationSeasons([inactive]));
    for (let frame = 0; frame < 30; frame++) {
      if (frame === 10 || frame === 15) {
        const tiles = frame === 10 ? [] : a.tiles;
        a.world.sync(tiles);
        b.world.sync(structuredClone(tiles));
      }
      const weather = a.environment(frame * 12);
      const dt = frame % 7 ? 1 / 30 : 0;
      a.world.step(dt, undefined, 18, a.bounds, undefined, weather, 0.9);
      b.world.step(dt, undefined, 18, b.bounds, undefined, { ...weather, season: null }, 0.9);
      expect(b.world.visible(18, b.levels, b.center, { ...weather, sunAltitude: 45 })).toEqual(
        a.world.visible(18, a.levels, a.center, { ...weather, sunAltitude: 45 }),
      );
    }
    expect(completeScenarioState(b.world)).toEqual(completeScenarioState(a.world));
  });
it('preserves legacy glyph indices and light bytes', () => {
  const grid = {
    cols: 100,
    rows: 100,
    cellWidth: 5,
    cellHeight: 9,
    toCell: (x: number, y: number): [number, number] => [x, y],
  };
  for (const theme of Object.values(themes)) {
    const glyphs = mapGlyphs(theme);
    expect(hash(glyphs.slice(0, 294))).toBe(
      'e936f168284cf3cde8686c7e9791c89fd4b9b07852a4fa7fad8db39d7046939b',
    );
    expect(glyphs.slice(294, 294 + SEASONAL_GLYPHS.length)).toEqual(SEASONAL_GLYPHS);
  }
  const lights = new Uint8Array(40000);
  packLights(lights, grid, [
    {
      lng: 20,
      lat: 20,
      center: [20, 20],
      pool: [20, 20],
      east: [24, 20],
      north: [20, 16],
      state: LampState.working,
      seed: 17,
    },
  ]);
  expect(hash([...lights])).toBe(
    '335ea64c203da4615665d5d5d086b53514ac0cb685199d066af64c573fd05aa2',
  );
});
