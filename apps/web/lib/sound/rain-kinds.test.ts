// @vitest-environment node
import { expect, it } from 'vitest';
import { calls, loopLevels } from './mix';
import { rainLoops } from './rain-kinds';
import { ground, scene } from './scene.test-utils';

const LOOPS = ['drizzle', 'rain', 'downpour'] as const;
const gains = (rain: number, zoom = 19) => {
  const levels = loopLevels(scene({ rain, zoom }));
  return LOOPS.map((name) => levels.get(name)?.gain ?? 0);
};

it('ticks in a drizzle, hushes in steady rain and pours in a downpour', () => {
  const leads = (rain: number) => LOOPS[gains(rain).indexOf(Math.max(...gains(rain)))];
  expect([0.2, 0.5, 1].map(leads)).toEqual(['drizzle', 'rain', 'downpour']);
  expect(gains(0)).toEqual([0, 0, 0]);
  expect(rainLoops(1, 19).drizzle).toBe(0);
});

it('gets louder as it rains harder, with no dip where one loop hands over to the next', () => {
  for (const zoom of [19, 12]) {
    let last = 0;
    for (let rain = 0; rain <= 1.001; rain += 0.05) {
      const loudness = Math.hypot(...gains(rain, zoom));
      expect(loudness).toBeGreaterThanOrEqual(0.95 * last);
      last = loudness;
    }
    expect(last).toBeGreaterThan(2 * Math.hypot(...gains(0.2, zoom)));
  }
});

it('sweeps past in sheets with the gusts of a strong wind, and falls evenly without one', () => {
  const pours = (over: object, kind: (typeof LOOPS)[number] = 'downpour') =>
    loopLevels(scene({ rain: 1, zoom: 19, ...over })).get(kind)?.gain ?? 0;
  expect(pours({ wind: 1, gust: 1.2 })).toBeGreaterThan(1.4 * pours({ wind: 1, gust: 0.1 }));
  expect(pours({ wind: 1, gust: 1.2 })).toBe(pours({ wind: 0, gust: 0 }));
  expect(pours({ rain: 0.5, wind: 1, gust: 0.1 }, 'rain')).toBe(
    pours({ rain: 0.5, wind: 0 }, 'rain'),
  );
});

it('has no single drops from far up, where the rain is a breath', () => {
  const [drizzle, rain] = gains(0.2, 14);
  expect(drizzle).toBe(0);
  expect(rain).toBeGreaterThan(0);
});

it('lets birds sing on while it rains in sunshine, and not in any other rain', () => {
  const town = { ...ground({ building: 0.4, trees: 0.3 }), rain: 0.35 };
  const chirps = (over: object = {}) =>
    calls(scene({ ...town, ...over })).find(({ name }) => name === 'chirp')?.perMinute ?? 0;
  expect(chirps({ rainKind: 'sunshower' })).toBeGreaterThan(1.3 * chirps());
  const loops = (over: object) => [...loopLevels(scene({ rain: 0.35, ...over })).entries()];
  expect(loops({ rainKind: 'sunshower' })).toEqual(loops({}));
});
