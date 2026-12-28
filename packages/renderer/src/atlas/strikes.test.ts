import { beforeEach, expect, it, vi } from 'vitest';
import { normalizeFocus } from '../focus';
import type { AtlasState } from './state';
import { StrikesState } from './strike-state';
import { STRIKES, stepStrikes } from './strikes';

const storm = vi.hoisted(() => ({ strike: undefined as { since: number } | undefined }));
vi.mock('./weather', () => ({ stormStrike: () => storm.strike, worldWind: () => undefined }));
vi.mock('./clicks', () => ({ readTapped: vi.fn() }));
vi.mock('./mains', () => ({ reportOutage: vi.fn(), streetsAround: () => [] }));
vi.mock('./fire', () => ({ fanning: () => undefined }));
vi.mock('./year', () => ({ species: vi.fn() }));
vi.mock('./view', () => ({ cssSize: () => ({ width: 800, height: 600 }), groundAt: vi.fn(), view: vi.fn() })); // prettier-ignore

const AT = [123.2, 13.6] as const;
function map(calm = 0, { arcs = 0, starts = (_now: number): boolean => false } = {}) {
  const land = vi.fn(),
    say = vi.fn(),
    does = vi.fn();
  const atlas = {
    ...{
      strikes: new StrikesState(),
      storm: { bolts: { land }, cuts: { calm: 0, arcs } },
      weather: {},
      modules: {},
    },
    ...{
      mains: { power: { calm, starts } },
      camera: { lng: 123.2, lat: 13.6, zoom: 18 },
      focus: normalizeFocus(null),
    },
  } as unknown as AtlasState;
  const click = (since: number) =>
    (atlas.strikes.waits = { at: AT, point: [600, 300], high: 0, does, since });
  return { atlas, land, say, does, click, step: (now: number) => stepStrikes(atlas, now, say) };
}
beforeEach(() => void (storm.strike = undefined));

it('comes down at once, to the right, with its thunder right after', () => {
  const { atlas, land, does, click, step } = map();
  click(5000);
  step(5000);
  expect(land).toHaveBeenCalledOnce();
  expect(does).toHaveBeenCalledExactlyOnceWith(5000);
  const strike = atlas.strikes.now(5100)!;
  expect(strike).toMatchObject({ at: AT, since: 0.1, side: 0.5, twice: false });
  expect(strike.thunder).toBeLessThan(0.75);
  expect(atlas.strikes.now(5000 + 1000 * STRIKES.lasts)).toBeUndefined();
});

it('waits for the light of the last one, and only the last click counts', () => {
  const { land, click, step } = map();
  click(0);
  step(0);
  for (const at of [100, 200, 300]) {
    click(at);
    step(at);
  }
  expect(land).toHaveBeenCalledOnce();
  step(1000 * STRIKES.apart);
  expect(land).toHaveBeenCalledOnce();
  step(1000 * STRIKES.apart + 1);
  step(3000);
  expect(land).toHaveBeenCalledTimes(2);
});

it('waits for a storm’s own, and for the light that comes back, but not for long', () => {
  const { land, say, click, step } = map(3000);
  click(1000);
  step(2900);
  expect(land).not.toHaveBeenCalled();
  storm.strike = { since: 1 };
  step(3100);
  expect(land).not.toHaveBeenCalled();
  storm.strike = undefined;
  step(3200);
  expect(land).toHaveBeenCalledOnce();
  storm.strike = { since: 0 };
  click(5000);
  step(5000 + 1000 * STRIKES.patience);
  storm.strike = undefined;
  step(12_000);
  expect(land).toHaveBeenCalledOnce();
  expect(say).toHaveBeenCalledExactlyOnceWith('full');
});

it('waits for the arcs at a broken line, and for a generator that starts', () => {
  const arcs = map(0, { arcs: 1600 });
  arcs.click(1000);
  arcs.step(1500);
  expect(arcs.land).not.toHaveBeenCalled();
  arcs.step(1600);
  expect(arcs.land).toHaveBeenCalledOnce();
  const starts = map(0, { starts: (now) => now < 2100 });
  starts.click(1000);
  starts.step(2000);
  expect(starts.land).not.toHaveBeenCalled();
  starts.step(2100);
  expect(starts.land).toHaveBeenCalledOnce();
});

it('does what is to come later once that is due, also while the next one waits', () => {
  const { atlas, step } = map();
  const does = vi.fn();
  atlas.strikes.later.push({ from: 700, does });
  step(600);
  expect(does).not.toHaveBeenCalled();
  step(710);
  step(800);
  expect(does).toHaveBeenCalledExactlyOnceWith(710);
});

it('says at once that the map is dimmed for one thing of the legend, and comes down after that', () => {
  const { atlas, land, say, click, step } = map();
  atlas.focus = normalizeFocus({ classes: ['tree'], life: [] });
  click(1000);
  step(1000);
  expect(say).toHaveBeenCalledExactlyOnceWith('dims');
  atlas.focus = normalizeFocus(null);
  step(1100);
  expect(land).not.toHaveBeenCalled();
  click(1200);
  step(1200);
  expect(land).toHaveBeenCalledOnce();
});
