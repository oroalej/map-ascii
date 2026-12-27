import { describe, expect, it } from 'vitest';
import { BIRTHS } from './births';
import { activityLevels } from './config';
import { SERVICE, type ServiceOrder, type ServiceRun } from './service-vehicles';
import { at, grid, home, round, serviceTown, streetTile, type Streets } from './testing/service';
import { VEHICLES } from './vehicles';

type Town = ReturnType<typeof serviceTown>;
/** Blocks of 120 m, with corners at 60, 180, 300 …, and a view that ends in the middle of the outer ones. */
const blocks = grid(60, 540, 120),
  VIEW = [120, 120, 480, 480] as const;
const town = (streets: Streets = blocks, view: Parameters<Town['look']>[0] = VIEW) =>
  serviceTown(streets, view);
const speed = (run: ServiceRun) => (run.mover!.v ?? 0) / run.life!.perMeter;
/** Whether someone could see it. */
const seen = (t: Town, run: ServiceRun, [x0, y0, x1, y1]: readonly number[] = VIEW) => {
  const { x, y } = t.where(run)!;
  return x > x0! && x < x1! && y > y0! && y < y1!;
};
const agents = (t: Town) =>
  t.world.visible(18, activityLevels(1), at([300, 300])).filter((a) => a.vehicle);
const truck = (t: Town) => agents(t).find((a) => a.vehicle === 'garbagetruck');

