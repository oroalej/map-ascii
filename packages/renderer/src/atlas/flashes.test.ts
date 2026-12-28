import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { normalizeFocus } from '../focus';
import { glowOf, isSeen } from '../life/lightning';
import { burstOf } from '../storm/sparks';
import type { AtlasState } from './state';
import { stepCuts } from './storm';
import { StrikesState } from './strike-state';
import { stepStrikes, STRIKES } from './strikes';
import { lightning } from './weather';

const AT = [123.2, 13.6] as const;
const FRAME = 25;
const clock = { now: 0 };

/** Every moment that something lights up, ms, in so many minutes of a storm beside a broken line, with a click on Lightning every so many seconds. */
function flashes(seed: number, minutes: number, every = Infinity) {
  let next = 2500;
  const lit: number[] = [];
  const fault = { id: seed, at: AT, burst: undefined } as unknown as Parameters<typeof burstOf>[0];
  const cuts = {
    ...{ calm: 0, arcs: 0 },
    step({ now, bright }: { now: number; bright: boolean }) {
      if (now < next || bright) return;
      const told = burstOf(fault, seed, now);
      [fault.burst, next, cuts.arcs] = [told.burst, told.next, told.calm];
      told.burst.lit.forEach((at, i) => i % 2 || lit.push(now + at));
    },
  };
  const atlas = {
    strikes: new StrikesState(),
    storm: { cuts },
    ...{ weather: {}, modules: {}, options: {}, view: {}, travel: {}, timeline: { playbill: {} } },
    ...{ sky: { seed }, day: { daylight: 0, weatherMonth: 9 }, life: { wind: 'storm' } },
    ...{
      mains: { power: { calm: 0, starts: () => false } },
      people: { lifePause: { view() {} }, host: { latest() {} } },
    },
    ...{ camera: { ...{ lng: 123.2, lat: 13.6, zoom: 19 } }, canvas: { clientWidth: 800, clientHeight: 600 } }, // prettier-ignore
    focus: normalizeFocus(null),
    now: () => new Date(seed * 7e7 + clock.now),
  } as unknown as AtlasState;
  let [before, up, click] = [0, false, 1000 * every];
  for (let now = 0; now < 6e4 * minutes; now += FRAME) {
    clock.now = now;
    if (now >= click) {
      click += 1000 * every;
      if (atlas.strikes.waits.length < STRIKES.most)
        atlas.strikes.waits.push({ at: AT, point: [1, 1], high: 0, does() {} });
    }
    stepStrikes(atlas, now, () => {});
    stepCuts(atlas, now);
    const strike = lightning(atlas);
    const light = strike && isSeen(strike, now, 0) ? glowOf(strike, 0, 19) : 0;
    if (light > before + 0.02 && !up) lit.push(now);
    up = light > before + 0.001;
    before = light;
  }
  return lit.sort((a, b) => a - b);
}
/** How often there are three in less than a second. */
const tooMany = (lit: number[]) => lit.filter((at, i) => at - (lit[i - 2] ?? -Infinity) < 1000).length; // prettier-ignore

beforeEach(() => void vi.spyOn(performance, 'now').mockImplementation(() => clock.now));
afterEach(() => vi.restoreAllMocks());

it.each([
  ['the storm alone', Infinity],
  ['clicks that wait in line', 1],
  ['a click now and then', 5],
])('never flashes three times in a second beside a broken line in a storm: %s', (_, every) => {
  const skies = Array.from({ length: 12 }, (_, seed) => tooMany(flashes(seed + 1, 12, every)));
  expect(Math.max(...skies)).toBe(0);
});
