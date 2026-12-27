import { TREE_STRIDE } from './tree-records';
import { WALL_STRIDE } from './wall-records';
import { ROAD_STRIDE } from './road-records';
import { describe, expect, it } from 'vitest';
import { classId, Flags, Marking, markingOf, TREE_KINDS, variantCode } from '../classes';
import {
  graveSeed,
  LAMP_STRIDE,
  LAMP_STYLES,
  lifeTransferables,
  unpackFootprints,
} from '../life/geometry';
import { LabelRank } from '../labels';
import { SHOP_STRIDE } from '../life/lights';
import { LifeLine, PLACE_CODES, PLACE_STRIDE } from '../life/geometry';
import { curvePose, fillet } from '../life/curves';
import { RiverPart } from '../life/river-level';
import { pointInside } from '../life/occupancy';
import { swayOffset } from '../glyphs/select';
import { WIND_PRESETS, WIND_VARIATION } from '../life/wind';
import {
  buildTileGeometry,
  classifyRings,
  createIdRegistry,
  CROWN_CELL_SIDES,
  crownRing,
  hashString,
  ringTriangles,
  EXTENT,
  lngLatToTile,
  metersPerUnit,
  packId,
  parkingStalls,
  STALL,
  pointsAlong,
  roofRidge,
  wallAngle,
  wallBox,
  streetLabel,
  tileToLngLat,
  ringCentroid,
  insidePolygon,
  sidewalkLine,
  unpackId,
  type TileFeatureLike,
  type Planting,
  type TileLayerLike,
  type TilePoint,
  transferables,
} from './geometry';
import { GLOW_STRIDE, Lit } from './glow';
import { HOME_STRIDE } from './homes';
import { SHORE_STRIDE } from './shore-trees';
import { MARK_STRIDE, TileMark } from './tile-marks';

const layer = (features: TileFeatureLike[], extent = EXTENT): TileLayerLike => ({
  extent,
  length: features.length,
  feature: (i) => features[i]!,
});

const feature = (
  type: TileFeatureLike['type'],
  properties: TileFeatureLike['properties'],
  rings: [number, number][][],
): TileFeatureLike => ({
  type,
  properties,
  loadGeometry: () => rings.map((r) => r.map(([x, y]) => ({ x, y }))),
});

// Vector tile winding: exterior rings clockwise in screen space (y down), holes the other way.
const square = (x: number, y: number, s: number): [number, number][] => [
  [x, y],
  [x + s, y],
  [x + s, y + s],
  [x, y + s],
  [x, y],
];
const reversed = (ring: [number, number][]) => [...ring].reverse();

it('excludes campus and establishment grounds from peddlers without blocking ordinary walkers', () => {
  const classes = ['building_school', 'building_hospital', 'building_market', 'building', 'paving'];
  const geo = buildTileGeometry(
    {
      map: layer(
        classes.map((className, i) =>
          feature(3, { id: `grounds/${i}`, class: className, height: 0 }, [
            square(200 + i * 200, 200, 100),
          ]),
        ),
      ),
    },
    createIdRegistry(),
    { z: 16, x: 55192, y: 30266 },
    16,
  ).life;
  expect(geo.areas?.filter((a) => a.kind === 'peddler-exclusion')).toHaveLength(classes.length);
  expect(geo.areas?.filter((a) => a.kind === 'blocked')).toHaveLength(0);
  const copy = structuredClone(geo, { transfer: lifeTransferables(geo) });
  expect(copy.areas).toEqual(geo.areas);
});

it('admits public streets but rejects service roads and restricted compound drives for peddlers', () => {
  const input: TileFeatureLike['properties'][] = [
    { id: 'public', kind: 'highway=residential' },
    { id: 'service', kind: 'highway=service' },
    { id: 'campus', kind: 'highway=residential', access: 'private' },
    { id: 'customers', kind: 'highway=residential', access: 'customers' },
    { id: 'motorway', kind: 'highway=motorway' },
  ];
  const geo = buildTileGeometry(
    {
      map: layer(
        input.map((properties, i) =>
          feature(2, { class: 'road_minor', width: 6, ...properties }, [
            [
              [200, 200 + i * 200],
              [1200, 200 + i * 200],
            ],
          ]),
        ),
      ),
    },
    createIdRegistry(),
    { z: 16, x: 55192, y: 30266 },
    16,
  ).life;
  expect(geo.peddlerStreetIds).toEqual([hashString('public') >>> 0]);
  expect(geo.kinds).toHaveLength(input.length);
});

it('extracts mapped hospital identities, field holes and solid roof anchors as sidecars', () => {
  const roof = [square(300, 300, 200), reversed(square(350, 350, 100))];
  const input = [
    feature(1, { id: 'hospital/point', class: 'building_hospital' }, [[[100, 100]]]),
    feature(3, { id: 'hospital/roof', class: 'building_hospital', height: 8 }, roof),
    feature(3, { id: 'church', class: 'building_religious', height: 5 }, [square(700, 700, 100)]),
    feature(3, { id: 'field', class: 'farmland' }, [
      square(1000, 1000, 300),
      reversed(square(1100, 1100, 50)),
    ]),
    feature(3, { id: 'ground', class: 'building', height: 0 }, [square(1500, 1500, 50)]),
    feature(3, { id: 'burial', class: 'building_part', kind: 'burial=flush', height: 0.1 }, [
      square(1600, 1600, 20),
    ]),
  ];
  const geo = buildTileGeometry(
    { map: layer(input) },
    createIdRegistry(),
    { z: 16, x: 55192, y: 30266 },
    16,
    false,
    true,
  ).life;
  expect(geo.hospitals!.map((site) => site.id)).toEqual(['hospital/point', 'hospital/roof']);
  expect(geo.places).toHaveLength(2 * PLACE_STRIDE); // worship and the existing farmland population
  expect(geo.worshipIds).toEqual([[0, 'church']]);
  const fields = unpackFootprints(geo.fields),
    roofs = unpackFootprints(geo.roofs);
  expect(fields[0]!.rings).toHaveLength(2);
  expect(roofs.map((r) => r.id)).toEqual(['hospital/roof', 'church']);
  for (const r of roofs) expect(insidePolygon(r.rings, r.anchor)).toBe(true);
  expect(insidePolygon(roofs[0]!.rings, ringCentroid(roofs[0]!.rings[0]!))).toBe(false);
  const copy = structuredClone(geo, { transfer: lifeTransferables(geo) });
  expect(unpackFootprints(copy.roofs)).toEqual(roofs);
  expect(unpackFootprints(copy.fields)).toEqual(fields);
});

it.each([
  { folklore: false, z: 16 },
  { folklore: true, z: 12 },
])('skips observer sidecars with folklore=$folklore at z$z', ({ folklore, z }) => {
  const input = {
    map: layer([
      feature(3, { id: 'field', class: 'farmland' }, [square(100, 100, 200)]),
      feature(3, { id: 'hospital', class: 'building_hospital', height: 8 }, [
        square(500, 500, 100),
      ]),
      feature(1, { id: 'hospital-point', class: 'building_hospital' }, [[[800, 800]]]),
      feature(3, { id: 'church', class: 'building_religious', height: 8 }, [
        square(1000, 1000, 100),
      ]),
      feature(3, { id: 'cemetery', class: 'grass', kind: 'landuse=cemetery' }, [
        square(1500, 1500, 200),
      ]),
    ]),
  };
  const tile = { z, x: 1, y: 2 },
    geometry = buildTileGeometry(input, createIdRegistry(), tile, 16, false, folklore).life,
    enabled = buildTileGeometry(input, createIdRegistry(), tile, 16, false, true).life;
  expect(geometry.fields).toBeUndefined();
  expect(geometry.roofs).toBeUndefined();
  expect(geometry.hospitals).toBeUndefined();
  expect(geometry.places).toEqual(enabled.places);
  expect(geometry.worshipIds).toEqual(enabled.worshipIds);
  expect(geometry.cemeteryAreas).toEqual(enabled.cemeteryAreas);
  if (z === 16) expect(geometry.cemeteryAreas).toHaveLength(1);
});

describe('seasonal cemetery and worship sidecars', () => {
  const tile = { z: 16, x: 55192, y: 30266 };
  const burial = {
    id: 'cemetery:test/row',
    class: 'building_part',
    kind: 'burial=flush',
    height: 0.1,
    detail_blocked: true,
    detail_parent: 'cemetery',
  };
  const cemetery = feature(3, { id: 'cemetery', class: 'grass', kind: 'landuse=cemetery' }, [
    square(100, 100, 1000),
    reversed(square(800, 800, 100)),
  ]);
  const row = [
    square(400, 400, 20),
    square(600, 600, 12),
    square(-30, 500, 10),
    square(4090, 800, 12),
  ];
  const decode = (rows = row, address = tile, maximum = 16) =>
    buildTileGeometry(
      {
        landuse: layer([
          cemetery,
          feature(3, { id: 'empty', class: 'grass', kind: 'amenity=grave_yard' }, [
            square(1500, 1500, 500),
          ]),
        ]),
        buildings: layer([feature(3, burial, rows)]),
      },
      createIdRegistry(),
      address,
      maximum,
    ).life;

  it('extracts every owned marker with stable world identities despite polygon ordering and buffering', () => {
    const geo = decode();
    expect(geo.graves).toHaveLength(6);
    expect(decode([...row].reverse()).graves).toEqual(geo.graves);
    for (let i = 0; i < geo.graves!.length; i += 3) {
      const [x, y, seed] = geo.graves!.slice(i, i + 3);
      expect(seed).toBe(
        graveSeed(
          hashString(burial.id),
          Math.round(tile.x * EXTENT + x!),
          Math.round(tile.y * EXTENT + y!),
        ),
      );
      expect(Number.isInteger(seed)).toBe(true);
    }
    const shifted = row.map((ring) => ring.map(([x, y]): [number, number] => [x - EXTENT, y]));
    const neighbor = decode(shifted, { ...tile, x: tile.x + 1 });
    expect(neighbor.graves).toHaveLength(3);
    expect(neighbor.graves![0]).toBe(0);
    expect(neighbor.graves![2]).toBe(
      graveSeed(hashString(burial.id), (tile.x + 1) * EXTENT, tile.y * EXTENT + 806),
    );
    expect(geo.cemeteryAreas![0]!.rings).toHaveLength(2);
    expect(geo.cemeteryAreas!.map((area) => area.hasBurials)).toEqual([true, false]);
    expect(decode([square(-30, 500, 10)]).cemeteryAreas![0]!.hasBurials).toBe(true);
    // Even low/flush burial surfaces remain walking blockers after the low-curb change on main.
    expect(geo.areas!.filter((area) => area.kind === 'blocked')).toHaveLength(4);
  });

  it('retains cemetery anchors on parent tiles without grave or fallback data', () => {
    const geo = decode(row, { ...tile, z: 15 });
    expect(geo.cemeteries).toHaveLength(6);
    expect(geo.graves).toBeUndefined();
    expect(geo.cemeteryAreas).toBeUndefined();
    // The grounds by themselves, for the candles one sees from far (festive/undas/ground.ts).
    expect(geo.graveyards!.length).toBeGreaterThan(0);
    expect(decode().graveyards).toBeUndefined();
    expect(decode(row, tile, 17).graves).toBeUndefined();
  });

  it('retains accepted point and polygon worship landmark identities', () => {
    const geo = buildTileGeometry(
      {
        buildings: layer([
          feature(
            1,
            {
              id: 'point',
              class: 'building_religious',
              kind: 'amenity=place_of_worship',
              landmark_id: 'landmark/point',
            },
            [[[100, 100]]],
          ),
          feature(
            3,
            {
              id: 'church',
              class: 'building_religious',
              kind: 'amenity=place_of_worship',
              height: 8,
              landmark_id: 'landmark/church',
            },
            [square(500, 500, 100)],
          ),
        ]),
      },
      createIdRegistry(),
      tile,
      16,
    ).life;
    expect(geo.placeLandmarks).toEqual([
      [0, 'landmark/point'],
      [1, 'landmark/church'],
    ]);
  });
});

it('tells the river which lines are creeks, of the city itself and never of its canals', () => {
  const line = (id: string, properties: object, y: number) =>
    feature(2, { id, ...properties }, [[[100, y], [900, y]]]); // prettier-ignore
  const built = (lines: ReturnType<typeof feature>[]) =>
    buildTileGeometry({ water: layer(lines) }, createIdRegistry(), { z: 16, x: 55192, y: 30266 });
  const creeks = built([
    line('creek', { class: 'water_stream', kind: 'waterway=stream' }, 100),
    line('canal', { class: 'water_stream', kind: 'waterway=canal' }, 200),
  ]).life.creeks;
  expect([...creeks!]).toEqual([100, 100, 1, 900, 100, 0]);
  expect(built([]).life).not.toHaveProperty('creeks');
});
it('keeps authored low curbs out of walking obstacles while retaining their vehicle clearance', () => {
  const g = buildTileGeometry(
    {
      buildings: layer([
        feature(3, { id: 'curb', class: 'building_part', height: 0.18, detail_blocked: true }, [
          square(100, 100, 30),
          reversed(square(110, 110, 10)),
        ]),
        feature(3, { id: 'wall', class: 'building_part', height: 0.3, detail_blocked: true }, [
          square(200, 100, 30),
        ]),
        feature(3, { id: 'building', class: 'building', height: 0.18 }, [square(300, 100, 30)]),
      ]),
    },
    createIdRegistry(),
    { z: 16, x: 55192, y: 30266 },
  );
  expect(g.life.areas?.filter((a) => a.kind === 'vehicle-blocked')).toHaveLength(1);
  expect(g.life.areas?.filter((a) => a.kind === 'blocked')).toHaveLength(2);
  expect(g.life.obstacleClosed).toHaveLength(2);
  const island = g.life.areas!.find((a) => a.kind === 'vehicle-blocked')!;
  expect(island.rings).toHaveLength(1);
  expect(pointInside({ x: 115, y: 115 }, island.rings)).toBe(true);
});

/** Vertices of a geometry as { cls, x, y } for easy assertions. */
const vertices = (g: { positions: Int16Array; meta: Uint8Array }) =>
  Array.from({ length: g.positions.length / 2 }, (_, i) => ({
    x: g.positions[i * 2],
    y: g.positions[i * 2 + 1],
    cls: g.meta[i * 4],
    height: g.meta[i * 4 + 1],
    flags: g.meta[i * 4 + 2],
  }));

