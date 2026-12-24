import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lngLatToTile, tileToLngLat } from '../raster/geometry';
import { activityLevels } from './config';
import { ROUND } from './garbage-round';
import type { Point } from './occupancy';
import type { Outing, OutingState } from './outings';
import type { ServiceRun } from './service-vehicles';
import type { Gatherer, VisibleAgent } from './simulate';
import { at, grid, home, homePm, serviceTown, type House } from './testing/service';
import { VEHICLES } from './vehicles';

/** Blocks of 120 m, seen from the middle, with a few houses along every row. */
const VIEW = [120, 120, 480, 480] as const,
  ROWS = [60, 180, 300, 420, 540];
const HOUSES: House[] = ROWS.flatMap((row) =>
  ROWS.slice(1).flatMap((corner) =>
    [-90, -70, -50].flatMap((x): House[] => [
      [corner + x, row + 9, 9, 8],
      [corner + x, row - 17, 9, 8],
    ]),
  ),
);
const COLLECTION = { collection: { hours: { from: 5, to: 11 } } };
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

type Town = ReturnType<typeof serviceTown>;
let t: Town;
let runs: ServiceRun[];
let sent: { outing: Outing; how: OutingState }[];
/** Has them find no way out of their doors. */
let shut: boolean;
/** How far from where it is told to stop it does, m along the street. */
let astray: number;
/** Whom the pointer holds. */
let held: (who: object) => boolean;

function town(
  houses: readonly House[] = HOUSES,
  minutes = 480,
  view: Parameters<typeof serviceTown>[1] = VIEW,
  width?: number,
) {
  t = serviceTown(grid(60, 540, 120, width), view, undefined, houses);
  t.env = { rain: 0, minutes, today: 20_000 };
  t.world.setWorks(COLLECTION);
  runs = [];
  sent = [];
  shut = false;
  astray = 0;
  held = () => false;
  vi.spyOn(t.world.inspection!, 'held').mockImplementation((who) => held(who));
  const { service, outings } = t.world;
  const drive = service.send.bind(service),
    walk = outings.send.bind(outings);
  vi.spyOn(service, 'send').mockImplementation((order) => {
    const next: typeof order.next = (run) => {
      const stop = order.next(run),
        { life, mover } = run;
      if (typeof stop === 'string' || !astray) return stop;
      const { x, y } = lngLatToTile(life.tile, ...stop.at),
        by = astray * life.perMeter;
      return {
        ...stop,
        at: tileToLngLat(life.tile, { x: x + mover.hx * by, y: y + mover.hy * by }),
      };
    };
    runs.push(drive({ ...order, next }));
    return runs.at(-1)!;
  });
  vi.spyOn(outings, 'send').mockImplementation((outing) => {
    const looks = shut && outing.who === 'neighbor' ? [] : outing.looks;
    sent.push({ outing, how: walk({ ...outing, looks }) });
    return sent.at(-1)!.how;
  });
}
const who = (kind: Outing['who']) => sent.filter(({ outing }) => outing.who === kind);
const drawn = (zoom = 19, most?: number) =>
  t.world.visible(zoom, activityLevels(1), at([300, 300]), undefined, undefined, 1, most);
const where = ({ lng, lat }: VisibleAgent) => {
  const { x, y } = lngLatToTile(home, lng, lat);
  return { x: x / homePm, y: y / homePm };
};
/** The middle of the truck's rear. */
const rear = () => {
  const { x, y, hx, hy } = t.where(runs.at(-1)!)!,
    half = VEHICLES.garbagetruck.length / 2;
  return { x: x - hx * half, y: y - hy * half };
};

beforeEach(() => town());
afterEach(() => vi.restoreAllMocks());

