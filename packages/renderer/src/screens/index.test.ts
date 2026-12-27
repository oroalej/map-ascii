import { expect, it, vi } from 'vitest';
import { Screens, type ScreenScene } from './index';
import { PROGRAM, SLIDES } from './slides';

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
  view: [-1, -1, 1, 1],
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
  expect(screens.press([0, 20 * M], 1, 0, [0.5, 1])).toBeUndefined();
  expect(screens.press([8 * M, 0], 1, 0, [0.5, 1])).toBeUndefined();
  // Off at noon.
  expect(screens.press([0.01, 0], 1, 0, [0.5, 1])).toBeUndefined();
  const pressed = screens.press([4 * M, -1 * M], 1, 0, [0.5, 1])!;
  expect(pressed.cue).toMatchObject({ kind: 'jingle', asked: true, lng: 0, lat: 0 });
  // Whoever is before it sees it.
  expect(pressed.at[1]).toBeLessThan(-5 * M);
  // Its tune has been heard, whichever of its ads comes next.
  const cues: unknown[] = [];
  for (let time = 100; time < 100 + SLIDES.fades + 0.1; time += 1 / 60)
    cues.push(...screens.step(scene({ time })));
  expect(screens.lit[0]!.columns).not.toEqual(columns);
  for (let click = 0; click < 8; click++) {
    const start = 200 + click * 4;
    screens.step(scene({ time: start }));
    screens.press([0, 0], 1, start, [0.5, 1]);
    for (let time = start; time < start + 2; time += 1 / 60)
      cues.push(...screens.step(scene({ time })));
  }
  expect(cues).toEqual([]);
});

it('shows another picture under a click where nothing moves', () => {
  const screens = new Screens(looks);
  const still = scene({ time: 0, still: true });
  screens.step(still);
  const { columns } = screens.lit[0]!;
  screens.press([0, 0], 1, 10, [0.5, 1]);
  screens.step(still);
  const next = screens.lit[0]!.columns;
  expect(next).not.toEqual(columns);
  // But quick clicks don't make it flash: at most two pictures in any second.
  const clicked = (now: number) => {
    expect(screens.press([0, 0], 1, now, [0.5, 1])).toBeDefined();
    screens.step(still);
    return screens.lit[0]!.columns;
  };
  expect(clicked(10.2)).toEqual(next);
  expect(clicked(10.4)).toEqual(next);
  expect(clicked(10.7)).not.toEqual(next);
});

it('works out nothing again while an ad only stands there', () => {
  const screens = new Screens([looks[0]]);
  const seen: unknown[] = [];
  for (let time = 0; time < SLIDES.seconds * PROGRAM.length; time += 0.25) {
    screens.step(scene({ time }));
    seen.push(screens.lit[0]!.columns);
  }
  const kept = seen.filter((one, i) => i && one === seen[i - 1]).length;
  // Three of the eight are such ads, and they fade for a while.
  expect(kept).toBeGreaterThan((seen.length * 3 * 0.75) / 8);
  expect(kept).toBeLessThan((seen.length * 3) / 8);
  // Off and on again it has them back.
  screens.step(scene({ unpowered: () => true }));
  expect(screens.lit[0]!.columns).toBeUndefined();
  screens.step(scene());
  expect(screens.lit[0]!.columns).toBeDefined();
});

it('works out no colors far from the view', () => {
  const screens = new Screens(looks);
  screens.step(scene({ view: [0.005, -1, 1, 1], minutes: 18 * 60 }));
  expect(shows(screens)).toEqual([false, true]);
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
  expect(screens.press([0, 0], 1, 0, [0.5, 1])).toBeUndefined();
});

it('stands there for its shadow, with posts on the ground unless it is on a roof', () => {
  const screens = new Screens([{ ...looks[0], high: 12, tall: 8 }, { ...looks[0], id: 'roof', foot: 6 }]); // prettier-ignore
  expect(screens.standing).toEqual([]);
  screens.step(scene());
  expect(screens.standing).toHaveLength(2);
  expect(screens.standing[0]).toMatchObject({ foot: 0, low: 8, top: 16 });
  expect(screens.posts).toHaveLength(2);
  expect(screens.posts).toBe(screens.posts);
});

it('is hit where its colors are drawn, before its steel, however large the characters', () => {
  // It faces north or south; whichever row it is, the colors lie past its rim.
  const screens = new Screens(looks);
  screens.step(scene());
  const hits = (m: number, tall: number) => !!screens.at([0, m * M], 0, [0.6 * tall, tall]);
  for (const tall of [0.7, 1.3, 2.3]) {
    const colors = Math.max(0.6, tall) + 0.5 * tall + 0.5 * Math.max(1.4, tall);
    expect([hits(colors, tall), hits(-colors, tall)].filter(Boolean)).toHaveLength(1);
  }
});