describe('one that is sent to a place', () => {
  it.each([20, 60])('comes in, stops by the curb, stays and goes, at %i frames a second', (hz) => {
    const t = town(),
      dt = 1 / hz;
    // Beside the right-hand curb of whoever goes east.
    const run = t.world.service.send(round('a', [{ at: at([240, 304]), seconds: 12 }]));
    expect([run.life, run.mover]).toEqual([undefined, undefined]);
    t.until(() => !!run.mover, 5, dt);
    expect(seen(t, run)).toBe(false);

    t.until(() => run.standing !== undefined, 200, dt);
    const stood = t.where(run)!;
    expect(Math.abs(stood.x - 240)).toBeLessThan(1.5);
    expect([stood.hx, stood.hy].map(Math.round)).toEqual([1, 0]);
    expect(300 + 4 - (stood.y + VEHICLES.garbagetruck.width / 2)).toBeLessThan(0.5);
    expect(speed(run)).toBe(0);
    expect(run.made).toBe(0);

    const lamps = new Set<unknown>();
    const stay = t.until(
      () => run.made === 1,
      20,
      dt,
      () => {
        if (run.standing === undefined) return;
        const agent = truck(t)!;
        expect(agent.lamps?.kind).toBe('hazard');
        lamps.add(agent.lamps?.kind === 'hazard' && agent.lamps.on);
        expect(t.where(run)!.x).toBeCloseTo(stood.x, 5);
      },
    );
    expect(stay).toBeCloseTo(12, 0);
    expect(lamps).toEqual(new Set([true, false]));

    let last = stood;
    t.until(
      () => !!run.over,
      200,
      dt,
      () => {
        const now = run.over ? last : t.where(run)!;
        // Never a jump.
        expect(Math.hypot(now.x - last.x, now.y - last.y)).toBeLessThan(8 * dt + 0.05);
        last = now;
      },
    );
    expect(run.over).toBe('done');
    expect(last.x < 120 || last.x > 480 || last.y < 120 || last.y > 480).toBe(true);
    expect(t.lives()[0]!.movers).toEqual([]);
    expect(t.world.service.idle).toBe(true);
  });

  it('stops only as near and as far as it is told to, on either side', () => {
    const t = town();
    const stop = (from: number, to: number) => ({
      at: at([240, 304]),
      off: { of: at([240, 306]), from, to },
    });
    const { service } = t.world;
    expect([[0, 5], [5, 13], [0, 1]].map(([a, b]) => service.couldStop(stop(a!, b!), 'linetruck'))).toEqual([true, true, false]); // prettier-ignore
    const run = service.send(round('a', [{ ...stop(5, 13), seconds: 3 }]));
    t.until(() => run.standing !== undefined, 200);
    const { x, y, hx, hy } = t.where(run)!,
      { width } = VEHICLES.garbagetruck;
    // Its curb, that is.
    const off = Math.hypot(x - (hy * width) / 2 - 240, y + (hx * width) / 2 - 306);
    expect(off).toBeGreaterThan(4.5);
    expect(off).toBeLessThan(13.5);
  });

  it('knows whether another would have room there, and stand the same way', () => {
    const t = town();
    const { service } = t.world;
    const [first, second] = ['a', 'b'].map((id, i) =>
      service.send({
        ...round(id, []),
        ...{ next: () => (i ? 'on' : { at: at([240, 304]), seconds: 9 }), party: 'both' },
      }),
    ) as [ServiceRun, ServiceRun];
    t.until(() => first.standing !== undefined, 200);
    const { x, hx } = service.goalOf(first)!;
    const behind = (by: number, way = hx) =>
      service.couldStop(
        { at: at([x - hx * by, 304]), heading: [way, 0], within: 6 },
        'firetruck',
        second,
      );
    // Not where that one stands, nor across the street.
    expect([behind(2), behind(20), behind(20, -hx)]).toEqual([false, true, false]);
  });

  it('only looks whether there is a way there, if it is a scout', () => {
    const scout = (streets: Streets) => {
      const t = town(streets);
      const order = round('a', [{ at: at([240, 305]), seconds: 3 }]);
      const run = t.world.service.send({ ...order, scout: true });
      t.until(() => !!run.over, 3);
      expect([run.mover, agents(t).length, t.world.service.idle]).toEqual([undefined, 0, true]);
      return run.over;
    };
    expect(scout(blocks)).toBe('done');
    // A street that nothing leads to.
    expect(
      scout([
        {
          id: 'lane',
          points: [
            [180, 300],
            [400, 300],
          ],
        },
      ]),
    ).toBe('no-way');
  });

  it('waits a while for room at the shortest way in, if it is to come soon', () => {
    const comes = (soon: boolean, blocked?: { x: number; y: number }) => {
      const t = town();
      const world = t.world.service['world'];
      const comingIn = world.comingIn.bind(world);
      let seconds = 0;
      // Somebody is in the way there for so long.
      world.comingIn = () => {
        const fits = comingIn();
        return (life, m) => {
          const off = blocked && Math.hypot(m.x / life.perMeter - blocked.x, m.y / life.perMeter - blocked.y); // prettier-ignore
          return !(off! < 5 && seconds < 8) && fits(life, m);
        };
      };
      const order = round('a', [{ at: at([240, 304]), seconds: 3 }]);
      const run = t.world.service.send(soon ? { ...order, soon } : order);
      t.until(() => !!run.mover, 20, 0.1, () => void (seconds += 0.1)); // prettier-ignore
      const { x, y } = run.mover!;
      return { x: x / run.life!.perMeter, y: y / run.life!.perMeter, seconds };
    };
    const first = comes(true);
    const away = (it: { x: number; y: number }) => Math.hypot(it.x - first.x, it.y - first.y);
    const [waits, goes] = [comes(true, first), comes(false, first)];
    expect(away(waits)).toBeLessThan(5);
    expect(waits.seconds).toBeGreaterThan(7.9);
    expect(waits.seconds).toBeLessThan(9);
    expect(away(goes)).toBeGreaterThan(20);
  });

  it('starts farther out where all ways in begin at corners, if it is to come soon', () => {
    // The corners at 180 and 420 are just so far outside this view that they would come in there.
    const off = BIRTHS.margin + VEHICLES.garbagetruck.length / 2 + 1;
    const comes = (soon: boolean) => {
      const t = town(blocks, [180 + off, 180 + off, 420 - off, 420 - off]);
      const order = round('a', [{ at: at([330, 304]), seconds: 3 }]);
      const run = t.world.service.send(soon ? { ...order, soon } : order);
      t.until(() => !!run.mover || !!run.over, 40, 0.1);
      return run;
    };
    expect(comes(false).over).toBe('no-way');
    const { mover, life } = comes(true);
    const [x, y] = [mover!.x, mover!.y].map((v) => Math.abs(v / life!.perMeter - 300));
    expect(Math.max(x!, y!)).toBeGreaterThan(130);
  });

  it('goes round to the side it can get to on one-way streets', () => {
    const oneway = blocks.map((street) => ({
      ...street,
      oneway: street.id === 'row 300' ? (-1 as const) : (0 as const),
    }));
    const t = town(oneway);
    const run = t.world.service.send(round('a', [{ at: at([240, 304]), seconds: 3 }]));
    t.until(() => run.standing !== undefined, 200);
    expect(Math.round(t.where(run)!.hx)).toBe(-1);
    expect(Math.abs(t.where(run)!.x - 240)).toBeLessThan(1.5);
  });

  it('turns round where the street ends', () => {
    // Only this street, and it ends in the view: just before that is no room on the way in.
    const t = town([{ id: 'lane', points: [[60, 300], [400, 300]], width: 9.5 }]); // prettier-ignore
    const run = t.world.service.send(round('a', [{ at: at([240, 305]), seconds: 3 }, { at: at([360, 295]), seconds: 3 }])); // prettier-ignore
    t.until(() => run.made === 1, 200);
    t.until(() => run.standing !== undefined, 200);
    // On the way out: the curb it was sent to is on the other side of the street.
    expect(Math.round(t.where(run)!.hx)).toBe(-1);
    t.until(() => !!run.over, 200);
    expect(run.over).toBe('done');
  });

  it('goes over a place at the end of a street only if it leaves the street there', () => {
    // East of the last corner the street only ends, and nobody gets back out of it.
    const stub = [...grid(60, 420, 120), { id: 'stub', points: [[420, 300], [520, 300]] as const, oneway: 1 as const }]; // prettier-ignore
    for (const leaves of [undefined, true] as const) {
      const t = town(stub, [280, 200, 560, 400]);
      const run = t.world.service.send(round('a', [{ at: at([500, 300]), heading: [1, 0], seconds: 0, through: true, ...(leaves && { leaves }) }])); // prettier-ignore
      let near = Infinity;
      t.until(() => !!run.over || near < 3, 200, 0.05, () => { if (run.mover) near = Math.min(near, Math.abs(t.where(run)!.x - 500)); }); // prettier-ignore
      expect(near < 3).toBe(!!leaves);
    }
  });

  it('stops before what stands on the street without being among the traffic, until that is gone', () => {
    const t = town([{ id: 'lane', points: [[20, 300], [580, 300]] }]); // prettier-ignore
    const run = t.world.service.send(
      round('a', [{ at: at([460, 302]), heading: [1, 0], seconds: 3 }]),
    );
    t.until(() => !!run.mover, 5);
    const [life] = t.lives(),
      reach = 1.2;
    life!.blocks.set({}, [{ x: 200 * life!.perMeter, y: 302 * life!.perMeter, reach: reach * life!.perMeter }]); // prettier-ignore
    for (let i = 0; i < 60 * 45; i++) t.step(1 / 60);
    const gap = 200 - reach - (t.where(run)!.x + VEHICLES.garbagetruck.length / 2);
    expect(speed(run)).toBeLessThan(0.05);
    expect(gap).toBeGreaterThan(1);
    expect(gap).toBeLessThan(4);
    life!.blocks.clear();
    t.until(() => run.standing !== undefined, 60);
  });

  it('stands the way it was told to, though the other curb of a narrow lane is nearer by road', () => {
    // A lane without a way out at its end, off a street.
    const lane = { id: 'lane', points: [[300, 60], [300, 400]], width: 4 } as const; // prettier-ignore
    const street = { id: 'street', points: [[60, 60], [540, 60]] } as const; // prettier-ignore
    const heads = [undefined, [0, -1], [0, 1]].map((heading) => {
      const t = town([street, lane], [180, 100, 420, 480]);
      const stop = { at: at([300, 240]), seconds: 3, within: 6 } as const;
      const run = t.world.service.send(
        round('a', [heading ? { ...stop, heading: heading as [number, number] } : stop]),
      );
      t.until(() => run.standing !== undefined || !!run.over, 200, 0.1);
      return Math.round(t.where(run)!.hy);
    });
    expect(heads).toEqual([1, -1, 1]);
  });

  const order = (stops: Parameters<typeof round>[1]) => {
    const told = round('a', stops),
      asks: number[] = [];
    const next: typeof told.next = (run) => (run.mover.v && asks.push(run.made), told.next(run));
    return { asks, ...told, next };
  };
  it.each([
    ['behind it', 225],
    ['too near ahead of it', 270],
  ])('gets to a curb %s on its own street round the block, told only once', (_, x) => {
    const t = town(),
      left: number[] = [];
    const back = order([
      { at: at([250, 304]), seconds: 1 },
      { at: at([x, 304]), seconds: 1, within: 8 },
    ]);
    const run = t.world.service.send(back);
    t.until(() => run.made === 1 && !!run.stop, 200, 0.1);
    t.until(
      () => run.standing !== undefined || !!run.over,
      200,
      0.1,
      () => left.push(t.world.service.wayLeft(run) ?? 0),
    );
    // Round the block, and all that is still before it.
    expect(Math.max(...left)).toBeGreaterThan(300);
    expect(Math.min(...left)).toBeGreaterThan(-1);
    expect(Math.abs(t.where(run)!.x - x)).toBeLessThan(8);
    expect(back.asks.filter((made) => made === 1).length).toBeLessThan(2);
  });

  it('gets to a curb past a bend, told only once', () => {
    const bend: Streets = [{ id: 'bend', points: [[300, 60], [300, 300], [540, 300]] }]; // prettier-ignore
    const bent = town(bend, [180, 180, 480, 420]);
    const past = order([{ at: at([327, 304]), seconds: 1, within: 6, heading: [1, 0] }]);
    const next = bent.world.service.send(past);
    bent.until(() => next.standing !== undefined || !!next.over, 200, 0.1);
    const { x, hx } = bent.where(next)!;
    expect([Math.abs(x - 327) < 3, Math.round(hx), past.asks]).toEqual([true, 1, []]);
  });

  it('can stop at the first curb after a crossroads, as fast as it ever drives', () => {
    const t = town();
    const { service } = t.world;
    let first: ReturnType<typeof service.spotAhead>;
    const run = service.send({
      ...round('a', []),
      next: ({ made }) => (made ? 'done' : first ? { at: first.at, seconds: 1, within: 3 } : 'on'),
    });
    t.until(() => !!run.mover, 5);
    run.mover!.speed = SERVICE.pace[1] * run.life!.perMeter;
    const none = (s: { x: number; y: number }) => Math.min(...[s.x, s.y].map((v) => v)) < 0;
    t.until(() => !!(first ??= service.spotAhead(run, 40, 75, none)), 60);
    expect(t.until(() => run.made === 1, 60)).toBeLessThan(40);
  });

  it('goes over from one tile to the next', () => {
    const east = { ...home, x: home.x + 1 };
    const wide: Streets = [
      { id: 'main', points: [[300, 300], [900, 300]] }, // prettier-ignore
      { id: 'side', points: [[640, 60], [640, 300], [640, 540]] }, // prettier-ignore
    ].map((street) => ({ ...street, points: street.points as [number, number][] }));
    const view = [400, 150, 800, 450] as const;
    const t = serviceTown(wide, view, [home, east]);
    const run = t.world.service.send(round('a', [{ at: at([740, 304]), seconds: 3 }, { at: at([500, 296]), seconds: 3 }])); // prettier-ignore
    const tiles = new Set<number>();
    t.until(
      () => !!run.over,
      400,
      0.05,
      () => run.standing !== undefined && tiles.add(run.life!.tile.x),
    );
    expect([run.over, run.made]).toEqual(['done', 2]);
    expect(tiles).toEqual(new Set([home.x, east.x]));
  });

  it('keeps to the curb right before it, though it looks for the way again there', () => {
    // As it does when it comes to the edge of a tile; another one it would be too late for.
    const t = town();
    const { service } = t.world;
    const run = service.send(round('a', [{ at: at([360, 304]), seconds: 2 }]));
    t.until(() => (service.wayLeft(run) ?? Infinity) < 30, 120);
    type Curb = { at: number };
    const inside = service as unknown as {
      world: { view(): object };
      jobs: Map<string, { goal?: Curb | undefined }>;
      first(job: object, goals: Curb[], view: object): { way: { cost: number } };
    };
    const job = inside.jobs.get(run.id)!,
      goal = { ...job.goal!, at: job.goal!.at - service.wayLeft(run)! + 22 };
    const far = () => inside.first(job, [goal], inside.world.view()).way.cost;
    expect(far()).toBeLessThan(60);
    // Or it is once round the block.
    job.goal = undefined;
    expect(far()).toBeGreaterThan(200);
  });
});

