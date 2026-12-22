import { expect, it } from 'vitest';
import { packFixtures, tileFixtures, type StreetFixture, type FixtureGrid } from './fixtures';
import { mapGlyphs, themes } from '../theme';
import { PED_STOP, PED_WALK } from './pedestrian-glyphs';
import { drawProcedural } from '../glyphs/atlas';
import { signalizedCrossingEntry } from './testing/signalized-crossing';
import { legendEntries } from '../legend';
import { lngLatToTile, tileToLngLat, metersPerUnit } from '../raster/geometry';
import { RoadAccess, stripRing } from './terrain';
import { LifeBuilder } from './geometry';
import { finalizeControlledCrossings } from './crossing-geometry';

const signal: StreetFixture = {
  kind: 'signal',
  base: [30, 30],
  tip: [31, 30],
  forward: [31, 30],
  right: [30, 31],
  seed: 7,
  group: 'b',
  midBlock: false,
};
const ped: StreetFixture = {
  ...signal,
  kind: 'pedestrian-signal',
  crossing: 'test',
  side: 0,
  group: 'a',
};
const grid: FixtureGrid = {
  cols: 80,
  rows: 80,
  cellWidth: 5,
  cellHeight: 9,
  toCell: (x, y) => [x, y],
};
const pack = (fixtures: StreetFixture[], zoom = 19, g = grid, clock = 0) =>
  packFixtures(
    new Uint8Array(g.cols * g.rows * 4),
    g,
    fixtures,
    zoom,
    (s) => mapGlyphs(themes.dark).indexOf(s),
    clock,
  );
it('reports the heads in view, from close to, and gives them their own legend entry', () => {
  expect(pack([ped], 17.9).visibility.pedestrianSignals).toBeUndefined();
  expect(pack([ped], 19, { ...grid, visible: () => false }).visibility).toEqual({
    streetlights: false,
    trafficSignals: false,
    utilities: false,
  });
  expect(pack([{ ...ped, base: [NaN, 20] }]).visibility.pedestrianSignals).toBeUndefined();
  const { visibility } = pack([ped]);
  expect(visibility.pedestrianSignals).toBe(true);
  expect(visibility.trafficSignals).toBe(false);
  const entries = legendEntries('dark', 19, undefined, { fixtures: visibility });
  const entry = entries.find((e) => e.id === 'info:pedestrian-signals')!;
  expect(entry.label).toBe('Pedestrian signals (synced with traffic signals)');
});
it('appends distinct procedural standing and walking symbols after candle slot 408 in both themes', () => {
  for (const theme of Object.values(themes)) {
    const chars = mapGlyphs(theme);
    expect(chars.indexOf(PED_STOP)).toBe(409);
    expect(chars.indexOf(PED_WALK)).toBe(410);
  }
  const bitmaps = [PED_STOP, PED_WALK].map((glyph) => {
    const data = new Uint8Array(11 * 17);
    expect(drawProcedural({ data, stride: 11, x0: 0, y0: 0, w: 11, h: 17 }, glyph)).toBe(true);
    expect(data.some((v) => v > 0)).toBe(true);
    return data;
  });
  expect(bitmaps[0]).not.toEqual(bitmaps[1]);
});
it('keeps seam-owned pedestrian heads clear of vehicle heads emitted by the neighboring controller tile', () => {
  const tile = signalizedCrossingEntry().tile;
  const neighbor = { ...tile, x: tile.x - 1 };
  const pm = 1 / metersPerUnit(tile);
  const at = tileToLngLat(tile, { x: 0, y: 2000 });
  const controller = tileToLngLat(tile, { x: -3.2 * pm, y: 2000 + 1.8 * pm });
  const geometry = (address: typeof tile) => {
    const origin = lngLatToTile(address, ...at);
    const b = new LifeBuilder();
    const road = [
      stripRing(
        { x: origin.x - 50 * pm, y: origin.y },
        { x: origin.x + 50 * pm, y: origin.y },
        5 * pm,
      ),
    ];
    b.area('carriageway', road);
    b.signal(lngLatToTile(address, ...controller), 6, 90, 0, true, undefined, { seed: 7 });
    b.controlledCrossing({
      id: 'cross',
      anchor: origin,
      width: 10,
      bearing: 90,
      lineId: 42,
      controller: { id: 'signal', at: controller, seed: 7, midBlock: false, walk: 'a' },
    });
    const geo = b.finish();
    finalizeControlledCrossings(geo.controlledCrossings!, [road], pm);
    return geo;
  };
  const localGeo = geometry(tile),
    neighborGeo = geometry(neighbor);
  const local = tileFixtures(tile, localGeo),
    remote = tileFixtures(neighbor, neighborGeo);
  expect(local.filter((f) => f.kind === 'signal')).toHaveLength(0);
  const vehicles = remote.filter((f) => f.kind === 'signal');
  expect(vehicles).toHaveLength(4);
  expect(vehicles).toEqual(
    tileFixtures(neighbor, { ...neighborGeo, controlledCrossings: [] }).filter(
      (f) => f.kind === 'signal',
    ),
  );
  const heads = [...local, ...remote].filter((f) => f.kind === 'pedestrian-signal');
  expect(heads).toHaveLength(2);
  for (const head of heads) {
    const p = lngLatToTile(tile, ...head.base);
    for (const vehicle of vehicles) {
      const q = lngLatToTile(tile, ...vehicle.base);
      expect(Math.hypot(p.x - q.x, p.y - q.y) / pm).toBeGreaterThanOrEqual(1.5 - 1e-6);
    }
  }
});

