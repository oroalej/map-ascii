import { describe, expect, it } from 'vitest';
import { CHECKPOINT, CHECKPOINT_LABELS, checkpointAt, Checkpoints, nightOf } from './checkpoint';
import { LifeLine } from './geometry';
import { complete } from './cooperate';
import { REPAIR } from './road-repair';
import { lookAround, sectionsIn } from './road-repair-sites';
import type { Mover, VisibleAgent } from './simulate';
import { town, worldOf } from './testing/road-repair';

const DAY = 20_811;
const hours = { from: 21, until: 4 };
const kept = { routes: [] };

function policeAt(hour: number, share = 1) {
  const life = town({ kind: LifeLine.roadMid });
  complete(lookAround(life));
  const { world, narrows } = worldOf(life);
  const police = new Checkpoints({ hours, share }, world);
  const env = { today: DAY as number | undefined, minutes: hour * 60, rain: 0 };
  const step = (seconds: number, now: Partial<typeof env> = {}) => {
    Object.assign(env, now);
    for (let t = 0; t < seconds; t += 0.1) police.step(0.1, env);
  };
  const show = (zoom = 19) => {
    const agents: VisibleAgent[] = [];
    police.show(agents, zoom, undefined);
    return agents;
  };
  step(0.1);
  return { life, police, narrows, step, show };
}
const officers = (agents: VisibleAgent[]) =>
  agents.filter(({ fieldLabel }) => fieldLabel === CHECKPOINT_LABELS.officer);

describe('the night of a checkpoint', () => {
  it('goes from the evening past midnight', () => {
    expect([20.9, 21, 23.9].map((hour) => nightOf(DAY, hour, hours))).toEqual([
      undefined,
      DAY,
      DAY,
    ]);
    expect([0, 3.9, 4].map((hour) => nightOf(DAY + 1, hour, hours))).toEqual([DAY, DAY, undefined]);
  });

  it('has the same place for everyone, a new one most nights, and a main street if there is one', () => {
    const life = town({ kind: LifeLine.roadMid });
    complete(lookAround(life));
    const places = Array.from({ length: 12 }, (_, i) =>
      checkpointAt(life, DAY + i, { share: 1, kept }),
    );
    expect(places).toEqual(places.map((_, i) => checkpointAt(life, DAY + i, { share: 1, kept })));
    expect(new Set(places.map((at) => `${at!.x}/${at!.y}`)).size).toBeGreaterThan(4);
    for (const at of places) {
      expect(sectionsIn(life)).toContain(at);
      expect(life.geo.kinds[at!.line]).toBe(LifeLine.roadMid);
    }
    expect(checkpointAt(life, DAY, { share: 0, kept })).toBeUndefined();
  });
});

describe('a checkpoint', () => {
  it('closes a lane from the evening on, has the two ways take turns and each looked at', () => {
    const { narrows, step } = policeAt(20.9);
    expect(narrows.wanted).toEqual([]);
    step(0.1, { minutes: 21.5 * 60 });
    expect(narrows.wanted).toHaveLength(1);
    expect(narrows.wanted[0]).toMatchObject({
      turns: CHECKPOINT.turns,
      checks: CHECKPOINT.checks,
    });
    const [there] = narrows.wanted;
    // It is the same night after midnight.
    step(0.1, { today: DAY + 1, minutes: 60 });
    expect(narrows.wanted).toEqual([there]);
    step(0.1, { minutes: 4 * 60 });
    expect(narrows.wanted).toEqual([]);
    step(0.1, { today: undefined, minutes: 22 * 60 });
    expect(narrows.wanted).toEqual([]);
  });

  it('is asked for once, and not again with each step', () => {
    const { narrows, step } = policeAt(22);
    const { calls } = narrows;
    step(20);
    expect(narrows.calls).toBe(calls);
  });

  it('is a patrol car with its lights on, a floodlight, barriers, lit cones and three officers', () => {
    const { step, show } = policeAt(22);
    step(1);
    const all = show();
    const kinds = all.map(({ works }) => works?.kind);
    expect(all.filter(({ vehicle }) => vehicle === 'police')).toEqual([
      expect.objectContaining({ parked: true, beacon: expect.anything() as unknown }),
    ]);
    expect(kinds.filter((kind) => kind === 'floodlight')).toHaveLength(1);
    expect(kinds.filter((kind) => kind === 'barrier')).toHaveLength(2);
    expect(kinds.filter((kind) => kind === 'cone').length).toBeGreaterThan(5);
    expect(all.filter(({ works }) => works?.kind === 'cone').every(({ works }) => works!.lamp)).toBe(true); // prettier-ignore
    expect(officers(all)).toHaveLength(3);
    expect(officers(all).filter(({ wand }) => wand)).toHaveLength(2);
    // From afar only its light and its car, and from farther nothing.
    expect(show(REPAIR.near - 0.1)).toHaveLength(2);
    expect(show(REPAIR.shown - 0.1)).toEqual([]);
  });

  it('has them get out of the car as it begins, and stay until the traffic is out of the way', () => {
    const { narrows, step, show } = policeAt(21.01);
    // How far those at the stops are from the one who stays by the car.
    const far = () => {
      const [near, across, car] = officers(show()).map(({ lng }) => lng);
      return [near!, across!].map((lng) => Math.abs(lng - car!) * 111_000);
    };
    step(0.1);
    expect(far()[0]).toBeLessThan(4);
    // Nobody crosses the lane that is open.
    expect(far()[1]).toBeGreaterThan(20);
    step(60);
    for (const away of far()) expect(away).toBeGreaterThan(20);
    step(0.1, { today: DAY + 1, minutes: 4.1 * 60 });
    expect(officers(show())).toHaveLength(3);
    narrows.placed = false;
    step(0.1);
    expect(show()).toEqual([]);
  });

  it('has the officer look into the car that stands there, whose lights are dimmed', () => {
    const { police, narrows, step, show } = policeAt(22);
    const car = {} as Mover,
      other = {} as Mover;
    const seen = (m: Mover) => {
      const agent = {} as VisibleAgent;
      police.dress(m, agent);
      return agent.dim;
    };
    const get = narrows.get.bind(narrows);
    narrows.get = (id) => {
      const state = get(id);
      return state && { ...state, waiting: [3, 1], checking: [car, undefined] };
    };
    step(1);
    const [looks, halts] = officers(show());
    expect(looks).toMatchObject({ torch: true, wand: true });
    expect(looks!.work).toBeUndefined();
    expect(halts!.work).toBe('halt');
    expect(halts!.torch).toBeUndefined();
    expect([car, other].map(seen)).toEqual([true, undefined]);
    // They face across the street, toward it.
    const ahead = [looks!.ahead![0] - looks!.lng, looks!.ahead![1] - looks!.lat];
    expect(Math.abs(ahead[1]!)).toBeGreaterThan(5 * Math.abs(ahead[0]!));
    narrows.get = get;
    step(0.1);
    expect(seen(car)).toBeUndefined();
  });

  it('beckons only while somebody comes', () => {
    const { narrows, step, show } = policeAt(22);
    step(1);
    expect(officers(show()).map(({ work }) => work)).toEqual([undefined, undefined, 'note']);
    const get = narrows.get.bind(narrows);
    narrows.get = (id) => {
      const state = get(id);
      return state && { ...state, waiting: [1, 1] };
    };
    step(0.1);
    // One of the two ways has its turn.
    expect(officers(show()).map(({ work }) => work)).toEqual(['beckon', 'halt', 'note']);
  });
});
