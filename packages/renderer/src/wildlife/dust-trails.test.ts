import { describe, expect, it } from 'vitest';
import type { VehicleType } from '@atlas/shared';
import { LifeLine } from '../life/geometry';
import type { VisibleAgent } from '../life/simulate';
import type { LiveTouch, Pen } from '../touch/touches';
import { driftedTo, DustTrails, GRAIN, onDirt, thinned, TRAILS } from './dust-trails';
import { placeAt, sceneOn, tileOn } from './frog-testing';
import type { WildScene } from './scene';

const [DIRT, PAVED] = [7, 8];
/** A dirt road from west to east, 5 m wide, and a paved street across it. */
const ground = tileOn({
  lines: [
    { kind: LifeLine.roadMinor, points: [[-200, 0], [200, 0]] }, // prettier-ignore
    { kind: LifeLine.roadMinor, points: [[40, -60], [40, 60]] }, // prettier-ignore
  ],
});
Object.assign(ground.life, {
  widths: Float32Array.from([5, 6]),
  lineIds: Uint32Array.from([DIRT, PAVED]),
  dirtLineIds: [DIRT],
});
const base = sceneOn(() => 'terrain', {
  tiles: [ground],
  year: { dry: 1, river: 0, kinds: [] },
  lay: [0, 1],
});
const scene = (over: Partial<WildScene> = {}): WildScene => ({ ...base, ...over });
const FRAME = 1 / 30;

type Drive = { pace?: number; vehicle?: VehicleType; seconds?: number; south?: number; over?: Partial<WildScene>; of?: Partial<VisibleAgent>; many?: number }; // prettier-ignore
/** Vehicles that go east one behind the other, so many m/s: the dust that is there in each frame. */
function drive({
  pace = 6,
  vehicle = 'car',
  seconds = 6,
  south = 1,
  over = {},
  of = {},
  many = 1,
}: Drive = {}) {
  const trails = new DustTrails();
  return Array.from({ length: Math.round(seconds / FRAME) }, (_, i) => {
    const clock = i * FRAME;
    const agents = Array.from({ length: many }, (_, k): VisibleAgent => {
      const east = -18 + pace * clock - 7 * k;
      const [[lng, lat], ahead] = [placeAt(east, south), placeAt(east + 1, south)];
      return { kind: 'vehicle', vehicle, lng, lat, ahead, flap: 0, inspectionId: k + 1, ...of }; // prettier-ignore
    });
    return (trails.update(scene({ clock, agents, ...over })).touches ?? []).map((one) => ({
      ...one,
    }));
  });
}
const raised = (frames: LiveTouch[][]) => new Set(frames.flat().map(({ id }) => id)).size;
/** What a touch draws: its character, where, m from its place, and how bright. */
function drawn(touch: LiveTouch, age = touch.age) {
  let out = { glyph: '', east: 0, south: 0, light: 0 };
  const mark: Pen['mark'] = (glyph, across, down, color) =>
    (out = { glyph, east: across, south: down, light: (color >> 16) / 255 });
  touch.draw!({ age, wide: 1, tall: 1, night: 0, mark } as unknown as Pen);
  return out;
}

