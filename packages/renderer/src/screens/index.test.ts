import { expect, it, vi } from 'vitest';
import { Screens, type ScreenScene } from './index';
import { SLIDES } from './slides';

const M = 1 / 111_320;
const looks = [
  { id: 'corner', at: [0, 0], facing: 180, width: 10 },
  { id: 'evening', at: [0.01, 0], facing: 90, hours: ['17:00', '01:00'] },
] as const;
const scene = (over: Partial<ScreenScene> = {}): ScreenScene => ({
  time: 100,
  minutes: 12 * 60,
  still: false,
  unpowered: () => false,
  ...over,
});
const shows = (screens: Screens) => screens.lit.map(({ columns }) => !!columns);

it('shines the way it faces, and is dark outside its hours and without power', () => {
  const screens = new Screens(looks);
  expect(screens.lit).toEqual([]);
  screens.step(scene());
  expect(screens.lit[0]!.way[0]).toBeCloseTo(0);
  // South, down the map; and east.
  expect(screens.lit[0]!.way[1]).toBeCloseTo(1);
  expect(screens.lit[1]!.way[0]).toBeCloseTo(1);
  expect(shows(screens)).toEqual([true, false]);
  for (const [minutes, on] of [
    [17 * 60, true],
    [30, true],
    [60, false],
  ] as const) {
    // prettier-ignore
    screens.step(scene({ minutes }));
    expect(shows(screens)[1], `${minutes}`).toBe(on);
  }
  screens.step(scene({ unpowered: ([lng]) => lng === 0 }));
  expect(shows(screens)).toEqual([false, false]);
  // It stands there all the same.
  expect(screens.lit).toHaveLength(2);
});

it('goes on to the next ad under a click, with its tune, and only where it is', () => {
  const screens = new Screens(looks);
  screens.step(scene());
  const { columns } = screens.lit[0]!;
  expect(screens.press([0, 20 * M], 1)).toBeUndefined();
  expect(screens.press([8 * M, 0], 1)).toBeUndefined();
  // Off at noon.
  expect(screens.press([0.01, 0], 1)).toBeUndefined();
  const pressed = screens.press([4 * M, -1 * M], 1)!;
  expect(pressed.cue).toMatchObject({ kind: 'jingle', asked: true, lng: 0, lat: 0 });
  // Whoever is before it sees it.
  expect(pressed.at[1]).toBeLessThan(-5 * M);
  screens.step(scene({ time: 100 + SLIDES.fades }));
  expect(screens.lit[0]!.columns).not.toEqual(columns);
  // Its tune has been heard.
  expect(screens.step(scene({ time: 101 + SLIDES.fades }))).toEqual([]);
});

it('shows another picture under a click where nothing moves', () => {
  const screens = new Screens(looks);
  const still = scene({ time: 0, still: true });
  screens.step(still);
  const { columns } = screens.lit[0]!;
  screens.press([0, 0], 1);
  screens.step(still);
  expect(screens.lit[0]!.columns).not.toEqual(columns);
});

it('has a tune with some of its ads, and none that it missed', () => {
  const screens = new Screens([looks[0]]);
  const heard = vi.fn();
  for (let time = 0; time < SLIDES.seconds * 30; time += 0.5)
    screens.step(scene({ time })).forEach(heard);
  expect(heard).toHaveBeenCalledTimes(10);
  expect(screens.step(scene({ time: 10_000 }))).toEqual([]);
});

it('is there for no other year', () => {
  const screens = new Screens(looks);
  const view = [-1, -1, 1, 1] as const;
  screens.step(scene());
  expect(screens.within(view)).toBe(true);
  expect(screens.within([1, 1, 2, 2])).toBe(false);
  expect(screens.step(undefined)).toEqual([]);
  expect(screens.lit).toEqual([]);
  expect(screens.within(view)).toBe(false);
  expect(screens.press([0, 0], 1)).toBeUndefined();
});
