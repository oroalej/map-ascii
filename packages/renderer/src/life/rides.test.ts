import type { RuntimeRides, SubdivisionArea } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { lngLatToTile } from '../raster/tile-space';
import { LifeLine } from './geometry';
import { Rides } from './rides';
import { LifeWorld, type Mover } from './simulate';
import { crowdTown, HOUSES, STREETS, type CrowdTown } from './testing/crowd-town';
import { worldTiles } from './testing/scenarios';
import { at, home, streetTile } from './testing/service';
import { VEHICLES } from './vehicles';
import type { VisibleAgent } from './visible-agent';

const [BLUE, WHITE, GREEN] = [0x1e78ff, 0xf0f0f0, 0x22b14c];
const box = (west: number, east: number, south = 0, north = 1) => [
  [west, south],
  [east, south],
  [east, north],
  [west, north],
  [west, south],
];
const area = (name: string, ...coordinates: number[][][]) =>
  ({ name, approximate: false, geometry: { type: 'Polygon', coordinates } }) as SubdivisionArea;

describe('the colors of tricycles', () => {
  const rides = () =>
    new Rides({
      tricycles: [
        { areas: ['West'], liveries: [[[BLUE], 1]] },
        {
          areas: ['East'],
          liveries: [
            [[WHITE], 0.25],
            [[GREEN], 1],
          ],
        },
      ],
    });
  const AREAS = [
    area('West', box(0, 1), box(0.4, 0.6, 0.4, 0.6)),
    area('East', box(1, 2)),
    area('Elsewhere', box(2, 3)),
  ];

  it('are those of the area, in their shares, and none where it has none', () => {
    const all = rides();
    all.setAreas(AREAS);
    expect(all.colorsAt(0.2, 0.5, 0.9)).toEqual([BLUE]);
    // In the hole of an area is not in it.
    expect(all.colorsAt(0.5, 0.5, 0.9)).toBeUndefined();
    expect(all.colorsAt(1.5, 0.5, 0.2)).toEqual([WHITE]);
    expect(all.colorsAt(1.5, 0.5, 0.3)).toEqual([GREEN]);
    expect(all.colorsAt(2.5, 0.5, 0.3)).toBeUndefined();
    expect(all.colorsAt(9, 9, 0.3)).toBeUndefined();
  });

  it('wait for the areas, and then stay the same wherever it goes', () => {
    const all = rides();
    const one: Parameters<Rides['paint']>[0] = { vehicle: 'tricycle' };
    const seen = (lng: number) => {
      const agent = { lng, lat: 0.5 } as VisibleAgent;
      all.dress(one, agent, 7);
      return agent.livery;
    };
    expect(seen(0.2)).toBeUndefined();
    all.setAreas(AREAS);
    expect(seen(0.2)).toEqual([BLUE]);
    expect(seen(1.5)).toEqual([BLUE]);
    const car: Parameters<Rides['paint']>[0] = { vehicle: 'car' };
    expect(all.paint(car, 0.2, 0.5, 7)).toBeUndefined();
  });
});

