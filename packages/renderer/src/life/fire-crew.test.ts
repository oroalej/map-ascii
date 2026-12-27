import type { DialogueChoice } from '@atlas/shared';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { FIRES } from '../fire/fires';
import { lngLatToTile } from '../raster/tile-space';
import type { FireCall, FireReceipt, Hose } from './fire-call';
import { CREW, FireCrew, type FireWorld } from './fire-crew';
import { anyone, newcomer } from './on-foot';
import type { Outing, OutingState } from './outings';
import type {
  DrivingRun,
  ServiceOrder,
  ServiceRun,
  ServiceSpot,
  ServiceStop,
} from './service-vehicles';
import type { TileLife } from './simulate';
import { completeScenarioState } from './testing/scenarios';
import { at, grid, home, homePm, round, serviceTown, type House } from './testing/service';

type P = readonly [x: number, y: number];
/** Where things are, m from the corner of the tile. */
const inM = ([lng, lat]: P): P => {
  const { x, y } = lngLatToTile(home, lng, lat);
  return [x / homePm, y / homePm];
};
const dist = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** The one that burns, 5 m from the street that goes by at y = 300. */
const [X, Y, WIDE, DEEP] = [235, 309, 10, 9] as const;
const MID: P = [X + WIDE / 2, Y + DEEP / 2];
const RING: P[] = [[X, Y], [X + WIDE, Y], [X + WIDE, Y + DEEP], [X, Y + DEEP]]; // prettier-ignore
const burning: FireCall = { id: 1, at: at(MID), ring: RING.map(at), age: FIRES.noticed, heat: 0 };
/** How far from its walls a place is, m; 0 inside. */
const off = ([x, y]: P) =>
  Math.hypot(Math.max(X - x, 0, x - X - WIDE), Math.max(Y - y, 0, y - Y - DEEP));

describe('a fire that the wind carried to the next house', () => {
  it('has a hose for each, and both for the one that still burns', () => {
    const t = serviceTown(grid(60, 420, 120), [150, 220, 330, 400], undefined, [
      [X, Y, WIDE, DEEP],
      [X + 14, Y, WIDE, DEEP],
    ]);
    const crew = t.world.fire;
    const life = t.lives()[0]!;
    const next = {
      at: at([MID[0] + 14, MID[1]]),
      ring: RING.map(([x, y]) => at([x + 14, y])),
    };
    let [first, second] = [1, 0];
    let receipt: FireReceipt | undefined;
    /** On the roofs where the water lands: 0 for the first house, 1 for the next. */
    const lands = () =>
      life.gatherers.flatMap(({ sent }) => {
        const to = sent?.hose?.to && inM(sent.hose.to);
        return to ? [+(to[0] > MID[0] + 7)] : [];
      });
    const go = (seconds: number, until: () => boolean) => {
      for (let time = 0; time < seconds && !until(); time += 0.1) {
        crew.answer([{ ...burning, age: 30, heat: first, more: [{ ...next, heat: second }] }]);
        receipt = crew.receipts[0];
        t.step(0.1);
      }
      return until();
    };
    expect(go(90, () => lands().length === 2)).toBe(true);
    expect(lands()).toEqual([0, 0]);
    // It takes hold of the second one: one of them turns there.
    second = 0.5;
    go(8, () => false);
    expect(lands().sort()).toEqual([0, 1]);
    // A bucket or two may still land on the first.
    for (const water of receipt!.water) expect(Math.abs(water - 0.5)).toBeLessThan(0.1);
    expect(receipt!.water).toHaveLength(2);
    // The first one is out, and they are not done yet.
    first = 0;
    go(8, () => false);
    expect(lands()).toEqual([1, 1]);
    expect(receipt).toMatchObject({ state: 'there', water: [0, 1] });
  });
});

