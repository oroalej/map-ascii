// @vitest-environment node
import type { SoundingAgent, Surroundings } from '@atlas/renderer';
import { describe, expect, it } from 'vitest';
import { HALF_BLINK, Lots } from './lots';
import { crowds, loopLevels } from './mix';
import { scene } from './scene.test-utils';
import type { Cry } from './wild';

const METER = 1 / 111_200;
type Deed = SoundingAgent['parking'];
const car = (parking?: Deed, east = 0, id = 1, over: Partial<SoundingAgent> = {}) =>
  ({
    ...{ kind: 'vehicle', vehicle: 'car', inspectionId: id, lng: east * METER, lat: 0 },
    ...(parking && { parking }),
    ...over,
  }) as SoundingAgent;
const guard = (parking?: Deed) => car(parking, 5, 99, { kind: 'person', vehicle: undefined });
const ids = Array.from({ length: 300 }, (_, id) => id);

const names = (cries: readonly Cry[]) => cries.map(({ name }) => name);
/** What is heard at each look, `every` so many seconds. */
const looks = (
  seen: readonly SoundingAgent[][],
  over: Partial<Surroundings> = {},
  every = 0.25,
) => {
  const lots = new Lots();
  return seen.map((agents, i) => lots.step(scene({ ...over, agents }), i * every));
};
/** Some that beep as they back up, and one that doesn't. */
const beepers = ids.filter(
  (id) => looks([[car('turns', 0, id)], [car('backs', 0, id)]])[1]!.length,
);
const [beeper, other] = beepers as [number, number];
const mute = ids.find((id) => !beepers.includes(id))!;

it('hears a car as it starts to back up, once', () => {
  const heard = looks([
    [car(undefined, 0, beeper)],
    [car('backs', 0, beeper)],
    [car('backs', 0, beeper)],
    [car('turns', 0, beeper)],
    [car(undefined, 0, beeper)],
  ]);
  expect(heard.map(names)).toEqual([[], ['backBeep'], [], [], []]);
});

it('gives one car in three a beeper, always the same ones, and never two wheels', () => {
  expect(beepers.length).toBeGreaterThan(75);
  expect(beepers.length).toBeLessThan(125);
  expect(looks([[car('turns', 0, mute)], [car('backs', 0, mute)]])[1]).toEqual([]);
  const once = () => looks([[car('turns', 0, beeper)], [car('backs', 0, beeper)]])[1];
  expect(once()).toEqual(once());
  for (const deed of ['backs', 'doors'] as const) {
    const bike = (now?: Deed) => car(now, 0, beeper, { vehicle: 'motorcycle' });
    expect(looks([[bike()], [bike(deed)]])[1], deed).toEqual([]);
  }
});

it('hears its doors, parked as it is, whether they get out or in', () => {
  const parked = (deed?: Deed) => car(deed, 0, mute, { parked: true });
  const seen = [parked(), parked('doors'), parked('doors'), parked()].map((agent) => [agent]);
  expect(looks(seen).map(names)).toEqual([[], ['carDoor'], [], []]);
});

it('takes nobody for new who has only come into view, or is somebody else now', () => {
  const doors = [car('doors', 0, 7)];
  expect(looks([[], doors, doors]).flat()).toEqual([]);
  // The car that stopped goes on as another one that is parked, with its doors open still.
  expect(looks([[car('turns', 0, 7)], doors, [car('doors', 0, 8)]]).map(names)).toEqual([
    [],
    ['carDoor'],
    [],
  ]);
  // It was out of view for a while, or nobody looked.
  expect(looks([[car('turns', 0, 7)], [], doors]).flat()).toEqual([]);
  expect(looks([[car('turns', 0, 7)], doors], {}, 1.5).flat()).toEqual([]);
});

it('hears the nearest of all that do the same, from its side, and only close by', () => {
  const at = (now: Deed) => [car(now, 30, 3), car(now, -8, 4), car(now, 20, 5)];
  const heard = looks([at(undefined), at('doors')])[1]!;
  expect(heard).toHaveLength(1);
  expect(heard[0]!.who).toBe(4);
  expect(heard[0]!.level.pan).toBeLessThan(0);
  const gain = (east: number, zoom = 19) =>
    looks([[car('turns', east, 3)], [car('doors', east, 3)]], { zoom })[1]![0]?.level.gain ?? 0;
  expect(gain(0)).toBeGreaterThan(2 * gain(20));
  expect(gain(20)).toBeGreaterThan(0);
  expect(gain(50)).toBe(0);
  expect(gain(0, 16)).toBeLessThan(0.5 * gain(0));
  expect(gain(0, 13)).toBe(0);
});