describe('the traffic', () => {
  it('waits behind it where there is no way round, and goes on after it', () => {
    const lane: Streets = [{ id: 'lane', points: [[60, 300], [540, 300]], width: 4 }]; // prettier-ignore
    const t = town(lane);
    const run = t.world.service.send(round('a', [{ at: at([330, 302]), seconds: 25 }]));
    t.until(() => !!run.mover);
    // Two cars come up behind.
    const east = Math.round(t.where(run)!.hx) === 1;
    expect(east).toBe(true);
    t.until(() => run.standing !== undefined, 200);
    const cars = [t.car(0, 200), t.car(0, 180)];
    t.until(() => run.made === 1, 30);
    const { perMeter } = t.lives()[0]!;
    for (const car of cars) expect(car.v).toBeLessThan(0.05 * perMeter);
    const back = t.where(run)!.x - VEHICLES.garbagetruck.length / 2;
    const nose = cars.map((car) => car.x / perMeter + VEHICLES.car.length / 2);
    // With room for the crew behind it.
    expect(back - nose[0]!).toBeGreaterThan(4.4);
    expect(back - nose[0]!).toBeLessThan(7);
    expect(nose[1]).toBeLessThan(nose[0]! - VEHICLES.car.length);
    t.until(() => cars.every((car) => car.x / perMeter > 420), 60);
    expect(cars.every((car) => car.x / perMeter > 420)).toBe(true);
  });

  it('has nothing of it but on the vehicle itself, and nothing at all without an order', () => {
    const t = town();
    const car = t.car(0, 200);
    t.step();
    expect(t.world.service.idle).toBe(true);
    expect(Object.hasOwn(car, 'service')).toBe(false);
    const run = t.world.service.send(round('a', [{ at: at([240, 304]), seconds: 3 }]));
    t.until(() => !!run.mover);
    expect(Object.hasOwn(run.mover!, 'service')).toBe(true);
    expect(t.lives()[0]!.movers.filter((m) => Object.hasOwn(m, 'service'))).toEqual([run.mover]);
  });
});

