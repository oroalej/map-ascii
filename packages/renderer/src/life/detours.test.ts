import { describe, expect, it } from 'vitest';
import { DETOUR, Detours, type Blocked } from './detours';
import { Passersby, type Passage } from './passersby';
import type { ServiceOrder, ServiceRun } from './service-vehicles';
import type { Mover, TileLife } from './simulate';

/**
 * Four streets of 100 m: 0 is blocked, 1 leads into it and nowhere else, 2 is the way round, and at
 * the end of 3 one can take either. An exit is twice the street, and one more against its direction.
 */
const NEXT: Record<number, number[]> = { 0: [4], 1: [4, 7], 2: [0], 6: [0, 4] };
const car = (rank: number, line: number, at: number, more: Partial<Mover> = {}) =>
  ({ kind: 'vehicle', vehicle: 'car', dir: 1, v: 0, ...{ rank, line, at }, ...more }) as Mover & {
    at: number;
  };
const lifeOf = (movers: Mover[], oneway?: boolean[]) =>
  ({
    ...{ movers, perMeter: 1, scenes: { services: new Map() } },
    geo: {
      ...{ kinds: ['road', 'road', 'road', 'road'], starts: [0, 2, 4, 6, 8], oneway },
      coords: Array<number>(16).fill(0.5),
    },
    exitOptions: ({ line, dir }: Mover) => NEXT[line * 2 + (dir === 1 ? 0 : 1)] ?? [],
    alongLine: (m: Mover & { at: number }) => m.at,
    lineLength: () => 100,
  }) as unknown as TileLife;

const BLOCKED: Blocked = { line: 0, dir: 1, stop: 60, seed: 5 };
/** So many who wait one behind the other. */
const queue = (count: number) =>
  Array.from({ length: count }, (_, i) => car((i + 0.5) / count, 0, 57 - i * 6));
const crowd = Array.from({ length: 400 }, (_, i) => car(i / 400, 3, 50));
const after = (movers: Mover[], blocked = [BLOCKED], oneway?: boolean[]) => {
  const detours = new Detours(lifeOf(movers, oneway));
  detours.step(blocked, 0.1, () => false);
  return detours;
};
const away = (detours: Detours) => crowd.filter((m) => detours.open(m, [0, 4]).length === 1);

describe('those who come to a corner', () => {
  it('go any way they like, unless a queue shows from there', () => {
    for (const detours of [after(queue(9), []), after([]), after(queue(1))]) {
      expect(away(detours)).toEqual([]);
      expect(crowd.some((m) => detours.shut(m, 0, [0, 4]))).toBe(false);
    }
  });
  it('mostly go another way once it does, and nearly all when it fills the crossing', () => {
    const { shuns, full } = DETOUR;
    const long = after(queue(5)),
      share = away(long).length / crowd.length;
    expect(long.queues[0]!.waiting).toHaveLength(5);
    expect(Math.abs(share - shuns)).toBeLessThan(0.08);
    expect(Math.abs(away(after(queue(10))).length / crowd.length - full.shuns)).toBeLessThan(0.06);
    // Each makes up their mind once.
    expect(away(long)).toEqual(away(long));
    for (const m of away(long)) expect(long.open(m, [0, 4])).toEqual([4]);
  });
  it('see that a street leads there and nowhere else', () => {
    const detours = after(queue(5)),
      [m] = away(detours);
    expect([...detours.queues[0]!.into]).toEqual([0, 2]);
    expect(detours.open(m!, [2, 4])).toEqual([4]);
    expect(detours.shut(m!, 2, [2, 4])).toBe(true);
    expect(detours.changed).toEqual([m]);
  });
  it('go into it where there is no other way, or where they are sent', () => {
    const detours = after(queue(5)),
      [m] = away(detours);
    expect(detours.open(m!, [0])).toEqual([0]);
    expect(detours.shut(m!, 0, [0, 2])).toBe(false);
    const sent = { ...m!, service: { id: 'police' } } as Mover;
    expect(detours.open(sent, [0, 4])).toEqual([0, 4]);
    expect(detours.shut(sent, 0, [0, 4])).toBe(false);
  });
  it('forget about it as soon as the street is free', () => {
    const waiting = queue(5),
      detours = after(waiting);
    expect(away(detours).length).toBeGreaterThan(0);
    for (const m of waiting) m.v = 6;
    detours.step([BLOCKED], 0.1, () => false);
    expect(away(detours)).toEqual([]);
    detours.step([], 0.1, () => false);
    expect(detours.queues).toEqual([]);
  });
});

