import type { NightStreet } from '@atlas/shared';
import { expect, it, vi } from 'vitest';
import type { VisibleAgent } from '../life/simulate';
import { clearTaps } from './clicks';
import { withNightlife } from './nightlife';
import type { AtlasState } from './state';

vi.mock('./weather', () => ({ storming: () => false, currentRain: () => 0, worldWind: () => undefined })); // prettier-ignore
vi.mock('./view', () => ({ view: () => ({}), viewBounds: () => [0, 0, 1, 1] }));
const active = vi.hoisted(() => ({ is: true }));
vi.mock('./state', () => ({ lifeActive: () => active.is }));
vi.mock('./bubbles', () => ({ reportTouchMoods: vi.fn() }));
vi.mock('./holds', () => ({ dropHold: vi.fn() }));

const street = { id: 'a', roads: [], tables: [[18, 0], [20, 1], [24, 0]] } as unknown as NightStreet; // prettier-ignore
const guest = { kind: 'person', drawSeed: 1 } as VisibleAgent;
function atlasAt(
  hour: number,
  over: { era?: number; quiet?: boolean; agents?: VisibleAgent[] } = {},
) {
  const all = {
    agents: over.agents ?? [],
    cues: [{ kind: 'toast' }],
    step: vi.fn(),
    clear: vi.fn(),
  };
  const emit = vi.fn();
  const atlas = {
    nightlife: { all, asked: true },
    options: { cityLife: { nightlife: [street] } },
    day: { cityMinutes: hour * 60, cityWeekday: 3 },
    camera: { lng: 123, lat: 13, zoom: 19 },
    timeline: { era: over.era, playbill: { story: over.quiet ? { quiet: true } : undefined } },
    people: { lifePause: { time: 5 }, lifeInputs: [], moments: {} },
    theme: { vehiclePaints: [] },
    mains: { isDark: () => false },
    ...{ dpr: 1, start: 0, tilt: 0, emit },
  } as unknown as AtlasState;
  return { atlas, all, emit };
}

it('adds whoever is out in the evening, and tells what is heard of them', () => {
  const { atlas, all, emit } = atlasAt(21, { agents: [guest] });
  const other = { kind: 'dog' } as VisibleAgent;
  expect(withNightlife(atlas, [other])).toEqual([other, guest]);
  expect(all.step).toHaveBeenCalledWith(expect.objectContaining({ minutes: 21 * 60, weekday: 3, time: 5 })); // prettier-ignore
  expect(emit).toHaveBeenCalledWith('cue', { kind: 'toast' });
});

it('is not there by day, in any other year, or in a quiet story', () => {
  for (const { atlas, all } of [
    atlasAt(12),
    atlasAt(21, { era: 2019, agents: [guest] }),
    atlasAt(21, { quiet: true, agents: [guest] }),
  ]) {
    expect(withNightlife(atlas, [])).toEqual([]);
    expect(all.step).not.toHaveBeenCalled();
    expect(all.clear).toHaveBeenCalled();
  }
});

it('goes on until the last table has been carried in', () => {
  const { atlas, all } = atlasAt(1, { agents: [guest] });
  withNightlife(atlas, []);
  expect(all.step).toHaveBeenCalled();
});

it('leaves no light behind when Life is switched off', () => {
  const { atlas, all } = atlasAt(21, { agents: [guest] });
  active.is = false;
  Object.assign(atlas, {
    clicks: { taps: { clear: vi.fn() } },
    ...{
      events: {},
      answers: {},
      wild: { grounds: { clear: vi.fn() } },
      picture: {},
      holds: {},
      lights: {},
    },
  });
  clearTaps(atlas);
  expect(all.clear).toHaveBeenCalled();
  active.is = true;
});
