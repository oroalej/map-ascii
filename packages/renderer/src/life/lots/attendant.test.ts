import type { DialogueChoice } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import type { Pose } from '../curves';
import type { LifeWeather, VisibleAgent } from '../simulate';
import { ATTENDANT, ATTENDANT_LABEL } from './attendant';
import { at, drive, mall, outOf, parkIn, perMeter, worldOf } from './on-foot.test-utils';
import { LotPeople } from './people';
import type { Bay, Lot, LotCar } from './types';

const DT = 1 / 20;
const dry: LifeWeather = { rain: 0, sunAltitude: 5 };
const line = (id: string, profile: 'parking-full' | 'parking-guide'): DialogueChoice => ({
  ...{ id, kind: 'talk', turns: 1, profile, delivery: 'utterance' },
});

type Seen = { x: number; y: number; agent: VisibleAgent };
type SetUp = {
  noon?: number;
  hours?: { from: number; to: number };
  lines?: boolean;
  configured?: boolean;
  wall?: ReturnType<typeof at>[];
};
function setUp({
  noon = 12 * 60,
  hours = { from: 10, to: 21 },
  lines = true,
  configured = true,
  wall,
}: SetUp = {}) {
  const { life, lot } = mall(false, wall);
  const world = worldOf(
    life,
    lines ? [line('full', 'parking-full'), line('back', 'parking-guide')] : undefined,
  );
  const people = new LotPeople(world);
  people.configure(configured ? { attendant: { hours } as never } : {});
  const cars = new Map<Bay, LotCar>();
  for (const bay of lot.bays) if (bay.share < 0.8) cars.set(bay, parkIn(life, bay));
  const state = { minutes: noon, full: new Set<Lot>() };
  const look = (): Seen | undefined => {
    const all = people
      .show(dry, undefined, 100)
      .filter(({ agent }) => agent.fieldLabel === ATTENDANT_LABEL);
    expect(all.length).toBeLessThanOrEqual(1);
    if (!all[0]) return;
    const { owner, agent } = all[0];
    const { x, y } = (owner as { walk: { x: number; y: number } }).walk;
    return { x, y, agent };
  };
  const pass = (seconds: number, each?: (seen: Seen | undefined, t: number) => void) => {
    for (let t = 0; t < seconds; t += DT) {
      world.now += DT;
      people.step(DT, 19, undefined, state.minutes, state.full);
      each?.(look(), t);
    }
  };
  return { life, lot, cars, world, people, state, look, pass };
}
const metric = (pose: Pose): Pose => ({ ...pose, x: pose.x / perMeter, y: pose.y / perMeter });