it('stands in its lane right where it is asked to, without going round the block for it', () => {
  for (const stopped of [false, true]) {
    const t = town();
    const told: { here?: ReturnType<typeof t.world.service.stopHere> } = {};
    const run = t.world.service.send({
      ...round('a', []),
      next: () => {
        const { here } = told;
        if (!here) return 'on';
        return { at: here.lane!, heading: [here.hx, here.hy], lane: true, seconds: 4 };
      },
    });
    t.until(() => !!run.mover && !!t.world.service.stopHere(run), 60);
    if (stopped) run.mover!.v = 0;
    told.here = t.world.service.stopHere(run);
    const from = t.where(run)!;
    t.world.service.askAgain(run);
    expect(t.until(() => run.standing !== undefined, 60)).toBeLessThan(8);
    const { x, y } = t.where(run)!;
    expect(Math.hypot(x - from.x, y - from.y)).toBeLessThan(stopped ? 3 : 40);
  }
});

/** Drives about, and stops wherever it can. */
const roaming = (id: string, seed: number, stops: number): ServiceOrder & { town?: Town } => {
  const order: ServiceOrder & { town?: Town } = {
    id,
    craft: 'garbagetruck',
    paint: 0,
    seed,
    next(run) {
      if (run.made >= stops) return 'done';
      const spot = order.town!.world.service.spotAhead(run);
      return spot ? { at: spot.at, seconds: 4 } : 'on';
    },
  };
  return order;
};
const roam = (seed: number, stops: number, hz = 20) => {
  const t = town();
  const order = roaming('round', seed, stops);
  order.town = t;
  const run = t.world.service.send(order);
  const at: { x: number; y: number; hx: number; hy: number }[] = [];
  const time = t.until(
    () => !!run.over,
    600,
    1 / hz,
    () => {
      if (run.standing !== undefined && at.length === run.made) at.push(t.where(run)!);
    },
  );
  return { run, at, time };
};

