// @vitest-environment node
import type { Surroundings } from '@atlas/renderer';
import { describe, expect, it } from 'vitest';
import { loopLevels, SHOT_GAIN } from './mix';
import { ground, scene } from './scene.test-utils';
import { Cues } from './wild';

const METER = 1 / 111_200;
/** As far east of the middle, in meters. */
const at = (east: number) => [east * METER, 0] as const;
const sound = (name: 'swarm' | 'television' | 'homes', over: Partial<Surroundings>) =>
  loopLevels(scene({ zoom: 20, minutes: 19 * 60, sunAltitude: -10, ...over })).get(name);
/** How far off the last of it is heard, m. */
const reach = (heard: (east: number) => unknown) => {
  let meters = 0;
  while (heard(meters)) meters++;
  return meters;
};

describe('winged termites round a streetlight', () => {
  const lamp = (east = 0, strength = 1) => ({ at: at(east), strength });
  const wings = (lampSwarms: Surroundings['lampSwarms'], over: Partial<Surroundings> = {}) =>
    sound('swarm', { lampSwarms, ...over });

  it('are heard right under the lamp only, from its side, and more of them more', () => {
    expect(wings([])).toBeUndefined();
    expect(wings(undefined)).toBeUndefined();
    const full = wings([lamp()])!.gain;
    expect(wings([lamp(0, 0.25)])!.gain).toBeCloseTo(full / 2);
    expect(wings([lamp(15)])!.gain).toBeLessThan(0.6 * full);
    expect(wings([lamp(15)])!.pan).toBeGreaterThan(0);
    expect(wings([lamp(-15)])!.pan).toBeLessThan(0);
    expect(reach((east) => wings([lamp(east)]))).toBeGreaterThan(20);
    expect(reach((east) => wings([lamp(east)]))).toBeLessThanOrEqual(35);
    expect(wings([lamp()], { zoom: 17.5 })!.gain).toBeLessThan(0.6 * full);
    expect(wings([lamp()], { zoom: 16.8 })).toBeUndefined();
  });

  it('are heard at the two nearest lamps, however many have them', () => {
    const one = wings([lamp(9)])!.gain;
    const two = wings([lamp(9), lamp(-9)])!;
    expect(two.gain).toBeCloseTo(one * Math.SQRT2);
    expect(two.pan).toBeCloseTo(0);
    expect(wings([lamp(12), lamp(9), lamp(20), lamp(-9)])!.gain).toBeCloseTo(two.gain);
  });
});

describe('televisions at home', () => {
  const sets = (televisions: Surroundings['televisions'], over: Partial<Surroundings> = {}) =>
    sound('television', { televisions, ...over });

  it('are heard through the window once the visitor is right there', () => {
    expect(sets(undefined)).toBeUndefined();
    const close = sets([at(0)])!.gain;
    expect(sets([at(20)])!.gain).toBeLessThan(0.6 * close);
    expect(sets([at(-20)])!.pan).toBeLessThan(0);
    expect(reach((east) => sets([at(east)]))).toBeLessThanOrEqual(45);
    expect(sets([at(0)], { zoom: 18.6 })!.gain).toBeLessThan(0.5 * close);
    expect(sets([at(0)], { zoom: 18.3 })).toBeUndefined();
    // Rain on the roof drowns a part of it.
    expect(sets([at(0)], { rain: 1 })!.gain).toBeLessThan(close);
  });

  it('are softer than the talk of the homes around, which makes room for them', () => {
    const houses = ground({ building: 0.4 });
    const talk = (televisions: Surroundings['televisions']) =>
      sound('homes', { ...houses, televisions })!.gain;
    expect(talk([at(0)])).toBeLessThan(0.7 * talk([]));
    expect(talk([at(0)])).toBeGreaterThan(0.5 * talk([]));
    expect(talk([at(300)])).toBe(talk([]));
    expect(sets([at(0)], houses)!.gain).toBeLessThan(talk([]));
  });
});

it('hears a light go out at home, softly and only next to it', () => {
  const click = (east: number) =>
    new Cues().hear(
      scene({ zoom: 20 }),
      { kind: 'lampswitch', id: 4, lng: east * METER, lat: 0 },
      0,
    );
  expect(click(0)!.name).toBe('lampSwitch');
  expect(click(0)!.level.gain).toBeCloseTo(0.6 * SHOT_GAIN.lampSwitch);
  expect(reach(click)).toBeLessThanOrEqual(40);
});