describe('the attendant of a mall lot', () => {
  it('is there in the hours the city gives, past midnight too', () => {
    const there = (hour: number) => {
      const { pass, look } = setUp({ noon: hour * 60, hours: { from: 18, to: 2 } });
      pass(DT);
      return !!look();
    };
    expect([17.9, 18, 23, 0, 1.9, 2].map(there)).toEqual([false, true, true, true, true, false]);
  });

  it('stands by the busiest aisle, clear of bays and lanes, in a vest and a cap', () => {
    const { lot, pass, look, cars } = setUp();
    pass(1);
    const { x, y, agent } = look()!;
    expect(Math.abs(x - 130)).toBeLessThan(ATTENDANT.clear + 1);
    expect(Math.abs(y - 115)).toBeGreaterThan(2.4);
    expect(Math.abs(y - 115)).toBeLessThan(4);
    for (const bay of lot.bays) expect(outOf(metric(bay), { x, y })).toBeGreaterThan(0.1);
    expect(agent).toMatchObject({ kind: 'person', stays: true });
    expect(agent.people).toEqual([expect.objectContaining({ kind: 'worker', figure: 'adult' })]);
    expect(agent.parking).toBeUndefined();
    expect(cars.size).toBeGreaterThan(10);
  });

  it('comes with the hours and goes home after', () => {
    const { pass, look, state, lot } = setUp({ noon: 9 * 60 + 59 });
    pass(1);
    expect(look()).toBeUndefined();
    state.minutes = 10 * 60;
    pass(0.1);
    const door = metric({ ...lot.door!, hx: 1, hy: 0 });
    const { x, y } = look()!;
    expect(Math.hypot(x - door.x, y - door.y)).toBeLessThan(1);
    pass(45);
    const post = look()!;
    expect(Math.hypot(post.x - door.x, post.y - door.y)).toBeGreaterThan(3);
    state.minutes = 21 * 60;
    pass(2);
    expect(look()).toBeDefined();
    pass(45);
    expect(look()).toBeUndefined();
  });

  it('is at no lot of a city without one, nor at another kind of lot, nor at a small one', () => {
    const { pass, look } = setUp({ configured: false });
    pass(1);
    expect(look()).toBeUndefined();
    const other = setUp();
    other.life.lots = {
      plan: {
        lots: [
          { ...other.lot, kind: 'lot' },
          { ...other.lot, bays: other.lot.bays.slice(0, ATTENDANT.bays - 1) },
        ],
      },
      limit: () => undefined,
      waits: () => false,
    };
    other.pass(1);
    expect(other.look()).toBeUndefined();
  });

  /** A car backs out of a bay in a quarter turn, and drives off to the east. */
  const backsOut = (lines = true) => {
    const made = setUp({ lines });
    const { life, lot, cars, people, pass, look } = made;
    pass(1);
    const post = look()!;
    const [bay, car] = [...cars]
      .filter(([{ side }]) => side === 1)
      .reduce((a, b) =>
        Math.abs(Math.abs(a[0].x / perMeter - post.x) - 12) <
        Math.abs(Math.abs(b[0].x / perMeter - post.x) - 12)
          ? a
          : b,
      );
    life.parked.splice(life.parked.indexOf(car), 1);
    const start = metric(bay);
    const { to, car: mover } = drive(life, start);
    const poseAt = (t: number): Pose => {
      if (t < 3) return { ...start, y: start.y - 0.5 * t };
      const turn = Math.min(1, (t - 3) / 7),
        angle = (Math.PI / 2) * (1 - turn);
      const y = start.y - 1.5 - 2.4 * turn;
      if (turn < 1) return { x: start.x - 2.5 * turn, y, hx: Math.cos(angle), hy: Math.sin(angle) };
      return { x: start.x - 2.5 + 3 * (t - 10), y, hx: 1, hy: 0 };
    };
    const seen: (Seen & { t: number; car: Pose })[] = [];
    pass(40, (one, t) => {
      const pose = poseAt(t);
      seen.push({ ...one!, t, car: pose });
      to(pose);
      if (t < 10) people.guide(life, lot, mover, mover.offRoad!, 'backs');
    });
    return { ...made, post, seen };
  };

  it('goes over to a car that backs out, waves beside its tail, and goes back', () => {
    const { seen, post, lot, cars, life } = backsOut();
    const guiding = seen.filter(({ agent }) => agent.parking === 'guides');
    expect(guiding.length).toBeGreaterThan(2 / DT);
    for (const { agent, car, x, y, t } of guiding) {
      expect(agent.people![0]!.pose).toBe('hail');
      expect(Math.hypot(car.x - x, car.y - y)).toBeLessThan(2 * ATTENDANT.near);
      expect(t).toBeLessThan(10.2);
    }
    const standing = [...cars.values()].filter((car) => life.parked.includes(car)).map(metric);
    let before: Seen | undefined;
    for (const one of seen) {
      // Never in its way, nor through the others, and at a walk.
      expect(outOf(one.car, one)).toBeGreaterThan(0.3);
      for (const car of standing) expect(outOf(car, one)).toBeGreaterThan(0);
      if (before) expect(Math.hypot(one.x - before.x, one.y - before.y)).toBeLessThan(3 * DT);
      before = one;
    }
    const last = seen.at(-1)!;
    expect(Math.hypot(last.x - post.x, last.y - post.y)).toBeLessThan(0.6);
    expect(lot.bays.length).toBeGreaterThan(cars.size);
  });

  it('is the same again', () => {
    const run = () => backsOut().seen.map(({ x, y, agent }) => [x, y, agent.speech?.exchangeId]);
    expect(run()).toEqual(run());
  });

  it('leaves alone who is too far off, or only looks for a bay', () => {
    const { life, lot, people, pass, look, cars } = setUp();
    pass(1);
    const { x, y } = look()!;
    const [bay] = [...cars.keys()];
    const { car } = drive(life, { x: x + ATTENDANT.comes + 5, y: 115, hx: 1, hy: 0 });
    const near = drive(life, { x: x + 9, y: 113.6, hx: 1, hy: 0 }).car;
    pass(8, () => {
      people.guide(life, lot, car, car.offRoad!, 'backs');
      people.guide(life, lot, near, near.offRoad!, 'seeks');
      people.guide(life, lot, near, near.offRoad!, 'waits');
    });
    const { x: later, y: still, agent } = look()!;
    expect(Math.hypot(later - x, still - y)).toBeLessThan(0.1);
    expect(agent.parking).toBeUndefined();
    expect(bay).toBeDefined();
  });

  it('steps aside from before the bay a car turns into', () => {
    const { life, lot, cars, people, pass, look } = setUp();
    pass(1);
    const post = look()!;
    const side = Math.sign(post.y - 115);
    const off = (bay: Bay) => Math.abs(bay.x / perMeter - post.x);
    const bay = lot.bays
      .filter(({ hy }) => hy === side)
      .reduce((a, b) => (off(a) < off(b) ? a : b));
    expect(off(bay)).toBeLessThan(ATTENDANT.before);
    const own = cars.get(bay);
    if (own) life.parked.splice(life.parked.indexOf(own), 1);
    const its = metric(bay);
    // It stops with its nose before the bay, until there is room for it.
    const { car } = drive(life, { x: its.x - 6, y: 115 - side, hx: 1, hy: 0 });
    pass(6, () => people.guide(life, lot, car, car.offRoad!, 'turns', bay));
    const { x, agent } = look()!;
    expect(Math.abs(x - its.x)).toBeGreaterThanOrEqual(ATTENDANT.before);
    expect(agent.parking).toBe('guides');
  });

  it('does not wait for a car they cannot walk to while another needs them', () => {
    // Behind a wall across the lot cars are near, but the way there is long.
    const wall = [at(141, 90), at(141, 124), at(98, 124)];
    const { life, lot, people, pass, look } = setUp({ wall });
    pass(1);
    const { x } = look()!;
    expect(x).toBeLessThan(140);
    const behind = drive(life, { x: 152, y: 115, hx: 1, hy: 0 }).car;
    const near = drive(life, { x: x - 14, y: 115, hx: -1, hy: 0 }).car;
    let guides = 0;
    pass(12, (seen) => {
      people.guide(life, lot, behind, behind.offRoad!, 'backs');
      people.guide(life, lot, near, near.offRoad!, 'backs');
      if (seen!.agent.parking !== 'guides') return;
      guides++;
      expect(seen!.x).toBeLessThan(x);
    });
    expect(guides * DT).toBeGreaterThan(3);
  });

  it('says now and then that there is no room, to those who are there to hear it', () => {
    const { life, lot, pass, state } = setUp();
    const heard = new Set<string>();
    const listen = (seconds: number) => {
      heard.clear();
      pass(seconds, (seen) => {
        const { speech } = seen!.agent;
        if (speech) heard.add(`${speech.exchangeId} ${speech.id}`);
      });
      return [...heard];
    };
    expect(listen(60)).toEqual([]);
    state.full.add(lot);
    expect(listen(60)).toEqual([]);
    drive(life, { x: 115, y: 113.6, hx: 1, hy: 0 });
    const said = listen(90);
    expect(said.length).toBeGreaterThanOrEqual(2);
    expect(said.length).toBeLessThanOrEqual(6);
    expect(said.every((id) => id.startsWith('full '))).toBe(true);
  });

  it('shakes their head where the city has no words for it', () => {
    const { life, lot, pass, state } = setUp({ lines: false });
    state.full.add(lot);
    drive(life, { x: 115, y: 113.6, hx: 1, hy: 0 });
    const moods = new Set<string>();
    pass(60, (seen) => seen!.agent.emoji && moods.add(seen!.agent.emoji.mood));
    expect([...moods]).toEqual(['sorry']);
  });

  it('answers whoever clicks them with a wave', () => {
    const { people, pass, look } = setUp();
    pass(1);
    const owner = people.show(dry, undefined, 100)[0]!.owner;
    expect(people.wave(owner)).toBeDefined();
    const { agent } = look()!;
    expect(agent.emoji).toMatchObject({ subject: 'person', poke: true });
    expect(agent.people![0]!.pose).toBe('hail');
    pass(ATTENDANT.waves + 0.1);
    expect(look()!.agent.emoji).toBeUndefined();
  });
});