describe('a round', () => {
  it('makes one stop after another along ever new streets', () => {
    const { run, at, time } = roam(3, 14);
    expect([run.over, run.made]).toEqual(['done', 14]);
    const streets: string[] = [];
    for (const { x, y, hx, hy } of at) {
      const row = Math.abs(hx) > 0.5,
        [along, across] = row ? [x, y] : [y, x];
      const street = Math.round((across - 60) / 120),
        name = `${row ? 'row' : 'column'} ${street}, block ${Math.floor((along - 60) / 120)}`;
      if (name !== streets.at(-1)) streets.push(name);
      // On its right-hand side, and near no corner.
      expect(Math.sign(across - 60 - 120 * street)).toBe(Math.round(row ? hx : -hy));
      const corner = (along - 60) % 120;
      expect(Math.min(corner, 120 - corner)).toBeGreaterThan(11);
    }
    expect(streets.length).toBeGreaterThan(4);
    expect(new Set(streets).size).toBe(streets.length);
    expect(time / run.made).toBeLessThan(25);
  });
  it('goes the same for the same seed, and another way for another', () => {
    const [a, b, c] = [roam(3, 4), roam(3, 4), roam(4, 4)];
    expect(a.at).toEqual(b.at);
    expect(a.time).toBe(b.time);
    expect(c.at).not.toEqual(a.at);
  });
  it('never goes where it cannot get out again', () => {
    // Long streets and short ones, and off every corner a one-way alley that ends in a yard.
    const ways = [40, 80, 280, 320, 520, 560],
      ends = [-15, ...ways, 640];
    const streets = ways.flatMap((way) => [
      { id: `row ${way}`, points: ends.map((x) => [x, way] as const) },
      { id: `column ${way}`, points: ends.map((y) => [way, y] as const) },
    ]);
    const alleys = ways.flatMap((x) =>
      ways.map((y) => ({
        id: `alley ${x}/${y}`,
        points: [[x, y], [x + 25, y + 25]] as const, // prettier-ignore
        oneway: 1 as const,
      })),
    );
    const t = town([...streets, ...alleys], [140, 140, 460, 460]);
    const run = t.world.service.send({ ...round('a', []), seed: 3, next: () => 'on' });
    t.until(() => !!run.mover, 30);
    let off = 0;
    const beside = (m: number) => Math.min(...ways.map((way) => Math.abs(m - way)));
    t.until(
      () => !!run.over,
      150,
      0.1,
      () => {
        const { x, y } = t.where(run)!;
        off = Math.max(off, Math.min(beside(x), beside(y)));
      },
    );
    expect(run.over).toBeUndefined();
    expect(off).toBeLessThan(8);
  });
});