describe('pedicabs', () => {
  const PEDICABS: NonNullable<RuntimeRides['pedicabs']> = {
    ...{ label: 'Padyak', share: 1 },
    areas: [{ at: at([300, 180]), reach: 260, livery: [BLUE, WHITE] }],
  };
  const town = (pedicabs = PEDICABS) => crowdTown(12 * 60, 2, 0, { pedicabs });
  /** The ways into the lines of one kind, by both ends. */
  const ways = (t: CrowdTown, kind: number) =>
    [...t.lives()[0]!.geo.kinds].flatMap((own, i) => (own === kind ? [i * 2, i * 2 + 1] : []));
  /** A tricycle in the middle of the area. */
  const tricycle = (t: CrowdTown, kind: number) => {
    const m = t.car(ways(t, kind)[0]! >> 1, 20);
    const { x, y } = lngLatToTile(home, ...PEDICABS.areas[0]!.at);
    return Object.assign(m, { vehicle: 'tricycle' as const, x, y });
  };

  it('take the place of tricycles in side streets, slowly, in the colors of the area', () => {
    const t = town();
    const [life] = t.lives();
    const mine = life!.pedicabs!;
    const m = tricycle(t, LifeLine.roadMinor);
    expect(mine.at(m)).toBe(0);
    expect(mine.at({ x: 9e6, y: 9e6 })).toBeUndefined();
    expect(mine.takeOver(m, 1)).toBe(false);
    expect(mine.takeOver(tricycle(t, LifeLine.roadMajor), 0)).toBe(false);
    expect(mine.takeOver(m, 0)).toBe(true);
    expect(m).toMatchObject({ vehicle: 'pedicab', pedals: 0, livery: [BLUE, WHITE] });
    expect(m.speed).toBeLessThanOrEqual(VEHICLES.pedicab.maxSpeed! * life!.perMeter);
  });

  it('turn into side streets wherever one leads on', () => {
    const t = town();
    const mine = t.lives()[0]!.pedicabs!;
    const [sides, mains] = [ways(t, LifeLine.roadMinor), ways(t, LifeLine.roadMajor)];
    const all = [...mains, ...sides];
    const m = tricycle(t, LifeLine.roadMinor);
    expect(mine.open(m, all)).toBe(all);
    mine.takeOver(m, 0);
    const taken = mine.open(m, all);
    expect(taken.length).toBeGreaterThan(0);
    for (const code of taken) expect(sides).toContain(code);
    // Rather along the main road than stuck at the corner.
    expect(mine.open(m, mains)).toEqual(mains);
  });

  it('wait at the corners of their side streets, and are called what the city calls them', () => {
    // No main road comes by there, so it is the corner in the middle.
    const [{ livery }] = PEDICABS.areas as [(typeof PEDICABS.areas)[number]];
    const t = town({ ...PEDICABS, areas: [{ at: at([300, 100]), reach: 100, livery: livery! }] });
    t.until(() => false, 20, 0.05);
    const stands = t.parts().lines as unknown as {
      all: { stand: { craft: string; link: { main: boolean } } }[];
    };
    const ranks = stands.all.filter(({ stand }) => stand.craft === 'pedicab');
    expect(ranks.length).toBeGreaterThan(0);
    for (const { stand } of ranks) expect(stand.link.main).toBe(false);
    const seen = t.sees().filter(({ vehicle }) => vehicle === 'pedicab');
    expect(seen.length).toBeGreaterThan(0);
    for (const one of seen)
      expect(one).toMatchObject({ livery: [BLUE, WHITE], craftName: 'Padyak' });
    expect(seen.some(({ fieldLabel }) => fieldLabel === 'Padyak waiting for passengers (simulated)')).toBe(true); // prettier-ignore
  });

  it('are as many as the pack says, and in the colors of their area', () => {
    /** Side streets full of tricycles, with those parked at home. */
    const full = (share: number, areas = PEDICABS.areas) => {
      const mix = { tricycle: 1 };
      const world = new LifeWorld({ road_major: mix, road_mid: mix, road_minor: mix });
      world.setRides({ pedicabs: { ...PEDICABS, share, areas } });
      world.sync([streetTile(STREETS, home, undefined, HOUSES)]);
      const [life] = worldTiles(world).values();
      return life!.movers.filter((m) => m.kind === 'vehicle');
    };
    const count = (all: Mover[]) => all.filter((m) => m.vehicle === 'pedicab').length;
    const all = full(1),
      some = full(0.5);
    expect(count(all)).toBeGreaterThan(5);
    expect(count(some)).toBeGreaterThan(0);
    expect(count(some)).toBeLessThan(count(all));
    expect(count(full(1, []))).toBe(0);
    // No more of them on the road than there were.
    expect(all).toHaveLength(full(0).length);
    for (const m of all)
      if (m.vehicle === 'pedicab') expect(m).toMatchObject({ pedals: 0, livery: [BLUE, WHITE] });
  });
});