describe('mapped sidewalk joins', () => {
  it('keeps straight and right-angle offsets on either side, including reversed ways', () => {
    const way = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
    ];
    expect(sidewalkLine(way, 5)).toEqual([
      { x: 0, y: -5 },
      { x: 105, y: -5 },
      { x: 105, y: 100 },
    ]);
    expect(sidewalkLine([...way].reverse(), -5)).toEqual(sidewalkLine(way, 5).reverse());
  });
  it('bevels acute bends and hairpins instead of spiking or returning to the centerline', () => {
    for (const last of [
      { x: 0, y: 0 },
      { x: 0, y: 10 },
      { x: 1, y: -1 },
    ]) {
      const way = [{ x: 0, y: 0 }, { x: 100, y: 0 }, last];
      for (const offset of [-5, 5]) {
        const result = sidewalkLine(way, offset);
        expect(result).toHaveLength(4);
        for (const p of result.slice(1, -1)) {
          const distance = Math.hypot(p.x - 100, p.y);
          expect(distance).toBeGreaterThanOrEqual(5 - 1e-8);
          expect(distance).toBeLessThanOrEqual(10);
          expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
        }
      }
    }
  });
  it('handles empty, single-point, and repeated-point ways without invalid coordinates', () => {
    expect(sidewalkLine([], 5)).toEqual([]);
    expect(
      sidewalkLine(
        [
          { x: 1, y: 2 },
          { x: 1, y: 2 },
        ],
        5,
      ),
    ).toEqual([{ x: 1, y: 2 }]);
    expect(
      sidewalkLine(
        [
          { x: 0, y: 0 },
          { x: 0, y: 0 },
          { x: 10, y: 0 },
        ],
        5,
      ),
    ).toEqual([
      { x: 0, y: -5 },
      { x: 10, y: -5 },
    ]);
  });
});

describe('classifyRings', () => {
  it('puts mapped sidewalk bands on the correct side of the way with unequal widths', () => {
    const tile = { z: 16, x: 55192, y: 30266 };
    const unit = metersPerUnit(tile);
    for (const [coords, axis, center, leftSign] of [
      [
        [
          [1000, 2000],
          [3000, 2000],
        ],
        'y',
        2000,
        -1,
      ],
      [
        [
          [2000, 3000],
          [2000, 1000],
        ],
        'x',
        2000,
        -1,
      ],
      [
        [
          [2000, 1000],
          [2000, 3000],
        ],
        'x',
        2000,
        1,
      ],
    ] as const) {
      const result = buildTileGeometry(
        {
          roads: layer([
            feature(
              2,
              {
                id: 'walk',
                class: 'road_mid',
                width: 10,
                sidewalk: 'left',
                sidewalk_left_width: 2,
                oneway: -1,
              },
              [[...coords].map((p) => [p[0], p[1]])],
            ),
          ]),
        },
        createIdRegistry(),
        tile,
      );
      const band = vertices(result.fills).filter((v) => v.cls === classId('path'));
      expect(band).toHaveLength(4);
      expect(band.every((v) => Math.sign(v[axis]! - center) === leftSign)).toBe(true);
      const distances = band.map((v) => Math.abs(v[axis]! - center) * unit);
      expect(Math.min(...distances)).toBeCloseTo(5, 0);
      expect(Math.max(...distances)).toBeCloseTo(7, 0);
      expect(band.every((v) => v.flags === (Flags.corridor | Flags.sidewalk))).toBe(true);
      expect(Array.from(result.life.oneway!)).toEqual([-1, 0]);
      expect(Array.from(result.life.kinds)).toEqual([LifeLine.roadMid, LifeLine.path]);
      const walkY = result.life.coords[axis === 'y' ? 5 : 4]!;
      expect((walkY - center) * unit).toBeCloseTo(leftSign * 6);
      expect(result.life.widths[1]).toBe(2);
      expect(lifeTransferables(result.life)).toContain(result.life.oneway!.buffer);
    }
    const both = buildTileGeometry(
      {
        roads: layer([
          feature(
            2,
            {
              id: 'both',
              class: 'road_mid',
              width: 10,
              sidewalk: 'both',
              sidewalk_left_width: 2,
              sidewalk_right_width: 3,
            },
            [
              [
                [1000, 2000],
                [3000, 2000],
              ],
            ],
          ),
        ]),
      },
      createIdRegistry(),
      tile,
    );
    const band = vertices(both.fills).filter((v) => v.cls === classId('path'));
    expect(band).toHaveLength(8);
    expect((Math.max(...band.map((v) => v.y!)) - 2000) * unit).toBeCloseTo(8, 0);
  });

  it('retains road and crossing access in coarse tiles and uses only mapped sidewalks', () => {
    const tile = { z: 14, x: 13798, y: 7566 };
    for (const source of ['mapped', 'derived']) {
      const result = buildTileGeometry(
        {
          roads: layer([
            feature(
              2,
              { id: 'road', class: 'road_mid', width: 10, sidewalk: 'both', sidewalk_src: source },
              [
                [
                  [1000, 2000],
                  [3000, 2000],
                ],
              ],
            ),
          ]),
          poi: layer([
            feature(
              1,
              {
                id: 'cross',
                class: 'furniture',
                variant: 'crossing',
                crossing_bearing: 90,
                crossing_width: 10,
              },
              [[[2000, 2000]]],
            ),
          ]),
        },
        createIdRegistry(),
        tile,
        16,
      );
      expect(result.fills.positions).toHaveLength(0);
      expect(result.life.areas?.map((a) => a.kind)).toEqual(['carriageway', 'crossing']);
      expect(Array.from(result.life.kinds)).toEqual(
        source === 'mapped'
          ? [LifeLine.roadMid, LifeLine.path, LifeLine.path, LifeLine.path]
          : [LifeLine.roadMid, LifeLine.path],
      );
      const crossing = result.life.areas!.find((a) => a.kind === 'crossing')!;
      const unit = metersPerUnit(tile);
      expect(pointInside({ x: 2000, y: 2000 + 4 / unit }, crossing.rings)).toBe(true);
      expect(pointInside({ x: 2000 + 2 / unit, y: 2000 }, crossing.rings)).toBe(false);
      expect(pointInside({ x: 2000, y: 2000 + 6.4 / unit }, crossing.rings)).toBe(true);
      expect(pointInside({ x: 2000, y: 2000 + 6.6 / unit }, crossing.rings)).toBe(false);
      expect(pointInside({ x: 2000, y: 2000 + 4.9 / unit }, crossing.crossingStripes!)).toBe(true);
      expect(pointInside({ x: 2000, y: 2000 + 5.1 / unit }, crossing.crossingStripes!)).toBe(false);
    }
  });

  it('draws exact marking quads without point glyphs and hides them in coarse tiles', () => {
    const tile = { z: 16, x: 55192, y: 30266 };
    for (const [variant, kind, length, width] of [
      ['stop_line', Marking.stop, 0.5, 5],
      ['oneway_arrow', Marking.arrow, 3, 3],
    ] as const) {
      const f = feature(
        1,
        {
          id: variant,
          class: 'furniture',
          variant,
          stop_bearing: 90,
          stop_width: 5,
          stop_road: 'road_mid',
          arrow_bearing: 90,
          arrow_width: 3,
          arrow_road: 'road_mid',
        },
        [[[2000, 2000]]],
      );
      const result = buildTileGeometry({ poi: layer([f]) }, createIdRegistry(), tile, 16);
      const vs = vertices(result.fills);
      expect(vs).toHaveLength(4);
      expect(result.points.positions).toHaveLength(0);
      expect(result.life.coords).toHaveLength(0);
      expect(markingOf(result.fills.meta[3]!).kind).toBe(kind);
      expect(
        (Math.max(...vs.map((v) => v.x!)) - Math.min(...vs.map((v) => v.x!))) * metersPerUnit(tile),
      ).toBeCloseTo(length, 0);
      expect(
        (Math.max(...vs.map((v) => v.y!)) - Math.min(...vs.map((v) => v.y!))) * metersPerUnit(tile),
      ).toBeCloseTo(width, 0);
      const coarse = buildTileGeometry(
        { poi: layer([f]) },
        createIdRegistry(),
        { ...tile, z: 14 },
        16,
      );
      expect(coarse.fills.positions).toHaveLength(0);
      expect(coarse.points.positions).toHaveLength(0);
    }
  });

  it('keeps a baked arrow at the same world position in neighboring tile buffers', () => {
    const west = { z: 16, x: 55192, y: 30266 },
      east = { ...west, x: west.x + 1 };
    const anchor = tileToLngLat(west, { x: 4100, y: 2000 });
    const centers = [west, east].map((tile) => {
      const p = lngLatToTile(tile, anchor[0], anchor[1]);
      const result = buildTileGeometry(
        {
          poi: layer([
            feature(
              1,
              {
                id: 'stable-arrow',
                class: 'furniture',
                variant: 'oneway_arrow',
                arrow_bearing: 90,
                arrow_width: 3,
                arrow_road: 'road_mid',
              },
              [[[p.x, p.y]]],
            ),
          ]),
        },
        createIdRegistry(),
        tile,
        16,
      );
      const vs = vertices(result.fills);
      expect(vs).toHaveLength(4);
      return tileToLngLat(tile, {
        x: vs.reduce((s, v) => s + v.x!, 0) / 4,
        y: vs.reduce((s, v) => s + v.y!, 0) / 4,
      });
    });
    expect(
      Math.hypot(
        (centers[0]![0] - centers[1]![0]) * 111320 * Math.cos((anchor[1] * Math.PI) / 180),
        (centers[0]![1] - centers[1]![1]) * 111320,
      ),
    ).toBeLessThan(0.1);
  });

  it('packs frontage kind bits on flat and ridged buildings and retains commerce in the buffer', () => {
    const result = buildTileGeometry(
      {
        buildings: layer([
          feature(
            3,
            { id: 'flat-shop', class: 'building', height: 5, variant: 'flat', frontage: 'retail' },
            [square(1000, 1000, 100)],
          ),
          feature(
            3,
            {
              id: 'pitched-shop',
              class: 'building',
              height: 5,
              variant: 'gabled',
              frontage: 'service',
            },
            [square(1300, 1000, 100)],
          ),
        ]),
        poi: layer([
          feature(1, { id: 'buffer-shop', class: 'furniture', variant: 'shop_food' }, [
            [[-10, 1000]],
          ]),
        ]),
      },
      createIdRegistry(),
      { z: 16, x: 55192, y: 30266 },
    );
    const flags = vertices(result.fills).map((v) => v.flags!);
    expect(flags).toContain(Flags.frontage | Flags.frontageLow);
    expect(flags).toContain(Flags.frontage | Flags.frontageHigh | Flags.ridged);
    expect(Array.from(result.life.commerce!)).toContain(-10);
    expect(result.life.shops.length).toBe(2 * SHOP_STRIDE);
  });
  it('keeps one owned shop light and the same commerce anchor across clipped tile copies', () => {
    const left = { z: 16, x: 55192, y: 30266 },
      right = { ...left, x: left.x + 1 };
    const [shop_lng, shop_lat] = tileToLngLat(left, { x: 4050, y: 1100 });
    const geometries = [left, right].map((tile, i) => {
      const lo = i ? -80 : 3900,
        hi = i ? 304 : 4176;
      return buildTileGeometry(
        {
          buildings: layer([
            feature(
              3,
              {
                id: 'seam-shop',
                class: 'building_station',
                height: 6,
                frontage: 'food',
                shop_lng,
                shop_lat,
                shop_radius_m: 30,
              },
              [
                [
                  [lo, 1000],
                  [hi, 1000],
                  [hi, 1200],
                  [lo, 1200],
                  [lo, 1000],
                ],
              ],
            ),
          ]),
        },
        createIdRegistry(),
        tile,
      );
    });
    expect(geometries.map((g) => g.life.shops.length)).toEqual([SHOP_STRIDE, 0]);
    expect(geometries[0]!.life.commerce![0]! - geometries[1]!.life.commerce![0]!).toBeCloseTo(4096);
    expect(geometries[0]!.life.shops[2]! * metersPerUnit(left)).toBeCloseTo(30);
  });
  it('rasterizes crossing anchors as road quads and transfers buffered signals without point glyphs', () => {
    const tile = { z: 16, x: 55192, y: 30266 };
    const result = buildTileGeometry(
      {
        poi: layer([
          feature(
            1,
            {
              id: 'cross',
              class: 'furniture',
              variant: 'crossing',
              crossing_bearing: 90,
              crossing_width: 10,
              crossing_road: 'road_mid',
            },
            [[[2048, 2048]]],
          ),
          feature(
            1,
            {
              id: 'signal',
              class: 'furniture',
              variant: 'signals',
              signal_radius: 6,
              signal_a: 0,
              signal_b: 90,
              life_signal: 'mapped',
            },
            [[[-10, 2048]]],
          ),
        ]),
      },
      createIdRegistry(),
      tile,
    );
    expect(result.points.positions).toHaveLength(0);
    expect(
      vertices(result.fills).every(
        (v) => v.cls === classId('road_mid') && v.flags === (Flags.corridor | Flags.crossing),
      ),
    ).toBe(true);
    expect(result.fills.positions.length).toBeGreaterThan(0);
    expect(Array.from(result.life.signals!)).toEqual([-10, 2048, 6, 0, 90, 1]);
  });
  const pts = (ring: [number, number][]): TilePoint[] => ring.map(([x, y]) => ({ x, y }));

  it('groups holes with their outer ring and starts a polygon per outer ring', () => {
    const polygons = classifyRings([
      pts(square(0, 0, 100)),
      pts(reversed(square(10, 10, 20))),
      pts(square(200, 0, 50)),
    ]);
    expect(polygons.map((p) => p.length)).toEqual([2, 1]);
  });

  it('drops degenerate rings', () => {
    expect(
      classifyRings([
        pts([
          [0, 0],
          [5, 5],
          [0, 0],
        ]),
      ]),
    ).toEqual([]);
  });

  it('finds the area-weighted centroid', () => {
    expect(ringCentroid(pts(square(0, 0, 100)))).toEqual({ x: 50, y: 50 });
  });
});

describe('id packing', () => {
  it('round-trips 32-bit feature indices through RGBA bytes', () => {
    for (const i of [0, 1, 255, 256, 65_535, 1_234_567, 0xffffffff]) {
      expect(unpackId(packId(i))).toBe(i);
    }
    expect(packId(0x01020304)).toEqual([4, 3, 2, 1]);
  });
});

