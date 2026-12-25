import { describe, expect, it } from 'vitest';
import {
  BRAKE,
  brakeHold,
  doused,
  FLASH,
  hazard,
  flashAt,
  flashLit,
  headlightsOn,
  visibleLamps,
} from './lamps';
import { visibleTurnSignal } from './turn-signals';

it('keeps whatever blinks dark while lightning is on the map, and touches nobody else', () => {
  const at = { kind: 'vehicle', lng: 0, lat: 0, flap: 0 } as const;
  const [blinks, dark, brakes] = [
    { ...at, lamps: hazard(0) },
    { ...at, lamps: hazard(0.4) },
    { ...at, lamps: { kind: 'brake' } as const },
  ];
  expect([blinks.lamps, dark.lamps]).toMatchObject([{ on: true }, { on: false }]);
  const out = doused([blinks, dark, brakes]);
  expect(out[0]!.lamps).toEqual({ kind: 'hazard', on: false });
  expect(out[1]).toBe(dark);
  expect(out[2]).toBe(brakes);
});

describe('vehicle lamps', () => {
  it('lights on accepted deceleration, holds, and stays lit in a queue', () => {
    expect(brakeHold(0, 5, 4.9, 0.1, false)).toBe(BRAKE.hold);
    let hold = BRAKE.hold as number;
    for (let i = 0; i < 2; i++) hold = brakeHold(hold, 5, 5, 0.1, false);
    expect(hold).toBeCloseTo(0.1);
    expect(brakeHold(hold, 5, 5, 0.1, false)).toBeCloseTo(0);
    expect(brakeHold(0, 0, 0, 0.1, false)).toBe(BRAKE.hold);
    expect(brakeHold(0, 0, 0.1, 0.1, false)).toBe(0);
    expect(brakeHold(BRAKE.hold, 0, 0.1, 0.1, false)).toBeCloseTo(0.2);
    expect(brakeHold(0.1, 0.1, 0.2, 0.1, false)).toBeCloseTo(0);
    expect(brakeHold(0, 5, 5, 0.1, false)).toBe(0);
    expect(brakeHold(BRAKE.hold, 5, 0, 0.1, true)).toBe(0);
    // A bend slows it a hair though it wants to go on; someone in the way does more than that.
    expect(brakeHold(0, 5, 4.9, 0.1, false, 6)).toBe(0);
    expect(brakeHold(0, 5, 4.9, 0.1, false, 4)).toBe(BRAKE.hold);
    expect(brakeHold(0, 5, 4.5, 0.1, false, 6)).toBe(BRAKE.hold);
  });
  it('keeps hazard state in the off phase, with no brakes or non-motor lamps', () => {
    const routing = { seed: 0, turns: 0 };
    expect(visibleLamps('bus', 0.3, true, routing, 0.2)).toEqual({ kind: 'hazard', on: true });
    expect(visibleLamps('bus', 0.3, true, routing, 0.5)).toEqual({ kind: 'hazard', on: false });
    expect(visibleLamps('bus', 0.3, false, routing, 0.5)).toEqual({ kind: 'brake' });
    for (const vehicle of ['bicycle', 'motorboat', 'cart'] as const)
      expect(visibleLamps(vehicle, 0.3, true, routing, 0)).toBeUndefined();
  });
  it('has a seeded 50% duty cycle independent of update rate', () => {
    for (const hz of [30, 60, 120]) {
      let on = 0;
      for (let frame = 0; frame < hz * 7; frame++) {
        const lamps = visibleLamps('jeepney', 0, true, { seed: 123456789, turns: 0 }, frame / hz);
        if (lamps?.kind === 'hazard' && lamps.on) on++;
      }
      expect(on / (hz * 7)).toBeCloseTo(0.5, 1);
    }
  });
  it('shares blink phase with indicators for signed clocks and every supported cadence', () => {
    for (const seed of [0, 123456789, 0xffffffff])
      for (const hz of [30, 60, 120])
        for (let frame = -hz * 2; frame < hz * 2; frame++) {
          const routing = { seed, turns: 0, signal: { side: 'left' as const, remaining: 1 } };
          const hazard = visibleLamps('bus', 0, true, routing, frame / hz);
          expect(hazard?.kind === 'hazard' && hazard.on).toBe(
            visibleTurnSignal(routing, frame / hz)?.on,
          );
        }
    expect(visibleLamps('bus', 0.3, false, undefined, 0)).toBe(
      visibleLamps('car', 0.3, false, undefined, 1),
    );
  });
});

describe('blinking headlights', () => {
  // As for lightning (lightning.test.ts): flashing light can harm people, so do not loosen it.
  it.each([120, 60, 30])('blinks twice, never more in any second, at %i frames a second', (fps) => {
    const lit = Array.from({ length: 3 * fps }, (_, i) => flashLit(flashAt(1, i / fps + 1e-6)));
    const rises = lit.flatMap((on, i) => (on && !lit[i - 1] ? [i / fps] : []));
    expect(rises).toHaveLength(2);
    expect(rises[0]).toBeCloseTo(1, 1);
    expect(rises[1]! - rises[0]!).toBeCloseTo(FLASH.every, 1);
    const each = lit.filter(Boolean).length / fps / 2;
    expect(each).toBeGreaterThan(0.14);
    expect(each).toBeLessThan(0.26);
  });
  it('says so for a while after, but no longer', () => {
    const over = FLASH.times * FLASH.every;
    expect([undefined, 1.1].map((from) => flashAt(from, 1))).toEqual([undefined, undefined]);
    expect(flashAt(0, over + 0.1)).toBeCloseTo(over + 0.1);
    expect(flashLit(over + 0.1)).toBe(false);
    expect(flashAt(0, over + FLASH.tail)).toBeUndefined();
  });
  it('has them on from the middle of dusk to the middle of dawn', () => {
    expect([undefined, 60, 5].map(headlightsOn)).toEqual([false, false, false]);
    expect([0, -5, -60].map(headlightsOn)).toEqual([true, true, true]);
  });
});