describe('a stop', () => {
  const standing = (seconds: number) => {
    const t = town();
    const run = t.world.service.send(round('a', [{ at: at([240, 304]), seconds }]));
    t.until(() => run.standing !== undefined, 200);
    return { t, run };
  };
  it('stays put when the visitor zooms out and in again', () => {
    const { t, run } = standing(20);
    const before = t.where(run)!,
      { mover } = run;
    t.until(() => run.standing! > 5, 10);
    const parent = { z: 15, x: home.x >> 1, y: home.y >> 1 };
    for (const tile of [parent, home]) {
      t.world.sync([streetTile(blocks, tile)]);
      for (const life of t.lives())
        for (let i = life.movers.length - 1; i >= 0; i--)
          if (!life.movers[i]!.service) life.movers.splice(i, 1);
      t.step();
      expect(run.mover).toBe(mover);
      expect(run.life!.tile).toEqual(tile);
      expect(run.standing).toBeGreaterThan(5);
      const now = t.where(run)!;
      expect(Math.hypot(now.x - before.x, now.y - before.y)).toBeLessThan(0.5);
      expect(speed(run)).toBe(0);
    }
    t.until(() => run.made === 1, 20);
    expect(run.made).toBe(1);
    t.empty = () => {};
    t.until(() => !!run.over, 200);
    expect(run.over).toBe('done');
  });
  it('goes on until it is released, whatever the visitor clicks', () => {
    const { t, run } = standing(Infinity);
    run.life!.moveOn(run.mover!);
    t.until(() => false, 90);
    expect(run.standing).toBeGreaterThan(85);
    t.world.service.release('a');
    t.until(() => run.standing === undefined, 2);
    expect(run.made).toBe(1);
    t.until(() => !!run.over, 200);
    expect(run.over).toBe('done');
  });
  it('ends when it is called off', () => {
    const { t, run } = standing(Infinity);
    t.world.service.cancel('a');
    t.step();
    expect(run.standing).toBeUndefined();
    t.until(() => !!run.over, 200);
    expect([run.over, run.made]).toEqual(['done', 0]);
  });
  it('shows what is loaded while it is', () => {
    const { t, run } = standing(5);
    expect(truck(t)!.loading).toBeUndefined();
    run.loading = true;
    expect(truck(t)!.loading).toBe(true);
    run.loading = false;
    expect(truck(t)!.loading).toBeUndefined();
  });
});

describe('one that cannot', () => {
  it('get there never comes', () => {
    const t = town();
    // No street near it.
    const run = t.world.service.send(round('a', [{ at: at([1500, 1500]), seconds: 3 }]));
    const time = t.until(() => !!run.over, 100, 0.1);
    expect(run.over).toBe('no-way');
    expect(time).toBeCloseTo(SERVICE.entry.within, 0);
    expect(run.mover).toBeUndefined();
  });
  it('come in, as every street has a truck that waits in it, never comes', () => {
    const t = town([]);
    const run = t.world.service.send(round('a', [{ at: at([240, 304]), seconds: 3 }]));
    t.until(() => !!run.over, 100, 0.1);
    expect(run.over).toBe('no-way');
  });
  it('be seen any more is gone, and can be sent again elsewhere', () => {
    const far = grid(60, 1500, 120);
    const east = { ...home, x: home.x + 1 };
    const t = serviceTown(far, VIEW, [home, east]);
    const order = round('a', [{ at: at([240, 304]), seconds: Infinity }]);
    const run = t.world.service.send(order);
    t.until(() => run.standing !== undefined, 200);
    t.look([700, 120, 1060, 480]);
    const time = t.until(() => !!run.over, 200, 0.1);
    expect(run.over).toBe('lost');
    expect(time).toBeCloseTo(SERVICE.gone.standing, 0);
    expect(t.lives().flatMap((life) => life.movers)).toEqual([]);
    const again = t.world.service.send({ ...order, next: () => ({ at: at([840, 304]), seconds: 3 }) }); // prettier-ignore
    expect(again).not.toBe(run);
    t.until(() => again.standing !== undefined, 200);
    expect(Math.abs(t.where(again)!.x - 840)).toBeLessThan(1.5);
  });
});