describe('the garbage round', () => {
  it('has whoever hurries to it with a bag, and whoever takes that, show it', () => {
    const seen = new Set<string>();
    t.until(
      () => runs[0]?.made === 2,
      240,
      0.1,
      () => {
        const agents = drawn();
        for (const { emoji, bag, people } of agents) {
          if (!emoji?.id.startsWith('works:')) continue;
          seen.add(emoji.mood);
          if (emoji.mood === 'thumbs') expect(people![0]!.kind).toBe('crew');
          if (emoji.mood === 'sorry' && !seen.has(emoji.id)) expect(bag).toBe(true);
          seen.add(emoji.id);
        }
      },
    );
    expect(seen).toContain('sorry');
    expect(seen.has('thumbs') || seen.has('happy')).toBe(true);
  });

  it('has its crew and the neighbors answer a click like anyone in the street', () => {
    const { world, env } = t;
    world.enableTaps();
    for (const of of [(a: VisibleAgent) => a.bag, (a: VisibleAgent) => a.work === 'load']) {
      t.until(() => drawn().some(of), 120);
      const agent = drawn().findIndex(of),
        { frame } = world.tapSources!;
      const tap = { id: 1, generation: 1, frame, agent, at: at([0, 0]), pointer: 'mouse', cellMeters: 1 }; // prettier-ignore
      // prettier-ignore
      world.step(0.05, undefined, 19, undefined, undefined, env, 0.5, 1.8, 0.5, undefined, undefined, undefined, [tap]);
      expect(world.tapReceipts![0]!.reply).toEqual({ mood: 'wave', temper: 0 });
      t.until(() => drawn().some((a) => of(a) && a.emoji?.mood === 'wave'), 5);
      expect(drawn().filter(of).map(({ emoji }) => emoji?.mood)).toContain('wave'); // prettier-ignore
    }
  });

  it('has neighbors bring their bags to the truck, and the crew throw them in', () => {
    t.until(() => !!runs[0]?.stop);
    const [run] = runs as [ServiceRun];
    let bags = 0,
      most = 0;
    t.until(
      () => run.made === 1,
      120,
      0.1,
      () => {
        const agents = drawn(),
          sacks = agents.filter((a) => a.works?.kind === 'sack');
        // Nobody puts down anything before it is there and open.
        if (run.standing === undefined) expect([!!run.loading, sacks.length]).toEqual([false, 0]);
        for (const sack of sacks) expect(dist(where(sack), rear())).toBeLessThan(4.6);
        if (sacks.length) expect(run.loading).toBe(true);
        // They show from where they are drawn, however many others there are.
        if (sacks.length && !most)
          for (const [zoom, cap, many] of [
            [ROUND.sacks - 0.01, 500, 0],
            [ROUND.sacks, 0, sacks.length],
          ] as const)
            expect(drawn(zoom, cap).filter((a) => a.works)).toHaveLength(many);
        bags = Math.max(bags, agents.filter((a) => a.bag).length);
        most = Math.max(most, sacks.length);
      },
    );
    expect([bags > 0, most > 0]).toEqual([true, true]);
    const neighbors = who('neighbor');
    expect(neighbors.length).toBeGreaterThan(0);
    expect(neighbors.length).toBeLessThanOrEqual(ROUND.neighbors);
    for (const { how } of neighbors) expect(how).toMatchObject({ bag: false, stop: 2 });
    // The truck has not left anyone of its crew behind.
    t.until(() => who('crew').every(({ how }) => !how.out), 0.3);
    expect(who('crew').map(({ how }) => how.state)).toEqual(['over', 'over']);
    expect(run.loading).toBe(false);
    expect(drawn().some((a) => a.works)).toBe(false);

    // Everyone is home again before long, by the door they came out of.
    t.until(() => neighbors.every(({ how }) => !how.out), 60);
    for (const { how, outing } of neighbors) {
      expect(how.state).toBe('over');
      expect(dist(how, outing.from)).toBeLessThan(0.5);
    }
  });

  it('serves them beside the cars that are parked along a wide street', () => {
    town(HOUSES, 480, VIEW, 10);
    t.until(() => runs[0]?.made === 3 || !!runs[0]?.over, 400, 0.1);
    expect(runs[0]!.made).toBe(3);
    const brought = who('neighbor').filter(({ how }) => how.stop && !how.bag);
    expect(brought.length).toBeGreaterThan(2);
  });

  it('gives a stop up that it went past, instead of going all the way round again', () => {
    const { service } = t.world;
    t.until(() => !!runs[0]?.stop, 120);
    const [run] = runs;
    const { stop } = run!;
    t.step(0.1);
    vi.spyOn(service, 'wayLeft').mockReturnValueOnce(9).mockReturnValueOnce(300);
    const again = vi.spyOn(service, 'askAgain');
    t.until(() => again.mock.calls.length > 0, 1, 0.1);
    expect(again).toHaveBeenCalled();
    expect(run!.stop).not.toBe(stop);
  });

  it('stands by the work: two at the back of the truck, who load once there is a bag', () => {
    // Nobody rides at its back once they are down from it.
    t.until(() => !!runs[0]?.loading, 400);
    expect(who('crew')).toHaveLength(2);
    t.until(() => who('crew').every(({ how }) => how.state === 'there' && how.stop > 0), 10);
    const crew = () => drawn().filter((a) => a.people?.[0]?.kind === 'crew');
    const { hx, hy } = t.where(runs[0]!)!;
    expect(crew().map((a) => a.fieldLabel)).toEqual(Array(2).fill('Garbage collector (simulated)'));
    for (const one of crew()) {
      const { x, y } = where(one),
        back = rear();
      const behind = (back.x - x) * hx + (back.y - y) * hy;
      expect(behind).toBeGreaterThan(1.4);
      expect(behind).toBeLessThan(2.5);
    }
    expect(crew().some((a) => a.work)).toBe(false);
    t.until(() => crew().some((a) => a.work === 'load'), 30);
    expect(who('neighbor').some(({ how }) => !how.bag)).toBe(true);
  });

  it('has the crew pick up one bag after another by turns, and throw each in once', () => {
    let last = new Map<number, VisibleAgent>();
    let down = 0;
    const lifted: number[] = [],
      thrown: number[] = [];
    t.until(
      () => runs[0]?.made === 3,
      300,
      0.1,
      () => {
        const agents = drawn(),
          sacks = agents.filter((a) => a.works?.kind === 'sack').map(where);
        const now = new Map(agents.flatMap((a) => (a.work ? [[a.inspectionId!, a] as const] : [])));
        for (const [id, agent] of now) {
          if (last.get(id)?.work === agent.work) continue;
          const crew = agent.people![0]!.kind === 'crew';
          if (!crew) down++;
          else if (agent.work === 'load') thrown.push(id);
          else {
            lifted.push(id);
            // It lies right before them.
            const near = Math.min(...sacks.map((sack) => dist(sack, where(agent))));
            expect(near).toBeLessThan(1.3);
          }
        }
        last = now;
      },
    );
    expect(down).toBeGreaterThan(2);
    expect([lifted.length, thrown]).toEqual([down, lifted]);
    // Two crews of two: never one of them twice in a row.
    thrown.slice(1).forEach((id, i) => expect(id).not.toBe(thrown[i]));
  });

  it('gets down and up again one after the other, off and onto its step', () => {
    t.until(() => runs[0]?.standing !== undefined, 400);
    /** When each of them got off its step, and when they were back on it, s. */
    const left: number[] = [],
      back: (number | undefined)[] = [];
    let time = 0;
    t.until(
      () => runs[0]!.made === 1,
      60,
      0.05,
      () => {
        time += 0.05;
        for (const [i, { how }] of who('crew').entries()) {
          if (!how.out) continue;
          const off = dist(how, rear()) > 1;
          if (off) left[i] ??= time;
          if (left[i]) back[i] = off ? undefined : (back[i] ?? time);
        }
      },
    );
    const last = back.map((at) => at ?? Infinity);
    for (const at of [left, last]) {
      expect(at).toHaveLength(2);
      expect(Math.abs(at[0]! - at[1]!)).toBeGreaterThan(0.2);
    }
    // And it doesn't leave before they stand there.
    expect(time - Math.max(...last)).toBeGreaterThan(0.4);
  });

  it('has nobody stand in the way of another at the truck', () => {
    const held = new Map<OutingState, { at: Point; since: number }>();
    let [time, longest, closest] = [0, 0, Infinity];
    t.until(
      () => runs[0]?.made === 4,
      400,
      0.1,
      () => {
        time += 0.1;
        const out = sent.flatMap(({ how }) => (how.out ? [how] : []));
        for (const [i, how] of out.entries()) {
          for (const other of out.slice(0, i)) closest = Math.min(closest, dist(how, other));
          const was = held.get(how);
          if (!was || how.state === 'there' || dist(was.at, how) > 0.2)
            held.set(how, { at: { x: how.x, y: how.y }, since: time });
          else longest = Math.max(longest, time - was.since);
        }
      },
    );
    expect(who('neighbor').length).toBeGreaterThan(4);
    expect(longest).toBeLessThan(1);
    expect(closest).toBeGreaterThan(0.85);
  });

  it('has nobody wait in the street for a truck that is stuck', () => {
    t.until(() => who('neighbor').length > 0);
    const [run] = runs as [ServiceRun],
      { speed } = run.mover!;
    run.mover!.speed = 0;
    expect(run.standing).toBeUndefined();
    const all = () => who('neighbor').map(({ how }) => how);
    const out = () => all().filter((how) => how.out && how.state !== 'home').length;
    expect(t.until(() => !out(), 60)).toBeLessThan(ROUND.late + 1);
    expect(all().every(({ bag }) => bag)).toBe(true);
    t.until(() => all().every(({ state }) => state === 'over'), 60, 0.1);
    expect(all().some((how) => how.out)).toBe(false);
    const before = all().length;
    // It gets there after all, and so do they.
    run.mover!.speed = speed;
    t.until(() => run.made === 1);
    expect(all().length).toBeGreaterThan(before);
    expect(all().at(-1)!.bag).toBe(false);
  });

  it('drives on from where it was not told to stop: nobody takes their bags that far', () => {
    astray = 14;
    t.until(() => runs[0]?.made === 1);
    expect(who('crew')).toEqual([]);
    t.until(() => who('neighbor').every(({ how }) => !how.out), 60);
    expect(who('neighbor').every(({ how }) => how.bag)).toBe(true);
  });

  it('does not stand, and nobody gets down from it, where nobody can come out', () => {
    shut = true;
    let longest = 0;
    t.until(
      () => who('neighbor').length > 5,
      240,
      0.1,
      () => (longest = Math.max(longest, runs[0]?.standing ?? 0)),
    );
    expect(who('neighbor').length).toBeGreaterThan(5);
    expect(who('crew')).toEqual([]);
    expect(longest).toBeLessThan(1);
  });

  it('drives on if its stop was given up while it pulled over', () => {
    const { service } = t.world,
      left = service.wayLeft.bind(service);
    t.until(() => (runs[0] as { pulling?: number } | undefined)?.pulling !== undefined);
    const [run] = runs as [ServiceRun];
    // Its tile was swapped for another, and someone is in its way for a while.
    const lost = vi.spyOn(service, 'wayLeft').mockReturnValue(undefined);
    vi.spyOn(service, 'spotAhead').mockReturnValue(undefined);
    vi.spyOn(service, 'curbInView').mockReturnValue(undefined);
    held = (who) => who === run.mover;
    t.until(() => false, ROUND.noWay + 1, 0.1);
    held = () => false;
    lost.mockImplementation(left);
    t.until(() => run.standing !== undefined, 20);
    expect(t.until(() => run.standing === undefined, 20)).toBeLessThan(1);
  });

  it('leaves nobody of its crew behind whom the visitor holds', () => {
    // As one of them is about to get up on its step again.
    const boards = ({ how, outing }: (typeof sent)[number]) =>
      how.stop > 1 && dist(outing.stops.at(-1)!.to, rear()) < 1;
    t.until(() => who('crew').some(boards));
    const { gatherers } = runs[0]!.life!;
    held = (who) => gatherers.includes(who as (typeof gatherers)[number]);
    t.until(() => false, 3 * ROUND.boards, 0.1);
    expect(runs[0]).toMatchObject({ made: 0, loading: true });
    held = () => false;
    expect(t.until(() => runs[0]!.made === 1)).toBeLessThan(ROUND.boards);
  });

  it('goes on to other doors, though it was lost out of sight, and leaves when its round is done', () => {
    const places: Point[] = [];
    let made = 0,
      before = 0;
    t.until(
      () => runs.at(-1)?.over === 'done',
      700,
      0.1,
      () => {
        const run = runs.at(-1);
        if (!run || run.over || before + run.made === made) return;
        made = before + run.made;
        places.push(t.where(run)!);
        if (made !== 2) return;
        before = made;
        t.world.service.remove(run.id);
        run.over = 'lost';
      },
    );
    expect(runs.map(({ over }) => over)).toEqual(['lost', 'done']);
    const [first, second] = runs.map(({ order }) => order.paint);
    expect(second).toBe(first);
    expect(made).toBeGreaterThanOrEqual(ROUND.stops[0]);
    expect(made).toBeLessThanOrEqual(ROUND.stops[1]);
    for (const [i, place] of places.entries())
      for (const other of places.slice(0, i)) expect(dist(place, other)).toBeGreaterThan(15);
    // Not one after another: the street is quiet for a while.
    expect(t.until(() => runs.length > 2, 240, 0.1)).toBeGreaterThan(ROUND.again.done[0] - 1);
  });

  it('heads for doors in view, and stops at those it comes by before that', () => {
    const { service } = t.world,
      first = service.curbInView.bind(service),
      far: Point[] = [];
    // Once it is there, the next one it gets to first is a good way off.
    vi.spyOn(service, 'curbInView').mockImplementation((craft, skips, run) => {
      const here = run && t.where(run);
      if (!here) return first(craft, skips);
      const spot = first(craft, (spot) => skips(spot) || dist(spot, here) < 200, run);
      if (spot) far.push(spot);
      return spot && { ...spot, ahead: 0 };
    });
    const ahead = service.spotAhead.bind(service);
    vi.spyOn(service, 'spotAhead').mockImplementation((...asked) =>
      far.length ? ahead(...asked) : undefined,
    );
    const again = vi.spyOn(service, 'askAgain');
    t.until(() => again.mock.calls.length > 0, 200, 0.1);
    const { made } = runs[0]!;
    t.until(() => runs[0]!.made > made, 60, 0.1);
    expect(dist(t.where(runs[0]!)!, far.at(-1)!)).toBeGreaterThan(ROUND.onTheWay / 2);
    expect(who('neighbor').length).toBeGreaterThan(0);
  });

  it('gets to the few doors there are in a small view, once to each', () => {
    const small = [200, 240, 400, 360] as const;
    town(HOUSES, 480, small);
    const places: Point[] = [];
    let quiet = 0;
    t.until(
      () => (quiet += 0.1) > ROUND.again.lost[1] + 5,
      400,
      0.1,
      () => {
        const run = runs.at(-1);
        if (run && !run.over) quiet = 0;
        if (run?.standing !== undefined && run.standing < 0.1) places.push(t.where(run)!);
      },
    );
    expect(places.length).toBeGreaterThan(2);
    for (const [i, { x, y }] of places.entries()) {
      expect([x > small[0], y > small[1], x < small[2], y < small[3]]).not.toContain(false);
      for (const other of places.slice(0, i)) expect(dist(other, { x, y })).toBeGreaterThan(15);
    }
  });

  it('does not come where nobody lives', () => {
    town([]);
    t.until(() => false, 60, 0.1);
    expect([runs, sent]).toEqual([[], []]);
    // Nor where there is no curb to stop at, until the visitor moves on to one.
    town();
    const curb = vi.spyOn(t.world.service, 'curbInView').mockReturnValue(undefined);
    t.until(() => false, 60, 0.1);
    expect(runs).toEqual([]);
    curb.mockRestore();
    expect(t.until(() => runs.length > 0, 60, 0.1)).toBeLessThan(ROUND.again.lost[1] + 1);
  });

  it('has nobody come out for it once the hours are over', () => {
    t.until(() => !!runs[0]?.stop);
    expect(who('neighbor')).toEqual([]);
    t.env.minutes = 22 * 60;
    t.until(() => !!runs[0]!.over, 200, 0.1);
    expect([runs[0]!.over, runs[0]!.made, who('neighbor')]).toEqual(['done', 0, []]);
  });

  it('only comes in the hours of the collection, and finishes the stop it is at', () => {
    town(HOUSES, 4.9 * 60);
    t.until(() => false, 20, 0.1);
    expect(runs).toEqual([]);
    t.env.minutes = 10.9 * 60;
    t.until(() => runs[0]?.standing !== undefined);
    t.env.minutes = 11 * 60;
    t.until(() => runs[0]!.made === 1, 60);
    t.until(() => !!runs[0]!.over, 200, 0.1);
    expect(runs[0]).toMatchObject({ over: 'done', made: 1 });
    t.until(() => false, 200, 0.1);
    expect(runs.length).toBe(1);
  });

  it('is of today: in a year of the past nothing is left of it at once', () => {
    t.until(() => !!runs[0]?.loading);
    delete t.env.today;
    t.step();
    expect(runs[0]!.over).toBe('done');
    expect(drawn().some((a) => a.vehicle === 'garbagetruck' || a.works)).toBe(false);
    t.until(() => sent.every(({ how }) => !how.out), 60);
    t.until(() => false, 20, 0.1);
    expect(runs.length).toBe(1);
  });

  it('does not wait for whoever is too late: they take their bag home', () => {
    // Each of them stays before their door as long as that.
    held = (who) => (who as Partial<Gatherer>).sent?.looks[0]?.kind === 'home';
    t.until(() => runs[0]?.standing !== undefined);
    expect(t.until(() => runs[0]!.made === 1, 60)).toBeLessThan(
      ROUND.stands[1] + ROUND.boards + 0.5,
    );
    held = () => false;
    t.until(() => who('neighbor').every(({ how }) => !how.out), 60);
    expect(who('neighbor').length).toBeGreaterThan(0);
    for (const { how } of who('neighbor')) expect(how).toMatchObject({ state: 'over', bag: true });
  });
});