describe('buildTileGeometry', () => {
  it('triangulates polygons with holes', () => {
    const registry = createIdRegistry();
    const { fills } = buildTileGeometry(
      {
        landuse: layer([
          feature(3, { id: 'osm:way/1', class: 'park' }, [
            square(0, 0, 100),
            reversed(square(25, 25, 50)),
          ]),
        ]),
      },
      registry,
    );
    expect(fills.positions.length / 2).toBe(10);
    expect(fills.indices.length).toBe(8 * 3); // a square with a square hole: 8 triangles
    expect(vertices(fills).every((v) => v.cls === classId('park'))).toBe(true);
  });

  it('turns lines into segment pairs, plus a point per vertex so short segments still draw', () => {
    const { lines, points } = buildTileGeometry(
      {
        roads: layer([
          feature(2, { id: 'osm:way/2', class: 'road_major' }, [
            [
              [0, 0],
              [10, 0],
              [10, 10],
            ],
          ]),
        ]),
      },
      createIdRegistry(),
    );
    expect(vertices(lines).map(({ x, y }) => [x, y])).toEqual([
      [0, 0],
      [10, 0],
      [10, 0],
      [10, 10],
    ]);
    expect(vertices(points).map(({ x, y, cls }) => [x, y, cls])).toEqual(
      [
        [0, 0],
        [10, 0],
        [10, 10],
      ].map(([x, y]) => [x, y, classId('road_major')]),
    );
  });

  it('adds building center points and markers for special buildings and landmarks', () => {
    const { fills, points } = buildTileGeometry(
      {
        buildings: layer([
          feature(
            3,
            {
              id: 'osm:way/3',
              class: 'building_religious',
              height: 15,
              landmark: true,
              notable: true,
            },
            [square(0, 0, 100)],
          ),
        ]),
      },
      createIdRegistry(),
    );
    expect(vertices(fills)[0]).toMatchObject({ height: 15, flags: Flags.landmark | Flags.ridged });
    expect(vertices(points).map((v) => [v.cls, v.x, v.y])).toEqual([
      [classId('building_religious'), 50, 50],
      [classId('marker_religious'), 50, 50],
      [classId('marker_landmark'), 50, 50],
    ]);
  });

  it('keeps a details-only landmark record on its own class marker, without the landmark ◆', () => {
    const { fills, points } = buildTileGeometry(
      {
        buildings: layer([
          feature(3, { id: 'osm:way/3', class: 'building_school', height: 9, landmark: true }, [
            square(0, 0, 100),
          ]),
        ]),
      },
      createIdRegistry(),
    );
    expect((vertices(fills)[0]?.flags ?? 0) & Flags.landmark).toBe(Flags.landmark);
    expect(vertices(points).map((v) => v.cls)).toEqual([
      classId('building_school'),
      classId('marker_school'),
    ]);
  });

  it('uses one heritage marker with the original selection, label, walls and floodlight', () => {
    const tile = { z: 16, x: 1, y: 1 };
    const [lng, lat] = tileToLngLat(tile, { x: 1100, y: 1100 });
    const input = (heritage: boolean) => ({
      buildings: layer([
        feature(
          3,
          {
            id: 'osm:way/heritage',
            class: 'building',
            height: 8,
            landmark: true,
            landmark_id: 'landmark/heritage',
            name: 'Historic House',
            label_lng: lng,
            label_lat: lat,
            notable: true,
            ...(heritage && { heritage: true }),
          },
          [square(1000, 1000, 200)],
        ),
      ]),
    });
    const registry = createIdRegistry();
    const ordinary = buildTileGeometry(input(false), registry, tile, 16);
    const heritage = buildTileGeometry(input(true), registry, tile, 16);
    const markers = vertices(heritage.points).filter((v) => v.cls === classId('marker_heritage'));
    expect(markers).toHaveLength(1);
    expect(vertices(heritage.points).some((v) => v.cls === classId('marker_landmark'))).toBe(false);
    expect(heritage.points.ids).toEqual(ordinary.points.ids);
    expect(heritage.fills).toEqual(ordinary.fills);
    expect(heritage.labels).toEqual(ordinary.labels);
    expect(heritage.labels[0]).toMatchObject({ text: 'Historic House', rank: LabelRank.landmark });
    expect(heritage.life.floods).toEqual(ordinary.life.floods);
    expect(heritage.life.floods).toHaveLength(3);
  });

  it('turns POI points into markers', () => {
    for (const [cls, marker] of [
      ['building_school', 'marker_school'],
      ['building_hospital', 'marker_hospital'],
    ] as const) {
      const { points } = buildTileGeometry(
        { poi: layer([feature(1, { id: 'osm:node/4', class: cls }, [[[7, 8]]])]) },
        createIdRegistry(),
      );
      expect(vertices(points)).toEqual([{ x: 7, y: 8, cls: classId(marker), height: 0, flags: 0 }]);
    }
  });

  it('puts a cross on a church, and none in its grounds', () => {
    const marks = (cls: string, height = 0) => {
      const place = feature(3, { id: 'osm:way/8', class: cls, height }, [square(100, 100, 160)]);
      const { points } = buildTileGeometry({ buildings: layer([place]) }, createIdRegistry());
      return vertices(points).map((v) => v.cls);
    };
    expect(marks('building_religious', 12)).toContain(classId('marker_religious'));
    expect(marks('building_religious')).not.toContain(classId('marker_religious'));
    expect(marks('building_school')).toContain(classId('marker_school'));
  });

  it('marks a building once, though neighboring tiles hold pieces of it', () => {
    const tile = { z: 16, x: 55192, y: 30266 };
    const markers = (ring: number[][][], anchor?: { x: number; y: number }) => {
      const [label_lng, label_lat] = anchor ? tileToLngLat(tile, anchor) : [];
      const label = label_lng !== undefined && label_lat !== undefined && { label_lng, label_lat };
      const market = feature(
        3,
        { id: 'osm:way/7', class: 'building_market', height: 6, ...label },
        ring as [number, number][][],
      );
      const { points } = buildTileGeometry(
        { buildings: layer([market]) },
        createIdRegistry(),
        tile,
      );
      return vertices(points).filter((v) => v.cls === classId('marker_market'));
    };
    // Its first piece has the mark, in the middle; the ones east and south of that have none.
    expect(markers([square(4000, 100, 160)])).toMatchObject([{ x: 4080, y: 180 }]);
    expect(markers([square(-96, 100, 160)])).toEqual([]);
    expect(markers([square(100, -96, 160)])).toEqual([]);
    expect(markers([square(4100, 100, 60)])).toEqual([]);
    // Where its name is anchored, that tile has it, at the name.
    expect(markers([square(-96, 100, 160)], { x: 40, y: 150 })).toMatchObject([{ x: 40, y: 150 }]);
    expect(markers([square(4000, 100, 160)], { x: 4136, y: 150 })).toEqual([]);
    // A name beside the building is not where its mark is: that stays on the roof, in its middle, or
    // where a roof with a court in it is widest.
    expect(markers([square(100, 100, 160)], { x: 60, y: 60 })).toMatchObject([{ x: 180, y: 180 }]);
    const court = [square(100, 100, 160), square(130, 120, 110).reverse()];
    expect(markers(court, { x: 60, y: 60 })).toMatchObject([{ x: 115, y: 180 }]);
    expect(markers([square(4000, 100, 160)], { x: 4136, y: 400 })).toEqual([]);
    expect(markers([square(-96, 100, 160)], { x: 40, y: 400 })).toMatchObject([{ x: -16, y: 180 }]);
    expect(markers([square(4000, 100, 60)], { x: 4136, y: 130 })).toMatchObject([
      { x: 4030, y: 130 },
    ]);
  });

  it('skips event pins, unknown classes, and place labels as cells', () => {
    const { fills, lines, points } = buildTileGeometry(
      {
        events: layer([feature(1, { id: 'event/1', class: 'monument' }, [[[2, 2]]])]),
        labels: layer([feature(1, { id: 'osm:node/6', class: 'place_label' }, [[[1, 1]]])]),
        water: layer([feature(3, { id: 'osm:way/7', class: 'mystery' }, [square(0, 0, 10)])]),
      },
      createIdRegistry(),
    );
    expect(fills.positions.length + lines.positions.length + points.positions.length).toBe(0);
  });

  it('keeps region-only features apart from the tile’s own', () => {
    const river = (id: string, region: boolean) =>
      feature(2, { id, class: 'water_river', ...(region && { region: true }) }, [
        [
          [0, 0],
          [10, 0],
        ],
      ]);
    const geometry = buildTileGeometry(
      { water: layer([river('osm:way/1', false), river('osm:way/2', true)]) },
      createIdRegistry(),
    );
    expect([...geometry.lines.ids]).toEqual([1, 1]);
    expect([...geometry.region.lines.ids]).toEqual([2, 2]);
    expect(geometry.region.fills.indices).toHaveLength(0);
  });

  it('draws admin boundaries as lines', () => {
    const { lines } = buildTileGeometry(
      {
        admin: layer([
          feature(2, { id: 'osm:relation/5', class: 'admin_city' }, [
            [
              [0, 0],
              [10, 0],
            ],
          ]),
        ]),
      },
      createIdRegistry(),
    );
    expect(vertices(lines).map((v) => v.cls)).toEqual([
      classId('admin_city'),
      classId('admin_city'),
    ]);
  });

  it('labels named streets on their longest run, ranked by road class', () => {
    const tile = { z: 16, x: 55_247, y: 30_252 };
    const street = (id: string, cls: string, name?: string, kind?: string) =>
      feature(2, { id, class: cls, ...(name && { name }), ...(kind && { kind }) }, [
        [
          [0, 100],
          [0, 900],
        ],
      ]);
    const { labels } = buildTileGeometry(
      {
        roads: layer([
          street('osm:way/1', 'road_major', 'Magsaysay Avenue', 'highway=primary'),
          street('osm:way/2', 'road_mid', 'Elias Angeles Street', 'highway=secondary'),
          street('osm:way/3', 'road_mid', 'Taal Avenue', 'highway=tertiary'),
          street('osm:way/4', 'road_minor', 'Jade Street', 'highway=residential'),
          street('osm:way/5', 'road_minor'),
        ]),
      },
      createIdRegistry(),
      tile,
    );
    expect(labels.map(({ text, rank, band }) => ({ text, rank, band }))).toEqual([
      { text: 'Magsaysay Avenue', rank: LabelRank.roadMajor, band: { min: 14 } },
      { text: 'Elias Angeles Street', rank: LabelRank.street, band: { min: 15.5 } },
      { text: 'Taal Avenue', rank: LabelRank.streetMinor, band: { min: 17.5 } },
      { text: 'Jade Street', rank: LabelRank.streetMinor, band: { min: 18 } },
    ]);
    expect(labels[0]!.angle).toBeCloseTo(Math.PI / 2); // north–south, y down
  });

  it('names only the key streets at the Street level', () => {
    const at = (cls: string, kind?: string) => streetLabel(cls, kind);
    expect(at('road_major')).toEqual({ rank: LabelRank.roadMajor, band: { min: 14 } });
    expect(at('road_mid', 'highway=secondary')?.band).toEqual({ min: 15.5 });
    expect(at('road_mid', 'highway=secondary_link')?.band).toEqual({ min: 15.5 });
    expect(at('road_mid', 'highway=tertiary')?.band).toEqual({ min: 17.5 });
    expect(at('road_mid')?.band).toEqual({ min: 17.5 }); // unknown kind: the cautious tier
    expect(at('road_mid', 'amenity=parking')?.band).toEqual({ min: 17.5 });
    expect(at('road_minor', 'highway=residential')?.band).toEqual({ min: 18 });
    expect(at('path', 'highway=footway')?.band).toEqual({ min: 18.5 });
    expect(at('building')).toBeUndefined();
  });

  it('labels places at their point, ranked and banded by what they name', () => {
    const tile = { z: 8, x: 215, y: 118 };
    const place = (id: string, props: Record<string, string | boolean>) =>
      feature(1, { id, class: 'place_label', ...props }, [[[2048, 2048]]]);
    const { labels } = buildTileGeometry(
      {
        labels: layer([
          place('osm:relation/1', { name: 'Camarines Sur', place: 'province' }),
          place('osm:node/2', { name: 'Naga', place: 'city' }),
          place('osm:node/3', { name: 'Abella', place: 'quarter', subdivision_label: true }),
          place('osm:node/4', { name: 'Some Sitio', place: 'hamlet' }),
          place('osm:node/5', { place: 'hamlet' }),
        ]),
      },
      createIdRegistry(),
      tile,
    );
    expect(labels.map(({ text, rank, band }) => ({ text, rank, band }))).toEqual([
      { text: 'Camarines Sur', rank: LabelRank.province, band: { min: 0, max: 9.5 } },
      { text: 'Naga', rank: LabelRank.city, band: { min: 0, max: 13 } },
      { text: 'Abella', rank: LabelRank.subdivision, band: { min: 10.5, max: 16 } },
      { text: 'Some Sitio', rank: LabelRank.place, band: { min: 13.5 } },
    ]);
    // The tile's center, in lng/lat.
    const [lng, lat] = tileToLngLat(tile, { x: 2048, y: 2048 });
    expect(labels[0]).toMatchObject({ lng, lat });
    expect(lng).toBeCloseTo(-180 + (215.5 / 256) * 360, 6);
    expect(lat).toBeGreaterThan(13);
    expect(lat).toBeLessThan(15);
  });

  it('rescales other extents to 4096', () => {
    const { points } = buildTileGeometry(
      {
        poi: layer(
          [feature(1, { id: 'osm:node/8', class: 'building_market' }, [[[256, 512]]])],
          512,
        ),
      },
      createIdRegistry(),
    );
    expect(vertices(points)[0]).toMatchObject({ x: 2048, y: 4096 });
  });

  it('gives each feature id one stable index across tiles', () => {
    const registry = createIdRegistry();
    const road = (id: string) =>
      feature(2, { id, class: 'road_minor' }, [
        [
          [0, 0],
          [1, 1],
        ],
      ]);
    const a = buildTileGeometry(
      { roads: layer([road('osm:way/9'), road('osm:way/10')]) },
      registry,
    );
    expect(registry.takeNew().map((f) => f.id)).toEqual(['osm:way/9', 'osm:way/10']);
    const b = buildTileGeometry({ roads: layer([road('osm:way/10')]) }, registry);
    expect(registry.takeNew()).toEqual([]);
    expect([...a.lines.ids]).toEqual([1, 1, 2, 2]);
    expect([...b.lines.ids]).toEqual([2, 2]);
  });

  it('collects labels for features with an anchor and a name', () => {
    const plaza = feature(
      3,
      {
        id: 'osm:way/11',
        class: 'park',
        name: 'Plaza',
        landmark: true,
        label_lng: 123.5,
        label_lat: 13.5,
      },
      [square(0, 0, 100)],
    );
    const statue = feature(
      1,
      { id: 'osm:node/12', class: 'monument', name: 'Statue', label_lng: 1, label_lat: 2 },
      [[[5, 5]]],
    );
    const unnamed = feature(1, { id: 'osm:node/13', class: 'monument' }, [[[6, 6]]]);
    const registry = createIdRegistry();
    const tile = (x: number) =>
      buildTileGeometry(
        { landuse: layer([plaza]), poi: layer([statue, unnamed]) },
        registry,
      ).labels.map((l) => ({ ...l, x }));
    const [a, b] = [tile(0), tile(1)];
    expect(a).toEqual([
      {
        id: 1,
        text: 'Plaza',
        rank: LabelRank.landmark,
        lng: 123.5,
        lat: 13.5,
        band: { min: 16 },
        x: 0,
      },
      { id: 2, text: 'Statue', rank: LabelRank.monument, lng: 1, lat: 2, band: { min: 18 }, x: 0 },
    ]);
    // The same feature in another tile carries the same id and anchor.
    expect(b.map(({ x: _x, ...l }) => l)).toEqual(a.map(({ x: _x, ...l }) => l));
  });

  it('adds roads as strips of their real width when it knows the tile', () => {
    const tile = { z: 16, x: 55_247, y: 30_252 }; // ~13.6° N
    const perUnit = metersPerUnit(tile);
    expect(perUnit).toBeGreaterThan(0.13);
    expect(perUnit).toBeLessThan(0.15);
    const road = feature(2, { id: 'osm:way/20', class: 'road_mid', width: 10 }, [
      [
        [100, 100],
        [300, 100],
      ],
    ]);
    const { fills, lines } = buildTileGeometry({ roads: layer([road]) }, createIdRegistry(), tile);
    expect(lines.positions.length / 2).toBe(2); // the 1-cell line is still there for low zoom
    const strip = vertices(fills);
    expect(strip.every((v) => v.flags === Flags.corridor && v.cls === classId('road_mid'))).toBe(
      true,
    );
    const ys = strip.map((v) => v.y!);
    const half = 10 / 2 / perUnit;
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(2 * half, -0.5);
    const xs = strip.map((v) => v.x!);
    expect(Math.min(...xs)).toBeCloseTo(100 - half, -0.5); // a round end
  });

  it('gives the road layer its records, and none in tiles too coarse for it', () => {
    const road = feature(2, { id: 'osm:way/20', class: 'road_mid', width: 10 }, [
      [
        [100, 100],
        [300, 100],
      ],
    ]);
    const built = (z: number) =>
      buildTileGeometry({ roads: layer([road]) }, createIdRegistry(), { z, x: 1, y: 1 }, 16);
    const near = built(16);
    expect(near.roads!.records).toHaveLength(ROAD_STRIDE);
    expect(transferables(near)).toContain(near.roads!.records.buffer);
    expect(built(13).roads).toBeUndefined();
    // What the legend asks after goes with it, from the worker.
    expect(near.marks![0]).toBe(TileMark.verge);
    expect(transferables(near)).toContain(near.marks!.buffer);
    expect(built(13).marks).toBeUndefined();
  });

  it('knows the homes by their size, each in the tile that has its middle', () => {
    const tile = { z: 16, x: 55192, y: 30266 };
    const meters = metersPerUnit(tile);
    const side = (m: number) => Math.round(m / meters);
    const house = (id: string, x: number, m: number, more: TileFeatureLike['properties'] = {}) =>
      feature(3, { id, class: 'building', height: 4, ...more }, [square(x, 500, side(m))]);
    const built = (roofs: TileFeatureLike[]) =>
      buildTileGeometry({ map: layer(roofs) }, createIdRegistry(), tile, 16);
    const near = built([
      house('hall', 100, 40),
      house('home', 1000, 9),
      house('shed', 1500, 2),
      house('school', 1800, 9, { class: 'building_school' }),
      house('ground', 2100, 9, { height: 0 }),
      house('next', 4095, 9),
    ]);
    const half = side(9) / 2;
    // Its index is the one in the id buffer, which goes by what came first; its seed goes by its name.
    expect(near.homes).toHaveLength(HOME_STRIDE);
    const [index, x, y, seed, ...box] = near.homes!;
    expect([index, x, y, seed]).toEqual([2, 1000 + half, 500 + half, hashString('home') & 0xffffff]); // prettier-ignore
    // And the box that it fits in.
    expect([box[0], box[1], box[4]]).toEqual([1000 + half, 500 + half, half]);
    expect(Math.hypot(box[2]!, box[3]!)).toBeCloseTo(half);
    expect(transferables(near)).toContain(near.homes!.buffer);
    expect(built([house('hall', 100, 40)]).homes).toBeUndefined();
  });

  it('knows what of it is lit at night: its streets, its houses and what is open', () => {
    const tile = { z: 16, x: 55192, y: 30266 };
    const kinds = (features: TileFeatureLike[], at = tile) => {
      const made = buildTileGeometry({ map: layer(features) }, createIdRegistry(), at, 16);
      const lit = (made.glow ?? []).filter((_, i) => i % GLOW_STRIDE === 2);
      return { made, lit: [...new Set(lit)].sort((a, b) => a - b) };
    };
    const street = (cls: string, more = {}) =>
      feature(2, { id: cls, class: cls, ...more }, [[[100, 100], [900, 100]]]); // prettier-ignore
    const roof = (cls: string, more = {}) =>
      feature(3, { id: cls, class: cls, height: 4, ...more }, [square(1000, 500, 90)]);
    const { made, lit } = kinds([
      street('road_major'),
      street('road_minor'),
      roof('building'),
      roof('building_hospital'),
      feature(1, { id: 'pumps', class: 'poi', kind: 'amenity=fuel' }, [[[2000, 2000]]]),
    ]);
    expect(lit).toEqual([Lit.home, Lit.always, Lit.major, Lit.minor]);
    expect(transferables(made)).toContain(made.glow!.buffer);
    // Not the region round the city, nor what has no roof or is too coarse.
    expect(kinds([street('road_major', { region: true })]).lit).toEqual([]);
    expect(kinds([roof('building', { height: 0 })]).lit).toEqual([]);
    expect(kinds([roof('building')], { z: 13, x: 6899, y: 3783 }).made.glow).toBeUndefined();
  });

  it('tells which crowns stand by a river or a pond, in the finest tiles, but not by a pool', () => {
    const tree = feature(1, { id: 'osm:node/1', class: 'tree', crown: 8, height: 8 }, [
      [[1000, 1000]],
    ]);
    const built = (z: number, water: TileFeatureLike) =>
      buildTileGeometry({ map: layer([tree, water]) }, createIdRegistry(), { z, x: 1, y: 1 }, 16);
    const river = feature(2, { id: 'osm:way/2', class: 'water_river' }, [
      [
        [1000, 1100],
        [1200, 1100],
      ],
    ]);
    const pond = (kind: string) =>
      feature(3, { id: 'osm:way/3', class: 'water_area', kind }, [square(1020, 1020, 200)]);
    const near = built(16, river);
    expect(near.shoreTrees).toHaveLength(SHORE_STRIDE);
    expect([...near.shoreTrees!.slice(0, 2)]).toEqual([1000, 1000]);
    expect(transferables(near)).toContain(near.shoreTrees!.buffer);
    expect(built(16, pond('natural=water')).shoreTrees).toHaveLength(SHORE_STRIDE);
    expect(built(16, pond('leisure=swimming_pool')).shoreTrees).toBeUndefined();
    expect(built(15, river).shoreTrees).toBeUndefined();
    // Nor where traffic goes by.
    const street = feature(2, { id: 'osm:way/4', class: 'road_minor' }, [
      [
        [900, 950],
        [1200, 950],
      ],
    ]);
    const busy = { map: layer([tree, river, street]) };
    expect(
      buildTileGeometry(busy, createIdRegistry(), { z: 16, x: 1, y: 1 }, 16).shoreTrees,
    ).toBeUndefined();
  });

  it('tells the simulation which trees stand by a street', () => {
    const tree = feature(1, { id: 'osm:node/1', class: 'tree', crown: 8, height: 8 }, [
      [[1000, 1000]],
    ]);
    const street = (y: number) =>
      feature(2, { id: 'osm:way/2', class: 'road_minor', width_m: 6 }, [
        [
          [500, y],
          [1500, y],
        ],
      ]);
    const built = (y: number) =>
      buildTileGeometry({ map: layer([tree, street(y)]) }, createIdRegistry(), { z: 16, x: 1, y: 1 }, 16); // prettier-ignore
    const near = built(1030);
    expect([...near.life.roadTrees!.slice(0, 2)]).toEqual([1000, 1000]);
    expect(transferables(near)).toContain(near.life.roadTrees!.buffer);
    expect(built(4000).life).not.toHaveProperty('roadTrees');
  });

  it('adds no strips without a tile address or a width', () => {
    const road = feature(2, { id: 'osm:way/21', class: 'road_mid', width: 10 }, [
      [
        [0, 0],
        [9, 0],
      ],
    ]);
    const path = feature(2, { id: 'osm:way/22', class: 'path' }, [
      [
        [0, 0],
        [9, 0],
      ],
    ]);
    expect(buildTileGeometry({ roads: layer([road]) }, createIdRegistry()).fills.ids).toHaveLength(
      0,
    );
    const tile = { z: 16, x: 55_247, y: 30_252 };
    expect(
      buildTileGeometry({ roads: layer([path]) }, createIdRegistry(), tile).fills.ids,
    ).toHaveLength(0);
  });

  it('finds a place in a tile, the inverse of tileToLngLat', () => {
    const tile = { z: 16, x: 55_247, y: 30_252 };
    for (const p of [
      { x: 0, y: 0 },
      { x: 1234, y: 3210 },
      { x: -500, y: 4600 },
    ]) {
      const [lng, lat] = tileToLngLat(tile, p);
      const back = lngLatToTile(tile, lng, lat);
      expect(back.x).toBeCloseTo(p.x, 6);
      expect(back.y).toBeCloseTo(p.y, 6);
    }
  });

  it('leaves strips out of tiles too coarse to be drawn at Place level', () => {
    const road = () =>
      feature(2, { id: 'osm:way/23', class: 'road_mid', width: 10 }, [
        [
          [100, 100],
          [300, 100],
        ],
      ]);
    const strips = (z: number) =>
      buildTileGeometry(
        { roads: layer([road()]) },
        createIdRegistry(),
        { z, x: 55_247 >> (16 - z), y: 30_252 >> (16 - z) },
        16,
      ).fills.ids.length;
    expect(strips(16)).toBeGreaterThan(0);
    expect(strips(15)).toBeGreaterThan(0); // the parent stands in while a tile loads
    expect(strips(14)).toBe(0);
  });

  it('carries the variant byte for furniture and roofs', () => {
    expect(variantCode('furniture', 'fountain')).toBe(2);
    expect(variantCode('furniture', 'swing')).toBe(0);
    expect(variantCode('building', 'flat')).toBe(1);
    expect(variantCode('building', 'gabled')).toBe(2);
    expect(variantCode('park', 'flat')).toBe(0);
    const { points } = buildTileGeometry(
      {
        poi: layer([
          feature(1, { id: 'osm:node/23', class: 'furniture', variant: 'flagpole' }, [[[1, 1]]]),
        ]),
      },
      createIdRegistry(),
    );
    const meta = points.meta;
    expect(meta[3]).toBe(3);
  });

  it('extracts explicitly authored flag designs without guessing flags on other poles', () => {
    const { life } = buildTileGeometry(
      {
        poi: layer([
          feature(1, { id: 'osm:node/21', class: 'furniture', variant: 'flagpole', flag: 'PH' }, [
            [[100, 200]],
          ]),
          feature(1, { id: 'osm:node/22', class: 'furniture', variant: 'flagpole' }, [
            [[300, 400]],
          ]),
          feature(1, { id: 'osm:node/23', class: 'furniture', variant: 'flagpole', flag: 'PH' }, [
            [[-100, 200]],
          ]),
        ]),
      },
      createIdRegistry(),
      { z: 16, x: 55192, y: 30266 },
    );
    expect([...life.flagpoles!]).toEqual([100, 200, 1]);
  });

  it('records the walls of what stands, for the shadow layer', () => {
    const build = (props: Record<string, unknown>, z = 16) =>
      buildTileGeometry(
        { buildings: layer([feature(3, { id: 'osm:way/9', ...props }, [square(100, 100, 50)])]) },
        createIdRegistry(),
        { z, x: 0, y: 0 },
        16,
      );
    const house = build({ class: 'building', height: 7.4 });
    expect(house.walls).toHaveLength(4 * WALL_STRIDE);
    // As high as the cells hold it, or a roof would lie in its own shadow.
    expect(house.walls![4]).toBe(7);
    expect(transferables(house)).toContain(house.walls!.buffer);
    // A shop's are told from the others, for its awnings in the legend.
    const shops = (walls?: Int16Array) => [...walls!.filter((_, i) => i % WALL_STRIDE === 5)];
    expect(shops(house.walls).map((of) => of & 1)).toEqual([0, 0, 0, 0]);
    // And over that are a building's dice, the same on all its walls and in every tile.
    expect(new Set(shops(house.walls)).size).toBe(1);
    const shop = build({ class: 'building', height: 7.4, frontage: 'food' });
    expect(shops(shop.walls)).toEqual(shops(house.walls).map((of) => of | 1));
    expect(build({ class: 'building_school', height: 0 }).walls).toBeUndefined();
    expect(build({ class: 'grass' }).walls).toBeUndefined();
    expect(build({ class: 'building', height: 7 }, 12).walls).toBeUndefined();
  });

  describe('trees', () => {
    const tile = { z: 16, x: 55_194, y: 30_268 };
    const units = (meters: number) => meters / metersPerUnit(tile);
    const tree = (props: Record<string, unknown> = {}) =>
      feature(1, { id: 'osm:node/40', class: 'tree', height: 10, crown: 8, ...props }, [
        [[2000, 2000]],
      ]);
    const build = (f: TileFeatureLike) =>
      buildTileGeometry({ poi: layer([f]) }, createIdRegistry(), tile);

    it('records each tree for the tree layer, the same in every tile that has it', () => {
      const { trees } = build(tree());
      expect(trees).toHaveLength(TREE_STRIDE);
      expect(Array.from(trees!.slice(0, 2))).toEqual([2000, 2000]);
      expect(trees![2]).toBeCloseTo(units(4), 2);
      expect(trees![3]).toBe(10);
      expect(trees![5]).toBe(0);
      expect(build(tree()).trees).toEqual(trees);
      expect(build(tree()).woods).toBeUndefined();
      expect(build(feature(3, { id: 'w', class: 'trees' }, [square(0, 0, 100)])).woods).toBe(true);
      expect(build(tree({ variant: 'palm' })).trees![5]).toBe(1);
      expect(build(tree({ id: 'osm:node/41' })).trees![4]).not.toBe(trees![4]);
    });

    it('has no tree right by a billboard that only a satellite saw', () => {
      const at = tileToLngLat(tile, { x: 2000, y: 2000 + units(3) });
      const by = (id: string, facing = 0) => {
        const planting = { hoardings: [{ at, facing, width: 15 }] };
        return buildTileGeometry({ poi: layer([tree({ id })]) }, createIdRegistry(), tile, 16, false, false, false, false, false, false, 0, false, undefined, undefined, undefined, undefined, true, false, planting).trees; // prettier-ignore
      };
      expect(by('canopy:abc')).toBeUndefined();
      expect(by('canopy:abc', 90)).toBeUndefined();
      expect(by('osm:node/40')).toHaveLength(TREE_STRIDE);
      expect(build(tree({ id: 'canopy:abc' })).trees).toHaveLength(TREE_STRIDE);
    });

    it('plants what the city has along its creeks and streets, for no map has it', () => {
      const plant = (planting: Planting, letter = 't', at = tile) => {
        const layers = {
          roads: layer([
            feature(2, { id: 'r', class: 'road_major', kind: 'highway=primary', width: 8 }, [
              [[0, 3000], [4096, 3000]], // prettier-ignore
            ]),
          ]),
          water: layer([
            feature(2, { id: 's', class: 'water_stream', kind: 'waterway=stream' }, [
              [[0, 1000], [4096, 1000]], // prettier-ignore
            ]),
          ]),
        };
        const bounds: [number, number, number, number] = [123, 13, 124, 14];
        return buildTileGeometry(layers, createIdRegistry(), at, 16, false, false, false, false, false, false, 0, false, undefined, { bounds, rows: [letter] }, undefined, undefined, true, false, planting); // prettier-ignore
      };
      const places = {
        highway: { planted: 1, kinds: [{ to: 1, from: 0.25, until: 0.5, palm: false }] },
      };
      expect(plant({}).woods).toBeUndefined();
      expect(plant({}).trees).toBeUndefined();
      const creeks = plant({ creeks: 1 });
      expect(creeks.woods).toBe(true);
      const band = vertices(creeks.fills).filter(({ cls }) => cls === classId('trees'));
      expect(band.length).toBeGreaterThan(20);
      const { trees } = plant({ places });
      expect(trees!.length / TREE_STRIDE).toBeGreaterThan(10);
      for (let i = 0; i < trees!.length; i += TREE_STRIDE) {
        const dice = (trees![i + 4]! % 1024) / 1024;
        expect(dice).toBeGreaterThanOrEqual(0.25);
        expect(dice).toBeLessThanOrEqual(0.5);
      }
      // Downtown there is no room, and coarser tiles have no single trees of it.
      expect(plant({ places }, 'c').trees).toBeUndefined();
      expect(plant({ places }, 'old', { ...tile, z: 15 }).trees).toBeUndefined();
    });

    it('draws a crown of its diameter around the tree', () => {
      const { crowns, fills, points } = build(tree());
      // Crowns are kept apart from the ground: the crown pass redraws them as they sway.
      expect(fills.positions).toHaveLength(0);
      const crown = vertices(crowns);
      expect(crown.every((v) => v.cls === classId('tree_crown'))).toBe(true);
      // Its outline around the trunk, and no more: a city has tens of thousands of crowns.
      expect(crown).toHaveLength(CROWN_CELL_SIDES + 1);
      expect(crowns.indices).toHaveLength(3 * CROWN_CELL_SIDES);
      const radii = crown.slice(1).map((v) => Math.hypot(v.x! - 2000, v.y! - 2000));
      const mean = radii.reduce((a, b) => a + b, 0) / radii.length;
      expect(mean / units(4)).toBeGreaterThan(0.96);
      expect(mean / units(4)).toBeLessThan(1.04);
      expect(crowns.surfaceSize).toBe(4);
      expect(crowns.surface).toHaveLength(crown.length * 4);
      // Its surface is 0 at the trunk, 1 around the rim.
      expect(Array.from(crowns.surface.slice(0, 3))).toEqual([0, 0, 0]);
      for (let i = 4; i < crowns.surface.length; i += 4)
        expect(Math.hypot(crowns.surface[i]!, crowns.surface[i + 1]!)).toBeCloseTo(1);
      // The height is the tree's: it decides what the crown covers.
      expect(crown.every((v) => v.height === 10)).toBe(true);
      // Each vertex carries its reach from the trunk, how far it swings.
      Array.from(crowns.ridge).forEach((reach, i) => {
        expect(reach).toBeCloseTo(Math.hypot(crown[i]!.x! - 2000, crown[i]!.y! - 2000), -0.5);
      });
      // The tree itself still claims the center cell, with its kind.
      expect(vertices(points)).toEqual([expect.objectContaining({ cls: classId('tree') })]);
    });

    it('draws no crown without a size or a tile to measure it in', () => {
      expect(build(tree({ crown: undefined })).crowns.positions).toHaveLength(0);
      const { crowns } = buildTileGeometry({ poi: layer([tree()]) }, createIdRegistry());
      expect(crowns.positions).toHaveLength(0);
    });

    it('keeps the visible crown inside the parking exclusion through storm wind and recoil', () => {
      const { crowns, life } = build(tree());
      const exclusions = life.areas!.filter((a) => a.kind === 'parking-exclusion');
      expect(exclusions).toHaveLength(1);
      const maxWind = WIND_PRESETS.storm * (1 + WIND_VARIATION.breathe);
      for (const metersPerCell of [0.2, 0.6, 1.5]) {
        const unitsPerCell = units(metersPerCell);
        for (let i = 1; i < crowns.positions.length / 2; i++) {
          for (const [gust, wake] of [
            [maxWind, 0],
            [0, maxWind],
            [maxWind / 2, maxWind / 2],
          ]) {
            for (const time of [0, 0.3, 1]) {
              const [dx, dy] = swayOffset(
                crowns.ridge[i]! / unitsPerCell,
                gust!,
                wake!,
                time,
                i % 13,
              );
              expect(
                pointInside(
                  {
                    x: crowns.positions[2 * i]! + dx * unitsPerCell,
                    y: crowns.positions[2 * i + 1]! + dy * unitsPerCell,
                  },
                  exclusions[0]!.rings,
                ),
              ).toBe(true);
            }
          }
        }
      }
    });

    it('spaces a tree row’s crowns a crown apart', () => {
      const row = feature(2, { id: 'osm:way/41', class: 'tree', height: 10, crown: 8 }, [
        [
          [1000, 1000],
          [1000 + Math.round(units(40)), 1000],
        ],
      ]);
      const { crowns, life } = buildTileGeometry(
        { landuse: layer([row]) },
        createIdRegistry(),
        tile,
      );
      // At 0, 8, 16, 24, 32, and 40 m: six crowns, each around its own trunk.
      const trunks = Array.from({ length: crowns.surface.length / 4 }, (_, i) => i).filter(
        (i) => crowns.surface[i * 4] === 0 && crowns.surface[i * 4 + 1] === 0,
      );
      expect(trunks).toHaveLength(6);
      expect(life.areas!.filter((a) => a.kind === 'parking-exclusion')).toHaveLength(6);
    });

    it('gives each tree its own lumpy crown, the same wherever it is built', () => {
      const ring = crownRing({ x: 0, y: 0 }, 100, 7);
      expect(ring).toHaveLength(25);
      expect(ring.at(-1)).toEqual(ring[0]);
      const radii = ring.slice(0, -1).map((p) => Math.hypot(p.x, p.y));
      const mean = radii.reduce((a, b) => a + b, 0) / radii.length;
      expect(mean).toBeCloseTo(100, 6);
      for (const r of radii) {
        expect(r).toBeGreaterThan(70);
        expect(r).toBeLessThan(130);
      }
      // Not a circle.
      expect(Math.max(...radii) - Math.min(...radii)).toBeGreaterThan(10);
      expect(crownRing({ x: 0, y: 0 }, 100, 7)).toEqual(ring);
      expect(crownRing({ x: 0, y: 0 }, 100, 8)).not.toEqual(ring);
      expect(ringTriangles(ring)).toHaveLength(22 * 3);
    });

    it('seeds a crown by its tree, so the same tree keeps its shape across tiles', () => {
      const a = vertices(build(tree()).crowns);
      const b = vertices(build(tree({ id: 'osm:node/41' })).crowns);
      expect(vertices(build(tree()).crowns)).toEqual(a);
      expect(b).not.toEqual(a);
      expect(hashString('osm:node/40')).toBe(hashString('osm:node/40'));
      expect(hashString('osm:node/40')).not.toBe(hashString('osm:node/41'));
    });

    it('gives the crowns along a tree row different shapes', () => {
      const row = feature(2, { id: 'osm:way/42', class: 'tree', height: 10, crown: 8 }, [
        [
          [1000, 1000],
          [1000 + Math.round(units(16)), 1000],
        ],
      ]);
      const { crowns } = buildTileGeometry({ landuse: layer([row]) }, createIdRegistry(), tile);
      const v = vertices(crowns);
      const size = CROWN_CELL_SIDES + 1;
      // Each crown's shape around its own trunk (its trees are 8 m apart along x).
      const starts = v.flatMap((_, i) =>
        crowns.surface[i * 4] === 0 && crowns.surface[i * 4 + 1] === 0 ? [i] : [],
      );
      const shape = (start: number) =>
        v.slice(start, start + size).map((p) => [p.x! - v[start]!.x!, p.y!]);
      expect(starts.length).toBeGreaterThanOrEqual(2);
      expect(shape(starts[1]!)).not.toEqual(shape(starts[0]!));
    });

    it('walks a line in equal steps, around its bends', () => {
      const line = [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
      ];
      expect(pointsAlong(line, 4)).toEqual([
        { x: 0, y: 0 },
        { x: 4, y: 0 },
        { x: 8, y: 0 },
        { x: 10, y: 2 },
        { x: 10, y: 6 },
        { x: 10, y: 10 },
      ]);
      expect(pointsAlong(line, 0)).toEqual([]);
    });

    it('records the tree kind in the variant byte', () => {
      expect(variantCode('tree', 'palm')).toBe(1);
      expect(variantCode('tree', 'needleleaved')).toBe(2);
      expect(variantCode('trees', 'broadleaved')).toBe(3);
      expect(variantCode('tree', 'baobab')).toBe(0);
    });
  });

  it('sets a flat roof by its longest wall, not by where a tile cut it', () => {
    const ring = [
      { x: 100, y: 100 },
      { x: 400, y: 200 },
      { x: 350, y: 350 },
      { x: 50, y: 250 },
      { x: 100, y: 100 },
    ];
    expect((wallAngle(ring) / 255) * Math.PI).toBeCloseTo(Math.atan2(100, 300), 1);
    const cut = [
      { x: 0, y: 0 },
      { x: 100, y: 100 },
      { x: 0, y: 900 },
      { x: 0, y: 0 },
    ];
    expect((wallAngle(cut) / 255) * Math.PI).toBeCloseTo(Math.atan2(800, -100), 1);
  });

  it('centers a pitched roof frame on the long axis, with south-positive across distance', () => {
    const pts = (ring: [number, number][]) => ring.map(([x, y]) => ({ x, y }));
    // A 200 × 60 rectangle: the ridge runs east-west through y = 30.
    const wide = roofRidge(
      pts([
        [0, 0],
        [200, 0],
        [200, 60],
        [0, 60],
        [0, 0],
      ]),
    );
    expect(wide.angle).toBe(0);
    expect(wide.cx).toBeCloseTo(100);
    expect(wide.cy).toBeCloseTo(30);
    // The light comes from the south (y grows southward), so the south slope is lit.
    expect(wide.ux).toBeCloseTo(1);
    expect(wide.uy).toBeCloseTo(0);
    // A tall rectangle: the ridge runs north-south (90°, byte ~128).
    const tall = roofRidge(
      pts([
        [0, 0],
        [60, 0],
        [60, 200],
        [0, 200],
        [0, 0],
      ]),
    );
    expect(tall.angle).toBe(128);
    expect(tall.cx).toBeCloseTo(30);
    expect(tall.cy).toBeCloseTo(100);
  });

  it('gives pitched roofs a surface, a flag and their half width', () => {
    const gabled = feature(3, { id: 'osm:way/40', class: 'building', height: 6 }, [
      square(0, 0, 100),
    ]);
    const flat = feature(3, { id: 'osm:way/41', class: 'building', height: 6, variant: 'flat' }, [
      square(200, 0, 100),
    ]);
    const ground = feature(3, { id: 'osm:way/42', class: 'building_school' }, [
      square(400, 0, 100),
    ]);
    const { fills } = buildTileGeometry(
      { buildings: layer([gabled, flat, ground]) },
      createIdRegistry(),
    );
    const v = vertices(fills);
    const ridged = (i: number) => (v[i]!.flags! & Flags.ridged) !== 0;
    expect([0, 5, 10].map(ridged)).toEqual([true, false, false]);
    const reach = [...fills.ridge];
    expect(reach[0]).toBeGreaterThan(0);
    expect(reach.slice(0, 5)).toEqual(Array(5).fill(reach[0]));
    expect(reach.slice(5).every((d) => d === 0)).toBe(true);
    expect([...fills.surface!.slice(0, 20)].some((d) => d !== 0)).toBe(true);
    expect([...fills.surface!.slice(20)].every((d) => d === 0)).toBe(true);
  });
});