it('leaves a pause between two of a kind, but not for one too far off to be heard', () => {
  /** When it is heard, s, of a car that starts anew at every other look. */
  const heardAt = (deed: Deed, name: Cry['name'], east = (_: number) => 0) => {
    const lots = new Lots();
    const times: number[] = [];
    for (let k = 0; k < 160; k++) {
      const now = k / 4;
      const agents = [car(k % 2 ? deed : 'turns', east(now), beeper)];
      if (names(lots.step(scene({ agents }), now)).includes(name)) times.push(now);
    }
    return times;
  };
  const least = (times: readonly number[]) =>
    Math.min(...times.slice(1).map((time, i) => time - times[i]!));
  const [beeps, doors] = [heardAt('backs', 'backBeep'), heardAt('doors', 'carDoor')];
  expect(least(beeps)).toBeGreaterThanOrEqual(6);
  expect(beeps.length).toBeGreaterThan(4);
  expect(least(doors)).toBeGreaterThanOrEqual(2);
  expect(least(heardAt('guides', 'whistle'))).toBeGreaterThanOrEqual(15);
  const near = heardAt('backs', 'backBeep', (now) => (now < 5 ? 45 : 0));
  expect(near[0]).toBeLessThan(6);
  // Another car's beeps are no sooner than its own.
  const both = (a: Deed, b: Deed) => [car(a, 0, beeper), car(b, 1, other)];
  const seen = [both('turns', 'turns'), both('backs', 'turns'), both('turns', 'backs')];
  expect(looks(seen).map(names)).toEqual([[], ['backBeep'], []]);
});

it('blows the shortest of the whistles, lower and softer than on a pitch', () => {
  const [, heard] = looks([[guard()], [guard('guides')]]);
  expect(heard).toHaveLength(1);
  expect(heard![0]).toMatchObject({ name: 'whistle', who: 1 });
  expect(heard![0]!.rate).toBeLessThan(0.9);
  expect(heard![0]!.level.gain).toBeLessThan(0.04);
});

describe('the hazard lights of a car that waits', () => {
  /** They go on `lit` s from the start; with when each tick is heard. */
  const listen = (lit: number, seconds: number, over: Partial<Surroundings> = {}, east = [0]) => {
    const lots = new Lots();
    return Array.from({ length: seconds * 4 }, (_, i) => i / 4).flatMap((now) => {
      const on = now >= lit && Math.floor((now - lit) / HALF_BLINK) % 2 === 0;
      const lamps = { kind: 'hazard', on } as const;
      const agents = east.map((at, id) => car('waits', at, id, { lamps }));
      const cries = lots.step(scene({ zoom: 20.5, ...over, agents }), now);
      return cries.map((cry) => ({ ...cry, time: now + (cry.delay ?? 0) }));
    });
  };

  it('tick and tock a few times in step with them, ever softer, and are silent from then on', () => {
    for (const lit of [0.3, 0.42, 0.55]) {
      const ticks = listen(lit, 90);
      expect(ticks).toHaveLength(6);
      ticks.forEach(({ name, time, who, level }, k) => {
        expect(name).toBe('flasher');
        // Never more than a look's worth off, and a tick is always a light that comes on.
        const blink = (time - lit) / HALF_BLINK;
        expect(Math.abs(blink - Math.round(blink))).toBeLessThan(0.4);
        expect(who).toBe(Math.round(blink) % 2);
        expect(level.gain).toBeLessThan(k ? ticks[k - 1]!.level.gain : 0.06);
      });
    }
  });

  it('are heard from very close only, of one car, and without lights of none', () => {
    expect(listen(0.3, 5, { zoom: 19.8 })).toEqual([]);
    expect(listen(0.3, 5, {}, [70])).toEqual([]);
    const near = listen(0.3, 5, {}, [30, -5, 12]);
    expect(near).toHaveLength(6);
    expect(near[0]!.level.pan).toBeLessThan(0);
    const dark = [[car('waits')], [car('waits')], [car('waits')]];
    expect(looks(dark, { zoom: 20.5 }).flat()).toEqual([]);
  });
});

it('keeps the engine of a parked car quiet, and low while one waits', () => {
  const gain = (deed?: Deed) => loopLevels(scene({ agents: [car(deed)] })).get('car')?.gain ?? 0;
  expect(gain('seeks')).toBe(gain());
  expect(gain('waits')).toBeLessThan(0.5 * gain());
  expect(crowds(scene({ agents: [car('doors', 0, 1, { parked: true })] })).size).toBe(0);
});