describe('the dust behind a vehicle', () => {
  it('knows a dirt road from the paved street that crosses it', () => {
    const on = (east: number, south: number, way: [number, number]) =>
      onDirt([ground], placeAt(east, south), way);
    expect(on(0, 1, [1, 0])).toBe(true);
    expect(on(0, 1, [-1, 0])).toBe(true);
    expect(on(0, 4, [1, 0])).toBe(false);
    expect(on(40, 1, [0, 1])).toBe(false);
    expect(on(40, 20, [0, 1])).toBe(false);
  });

  it('comes up on a dirt road in the dry months, and nowhere else', () => {
    expect(raised(drive())).toBeGreaterThan(20);
    for (const never of [
      { south: 6 },
      { over: { year: { dry: 0, river: 0, kinds: [] } } },
      { over: { wet: 0.5 } },
      { over: { rain: 1 } },
      { over: { wide: 2 } },
      { over: { showers: [{ id: 1, at: placeAt(0, 0), radiusM: 60, rain: 1, wet: 1 }] } },
      { vehicle: 'bicycle' as const },
      { of: { parked: true } },
      { pace: 1 },
      { pace: 400, seconds: 0.5 },
    ])
      expect(raised(drive(never))).toBe(0);
  });

  it('is more behind a truck than behind a motorcycle, and at speed than at a crawl', () => {
    // How many hang in the air, once as many go as come.
    const of = (over: Drive) => {
      const frames = drive({ seconds: 8, ...over }).slice(-90);
      return frames.reduce((sum, touches) => sum + touches.length, 0) / frames.length;
    };
    expect(of({ vehicle: 'truck' })).toBeGreaterThan(1.8 * of({ vehicle: 'motorcycle' }));
    expect(of({ pace: 8 })).toBeGreaterThan(1.4 * of({ pace: 2 }));
  });

  it('is never more than so many characters, whoever comes', () => {
    const frames = drive({ vehicle: 'bus', pace: 9, many: 12, seconds: 5 });
    const most = Math.max(...frames.map((touches) => touches.length));
    expect(most).toBeLessThanOrEqual(TRAILS.aloft);
    expect(most).toBeGreaterThan(TRAILS.aloft / 2);
  });

  it('is an even trail, not one puff after another', () => {
    const numbers = drive({ vehicle: 'truck', pace: 8, seconds: 8 }).slice(-90).map((one) => one.length); // prettier-ignore
    expect(Math.min(...numbers)).toBeGreaterThan(0.7 * Math.max(...numbers));
  });

  it('starts behind the vehicle, and is gone some seconds after it', () => {
    const frames = drive({ seconds: 6 });
    for (const [i, touches] of frames.entries())
      for (const { at, age } of touches)
        if (age < FRAME) expect(at[0]).toBeLessThan(placeAt(-18 + 6 * i * FRAME - 1, 0)[0]);
    const ages = frames.flat().map(({ age }) => age);
    expect(Math.min(...ages)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...ages)).toBeLessThan(1.1 * GRAIN.seconds[1]);
  });

  it('comes up out of the dark, moves without a jump, spreads and thins out to nothing', () => {
    const grains = drive().at(-1)!;
    for (const one of grains) {
      let before = drawn(one, 0);
      expect(before.light).toBeLessThan(0.3);
      const looks = new Set([before.glyph]);
      for (let age = FRAME; age < GRAIN.seconds[0]; age += FRAME) {
        const now = drawn(one, age);
        // m in a frame: no faster than it may be by what it says of itself.
        expect(Math.hypot(now.east - before.east, now.south - before.south)).toBeLessThan(
          5 * FRAME,
        );
        expect(Math.abs(now.light - before.light)).toBeLessThan(0.2);
        looks.add(now.glyph);
        before = now;
      }
      expect([...looks].join('')).toMatch(/^[%&o*][%&o*+:'.]*$/);
      expect(looks.size).toBeLessThanOrEqual(6);
    }
    expect(thinned(3, 3)).toBeCloseTo(GRAIN.light[1]);
    expect(thinned(3, GRAIN.rises)).toBeGreaterThan(0.7);
  });

  it('drifts on with the wind', () => {
    const way = { seconds: 3, along: [0, 0], aside: [0, 0], wind: [0, 1], eddy: 0, round: 0, from: 0 } as const; // prettier-ignore
    expect(driftedTo(way, 0)).toEqual([0, 0]);
    const [, south] = driftedTo(way, 3);
    expect(south).toBeGreaterThan(1.5);
    expect(south).toBeLessThan(3);
  });

  it('is not held over a leap of the clock', () => {
    const trails = new DustTrails();
    const at = (clock: number, east: number) => {
      const [[lng, lat], ahead] = [placeAt(east, 1), placeAt(east + 1, 1)];
      const agent = { kind: 'vehicle', vehicle: 'car', lng, lat, ahead, flap: 0, inspectionId: 1 };
      return trails.update(scene({ clock, agents: [agent as VisibleAgent] })).touches?.length ?? 0;
    };
    for (let i = 0; i < 60; i++) at(i * FRAME, i * 0.2);
    expect(at(2, 12)).toBeGreaterThan(0);
    expect(at(60, 12.2)).toBe(0);
  });
});

describe('whoever is in the dust', () => {
  /** A car that goes by so many m from someone, in the frames of some seconds. */
  const past = (other: Partial<VisibleAgent>, over: Partial<WildScene> = {}, pace = 6) => {
    const trails = new DustTrails();
    return Array.from({ length: 6 / FRAME }, (_, i) => {
      const clock = i * FRAME;
      const east = -18 + pace * clock;
      const [[lng, lat], ahead, [east2, south2]] = [placeAt(east, 1), placeAt(east + 1, 1), placeAt(0, 4)]; // prettier-ignore
      const car = { kind: 'vehicle', vehicle: 'car', lng, lat, ahead, flap: 0, inspectionId: 1 } as VisibleAgent; // prettier-ignore
      const one = { kind: 'person', lng: east2, lat: south2, flap: 0 } as VisibleAgent;
      return trails.update(scene({ clock, agents: [car, { ...one, ...other }], ...over }));
    });
  };
  const shows = (frames: ReturnType<typeof past>) =>
    frames.flatMap(({ changed }) => [...(changed ?? [])]);

  it('coughs, or rubs their eyes, but not in the rainy months or behind one at a crawl', () => {
    // More than half of them do: some of these.
    const ids = [11, 12, 13, 14, 15, 16];
    const those = ids.map((inspectionId) => shows(past({ inspectionId })));
    const who = those.filter((one) => one.length);
    expect(who.length).toBeGreaterThan(1);
    expect(who.length).toBeLessThanOrEqual(ids.length);
    for (const [i, agent] of who.flat()) {
      expect(i).toBe(1);
      expect(agent.emoji).toMatchObject({ mood: 'dusty', subject: 'person' });
    }
    const wet = { year: { dry: 0, river: 0, kinds: [] } };
    expect(ids.flatMap((inspectionId) => shows(past({ inspectionId }, wet)))).toEqual([]);
    expect(ids.flatMap((inspectionId) => shows(past({ inspectionId }, {}, 2.5)))).toEqual([]);
  });

  it('hears the wheels on the stones, now and then', () => {
    const cues = (frames: ReturnType<typeof past>) => frames.flatMap((wild) => wild.cues ?? []);
    const heard = cues(past({ inspectionId: 11 }));
    expect(heard.length).toBeGreaterThan(0);
    expect(heard.length).toBeLessThan(3);
    for (const cue of heard) expect(cue).toMatchObject({ kind: 'gravel', id: 1 });
    expect(cues(past({ inspectionId: 11 }, {}, 2.5))).toEqual([]);
  });
});
