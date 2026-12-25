// @vitest-environment node
import { expect, it } from 'vitest';
import { airOf, brightness, clearness, habit, type Air } from './air';
import { scene } from './scene.test-utils';

const air = (hour: number, sunAltitude: number, rain = 0, fog = 0) =>
  airOf(scene({ minutes: hour * 60, sunAltitude, rain, fog }));
const noon = air(13, 60);
const night = air(1, -50);

it('knows the parts of the day', () => {
  expect(air(6, 3)).toMatchObject({ dawn: 1, dusk: 0, noon: 0, late: 0 });
  expect(air(18, 3)).toMatchObject({ dawn: 0, dusk: 1 });
  expect(noon).toMatchObject({ noon: 1, dawn: 0, dusk: 0, late: 0 });
  expect(night.late).toBe(1);
  expect(air(7.5, 25).busy).toBeGreaterThan(2 * night.busy);
});

it('follows the city’s own rhythm', () => {
  const rhythm = { vehicle: [[0, 0.9]] } as const;
  expect(airOf(scene({ minutes: 60, sunAltitude: -50 }), { rhythm }).busy).toBe(0.9);
});

it('changes who is heard with the hour and the rain', () => {
  expect(habit('chirp', air(6, 3))).toBeGreaterThan(3 * habit('chirp', noon));
  expect(habit('chirp', night)).toBe(0);
  expect(habit('bark', night)).toBeGreaterThan(habit('bark', noon));
  expect(habit('jeepHorn', night)).toBeLessThan(habit('jeepHorn', noon) / 2);
  expect(habit('crowd', air(13, 60, 1))).toBeLessThan(habit('crowd', noon));
  // They wait for it to end.
  expect(habit('frogs', air(20, -20, 1))).toBeLessThan(habit('frogs', air(20, -20)));
  expect(habit('thunder', noon)).toBe(1);
  // Also where only a mountain has the rain, and the view is on its slopes.
  const slopes = airOf(scene({ mountainRain: { dark: 1, rain: 0.7, rise: 0 } }));
  expect(slopes.rain).toBe(0.7);
});

it('muffles the street in the rain and from far up', () => {
  expect(clearness(1, noon)).toBe(18_000);
  expect(clearness(1, air(13, 60, 1))).toBeLessThan(7000);
  expect(clearness(0, noon)).toBeLessThan(clearness(1, noon) / 2);
});

it('muffles the city in fog, the thicker the more, but not its birds', () => {
  const [clear, thin, thick] = [0, 0.4, 1].map((fog) => air(6.5, 8, 0, fog)) as [Air, Air, Air];
  for (const name of ['car', 'tricycle', 'diesel', 'cityHum', 'crowd', 'bark'] as const) {
    expect(habit(name, thin), name).toBeLessThan(habit(name, clear));
    expect(habit(name, thick) / habit(name, clear), name).toBeCloseTo(0.65);
  }
  for (const name of ['jeepHorn', 'tricycleHorn'] as const)
    expect(habit(name, thick) / habit(name, clear), name).toBeCloseTo(0.3);
  for (const name of ['chirp', 'coo', 'twitter', 'rooster'] as const)
    expect(habit(name, thick), name).toBe(habit(name, clear));
  // Less than a downpour does, and a bird's song still comes through.
  expect(clearness(1, thick)).toBeLessThan(0.6 * clearness(1, clear));
  expect(clearness(1, thick)).toBeGreaterThan(clearness(1, air(6.5, 8, 1)));
});

it('takes the bright end off what is far', () => {
  expect(brightness()).toBeGreaterThan(15_000);
  expect(brightness(0.5)).toBeLessThan(5000);
  expect(brightness(0)).toBeLessThan(brightness(0.5));
});