it('owns two synchronized curb heads even when the controller point is outside this tile', () => {
  const entry = signalizedCrossingEntry(),
    fixtures = tileFixtures(entry.tile, entry.life);
  const heads = fixtures.filter((f) => f.kind === 'pedestrian-signal');
  expect(heads).toHaveLength(2);
  expect(heads.every((f) => f.seed === 7 && f.group === 'a')).toBe(true);
  const dropped = structuredClone(entry.life);
  for (const side of dropped.controlledCrossings![0]!.sides!) {
    side.pads = [];
    side.slots = [];
    side.slotIds = [];
  }
  expect(
    tileFixtures(entry.tile, dropped).filter((f) => f.kind === 'pedestrian-signal'),
  ).toHaveLength(2);
  const buffered = structuredClone(dropped);
  for (const crossing of buffered.controlledCrossings!) {
    crossing.anchor.x -= 4096;
    for (const side of crossing.sides!) {
      side.centre.x -= 4096;
      for (const p of side.gate) p.x -= 4096;
    }
  }
  for (const area of buffered.areas ?? [])
    for (const ring of area.rings) for (const point of ring) point.x -= 4096;
  expect(
    tileFixtures({ ...entry.tile, x: entry.tile.x + 1 }, buffered).filter(
      (f) => f.kind === 'pedestrian-signal',
    ),
  ).toHaveLength(0);
});

for (const configuration of [
  'preferred',
  'vehicle-conflict',
  'road-conflict',
  'mid-block',
] as const)
  it(`keeps pedestrian head anchors clear of carriageways and vehicle heads: ${configuration}`, () => {
    const entry = signalizedCrossingEntry(),
      pm = 1 / metersPerUnit(entry.tile),
      crossing = entry.life.controlledCrossings![0]!,
      controller = {
        x: 2000 - (configuration === 'vehicle-conflict' ? 3.2 : 10) * pm,
        y: 2000 + (configuration === 'vehicle-conflict' ? 1.8 : 0) * pm,
      };
    crossing.controller.at = tileToLngLat(entry.tile, controller);
    crossing.controller.midBlock = configuration === 'mid-block';
    entry.life.signals = Float32Array.of(
      controller.x,
      controller.y,
      5,
      crossing.controller.midBlock ? -1 : 90,
      crossing.controller.midBlock ? 90 : 0,
      1,
    );
    entry.life.signalSeeds = [7];
    if (configuration === 'road-conflict')
      entry.life.areas!.push({
        kind: 'carriageway',
        rings: [
          stripRing(
            { x: 2000 + 1.8 * pm, y: 2000 - 12 * pm },
            { x: 2000 + 1.8 * pm, y: 2000 + 12 * pm },
            0.5 * pm,
          ),
        ],
      });
    const fixtures = tileFixtures(entry.tile, entry.life),
      vehicleBases = fixtures
        .filter((f) => f.kind === 'signal')
        .map((f) => lngLatToTile(entry.tile, ...f.base)),
      heads = fixtures.filter((f) => f.kind === 'pedestrian-signal'),
      access = RoadAccess.fromPrepared(
        entry.life.areas!.filter((area) => area.kind === 'carriageway').map((area) => area.rings),
        [],
      );
    expect(vehicleBases.length).toBeGreaterThan(0);
    expect(heads).toHaveLength(2);
    for (const head of heads) {
      const p = lngLatToTile(entry.tile, ...head.base),
        side = crossing.sides![head.side]!;
      expect(
        access.allows(
          [{ ...p, hx: side.inward.x, hy: side.inward.y, length: 0.2 * pm, width: 0.2 * pm }],
          false,
        ),
      ).toBe(true);
      const clearance = (point: { x: number; y: number }) =>
        Math.min(...vehicleBases.map((v) => Math.hypot(v.x - point.x, v.y - point.y) / pm));
      expect(clearance(p)).toBeGreaterThanOrEqual(1.5 - 1e-6);
      if (configuration === 'preferred') expect(p.x).toBeGreaterThan(crossing.anchor.x);
      if (configuration === 'mid-block')
        expect(clearance(p)).toBeGreaterThanOrEqual(
          clearance({ x: 2 * crossing.anchor.x - p.x, y: p.y }) - 1e-6,
        );
    }
    if (configuration === 'vehicle-conflict' || configuration === 'road-conflict')
      expect(
        heads.some((head) => lngLatToTile(entry.tile, ...head.base).x < crossing.anchor.x),
      ).toBe(true);
  });
