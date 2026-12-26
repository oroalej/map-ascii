import { tileToLngLat } from '@atlas/shared';
import { expect, it, vi } from 'vitest';
import { FogMoods } from './fog-moods';
import { hashString } from './random';
import { RoadLights } from './road-lights';
import { driveMover, driveRoad, driveTile } from './testing/driving';

const ROAD = 'osm:way/7';
const place = (x: number) => tileToLngLat(driveTile, { x, y: 2000 });
/** Lights along the west half of the test road. */
const lights = new RoadLights([{ ids: [ROAD], line: [place(500), place(2000)] }]);
const road = (id = ROAD) => {
  const life = driveRoad();
  life.geo.lineIds = Uint32Array.of(hashString(id));
  return life;
};

it('knows who has lights before them: on that road, and only where they lie', () => {
  const life = road();
  expect(lights.along(life, driveMover(life, 1400, 11))).toBe(true);
  expect(lights.along(life, driveMover(life, 2400, 11))).toBe(false);
  const other = road('osm:way/8');
  expect(lights.along(other, driveMover(other, 1400, 11))).toBe(false);
});

it('has drivers glad of them in a downpour at night, and only in the rain anywhere else', () => {
  const life = road();
  driveMover(life, 1400, 11);
  life.sight.step(life, { rainfall: 1 }, 10);
  const asked = vi.spyOn(life, 'requestEmoji').mockImplementation(() => {});
  const moods = (lit?: RoadLights['along']) => {
    asked.mockClear();
    const fog = new FogMoods();
    for (let clock = 0; clock < 200; clock += 0.1)
      fog.step(undefined, { emojiClock: clock, tiles: () => [life], shown: () => true }, lit);
    return new Set(asked.mock.calls.map(([, , mood]) => mood));
  };
  expect(moods(lights.along)).toEqual(new Set(['guided']));
  expect(moods()).toEqual(new Set(['rained']));
});