describe('buildTileGeometry life', () => {
  const tile = { z: 16, x: 55192, y: 30266 };

  it('keeps a duplicated shared road vertex without creating a zero-length routing piece', () => {
    const { life } = buildTileGeometry(
      {
        roads: layer([
          feature(2, { class: 'road_mid', id: 'through', width: 10, oneway: 1 }, [
            [
              [100, 200],
              [200, 200],
              [200, 200],
              [300, 200],
            ],
          ]),
          feature(2, { class: 'road_minor', id: 'side', width: 6, oneway: -1 }, [
            [
              [200, 200],
              [200, 300],
            ],
          ]),
        ]),
      },
      createIdRegistry(),
      tile,
    );
    expect(Array.from(life.starts)).toEqual([0, 3, 5, 7]);
    expect(Array.from(life.coords.slice(0, 6))).toEqual([100, 200, 200, 200, 200, 200]);
    expect(Array.from(life.kinds)).toEqual([
      LifeLine.roadMid,
      LifeLine.roadMid,
      LifeLine.roadMinor,
    ]);
    expect(Array.from(life.widths)).toEqual([10, 10, 6]);
    expect(Array.from(life.lineIds!)).toEqual([
      hashString('through'),
      hashString('through'),
      hashString('side'),
    ]);
    expect(Array.from(life.oneway!)).toEqual([1, 1, -1]);
    expect(Array.from(life.spawnGroups!)).toEqual([0, 0, 1]);
  });

  it('starts junction splitting at the existing z13 Life tile boundary', () => {
    for (const z of [12, 13]) {
      const { life } = buildTileGeometry(
        {
          roads: layer([
            feature(2, { class: 'road_mid', id: 'through', width: 10 }, [
              [
                [100, 200],
                [200, 200],
                [300, 200],
              ],
            ]),
            feature(2, { class: 'road_minor', id: 'side', width: 6 }, [
              [
                [200, 200],
                [200, 300],
              ],
            ]),
          ]),
        },
        createIdRegistry(),
        { z, x: tile.x >> (16 - z), y: tile.y >> (16 - z) },
      );
      expect(life.kinds).toHaveLength(z === 12 ? 2 : 3);
      expect(life.spawnGroups === undefined).toBe(z === 12);
    }
  });

  it('protects production signal lookahead, setback and vehicle half-length', () => {
    // Inside 67 m + the 6 m controller radius + quantization, outside either reduced allowance.
    const junction = 1000 + 73.1 / metersPerUnit(tile);
    const { life } = buildTileGeometry(
      {
        roads: layer([
          feature(2, { class: 'road_mid', id: 'through', width: 10 }, [
            [
              [500, 2000],
              [junction, 2000],
              [3000, 2000],
            ],
          ]),
          feature(2, { class: 'road_minor', id: 'side', width: 6 }, [
            [
              [junction, 1000],
              [junction, 2000],
              [junction, 3000],
            ],
          ]),
        ]),
        poi: layer([
          feature(
            1,
            {
              id: 'signal',
              class: 'furniture',
              variant: 'signals',
              signal_radius: 6,
              signal_a: 90,
              signal_b: 0,
              life_signal: 'mapped',
            },
            [[[1000, 2000]]],
          ),
        ]),
      },
      createIdRegistry(),
      tile,
    );
    expect(Array.from(life.kinds)).toEqual([LifeLine.roadMid, LifeLine.roadMinor]);
    expect(life.spawnGroups).toBeUndefined();
  });

  it('makes shared interior road vertices routable in production geometry', () => {
    const { life } = buildTileGeometry(
      {
        roads: layer([
          feature(2, { class: 'road_mid', id: 'through', width: 10, oneway: 1 }, [
            [
              [100, 200],
              [200, 200],
              [300, 200],
            ],
          ]),
          feature(2, { class: 'road_mid', id: 'cross', width: 8, oneway: -1 }, [
            [
              [200, 100],
              [200, 200],
              [200, 300],
            ],
          ]),
        ]),
      },
      createIdRegistry(),
      tile,
    );
    const roads = Array.from(life.kinds.keys()).filter(
      (line) => life.kinds[line] === LifeLine.roadMid,
    );
    expect(roads).toHaveLength(4);
    expect(roads.map((line) => life.lineIds![line])).toEqual([
      hashString('through'),
      hashString('through'),
      hashString('cross'),
      hashString('cross'),
    ]);
    expect(roads.map((line) => life.widths[line])).toEqual([10, 10, 8, 8]);
    expect(roads.map((line) => life.oneway![line])).toEqual([1, 1, -1, -1]);
    for (const line of roads) {
      const ends = [life.starts[line]!, life.starts[line + 1]! - 1];
      expect(ends.some((v) => life.coords[v * 2] === 200 && life.coords[v * 2 + 1] === 200)).toBe(
        true,
      );
    }
  });

  it('keeps roads, paths, and rivers as life lines, and parks as plazas and roosts', () => {
    const g = buildTileGeometry(
      {
        roads: layer([
          feature(2, { class: 'road_major', id: 'r1', width: 12 }, [
            [
              [0, 10],
              [100, 10],
            ],
          ]),
          feature(2, { class: 'path', id: 'p1' }, [
            [
              [0, 20],
              [50, 20],
            ],
          ]),
          // Region-only features have no life.
          feature(2, { class: 'road_major', id: 'r2', region: true }, [
            [
              [0, 30],
              [100, 30],
            ],
          ]),
        ]),
        landuse: layer([feature(3, { class: 'park', id: 'k1' }, [square(1000, 1000, 200)])]),
      },
      createIdRegistry(),
      tile,
    );
    const { life } = g;
    expect(Array.from(life.kinds)).toEqual([LifeLine.roadMajor, LifeLine.path, LifeLine.plaza]);
    expect(Array.from(life.starts)).toEqual([0, 2, 4, 9]);
    // Roads carry their width, for the lanes vehicles keep to.
    expect(Array.from(life.widths)).toEqual([12, 0, 0]);
    expect(Array.from(life.coords.slice(0, 4))).toEqual([0, 10, 100, 10]);
    expect(Array.from(life.roosts)).toEqual([1100, 1100]);
  });

  it('lets traffic turn where the archive lost the point two streets share', () => {
    const built = (end: number, z = 16) =>
      buildTileGeometry(
        {
          roads: layer([
            feature(2, { class: 'road_mid', id: 'through', width: 10 }, [
              [
                [1000, 2000],
                [3000, 2000],
              ],
            ]),
            feature(2, { class: 'road_minor', id: 'side', width: 6 }, [
              [
                [2000, end],
                [2000, 3000],
              ],
            ]),
          ]),
        },
        createIdRegistry(),
        { z, x: tile.x >> (16 - z), y: tile.y >> (16 - z) },
      ).life;
    for (const z of [13, 14, 15, 16]) {
      const life = built(2001, z);
      expect(Array.from(life.starts)).toEqual([0, 2, 4, 6]);
      expect(Array.from(life.coords.slice(0, 8))).toEqual([
        ...[1000, 2000, 2000, 2001],
        ...[2000, 2001, 3000, 2000],
      ]);
    }
    // One that stops short of the other doesn't meet it.
    expect(built(2004).kinds).toHaveLength(2);
  });

  it('gives traffic a street’s bend as mapped, and all that keeps off it the curve', () => {
    const unit = metersPerUnit(tile);
    const width = 8,
      wide = 2;
    const { life, lines, fills, marks } = buildTileGeometry(
      {
        roads: layer([
          feature(
            2,
            {
              ...{ class: 'road_mid', id: 'bend', width },
              ...{ sidewalk: 'both', sidewalk_src: 'mapped', sidewalk_width: wide },
            },
            [
              [
                [1000, 1000],
                [2000, 1000],
                [2000, 2000],
              ],
            ],
          ),
        ]),
      },
      createIdRegistry(),
      tile,
      16,
    );
    const line = (i: number) =>
      Array.from({ length: life.starts[i + 1]! - life.starts[i]! }, (_, v) => {
        const at = (life.starts[i]! + v) * 2;
        return { x: life.coords[at]!, y: life.coords[at + 1]! };
      });
    // Vehicles find the curve themselves (life/curves.ts), from its corner.
    expect(line(0)).toEqual([
      { x: 1000, y: 1000 },
      { x: 2000, y: 1000 },
      { x: 2000, y: 2000 },
    ]);
    const reach = 10 / unit;
    const curve = fillet(2000, 1000, 1, 0, 0, 1, reach, 1 / unit)!;
    /** How far a point near the bend is from the middle of the street, m. */
    const off = (p: TilePoint) =>
      Math.min(
        ...Array.from({ length: 201 }, (_, i) => {
          const at = curvePose(curve, (i / 100 - 1) * reach, { x: 0, y: 0, hx: 0, hy: 0 });
          return Math.hypot(at.x - p.x, at.y - p.y) * unit;
        }),
      );
    const bent = (p: TilePoint) =>
      p.x > 2000 - reach && p.y < 1000 + reach && p.x < 2100 && p.y > 900;
    const cells = vertices(lines).map((v) => ({ x: v.x!, y: v.y! }));
    expect(cells.filter(bent).length).toBeGreaterThan(3);
    for (const p of cells.filter(bent)) expect(off(p)).toBeLessThan(0.4);
    // Both sidewalks keep beside the carriageway, on either side of the bend.
    for (const walk of [line(1), line(2)]) {
      expect(walk.filter(bent).length).toBeGreaterThan(2);
      for (const p of walk.filter(bent))
        expect(Math.abs(off(p) - (width + wide) / 2)).toBeLessThan(0.4);
    }
    const band = vertices(fills).filter((v) => v.cls === classId('path'));
    for (const p of band.map((v) => ({ x: v.x!, y: v.y! })).filter(bent)) {
      expect(off(p)).toBeGreaterThan(width / 2 - 0.4);
      expect(off(p)).toBeLessThan(width / 2 + wide + 0.4);
    }
    // The legend finds both along their middles, and takes no piece of the curve for a crossing's pad.
    const marked = (kind: number) =>
      Array.from({ length: marks!.length / MARK_STRIDE }, (_, i) =>
        marks!.subarray(i * MARK_STRIDE, (i + 1) * MARK_STRIDE),
      ).filter(([what]) => what === kind);
    expect(marked(TileMark.pad)).toEqual([]);
    const middles = marked(TileMark.sidewalk).map(([, x, y]) => ({ x: x!, y: y! }));
    expect(middles.filter(bent).length).toBeGreaterThan(4);
    for (const p of middles.filter(bent))
      expect(Math.abs(off(p) - (width + wide) / 2)).toBeLessThan(0.4);
    // The carriageway that walkers keep out of has the curve too, in few pieces.
    const ground = life.areas!.filter((a) => a.kind === 'carriageway');
    expect(ground.length).toBeLessThan(8);
    const on = (at: number, side: number) => {
      const pose = curvePose(curve, at * reach, { x: 0, y: 0, hx: 0, hy: 0 });
      const p = { x: pose.x - (pose.hy * side) / unit, y: pose.y + (pose.hx * side) / unit };
      return ground.some((a) => pointInside(p, a.rings));
    };
    for (const at of [-0.9, -0.4, 0, 0.4, 0.9]) {
      expect([on(at, 3.5), on(at, -3.5)]).toEqual([true, true]);
      expect([on(at, 4.5), on(at, -4.5)]).toEqual([false, false]);
    }
  });

  it('bends a street less where a building stands on the inside', () => {
    /** How far the street's middle passes from its corner, m, beside a building this high. */
    const past = (height: number, more: Record<string, string | boolean> = {}) => {
      const { lines } = buildTileGeometry(
        {
          roads: layer([
            feature(2, { class: 'road_minor', id: 'street', width: 6 }, [
              [
                [1000, 1000],
                [2000, 1000],
                [2000, 2000],
              ],
            ]),
          ]),
          // After the streets, in a layer of its own.
          buildings: layer([
            feature(3, { class: 'building', id: 'house', height, ...more }, [
              [
                [1900, 1025],
                [1975, 1025],
                [1975, 1100],
                [1900, 1100],
                [1900, 1025],
              ],
            ]),
          ]),
        },
        createIdRegistry(),
        tile,
        16,
      );
      const street = vertices(lines).filter((v) => v.cls === classId('road_minor'));
      return (
        Math.min(...street.map((v) => Math.hypot(v.x! - 2000, v.y! - 1000))) * metersPerUnit(tile)
      );
    };
    const open = past(0);
    expect(open).toBeGreaterThan(3);
    expect(past(6)).toBeLessThan(0.8 * open);
    expect(past(6, { detail_overhead: true })).toBeCloseTo(open);
  });

  it('lines major and secondary roads with streetlights, and side streets with a lone lamp or two', () => {
    const road = (cls: string, id: string, y: number) =>
      feature(2, { class: cls, id }, [
        [
          [0, y],
          [2000, y],
        ],
      ]);
    const lampsOn = (cls: string) => {
      const { lampStyles } = buildTileGeometry(
        { roads: layer([road(cls, 'r', 500)]) },
        createIdRegistry(),
        tile,
      ).life;
      const styles = [...lampStyles!].map((style) => LAMP_STYLES[style]);
      return { all: styles.length, lone: styles.filter((style) => style === 'bulb').length };
    };
    const [major, mid, minor] = ['road_major', 'road_mid', 'road_minor'].map(lampsOn);
    expect(major).toMatchObject({ lone: 0 });
    expect(mid).toMatchObject({ lone: 0 });
    expect(Math.min(major!.all, mid!.all)).toBeGreaterThan(2 * minor!.all);
    expect(minor!.lone).toBe(minor!.all);
    expect(minor!.lone).toBeGreaterThan(0);
    // Not in another year, whose streets are today's as stand-ins, nor where none would be seen.
    const minorRoad = { roads: layer([road('road_minor', 'r', 500)]) };
    const none = [true, false, false, false, false, false, 0, false] as const;
    const past = buildTileGeometry(minorRoad, createIdRegistry(), tile, 16, ...none, undefined, false, undefined, undefined, false); // prettier-ignore
    expect(past.life.lamps).toHaveLength(0);
    const far = { z: 14, x: tile.x >> (tile.z - 14), y: tile.y >> (tile.z - 14) };
    expect(buildTileGeometry(minorRoad, createIdRegistry(), far).life.lamps).toHaveLength(0);
  });

  it('lines a promenade with lanterns on both sides, and with no other lamps', () => {
    const roads = (cls: string) =>
      layer([feature(2, { class: cls, id: 'osm:way/9' }, [[[500, 0], [500, 2000]]])]); // prettier-ignore
    const lampsOf = (cls: string, at: typeof tile, ways?: ReadonlyMap<string, number>) => {
      const between = Array.from({ length: 17 }, () => undefined);
      const given = [{ roads: roads(cls) }, createIdRegistry(), at, 16, ...between, ways];
      const { life } = buildTileGeometry(...(given as Parameters<typeof buildTileGeometry>));
      return [...(life.lampStyles ?? [])].map((style) => LAMP_STYLES[style]);
    };
    const ways = new Map([['osm:way/9', 15]]);
    const all = lampsOf('road_minor', tile, ways);
    expect(all.length).toBeGreaterThan(20);
    expect(all.length % 2).toBe(0);
    for (const cls of ['road_minor', 'road_mid'])
      expect(new Set(lampsOf(cls, tile, ways))).toEqual(new Set(['lantern']));
    expect(lampsOf('road_minor', tile)).not.toContain('lantern');
  });

  it('tells each streetlight its street: by its name, or as a way of its own', () => {
    const road = (id: string, y: number, name?: string) =>
      feature(2, { class: 'road_mid', id, ...(name && { name }) }, [
        [
          [0, y],
          [2000, y],
        ],
      ]);
    const { life } = buildTileGeometry(
      { roads: layer([road('a', 500, 'Rizal'), road('b', 1500, 'Rizal'), road('c', 3000)]) },
      createIdRegistry(),
      tile,
    );
    const streets = life.lampStreets!;
    expect(streets).toHaveLength(life.lamps.length / LAMP_STRIDE);
    streets.forEach((street, i) =>
      expect(street).toBe(hashString(life.lamps[i * LAMP_STRIDE + 7]! < 2000 ? 'Rizal' : 'c')),
    );
    expect(new Set(streets).size).toBe(2);
    expect(lifeTransferables(life)).toContain(streets.buffer);
  });

  it('lights shops and markets, as areas or points, in the tile that holds them', () => {
    const g = buildTileGeometry(
      {
        buildings: layer([
          feature(3, { class: 'building_market', id: 'm' }, [square(1000, 1000, 200)]),
          feature(1, { class: 'building_market', id: 's' }, [[[3000, 3000]]]),
          feature(3, { class: 'building', id: 'b' }, [square(2000, 2000, 200)]),
        ]),
      },
      createIdRegistry(),
      tile,
    );
    const shops = Array.from(g.life.shops);
    expect(shops).toHaveLength(2 * SHOP_STRIDE);
    expect(shops.slice(0, 2)).toEqual([1100, 1100]);
    expect(shops[2]).toBeCloseTo(Math.hypot(100, 100));
    expect(shops[3]).toBe(0);
    // The box round its walls, which its light comes out of.
    const [x, y, alongX, alongY, half] = shops.slice(4, SHOP_STRIDE);
    expect([x, y, half]).toEqual([1100, 1100, 100]);
    expect(Math.hypot(alongX!, alongY!)).toBeCloseTo(100);
    const point = shops.slice(SHOP_STRIDE);
    expect(point.slice(0, 2)).toEqual([3000, 3000]);
    expect(point[3]).toBe(0);
  });

  it('floodlights landmarks over their footprint, in the tile that holds them', () => {
    const g = buildTileGeometry(
      {
        buildings: layer([
          feature(3, { class: 'building_religious', id: 'c', landmark: true }, [
            square(1000, 1000, 200),
          ]),
          feature(3, { class: 'building', id: 'b' }, [square(2000, 2000, 200)]),
          // In the neighbor's buffer: that tile floodlights it.
          feature(3, { class: 'building_religious', id: 'x', landmark: true }, [
            square(-400, 1000, 200),
          ]),
        ]),
      },
      createIdRegistry(),
      tile,
    );
    const floods = Array.from(g.life.floods);
    expect(floods).toHaveLength(3);
    expect(floods[0]).toBeCloseTo(1100);
    expect(floods[1]).toBeCloseTo(1100);
    // Out to its corners.
    expect(floods[2]).toBeCloseTo(Math.hypot(100, 100));
  });

  it('marks markets, as areas or points, where street vendors gather', () => {
    const g = buildTileGeometry(
      {
        buildings: layer([
          feature(3, { id: 'm1', class: 'building_market' }, [square(100, 100, 200)]),
          feature(3, { id: 'b1', class: 'building' }, [square(600, 600, 100)]),
        ]),
        poi: layer([feature(1, { id: 'm2', class: 'building_market' }, [[[900, 40]]])]),
      },
      createIdRegistry(),
      tile,
    );
    expect(Array.from(g.life.markets).sort((a, b) => a - b)).toEqual([40, 200, 200, 900]);
  });

  it('marks places people gather at, owned by the tile that holds them', () => {
    const g = buildTileGeometry(
      {
        buildings: layer([
          feature(3, { id: 'c1', class: 'building_religious', height: 12 }, [
            square(100, 100, 200),
          ]),
          // Grounds: no height.
          feature(3, { id: 's1', class: 'building_school' }, [square(1000, 1000, 400)]),
          // In the neighbor's buffer: that tile has it.
          feature(3, { id: 'c2', class: 'building_religious', height: 12 }, [
            square(-400, 100, 200),
          ]),
          feature(3, { id: 'b1', class: 'building', height: 6 }, [square(600, 600, 100)]),
        ]),
        landuse: layer([feature(3, { id: 'f1', class: 'farmland' }, [square(2000, 2000, 800)])]),
        poi: layer([
          feature(1, { id: 'p1', class: 'furniture', variant: 'bench' }, [[[50, 60]]]),
          feature(1, { id: 'p2', class: 'furniture', variant: 'fountain' }, [[[70, 80]]]),
          feature(1, { id: 'p3', class: 'furniture', variant: 'flagpole' }, [[[90, 90]]]),
          feature(1, { id: 'p4', class: 'monument' }, [[[300, 900]]]),
        ]),
      },
      createIdRegistry(),
      tile,
    );
    type Place = {
      kind: string | undefined;
      x?: number;
      y?: number;
      radius?: number;
      building?: number;
    };
    const places: Place[] = [];
    for (let i = 0; i < g.life.places.length; i += PLACE_STRIDE) {
      const [x, y, code, radius, building] = g.life.places.slice(i, i + PLACE_STRIDE);
      places.push({ kind: PLACE_CODES[code!], x, y, radius, building });
    }
    const byKind: Partial<Record<string, Place>> = Object.fromEntries(
      places.map((p): [string, Place] => [p.kind ?? '', p]),
    );
    expect(places.map((p) => p.kind).sort()).toEqual(
      ['bench', 'farm', 'fountain', 'monument', 'school', 'worship'].sort(),
    );
    expect(byKind.worship).toMatchObject({ x: 200, y: 200, building: 1 });
    expect(byKind.worship!.radius).toBeCloseTo(200 / Math.sqrt(Math.PI));
    expect(byKind.school).toMatchObject({ x: 1200, y: 1200, building: 0 });
    expect(byKind.bench).toMatchObject({ x: 50, y: 60, radius: 0 });
  });

  it('gives canals, not other streams, to boats', () => {
    const g = buildTileGeometry(
      {
        water: layer([
          feature(2, { id: 'w1', class: 'water_stream', kind: 'waterway=canal' }, [
            [
              [0, 100],
              [4000, 100],
            ],
          ]),
          feature(2, { id: 'w2', class: 'water_stream', kind: 'waterway=stream' }, [
            [
              [0, 900],
              [4000, 900],
            ],
          ]),
        ]),
      },
      createIdRegistry(),
      tile,
    );
    expect(Array.from(g.life.kinds)).toEqual([LifeLine.canal]);
  });

  it('skips roosts that fall in the tile buffer', () => {
    const g = buildTileGeometry(
      { landuse: layer([feature(3, { class: 'trees', id: 't1' }, [square(-300, 10, 100)])]) },
      createIdRegistry(),
      tile,
    );
    expect(g.life.roosts).toHaveLength(0);
  });
});