describe('a fire, from the cry for help until everybody is home', () => {
  /** A row of houses along the street, with a gap between them, and one behind it. */
  const HOUSES: House[] = [-2, -1, 0, 1, 2].flatMap((i) => [
    [X + 14 * i, Y, WIDE, DEEP] as const,
    [X + 1 + 14 * i, Y + 19, 9, 9] as const,
  ]);
  const dialogue = (['call', 'water', 'thanks'] as const).map((act): DialogueChoice => ({
    ...{ id: act, kind: 'talk', profile: act === 'thanks' ? 'rescue' : 'fire' },
    ...{ conditions: { act }, delivery: 'utterance', speakers: [0], turns: 1 },
  }));

  type Seen = { id: number; at: P; crew: boolean; work?: string; hose?: Hose };
  type Frame = {
    time: number;
    receipt: FireReceipt;
    trucks: { x: number; y: number; hx: number; hy: number; length: number; width: number }[];
    people: Seen[];
  };
  const frames: Frame[] = [];
  const said = new Set<string>();
  const t = serviceTown(grid(60, 420, 120), [150, 220, 330, 400], undefined, HOUSES, { dialogue });
  const crew = t.world.fire;
  let scouted: FireReceipt | undefined, out: number | undefined;

  beforeAll(() => {
    crew.answer([{ ...burning, id: -1, scout: true }]);
    scouted = crew.receipts[0];
    const life = t.lives()[0]!;
    const ids = new Map<object, number>();
    let { age, heat } = burning;
    const dt = 0.1;
    for (let i = 0; i < 1800; i++) {
      crew.answer([{ ...burning, age, heat, ...(out !== undefined && { out: true }) }]);
      const receipt = crew.receipts[0]!;
      t.step(dt);
      age += dt;
      const [water = 0] = receipt.water,
        { holds, grows, dies, smokes } = FIRES;
      // As fire/fires.ts has it.
      if (age > smokes)
        heat += dt * (water < holds ? (1 - water / holds) / grows : (holds - water) / (1 - holds) / dies); // prettier-ignore
      heat = Math.min(1, Math.max(0, heat));
      if (!heat && age > smokes + 5) out ??= age;
      if (i % 5 === 0 || receipt.state === 'gone')
        frames.push({
          ...{ time: age, receipt },
          trucks: life.movers
            .filter(({ vehicle }) => vehicle === 'firetruck')
            .map((m) => life.groundBodies(m)[0]!),
          people: life.gatherers.flatMap((one): Seen[] => {
            const { sent, x, y } = one;
            if (!sent) return [];
            if (!ids.has(one)) ids.set(one, ids.size);
            const crew = sent.looks[0]!.kind === 'firefighter';
            const { work, hose } = sent;
            return [{ id: ids.get(one)!, at: [x / homePm, y / homePm], crew, work, hose }];
          }),
        });
      if (i % 20 === 0)
        for (const { speech } of t.world.visible(19, 1, at(MID)))
          if (speech) said.add(speech.exchangeId);
      if (receipt.state === 'gone') break;
    }
  });
  const crewOf = ({ people }: Frame) => people.filter((one) => one.crew);
  /** Everything each of them did, one after the other. */
  const everyone = () => {
    const ways = new Map<number, { one: Seen; time: number; trucks: Frame['trucks'] }[]>();
    for (const { time, trucks, people } of frames)
      for (const one of people)
        ways.set(one.id, [...(ways.get(one.id) ?? []), { one, time, trucks }]);
    return [...ways.values()];
  };
  /** How far a place is from a truck, m; below 0 inside it. */
  const beside = ([x, y]: P, { hx, hy, length, width, ...body }: Frame['trucks'][number]) => {
    const [dx, dy] = [x - body.x, y - body.y];
    return Math.max(
      Math.abs(dx * hx + dy * hy) - length / 2,
      Math.abs(dy * hx - dx * hy) - width / 2,
    );
  };

  it('goes on until it is out, and then until nobody is left', () => {
    expect(scouted).toEqual({ id: -1, state: 'able', water: [0] });
    const states = frames.map(({ receipt }) => receipt.state);
    expect([...new Set(states)]).toEqual(['called', 'coming', 'there', 'leaving', 'gone']);
    // It takes about as long as the main thread gives them.
    expect(out).toBeLessThan(90);
    expect(frames.at(-1)!.time - out!).toBeLessThan(FIRES.leaves);
    expect(frames.at(-1)!.people).toEqual([]);
    // Once nobody asks any more there is nothing left of it.
    crew.answer(undefined);
    expect(crew.receipts[0]).toBeUndefined();
    expect(t.world.service.idle).toBe(true);
  });

  it('has the first truck stop near it, and the second right behind that one', () => {
    const { trucks } = frames.filter(({ receipt }) => receipt.state === 'there').at(-1)!;
    expect(trucks).toHaveLength(2);
    const [a, b] = trucks as [Frame['trucks'][number], Frame['trucks'][number]];
    const [first, second] = off([a.x, a.y]) < off([b.x, b.y]) ? [a, b] : [b, a];
    expect(off([first.x, first.y])).toBeLessThan(20);
    expect(first.hx * second.hx + first.hy * second.hy).toBeGreaterThan(0.99);
    const behind = (first.x - second.x) * first.hx + (first.y - second.y) * first.hy;
    expect(behind).toBeGreaterThan(CREW.second.behind - 2);
    expect(behind).toBeLessThan(CREW.second.behind + 4);
  });

  it('only slows it down with buckets, and puts it out with two hoses', () => {
    const before = frames.filter((one) => !one.people.some(({ hose }) => hose?.to));
    const buckets = Math.max(
      ...before.filter(({ time }) => time < out!).map((f) => f.receipt.water[0]!),
    );
    expect(buckets).toBeGreaterThan(0);
    expect(buckets).toBeLessThan(FIRES.holds);
    expect(Math.max(...frames.map(({ receipt }) => receipt.water[0]!))).toBe(1);
    // It swells, and never jumps.
    frames.slice(1).forEach(({ receipt, time }, i) => {
      const by = Math.abs(receipt.water[0]! - frames[i]!.receipt.water[0]!);
      expect(by).toBeLessThanOrEqual(CREW.swells * (time - frames[i]!.time) + 0.01);
    });
    // With water in their hoses nobody runs with a bucket any more.
    const jets = frames.filter(({ receipt }) => receipt.water[0]! >= 0.6);
    expect(jets.flatMap(({ people }) => people.filter(({ work }) => work === 'bucket'))).toEqual(
      [],
    );
  });

  it('lays a hose from each truck to whoever holds it, and takes it up again', () => {
    const hoses = everyone().filter((way) => way.some(({ one }) => one.hose));
    expect(hoses).toHaveLength(2);
    for (const way of hoses) {
      expect(way.every(({ one }) => one.crew)).toBe(true);
      const long = way.flatMap(({ one: { hose } }) => (hose ? [hose.way.length] : []));
      // It grows as they pull it there, and gets shorter as they come back.
      const most = Math.max(...long);
      expect(most).toBeGreaterThanOrEqual(4);
      expect(most).toBeLessThanOrEqual(8);
      expect([long[0], long.at(-1)].every((points) => points! <= 3)).toBe(true);
      for (const { one, trucks } of way) {
        const { hose } = one;
        if (!hose) continue;
        const lies = hose.way.map(inM);
        expect(Math.min(...trucks.map((body) => beside(lies[0]!, body)))).toBeLessThan(0.1);
        expect(dist(lies.at(-1)!, one.at)).toBeLessThan(0.3);
        expect(lies.every((p) => off(p) > 0)).toBe(true);
        if (!hose.to) continue;
        // From a good way off its walls onto the roof.
        expect(one.work).toBe('hose');
        expect(off(one.at)).toBeGreaterThan(4);
        expect(off(one.at)).toBeLessThan(10);
        expect(off(inM(hose.to))).toBe(0);
      }
    }
  });

  it('has nobody walk through a wall or a truck, or come out of nowhere', () => {
    const doors = HOUSES.map(([x, y, wide, deep]) => [x, y, x + wide, y + deep] as const);
    const byDoor = ([x, y]: P) =>
      Math.min(
        ...doors.map(([l, t, r, b]) => Math.hypot(Math.max(l - x, 0, x - r), Math.max(t - y, 0, y - b))), // prettier-ignore
      );
    for (const way of everyone()) {
      way.forEach(({ one, time, trucks }, i) => {
        expect(byDoor(one.at)).toBeGreaterThan(0);
        for (const body of trucks) expect(beside(one.at, body)).toBeGreaterThan(-0.1);
        const was = way[i - 1];
        if (was) expect(dist(was.one.at, one.at)).toBeLessThan(3.2 * (time - was.time) + 0.1);
      });
      for (const { one, trucks } of [way[0]!, way.at(-1)!]) {
        const from = one.crew
          ? Math.min(...trucks.map((body) => beside(one.at, body)))
          : byDoor(one.at);
        expect(from).toBeLessThan(3);
      }
    }
    // Two of each crew, and none of the neighbors stays away.
    expect(new Set(frames.flatMap((one) => crewOf(one).map(({ id }) => id))).size).toBe(4);
    expect(everyone()).toHaveLength(4 + CREW.watch.length + CREW.carry.length);
  });

  it('is told of in their own words', () => {
    expect([...said].sort()).toEqual(['call', 'thanks', 'water']);
  });
});