describe('those who wait', () => {
  /** Who turns back in so many s, one after the other. */
  const turned = (movers: Mover[], seconds: number, oneway?: boolean[], room = true) => {
    const detours = new Detours(lifeOf(movers, oneway)),
      list: { m: Mover; time: number }[] = [];
    for (let time = 0; time < seconds; time += 0.5) {
      detours.step([BLOCKED], 0.5, () => room);
      const m = movers.find((one) => detours.turnsBack(one));
      if (!m) continue;
      list.push({ m, time });
      // It takes them no time.
      m.dir = -1;
    }
    return list;
  };
  it('turn back one at a time, some of them, once they have waited long enough', () => {
    const { after: patience, every } = DETOUR.back,
      waiting = queue(9),
      gone = turned(waiting, 120);
    expect(gone.length).toBeGreaterThan(1);
    expect(gone.length).toBeLessThan(waiting.length - 1);
    expect(gone.map(({ m }) => m)).not.toContain(waiting[0]);
    expect(gone[0]!.time).toBeGreaterThanOrEqual(patience[0] - 1);
    for (const [i, { time }] of gone.entries())
      if (i) expect(time - gone[i - 1]!.time).toBeGreaterThanOrEqual(every);
  });
  it('stay where nobody can turn round', () => {
    expect(turned(queue(9), 60, [true, false, false, false])).toEqual([]);
    expect(turned(queue(9), 60, undefined, false)).toEqual([]);
    const jeepneys = queue(9).map((m) => ({ ...m, vehicle: 'jeepney' as const }));
    expect(turned(jeepneys, 60)).toEqual([]);
  });
});

describe('those who happen to come by', () => {
  const passages = [
    { at: [0, 0], heading: [1, 0] },
    { at: [0, 0], heading: [-1, 0] },
  ] as unknown as [Passage, Passage];
  /** What they are asked to do, and by whom. */
  const comeBy = () => {
    const runs: (ServiceRun & { order: ServiceOrder })[] = [],
      cancelled: string[] = [];
    const service = {
      send: (order: ServiceOrder) => {
        const run = { id: order.id, order } as unknown as (typeof runs)[number];
        runs.push(run);
        return run;
      },
      cancel: (id: string) => void cancelled.push(id),
      wayLeft: ({ left }: ServiceRun & { left?: number }) => left,
      thinkAgain: () => true,
      goesElsewhere: () => true,
      beyond: () => ({ at: [9, 9], seconds: 0 }),
    };
    const by = new Passersby(service as never, passages, 'crash', 7);
    return { by, runs, cancelled };
  };
  const wayOf = ({ order }: { order: ServiceOrder }, run: ServiceRun) =>
    (order.next(run as never) as { heading?: readonly number[] }).heading?.[0];

  it('come both ways, a few at a time, until the street is about to be free', () => {
    const { by, runs, cancelled } = comeBy();
    for (let time = 0; time < 90; time += 0.5) by.comes(0.5);
    const ways = runs.map((run) => wayOf(run, run));
    expect(ways.filter((way) => way === 1)).toHaveLength(8);
    expect(ways.filter((way) => way === -1)).toHaveLength(2);
    expect(new Set(runs.map(({ id }) => id)).size).toBe(runs.length);
    expect(runs.every(({ id }) => by.has({ service: { id } } as unknown as Mover))).toBe(true);
    expect(by.has({ service: { id: 'police' } } as unknown as Mover)).toBe(false);
    by.noMore();
    for (const run of runs) (run as { over?: string }).over = 'done';
    for (let time = 0; time < 30; time += 0.5) by.comes(0.5);
    expect(runs).toHaveLength(10);
    expect(cancelled).toEqual([]);
  });
  it('go round if they see the queue and would rather not wait in it', () => {
    const { by, runs, cancelled } = comeBy();
    for (let time = 0; time < 90; time += 0.5) by.comes(0.5);
    const detours = after(queue(5)),
      life = lifeOf([]),
      [round] = away(detours),
      waits = crowd.find((m) => !away(detours).includes(m))!;
    const mine = runs.filter((run) => wayOf(run, run) === 1) as (ServiceRun & {
      order: ServiceOrder;
      left?: number;
    })[];
    const [a, b, c] = mine;
    Object.assign(a!, { mover: { ...round! }, life, left: 40 });
    Object.assign(b!, { mover: { ...waits }, life, left: 40 });
    // This one is still too far away to see it.
    Object.assign(c!, { mover: { ...round! }, life, left: 400 });
    by.looks(detours, life, [60, 60], 0.1);
    expect(a!.shuns?.({ life, code: 0 } as never)).toBe(true);
    expect(a!.shuns?.({ life, code: 4 } as never)).toBe(false);
    expect(a!.order.next(a as never)).toMatchObject({ at: [9, 9] });
    expect([b!.shuns, c!.shuns]).toEqual([undefined, undefined]);
    expect(detours.changed).toEqual([a!.mover]);
    by.clear();
    expect(cancelled).toHaveLength(runs.length);
  });
});