describe('a river’s banks', () => {
  const tile = { z: 16, x: 55192, y: 30266 };
  const across: [number, number][] = [
    [-80, 1800],
    [4176, 1800],
    [4176, 2300],
    [-80, 2300],
    [-80, 1800],
  ];
  const line: [number, number][] = [
    [-80, 2050],
    [4176, 2050],
  ];
  const river = { id: 'osm:way/1', class: 'water_area', kind: 'natural=water' };
  const pond = { id: 'osm:way/2', class: 'water_area', kind: 'natural=water' };
  const middle = { id: 'osm:way/3', class: 'water_river', kind: 'waterway=river' };
  const build = (features: TileFeatureLike[], rises = true) =>
    buildTileGeometry(
      { water: layer(features) },
      createIdRegistry(),
      tile,
      16,
      true,
      false,
      false,
      rises,
    );

  it('go with the tile and with Life, for the river and not for the pond beside it', () => {
    const geometry = build([
      feature(3, river, [across]),
      feature(3, pond, [square(500, 500, 200)]),
      feature(2, middle, [line]),
    ]);
    const { banks, life } = geometry;
    expect(new Set(banks!.ids).size).toBe(1);
    const ys = banks!.positions.filter((_, i) => i % 2 === 1);
    expect(Math.min(...ys)).toBeGreaterThan(1500);
    expect(life.banks!.length).toBeGreaterThan(0);
    const buffers = transferables(geometry);
    expect(buffers).toContain(banks!.indices.buffer);
    expect(lifeTransferables(life)).toContain(life.banks!.buffer);
    expect(new Set(buffers).size).toBe(buffers.length);
  });

  it('are not there without a river, nor for a pond across the edge of a tile that has one', () => {
    const { banks, life } = build([feature(3, pond, [square(500, 500, 200)])]);
    expect(banks).toBeUndefined();
    expect(life.banks).toBeUndefined();
    const edge = feature(3, pond, [square(4000, 500, 176)]);
    expect(build([edge]).banks).toBeUndefined();
    const both = build([edge, feature(3, river, [across]), feature(2, middle, [line])]);
    expect(both.banks!.ids).not.toContain(1);
    expect(both.banks!.ids).toContain(2);
  });

  it('are empty where a river is only a line, which tells the map to draw it again', () => {
    const { banks, life } = build([feature(2, middle, [line])]);
    expect(banks).toMatchObject({ bed: 0 });
    expect(banks!.indices).toHaveLength(0);
    expect(life.banks).toBeUndefined();
  });

  it('are left out where the city’s rivers stay as they are, and theirs is any water', () => {
    const still = build(
      [feature(3, river, [across]), feature(2, middle, [line.map(([x, y]) => [x, y + 900])])],
      false,
    );
    expect(still.banks).toBeUndefined();
    expect(still.life.banks).toBeUndefined();
    for (const { meta } of [still.fills, still.lines, still.points])
      expect(meta.filter((_, i) => i % 4 === 3)).not.toContain(RiverPart.brook);
    expect(still.fills.meta.filter((_, i) => i % 4 === 3).every((part) => part === 0)).toBe(true);
  });

  it('mark the water of a river, and where it is no more than a line', () => {
    const variants = (features: TileFeatureLike[], part: 'fills' | 'lines', cls: string) => {
      const { meta } = build(features)[part];
      const of = new Set<number>();
      for (let i = 0; i < meta.length; i += 4) if (meta[i] === classId(cls)) of.add(meta[i + 3]!);
      return [...of].sort();
    };
    const lined = feature(2, middle, [line]);
    expect(variants([feature(3, river, [across]), lined], 'fills', 'water_area')).toEqual([
      RiverPart.water,
    ]);
    expect(variants([feature(3, pond, [square(5, 5, 200)])], 'fills', 'water_area')).toEqual([0]);
    expect(variants([lined], 'lines', 'water_river')).toEqual([RiverPart.brook]);
    expect(variants([feature(3, river, [across]), lined], 'lines', 'water_river')).toEqual([0]);
  });
});