it('is not kept from coming by somebody who stands at the curb', () => {
  /** How long a truck takes to its stop in a narrow street, s, where people look on from both sides. */
  const takes = (siren: boolean, people = true) => {
    const only = [{ id: 'only', points: [[60, 300], [540, 300]] as [P, P], width: 6 }]; // prettier-ignore
    const t = serviceTown(only, [200, 220, 400, 380]);
    const life = t.lives()[0]!;
    for (const [x, y] of [
      [262, 296.68],
      [262, 303.32],
      [338, 296.68],
      [338, 303.32],
    ] as P[]) {
      const [spot, street] = [
        { x, y },
        { x, y: 300 },
      ];
      const one = newcomer(
        life,
        spot,
        street,
        0,
        anyone('adult', () => 0.5),
      );
      if (people) life.gatherers.push(Object.assign(one, { pause: Infinity }));
    }
    const stop: ServiceStop = { at: at([300, 303]), seconds: Infinity };
    const run = t.world.service.send({
      ...round('a', [stop], { craft: 'firetruck' }),
      ...(siren && { siren: true }),
    });
    return t.until(() => run.standing !== undefined, 60, 0.1);
  };
  expect(takes(true)).toBeLessThan(40);
  // Whoever has no siren on waits until they step back.
  expect(takes(false, false)).toBeLessThan(50);
  expect(takes(false)).toBeGreaterThan(59);
});