describe('one that only drives by', () => {
  const by = (x: number, y: number, heading: readonly [number, number]) =>
    ({ at: at([x, y]), heading, through: true, seconds: 0 }) as const;
  /** Along the middle street, in the third block of it. */
  const middle = by(360, 300, [1, 0]);
  const passes = (t: Town, id: string, rest: Partial<ServiceOrder> = {}) =>
    t.world.service.send({ ...round(id, [middle], rest), craft: 'car' });
  const nameAt = ({ x, y }: { x: number; y: number }) => {
    const [i, j] = [x, y].map((v) => (v - 60) / 120) as [number, number];
    const [offX, offY] = [i, j].map((v) => Math.abs(v - Math.round(v))) as [number, number];
    // In the middle of a block it is clear which one it is.
    if (Math.max(offX, offY) < 0.2) return;
    return offY < offX
      ? `row ${Math.round(j)}, block ${Math.floor(i)}`
      : `column ${Math.round(i)}, block ${Math.floor(j)}`;
  };
  /** The blocks it drives along, one after another, until something is so. */
  const blocksOf = (t: Town, run: ServiceRun, done: () => boolean) => {
    const names: string[] = [];
    t.until(done, 150, 0.1, () => {
      const place = run.over ? undefined : t.where(run),
        name = place && nameAt(place);
      if (name && name !== names.at(-1)) names.push(name);
    });
    return names;
  };

  it('goes over the place the way it is told to, without stopping, and on from there', () => {
    const t = town();
    const run = passes(t, 'a');
    t.until(() => !!run.mover, 15, 0.1);
    let slowest = Infinity,
      last = t.where(run)!;
    t.until(
      () => run.made === 1,
      150,
      0.1,
      () => {
        last = t.where(run)!;
        if (last.x > 320 && last.x < 400 && Math.abs(last.y - 300) < 4)
          slowest = Math.min(slowest, speed(run));
        expect(run.standing).toBeUndefined();
      },
    );
    expect(Math.abs(last.x - 360)).toBeLessThan(2);
    expect([Math.round(last.hx), Math.round(last.hy)]).toEqual([1, 0]);
    // In its lane, not at the curb.
    expect(last.y - 300).toBeCloseTo(2, 0);
    expect(slowest).toBeGreaterThan(SERVICE.pace[0] * 0.9);
    t.until(() => !!run.over, 150, 0.1);
    expect(run.over).toBe('done');
  });

  it('knows how far it still is, all the way there', () => {
    const t = town();
    const run = passes(t, 'a');
    expect(t.world.service.wayLeft(run)).toBeUndefined();
    t.until(() => run.mover !== undefined && t.world.service.wayLeft(run) !== undefined, 15, 0.1);
    let left = t.world.service.wayLeft(run)!,
      gone = 0,
      place = t.where(run)!;
    const start = left;
    t.until(
      () => run.made === 1,
      150,
      0.1,
      () => {
        const now = t.world.service.wayLeft(run);
        const there = t.where(run)!;
        gone += Math.hypot(there.x - place.x, there.y - place.y);
        place = there;
        if (now === undefined) return;
        // Corners are cut, so it is a little less than along the streets.
        expect(now).toBeLessThan(left + 0.5);
        expect(left - now).toBeLessThan(6);
        left = now;
      },
    );
    expect(left).toBeLessThan(1);
    expect(gone / start).toBeGreaterThan(0.9);
    expect(gone / start).toBeLessThan(1.1);
    // Nor is there any left to where it has no way.
    expect(t.world.service.wayLeft(run)).toBeUndefined();
  });

  it('comes in right behind another one if it is told to, and at the pace it is told to', () => {
    const t = town();
    const lead = passes(t, 'lead');
    const rear = passes(t, 'rear', { behind: 'lead', seed: 99 });
    [lead.pace, rear.pace] = [3, 8];
    t.until(() => !!lead.mover, 15, 0.1);
    const from = t.where(lead)!;
    expect(rear.mover).toBeUndefined();
    t.until(() => !!rear.mover, 20, 0.1);
    const came = t.where(rear)!;
    expect(Math.hypot(came.x - from.x, came.y - from.y)).toBeLessThan(1);
    let most = 0,
      first = 0;
    t.until(
      () => lead.made === 1,
      150,
      0.1,
      () => {
        [first, most] = [Math.max(first, speed(lead)), Math.max(most, speed(rear))];
        const [a, b] = [t.where(lead)!, t.where(rear)!];
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(4);
      },
    );
    expect(first).toBeLessThanOrEqual(3.01);
    expect(first).toBeGreaterThan(2.8);
    // It has caught up by then.
    expect(most).toBeGreaterThan(5);
    const [a, b] = [t.where(lead)!, t.where(rear)!];
    expect(Math.abs(b.y - a.y)).toBeLessThan(0.5);
    expect(a.x - b.x).toBeLessThan(12);
  });

  it('never comes in behind one that isn’t there', () => {
    const t = town();
    const run = passes(t, 'rear', { behind: 'nobody' });
    t.until(() => !!run.over, 60, 0.1);
    expect([run.over, run.mover]).toEqual(['no-way', undefined]);
  });

  it('goes round by other streets where it shuns one, but only if it is not too far', () => {
    const drive = (after?: (t: Town, run: ServiceRun) => void) => {
      const t = town(),
        run = passes(t, 'a');
      t.until(() => !!run.mover && (t.world.service.wayLeft(run) ?? 0) > 0, 15, 0.1);
      after?.(t, run);
      return { t, run, names: blocksOf(t, run, () => run.made === 1 || !!run.over) };
    };
    const usual = drive().names;
    expect(usual.at(-1)).toBe('row 2, block 2');
    // Neither the one it is on nor the one it goes to.
    const before = usual[1]!;
    expect(usual).toHaveLength(3);
    const shut = (t: Town, run: ServiceRun, most?: number) => {
      const { service } = t.world;
      run.shuns = ({ life, code }) => {
        const p = life.pointAt(code >> 1, life.lineLength(code >> 1) / 2);
        return nameAt({ x: p.x / life.perMeter, y: p.y / life.perMeter }) === before;
      };
      return service.thinkAgain(run, most);
    };
    const thought: boolean[] = [];
    const round = drive((t, run) => void thought.push(shut(t, run)));
    expect(round.run.made).toBe(1);
    expect(round.names).not.toContain(before);
    expect(round.names.at(-1)).toBe('row 2, block 2');
    // Not at that price: it goes on as it was going to.
    const near = drive((t, run) => {
      const left = t.world.service.wayLeft(run)!;
      thought.push(shut(t, run, 60));
      expect(t.world.service.wayLeft(run)).toBe(left);
      delete run.shuns;
    });
    expect(near.names).toEqual(usual);
    expect(thought).toEqual([true, false]);
  });

  it('would rather go another way than along a street that it avoids, but does if there is none', () => {
    const drive = (streets?: Parameters<typeof town>[0], avoids?: ServiceRun['avoids']) => {
      const t = town(streets),
        run = passes(t, 'a');
      if (avoids) run.avoids = avoids;
      return { run, names: blocksOf(t, run, () => run.made === 1 || !!run.over) };
    };
    const before = drive().names.at(-2)!;
    const named: ServiceRun['avoids'] = ({ life, code }) => {
      const p = life.pointAt(code >> 1, life.lineLength(code >> 1) / 2);
      return nameAt({ x: p.x / life.perMeter, y: p.y / life.perMeter }) === before;
    };
    const round = drive(undefined, named);
    expect([round.run.made, round.names.includes(before)]).toEqual([1, false]);
    const only = drive([{ id: 'lane', points: [[60, 300], [540, 300]] }], () => true); // prettier-ignore
    expect(only.run.made).toBe(1);
  });

  it('takes another street from the corner where it can’t get on', () => {
    const t = town(),
      run = passes(t, 'a');
    t.until(() => !!run.mover && (t.world.service.wayLeft(run) ?? 0) > 0, 15, 0.1);
    const { service } = t.world,
      left = service.wayLeft(run)!;
    // It may know already which way it goes at the corners after that, as they are close together.
    const m = run.mover!;
    m.junctionRoute = { key: '', exits: [m.routing!.plan?.exit ?? m.routing!.route!.exits[0]!] };
    expect(service.goesElsewhere(run)).toBe(true);
    expect(m.junctionRoute).toBeUndefined();
    expect(run.shuns).toBeDefined();
    t.until(() => service.wayLeft(run) !== undefined, 2, 0.1);
    expect(service.wayLeft(run)!).toBeGreaterThan(left + 50);
    blocksOf(t, run, () => run.made === 1);
    expect(run.made).toBe(1);
  });

  it('has no other street where there is only one', () => {
    const t = town([{ id: 'lane', points: [[60, 300], [540, 300]] }]); // prettier-ignore
    const run = passes(t, 'a');
    t.until(() => !!run.mover && (t.world.service.wayLeft(run) ?? 0) > 0, 15, 0.1);
    const left = t.world.service.wayLeft(run),
      route = (run.mover!.junctionRoute = { key: '', exits: [] });
    expect(t.world.service.goesElsewhere(run)).toBe(false);
    expect(run.mover!.junctionRoute).toBe(route);
    run.mover!.junctionRoute = undefined;
    expect([run.shuns, t.world.service.wayLeft(run)]).toEqual([undefined, left]);
    // Nor does it think again about anything once it has gone, or if it is not known.
    t.until(() => !!run.over, 150, 0.1);
    expect(t.world.service.thinkAgain(run)).toBe(false);
  });

  it('can be sent on to the next street after a place, the way that goes on', () => {
    const t = town(),
      { service } = t.world;
    passes(t, 'a');
    t.step(0.1);
    const next = service.beyond(middle.at, middle.heading, 45)!;
    expect(next).toMatchObject({ through: true, seconds: 0 });
    const run = service.send({ ...round('b', [next]), craft: 'car' });
    let last = { x: 0, y: 0, hx: 0, hy: 0 };
    t.until(
      () => run.made === 1 || !!run.over,
      150,
      0.1,
      () => (last = t.where(run) ?? last),
    );
    expect(run.made).toBe(1);
    // It is off the street of the first place, at least so far after it, and still about in view.
    expect(Math.hypot(last.x - 360, last.y - 300)).toBeGreaterThan(45);
    expect(nameAt(last)).not.toBe('row 2, block 2');
    expect(service.beyond(at([1500, 1500]), [1, 0], 45)).toBeUndefined();
  });
});