describe('parkingStalls', () => {
  const tile = { z: 16, x: 55192, y: 30266 };
  const unitMeters = metersPerUnit(tile);
  const lot = (x: number, y: number, w: number, h: number) => [
    [
      { x, y },
      { x: x + w, y },
      { x: x + w, y: y + h },
      { x, y: y + h },
      { x, y },
    ],
  ];

  it('lays rows of stalls along a lot’s long side, inside it', () => {
    const stalls = parkingStalls(lot(1000, 1000, 600, 150), unitMeters);
    const long = 600 * unitMeters;
    const across = 150 * unitMeters;
    expect(stalls.length).toBe(
      Math.floor(long / STALL.width) * Math.max(1, Math.floor(across / STALL.row)),
    );
    for (const { p, hx, hy } of stalls) {
      expect(p.x).toBeGreaterThan(1000);
      expect(p.x).toBeLessThan(1600);
      expect(p.y).toBeGreaterThan(1000);
      expect(p.y).toBeLessThan(1150);
      // Facing across the rows.
      expect(Math.abs(hx)).toBeCloseTo(0);
      expect(Math.abs(hy)).toBeCloseTo(1);
    }
  });

  it('drops stalls in the tile buffer', () => {
    expect(parkingStalls(lot(-400, 1000, 300, 150), unitMeters)).toHaveLength(0);
  });

  it('reaches the life geometry from parking areas', () => {
    const g = buildTileGeometry(
      { landuse: layer([feature(3, { class: 'parking', id: 'pk' }, [square(1000, 1000, 300)])]) },
      createIdRegistry(),
      tile,
    );
    expect(g.life.spots.length).toBeGreaterThan(0);
    expect(g.life.spots.length % 4).toBe(0);
  });
});