it('only asking for a truck changes nothing for anybody', () => {
  const state = (asks: boolean) => {
    const town = serviceTown(grid(60, 300, 120), [80, 80, 280, 280]);
    for (let i = 0; i < 30; i++) {
      town.world.fire.answer(asks ? [{ ...burning, id: -1 - i, scout: true }] : undefined);
      town.step(0.1);
    }
    return completeScenarioState(town.world);
  };
  expect(state(true)).toStrictEqual(state(false));
});

describe('what they do when it goes otherwise', () => {
  /** A map without a single street or wall, where they do as the test says. */
  type Out = { outing: Outing; how: OutingState };
  let orders: ServiceOrder[], runs: Partial<ServiceRun>[], outs: Out[], crew: FireCrew;
  let room: boolean, here: 'here' | 'kept' | 'gone';
  const cancel = vi.fn<(id: string) => void>(),
    remove = vi.fn<(id: string) => void>(),
    says = vi.fn<FireWorld['voices']['says']>();
  const life = { tile: home, perMeter: homePm } as TileLife;
  beforeEach(() => {
    [orders, runs, outs, room, here] = [[], [], [], true, 'here'];
    cancel.mockClear();
    remove.mockClear();
    says.mockClear();
    const doors = [0, 1, 2, 3, 4].map((i) => ({ x: X - 20 + 9 * i, y: Y - 14, way: 15 }));
    const world: FireWorld = {
      ...{ open: () => true, owns: () => true, tiles: () => [life], state: () => here },
      service: {
        ...{ cancel, remove, couldStop: vi.fn(() => room), askAgain: () => {} },
        ...{ bodyOf: () => undefined, goalOf: ({ id }) => (id === 'first' ? goal : undefined) },
        send: (order) => {
          orders.push(order);
          runs.push({ made: 0 });
          return runs.at(-1) as ServiceRun;
        },
      },
      outings: {
        room: 20,
        callOut: (_, at) => ({ at, doors, leadsTo: () => true }),
        send: (outing) => {
          const { x, y } = outing.stops[0]!.to;
          const how: OutingState = { state: 'there', stop: 0, x, y, hx: 1, hy: 0, bag: false, out: true, pulls: 0 }; // prettier-ignore
          outs.push({ outing, how });
          return how;
        },
        recall: (how) => void Object.assign(how, { state: 'over', out: false }),
        whoIs: () => undefined,
      },
      voices: { says, feels: vi.fn(), hush: vi.fn() },
      passers: () => {},
    };
    crew = new FireCrew(world);
  });
  /** So many s, with the call or without. */
  const go = (seconds: number, call: Partial<FireCall> | null = {}) => {
    for (let i = 0; i < Math.round(10 * seconds); i++) {
      crew.answer(call ? [{ ...burning, ...call }] : undefined);
      crew.step(0.1);
      // Whoever has a bucket throws it, fills it again, and so on.
      if (i % 20 === 0)
        for (const { how, outing } of outs)
          if (how.state === 'there' && how.stop + 1 < outing.stops.length) how.stop++;
    }
    return crew.receipts[0];
  };
  const goal = { life, x: X, y: Y, hx: 1, hy: 0 } as ServiceSpot;
  const carriers = () => outs.filter(({ outing }) => outing.stops.some((stop) => stop.work));

  it('asks once for each house whether a truck could get near', () => {
    const scout = (id: number) => (go(0.1, { id, scout: true }), crew.receipts[0]);
    expect([scout(-1), scout(-1)]).toEqual(Array(2).fill({ id: -1, state: 'able', water: [0] }));
    room = false;
    expect(scout(-1)?.state).toBe('able');
    expect(scout(-2)?.state).toBe('refused');
    expect([orders.length, outs.length]).toEqual([0, 0]);
  });

  it('sends two trucks of one party with their sirens on', () => {
    go(3);
    expect(orders).toHaveLength(1);
    const { at: to, off: by, seconds } = orders[0]!.next({} as DrivingRun) as ServiceStop;
    expect([to, by, seconds]).toEqual([
      burning.at,
      { of: burning.at, from: CREW.off[0], to: CREW.off[1] },
      Infinity,
    ]);
    // The first has no way there.
    runs[0]!.over = 'no-way';
    go(0.1);
    expect(orders).toHaveLength(2);
    for (const order of orders)
      expect(order).toMatchObject({ craft: 'firetruck', siren: true, party: orders[0]!.party });
    expect(orders[0]!.id).not.toBe(orders[1]!.id);
  });

  it('has the second truck stop elsewhere by the house where there is no room behind the first', () => {
    go(0.1);
    const free = orders[0]!.next({} as DrivingRun);
    Object.assign(runs[0]!, { id: 'first' });
    go(CREW.second.after + 0.2);
    const [behind, elsewhere] = [true, false].map((has) => {
      room = has;
      return orders[1]!.next({} as DrivingRun) as ServiceStop;
    });
    expect(behind).toMatchObject({ heading: [1, 0], within: CREW.second.within });
    expect(elsewhere).toEqual(free);
  });

  it('is up to the neighbors where no truck can come', () => {
    expect(go(2)).toMatchObject({ id: 1, state: 'called', water: [0] });
    expect(outs.length).toBeGreaterThanOrEqual(3);
    expect(outs.every(({ outing }) => outing.who === 'crew')).toBe(true);
    const slows = go(18)!.water[0]!;
    expect(slows).toBeGreaterThan(0);
    expect(slows).toBeLessThan(FIRES.holds);
    expect(carriers()).toHaveLength(CREW.carry.length);
    runs[0]!.over = 'no-way';
    go(0.1);
    runs[1]!.over = 'no-way';
    go(20);
    // More of them come, with enough water to put it out.
    expect(carriers()).toHaveLength(CREW.carry.length + CREW.more);
    expect(crew.receipts[0]!.water[0]).toBeGreaterThan(FIRES.holds);
    expect(crew.receipts[0]!.water[0]).toBeLessThanOrEqual(CREW.alone.most);
    expect(crew.receipts[0]!.state).toBe('called');
    expect(go(30, { out: true })).toEqual({ id: 1, state: 'gone', water: [0] });
    expect(outs.every(({ how }) => how.state === 'over')).toBe(true);
  });

  it('has them call for help, and again when the fire gets to the next house', () => {
    const calls = () => says.mock.calls.filter(([, line]) => line.act === 'call').length;
    go(8);
    expect(calls()).toBe(1);
    const more = [{ ...burning, heat: 0.1 }];
    go(3, { more });
    expect(calls()).toBe(2);
    // Not once more when that one is out.
    go(3);
    go(3, { more });
    expect(calls()).toBe(2);
  });

  it('does not wait for a truck forever', () => {
    go(CREW.alone.after - 1);
    expect(carriers()).toHaveLength(CREW.carry.length);
    go(6);
    expect(carriers()).toHaveLength(CREW.carry.length + CREW.more);
  });

  it('sends everybody home when nobody watches any more', () => {
    go(12);
    expect(outs.some(({ how }) => how.state === 'there')).toBe(true);
    for (const run of runs) run.over = 'done';
    // One step without a word may happen.
    go(0.2, null);
    expect(outs.some(({ how }) => how.state === 'there')).toBe(true);
    go(5, null);
    expect(outs.every(({ how }) => how.state === 'over')).toBe(true);
    expect(cancel.mock.calls.map(([id]) => id)).toEqual(orders.map(({ id }) => id));
    // Nothing goes on, and another fire has trucks of its own.
    const [sent, before] = [outs.length, orders.length];
    go(5, null);
    expect(outs).toHaveLength(sent);
    go(1, { id: 2 });
    expect(new Set(orders.map(({ id }) => id)).size).toBe(before + 1);
  });

  it('begins anew in the tile that has the house next, and is gone with the map', () => {
    go(5);
    const sent = outs.length;
    here = 'gone';
    go(0.1);
    here = 'here';
    go(5);
    expect(outs.length).toBeGreaterThan(sent);
    crew.clear();
    expect(crew.receipts[0]).toBeUndefined();
    expect(outs.slice(sent).every(({ how }) => how.state === 'over')).toBe(true);
    expect(remove.mock.calls.map(([id]) => id)).toEqual(orders.map(({ id }) => id));
  });
});
