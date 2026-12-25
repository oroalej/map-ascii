import { describe, expect, it } from 'vitest';
import city from '../../../content/src/__fixtures__/second/cities/puerto-inventado/city.json';
import { lngLatToTile } from '../raster/tile-space';
import { atCityMinutes, cityTime } from './clock';
import { LifeWorld } from './simulate';
import { daylight, solarPosition } from './sun';
import { scenarioLife, type Scenario, worldTiles } from './testing/scenarios';
import { configureLifeWorld } from './worker-api';

/** The made-up second city (content/src/second-city.test.ts): nothing here may need the first. */
const [west, south, east, north] = city.region.bbox as [number, number, number, number];
const [lng, lat] = [(west + east) / 2, (south + north) / 2];
const zone = { timezone: city.timezone, lng };

describe('a city on the other side of the world', () => {
  // Its clocks go forward for the summer there.
  it.each([
    ['January', new Date('2026-01-15T16:00:00Z'), 13],
    ['July', new Date('2026-07-15T16:00:00Z'), 12],
  ])('goes by its own clock and sun in %s', (_, date, hour) => {
    expect(cityTime(date, zone).minutes).toBe(hour * 60);
    const light = (hours: number) =>
      daylight(solarPosition(atCityMinutes(date, zone, hours * 60), lng, lat).altitude);
    expect(light(12)).toBe(1);
    expect(light(0)).toBe(0);
    // South of the tropics the noon sun stands in the north.
    const { azimuth } = solarPosition(atCityMinutes(date, zone, 13 * 60), lng, lat);
    expect(Math.cos((azimuth * Math.PI) / 180)).toBeGreaterThan(0.5);
  });

  it.each<Scenario>(['crossroads', 'transit'])('has a life of its own at %s', (kind) => {
    const world = new LifeWorld();
    configureLifeWorld(world, { processions: [] });
    const z = 16,
      n = 2 ** z,
      rad = (lat * Math.PI) / 180;
    const tile = {
      z,
      x: Math.floor(((lng + 180) / 360) * n),
      y: Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n),
    };
    expect(lngLatToTile(tile, lng, lat).x).toBeGreaterThanOrEqual(0);
    world.sync([{ key: 'here', tile, life: scenarioLife(kind) }]);
    const { movers } = worldTiles(world).get('here')!;
    const before = new Map(movers.map((m) => [m, { x: m.x, y: m.y }]));
    expect(before.size).toBeGreaterThan(5);
    for (let i = 0; i < 100; i++) world.step(0.1, undefined, 18);
    const moved = [...before].filter(([m, p]) => Math.hypot(m.x - p.x, m.y - p.y) > 20);
    expect(moved.length).toBeGreaterThan(2);
    for (const m of movers) expect(Number.isFinite(m.x + m.y + m.hx + m.hy)).toBe(true);
    const drawn = world.visible(18, 1, [lng, lat]);
    expect(drawn.length).toBeGreaterThan(0);
    for (const { lng: x, lat: y } of drawn) {
      expect(x).toBeGreaterThan(west);
      expect(x).toBeLessThan(east);
      expect(y).toBeGreaterThan(south);
      expect(y).toBeLessThan(north);
    }
  });
});