describe('local scene geometry', () => {
  const tile = { z: 16, x: 55192, y: 30266 };
  it('owns a stable site anchor once, independent of clipped render geometry', () => {
    const [lng, lat] = tileToLngLat(tile, { x: 1000, y: 2000 });
    const stop = feature(
      1,
      {
        class: 'furniture',
        id: 's',
        life_site: 'stop',
        life_modes: 2,
        life_covered: true,
        life_lng: lng,
        life_lat: lat,
      },
      [[[3000, 3000]]],
    );
    const g = buildTileGeometry({ poi: layer([stop]) }, createIdRegistry(), tile);
    expect(Array.from(g.life.sites)).toEqual([1000, 2000, 0, 2, 1]);
    const adjacent = buildTileGeometry({ poi: layer([stop]) }, createIdRegistry(), {
      ...tile,
      x: tile.x + 1,
    });
    expect(adjacent.life.sites).toHaveLength(0);
  });
  it('emits solid buildings, water, and fences as walking obstacles, but not grounds', () => {
    const g = buildTileGeometry(
      {
        buildings: layer([
          feature(3, { class: 'building', height: 6 }, [square(100, 100, 30)]),
          feature(3, { class: 'building_school' }, [square(200, 100, 30)]),
        ]),
        water: layer([feature(3, { class: 'water_area' }, [square(300, 100, 30)])]),
        poi: layer([
          feature(2, { class: 'barrier' }, [
            [
              [400, 100],
              [400, 200],
            ],
          ]),
        ]),
      },
      createIdRegistry(),
      tile,
    );
    expect(Array.from(g.life.obstacleClosed)).toEqual([1, 1, 0]);
    expect(g.life.obstacleStarts).toHaveLength(4);
  });
});

it('says what its lots need to know only in a city where cars come and go there', () => {
  const road = (id: string, kind: string, y: number) =>
    feature(2, { class: 'road_minor', id, kind }, [
      [
        [100, y],
        [900, y],
      ],
    ]);
  const ground = (className: string, x: number) =>
    feature(3, { class: className, id: className }, [square(x, 2000, 300)]);
  const build = (parking: boolean) =>
    buildTileGeometry(
      {
        ground: layer([ground('planting', 100), ground('shrubs', 500), ground('grass', 900)]),
        roads: layer([road('aisle', 'highway=service', 500), road('street', '', 900)]),
      },
      ...([createIdRegistry(), { z: 16, x: 55192, y: 30266 }, undefined] as const),
      ...([false, false, false, false, false, parking] as const),
    );
  const { beds, ...rest } = build(true).life;
  expect(rest.serviceStreetIds).toEqual([hashString('aisle') >>> 0]);
  expect(beds!.map(([outer]) => outer![0]!.x)).toEqual([100, 500]);
  const plain = build(false).life;
  expect(plain).toEqual(rest);
  expect(plain).not.toHaveProperty('beds');
});

it('emits field footprints, drying strips and lawns only for a city that has a use for them', () => {
  const layers = {
    map: layer([
      feature(2, { id: 'road', class: 'road_minor' }, [
        [
          [0, 2000],
          [4096, 2000],
        ],
      ]),
      feature(3, { id: 'field', class: 'farmland' }, [square(0, 2000, 1000)]),
      feature(3, { id: 'lawn', class: 'grass' }, [square(3000, 200, 500)]),
    ]),
  };
  const build = (folklore: boolean, harvest: boolean, lawns = false) =>
    buildTileGeometry(
      layers,
      createIdRegistry(),
      { z: 15, x: 27_900, y: 15_100 },
      15,
      false,
      folklore,
      harvest,
      false,
      lawns,
    ).life;
  const plain = build(false, false);
  expect(plain.fields).toBeUndefined();
  expect(plain.drying).toBeUndefined();
  const folklore = build(true, false);
  expect(
    unpackFootprints(folklore.fields)
      .map((f) => f.kind)
      .sort(),
  ).toEqual(['farmland', 'grass']);
  expect(folklore.drying).toBeUndefined();
  const harvest = build(false, true);
  expect(unpackFootprints(harvest.fields).map((f) => f.kind)).toEqual(['farmland']);
  expect(harvest.drying?.length).toBeGreaterThan(0);
  expect(lifeTransferables(harvest)).toContain(harvest.drying!.buffer);
  // Everything but the sidecars matches, so a city without harvest keeps its geometry.
  expect({ ...harvest, fields: undefined, drying: undefined }).toEqual({
    ...plain,
    fields: undefined,
    drying: undefined,
  });
  // So does one with construction sites, for the lawns they keep off.
  const { lawns, ...rest } = build(false, false, true);
  expect(unpackFootprints(lawns).map(({ rings }) => rings[0]![0])).toEqual([{ x: 3000, y: 200 }]);
  expect(lifeTransferables({ ...rest, lawns })).toContain(lawns!.coords.buffer);
  expect(rest).toEqual(plain);
  expect(build(true, true).lawns).toBeUndefined();
});

describe('building use', () => {
  const build = (properties: TileFeatureLike['properties']) =>
    buildTileGeometry(
      {
        buildings: layer([
          feature(3, { class: 'building', height: 6, id: 'way/1', ...properties }, [
            square(100, 100, 400),
          ]),
        ]),
      },
      createIdRegistry(),
      { z: 16, x: 55192, y: 30266 },
    );

  it('draws a daytime kind in its own class, and keeps every other result the same', () => {
    const school = build({ kind: 'building=school' });
    const home = build({ kind: 'building=yes' });
    const untagged = build({});
    expect(vertices(school.fills).map((v) => v.cls)).toContain(classId('building_daytime'));
    expect(vertices(school.fills).map((v) => v.cls)).not.toContain(classId('building'));
    for (const other of [home, untagged])
      expect(vertices(other.fills).every((v) => v.cls === classId('building'))).toBe(true);
    const shape = (g: typeof school) =>
      vertices(g.fills).map(({ x, y, height, flags }) => ({ x, y, height, flags }));
    expect(shape(school)).toEqual(shape(home));
    expect(lifeTransferables(school.life).length).toBe(lifeTransferables(home.life).length);
    expect(school.life.obstacles).toEqual(home.life.obstacles);
    expect(school.life.places).toEqual(home.life.places);
  });
});

it('boxes a building the way it stands, and no larger than it is', () => {
  const ring = (points: [number, number][]) => points.map(([x, y]) => ({ x, y }));
  // Turned by 45 degrees, 40 long and 20 wide.
  const k = Math.SQRT1_2 * 10;
  const [x, y, alongX, alongY, half] = wallBox(ring([[-k, -3 * k], [3 * k, k], [k, 3 * k], [-3 * k, -k], [-k, -3 * k]])); // prettier-ignore
  expect([x, y]).toEqual([expect.closeTo(0), expect.closeTo(0)]);
  expect(Math.hypot(alongX, alongY)).toBeCloseTo(20);
  expect(Math.abs(alongX)).toBeCloseTo(Math.abs(alongY));
  expect(half).toBeCloseTo(10);
  // One with two wings has as much of a box as it has of a floor: 40 by 40 less a yard of 20 by 30.
  const [, , wingX, wingY, wide] = wallBox(ring([[0, 0], [40, 0], [40, 40], [30, 40], [30, 10], [10, 10], [10, 40], [0, 40], [0, 0]])); // prettier-ignore
  expect(4 * Math.hypot(wingX, wingY) * wide).toBeCloseTo(1000);
});

describe('early shops', () => {
  it('flags a bakery, and only a bakery, in the transferred buffer', () => {
    const build = (kind: string) =>
      buildTileGeometry(
        {
          poi: layer([
            feature(1, { class: 'furniture', variant: 'shop_food', kind, id: `node/${kind}` }, [
              [[500, 500]],
            ]),
          ]),
        },
        createIdRegistry(),
        { z: 16, x: 55192, y: 30266 },
      ).life;
    const bakery = build('shop=bakery');
    expect(bakery.shops).toHaveLength(SHOP_STRIDE);
    expect(bakery.shops[3]).toBe(1);
    expect(lifeTransferables(bakery)).toContain(bakery.shops.buffer);
    expect(build('shop=convenience').shops[3]).toBe(0);
  });
});

it('plants bamboo along the rivers of a city that has it, in the finest tiles alone', () => {
  const tile = { z: 16, x: 55200, y: 30180 };
  const river = square(-100, 1500, 4400).map(
    ([x, y]) => [x, Math.min(y, 1720)] as [number, number],
  );
  const water = (className: string) => ({
    map: layer([
      feature(3, { id: 'osm:way/1', class: className, height: 0 }, [river]),
      feature(2, { id: 'osm:way/2', class: 'water_river', width: 20 }, [[[-100, 1600], [4200, 1610]]]), // prettier-ignore
      feature(1, { id: 'osm:node/3', class: 'tree', height: 10, crown: 8 }, [[[3000, 300]]]),
    ]),
  });
  const records = (
    layers: ReturnType<typeof water>,
    maxZoom: number,
    share?: number,
    planting: Planting = {},
  ) => [
    ...(buildTileGeometry(layers, createIdRegistry(), tile, maxZoom, true, false, false, false, false, false, share, false, undefined, undefined, undefined, undefined, true, false, planting).trees ?? []), // prettier-ignore
  ];
  const kinds = (...of: Parameters<typeof records>) =>
    records(...of).filter((_, i) => i % TREE_STRIDE === 5);
  const bamboo = 1 + TREE_KINDS.indexOf('bamboo');
  const planted = kinds(water('water_area'), 16, 0.6);
  expect(planted.filter((kind) => kind === bamboo).length).toBeGreaterThan(8);
  expect(planted.filter((kind) => kind !== bamboo)).toHaveLength(1);
  expect(kinds(water('water_area'), 16)).toHaveLength(1);
  expect(kinds(water('water_area'), 17, 0.6)).not.toContain(bamboo);

  // None of it hides a billboard.
  const [x, y] = records(water('water_area'), 16, 0.6).slice(TREE_STRIDE * planted.indexOf(bamboo));
  const at = tileToLngLat(tile, { x: x!, y: y! });
  const left = kinds(water('water_area'), 16, 0.6, { hoardings: [{ at, facing: 0, width: 9 }] });
  expect(left.length).toBeLessThan(planted.length);
  expect(left).toContain(bamboo);
});

it('lets a tree with room round it grow old, in the finest tiles alone, unless the map says how it is', () => {
  const tile = { z: 16, x: 55200, y: 30180 };
  const trees = (more: object = {}) => ({
    map: layer([
      feature(1, { id: 'osm:node/3', class: 'tree', height: 10, crown: 8, ...more }, [[[1000, 1000]]]), // prettier-ignore
    ]),
  });
  const old = { share: 1, kinds: [{ look: 'dense', to: 1 }] } as const;
  const planted = (layers: ReturnType<typeof trees>, maxZoom: number, which?: typeof old) => [
    ...(buildTileGeometry(layers, createIdRegistry(), tile, maxZoom, true, false, false, false, false, false, 0, false, undefined, undefined, which).trees ?? []), // prettier-ignore
  ];
  const [plain, grown] = [planted(trees(), 16), planted(trees(), 16, old)];
  expect(plain[5]).toBe(0);
  expect(grown[5]).toBe(1 + TREE_KINDS.indexOf('dense'));
  expect(grown.slice(0, 2)).toEqual(plain.slice(0, 2));
  // Wider and higher than it was, and the same tree.
  expect(grown[2]! / plain[2]!).toBeGreaterThan(2);
  expect(grown[3]).toBeGreaterThan(plain[3]!);
  expect(grown[4]).toBe(plain[4]);
  expect(planted(trees(), 17, old)).toEqual(planted(trees(), 17));
  // In a year not long ago as it is today, though a house beside it wasn't there yet.
  const beside = { map: trees().map, homes: layer([feature(3, { id: 'osm:way/9', class: 'building', height: 5 }, [square(1010, 1010, 60)])]) }; // prettier-ignore
  const then = buildTileGeometry(trees(), createIdRegistry(), tile, 16, true, false, false, false, false, false, 0, false, undefined, undefined, old, beside).trees!; // prettier-ignore
  expect(then[5]).toBe(0);
  for (const more of [{ variant: 'palm' }, { landmark: true }, { region: true }])
    expect(planted(trees(more), 16, old), JSON.stringify(more)).toEqual(planted(trees(more), 16));
});

it('marks what satellites see growing, and lets houses be built on its grass', () => {
  const grass = (id: string, x: number, more: TileFeatureLike['properties'] = {}) =>
    feature(3, { id, class: 'grass', ...more }, [square(x, 200, 500)]);
  const { fills, life } = buildTileGeometry(
    { map: layer([grass('lawn', 0)]), greens: layer([grass('wild', 2000, { wild: true })]) },
    createIdRegistry(),
    { z: 16, x: 55_800, y: 30_200 },
    ...([16, false, true, false, false, true] as const),
  );
  for (const v of vertices(fills)) expect(v.flags).toBe(v.x! < 1000 ? 0 : Flags.wild);
  expect(unpackFootprints(life.fields)).toHaveLength(2);
  expect(unpackFootprints(life.lawns).map(({ rings }) => rings[0]![0]!.x)).toEqual([0]);
});

it('leaves the streets over what satellites see to those who park and sell there', () => {
  const kinds = (wild: boolean) =>
    buildTileGeometry(
      {
        greens: layer(
          ['trees', 'farmland'].map((cls, i) =>
            feature(3, { id: cls, class: cls, ...(wild && { wild }) }, [square(2000 * i, 0, 900)]),
          ),
        ),
      },
      createIdRegistry(),
      { z: 16, x: 55_800, y: 30_200 },
      16,
    ).life.areas!.map(({ kind }) => kind);
  expect(kinds(false)).toEqual(['parking-exclusion', 'peddler-exclusion']);
  expect(kinds(true)).toEqual(['grove', 'field']);
});

it('gives a road that is not open yet nothing of a street but its surface', () => {
  const road = (closed: boolean) => {
    const properties = { class: 'road_minor', width: 14, ...(closed && { closed, made: 'concrete' }) }; // prettier-ignore
    const roads = layer([feature(2, properties, [[[0, 2000], [4000, 2000]]])]); // prettier-ignore
    const { life } = buildTileGeometry({ roads }, createIdRegistry(), {
      z: 16,
      x: 55192,
      y: 30266,
    });
    return {
      lines: life.starts.length - 1,
      lamps: life.lamps?.length ?? 0,
      ways: life.areas?.filter(({ kind }) => kind === 'carriageway').length ?? 0,
    };
  };
  expect(road(false).lines).toBeGreaterThan(0);
  expect(road(false).lamps).toBeGreaterThan(0);
  expect(road(true)).toMatchObject({ lines: 0, lamps: 0 });
  expect(road(true).ways).toBeGreaterThan(0);
});
