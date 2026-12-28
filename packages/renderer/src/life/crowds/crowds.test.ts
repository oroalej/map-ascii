import { beforeAll, describe, expect, it } from 'vitest';
import { dist, type Point } from '../../math';
import type { Mover } from '../simulate';
import { crowdTown, PLACES, type CrowdTown } from '../testing/crowd-town';
import { at, home } from '../testing/service';
import { lngLatToTile } from '../../raster/tile-space';
import { Patience } from '../pokes';
import { TRICYCLE_LABEL } from '../dismissal';
import { LINES } from './lines';
import { spacing } from './stands';
import type { CrowdWalker } from './walkers';

const [RUSH, NOON, HOME] = [7 * 60, 12 * 60, 17 * 60];
/** A place of the town in the frame that crowds walk in. */
const spot = (t: CrowdTown, p: readonly [number, number]): Point =>
  t.parts().net.plan.from(home, lngLatToTile(home, ...at(p)));
const scenes = (t: CrowdTown) => new Set(t.parts().walkers.all.map(({ scene }) => scene));

describe('the tide', () => {
  it('runs out of the side streets in the morning, to work and to school', () => {
    const t = crowdTown(RUSH);
    t.until(() => false, 3);
    const { all } = t.parts().walkers;
    expect(all.length).toBeGreaterThan(40);
    expect([...scenes(t)].sort()).toEqual(['school', 'work']);
    const school = spot(t, PLACES.school);
    const nearer = ({ out, in: into }: CrowdWalker) => dist(into, school) < dist(out, school);
    expect(all.filter(({ scene }) => scene === 'school').every(nearer)).toBe(true);
  });

  it('runs back in the evening, and not on a day off', () => {
    const t = crowdTown(HOME);
    t.until(() => false, 3);
    expect([...scenes(t)]).toEqual(['home']);
    const off = crowdTown(RUSH, 6);
    off.until(() => false, 3);
    expect(scenes(off).has('work') || scenes(off).has('school')).toBe(false);
  });

  it('keeps everyone out of walls, and off the street but to cross it', () => {
    const t = crowdTown(RUSH);
    let [out, all] = [0, 0];
    t.until(
      () => false,
      25,
      0.05,
      () => {
        const { walkers, net } = t.parts();
        for (const one of walkers.all) {
          if (one.phase !== 'way' || one.crossing) continue;
          all++;
          out += +(net.ground.at(one, 0.2) !== 'open');
        }
      },
    );
    // A corner is cut now and then.
    expect(out / all).toBeLessThan(0.04);
  });

  it('gives the same people the same way each time', () => {
    const [a, b] = [crowdTown(RUSH), crowdTown(RUSH)].map((t) => {
      t.until(() => false, 4);
      return t.parts().walkers.all.map(({ x, y, seed }) => [x, y, seed]);
    });
    expect(a).toEqual(b);
  });
});

describe('a line of tricycles', () => {
  let t: CrowdTown;
  beforeAll(() => void (t = crowdTown(NOON)).until(() => false, 1));
  const line = () => t.parts().lines.all.find(({ stand }) => stand.craft === 'tricycle')!;

  it('is long while it is quiet, one behind the other and off the street', () => {
    const { cabs, stand } = line();
    expect(cabs.line.length).toBeGreaterThan(5);
    cabs.line.forEach((cab, i) => {
      expect(cab.back).toBeCloseTo(i * spacing('tricycle'), 3);
      expect(t.parts().net.ground.at(cab, 1, cab, 2)).toBe('open');
      expect(dist(cab, stand.at)).toBeCloseTo(cab.back, 0);
    });
  });

  it('moves up one by one once the first has left with somebody', () => {
    const { cabs } = line(),
      [first, second, third] = cabs.line;
    t.until(() => cabs.line[0] === second && cabs.line[0]!.back < 0.1, 120);
    expect(cabs.line[0]).toBe(second);
    expect(cabs.line).not.toContain(first);
    // The third looks for a moment before it follows.
    expect(third!.back).toBeGreaterThan(second!.back + spacing('tricycle') - 0.01);
    t.until(() => cabs.leaving.length === 0, 30);
    // Whoever drove off is in the traffic like anyone else.
    expect(t.lives().some((life) => life.movers.includes(first!.mover))).toBe(true);
  });

  it('is gone when it rains, and people stand there instead', () => {
    const wet = crowdTown(NOON, 2, 0.7);
    wet.until(() => false, 45);
    for (const { cabs, fares, stand } of wet.parts().lines.all) {
      if (stand.craft !== 'tricycle') continue;
      expect(cabs.line.length).toBeLessThan(2);
      expect(fares.length).toBeGreaterThan(4);
    }
  });

  it('takes in a tricycle that drives by with room left', () => {
    const own = crowdTown(NOON, 2, 0);
    own.until(() => false, 1);
    const { cabs, stand } = own.parts().lines.all.find((one) => one.stand.craft === 'tricycle')!;
    cabs.line.length = 5;
    const lane = cabs.lane(stand.head - 5 * spacing('tricycle') - 14)!,
      { life, line: street, dir, at: along } = lane;
    const car = own.car(street, dir === 1 ? along : lane.length - along, dir, 4);
    Object.assign(car, { vehicle: 'tricycle' });
    own.until(() => cabs.line.length > 5, 8);
    expect(cabs.line[5]?.mover).toBe(car);
    expect(life.movers).not.toContain(car);
    own.until(() => !cabs.line[5]?.curve, 15);
    expect(cabs.line[5]!.back).toBeGreaterThan(cabs.line[4]!.back + spacing('tricycle') - 0.01);
  });
});

describe('a train that stops', () => {
  let t: CrowdTown;
  const station = () => [...t.parts().trains.stations.values()][0]!;
  beforeAll(() => {
    t = crowdTown(10 * 60);
    const life = t.lives()[0]!;
    t.until(() => false, 1);
    const line = [...life.geo.kinds].findIndex((_, i) => life.geo.widths[i] === 3);
    const pm = life.perMeter;
    const train: Mover = {
      ...{
        kind: 'train',
        line,
        from: life.first(line),
        dir: 1,
        d: 90 * pm,
        x: 60 * pm,
        y: 452 * pm,
        hx: 1,
        hy: 0,
      },
      ...{ speed: 12 * pm, v: 12 * pm, pause: 0, paint: 0, lane: 0, rank: 0 },
      train: {
        ...{ cars: ['locomotive', 'coach', 'coach'], trail: [-30 * pm, 452 * pm] },
        ...{ edge: false, reverse: false, stopX: NaN, stopY: NaN },
      },
    };
    life.movers.push(train);
  });

  it('lets a crowd out over the platform while those who waited get in', () => {
    const { waiting } = station(),
      waited = waiting.length;
    expect(waited).toBeGreaterThan(5);
    t.until(() => !!station().stop, 100);
    expect(station().stop).toBeDefined();
    let most = 0;
    t.until(
      () => !station().stop,
      40,
      0.05,
      () => (most = Math.max(most, station().off.length)),
    );
    expect(most).toBeGreaterThan(12);
    // Somebody may still have come while it stood there.
    expect(station().waiting.length).toBeLessThan(waited);
  });

  it('brings a rush on the tricycles, and then the crowd thins out', () => {
    expect(t.parts().lines.all.some(({ rush }) => rush > 0)).toBe(true);
    t.until(() => !station().off.length, 80, 0.1);
    expect(station().off).toEqual([]);
    expect(scenes(t).has('train') || t.parts().lines.all.some(({ fares }) => fares.length > 0)).toBe(true); // prettier-ignore
    t.until(() => t.parts().lines.all.every(({ rush }) => !rush), LINES.after, 0.1);
    expect(t.parts().lines.all.every(({ rush }) => rush === 0)).toBe(true);
  });
});

describe('after Mass', () => {
  it('families leave the church together', () => {
    const t = crowdTown(9 * 60 + 65, 0);
    t.until(() => false, 3);
    const out = t.parts().walkers.all.filter(({ scene }) => scene === 'mass');
    expect(out.length).toBeGreaterThan(8);
    expect(out.every(({ company }) => company.length > 1)).toBe(true);
    const church = spot(t, PLACES.church);
    expect(out.every(({ out: from }) => dist(from, church) < 40)).toBe(true);
  });
});

describe('a school or a church that is let out', () => {
  const near = (t: CrowdTown, p: readonly [number, number]) => (one: CrowdWalker) =>
    dist(one.out, spot(t, p)) < 60;
  it('has students pour out at any hour, most of them at once, and tricycles come for them', () => {
    const t = crowdTown(NOON);
    t.until(() => false, 2);
    const tell = t.crowds().letOut('school', at(PLACES.school))!;
    const freed = () => t.parts().walkers.all.filter(({ scene }) => scene === 'freed');
    expect(t.until(() => freed().length > 25, 25, 0.1)).toBeLessThan(25);
    expect(freed().every(near(t, PLACES.school))).toBe(true);
    expect(tell().kind).toBe('school');
    expect(dist(tell().gate!, spot(t, PLACES.school))).toBeLessThan(60);
    // Each comes once the way is free.
    const tricycles = () => t.sees().filter(({ fieldLabel }) => fieldLabel === TRICYCLE_LABEL);
    expect(t.until(() => tricycles().length > 1, 30, 0.1)).toBeLessThan(15);
    t.until(() => !t.crowds().freed.length, 120, 0.1);
    expect(tricycles()).toEqual([]);
  });
  it('has more tricycles come for a second click, once those of the first have left', () => {
    const t = crowdTown(NOON);
    t.until(() => false, 2);
    const click = () => t.crowds().letOut('school', at(PLACES.school));
    const { plan } = t.parts().net;
    let [most, leaps, came] = [0, 0, 0],
      before = new Map<number, Point>();
    const watch = (seconds: number, every: number) => {
      for (let time = 0; time < seconds; time += every) {
        t.until(() => false, every - 0.01, 0.1);
        const now = new Map<number, Point>();
        for (const { fieldLabel, drawSeed, lng, lat } of t.sees())
          if (fieldLabel === TRICYCLE_LABEL)
            now.set(drawSeed!, plan.from(home, lngLatToTile(home, lng, lat)));
        most = Math.max(most, now.size);
        for (const [id, p] of now) {
          came += +!before.has(id);
          leaps += +(dist(p, before.get(id) ?? p) > 12 * every);
        }
        before = now;
      }
    };
    click();
    watch(73, 1);
    const first = came;
    expect(first).toBeGreaterThan(1);
    click();
    watch(22, 0.3);
    expect([came, most, leaps]).toEqual([2 * first, first, 0]);
  });
  it('has families leave a church', () => {
    const t = crowdTown(NOON, 0);
    t.until(() => false, 2);
    t.crowds().letOut('church', at(PLACES.church));
    const out = () => t.parts().walkers.all.filter(({ scene }) => scene === 'mass');
    expect(t.until(() => out().length > 15, 25, 0.1)).toBeLessThan(25);
    expect(out().every(near(t, PLACES.church))).toBe(true);
  });
  it('is told where there is no such place', () => {
    const t = crowdTown(NOON);
    t.until(() => false, 2);
    const tell = t.crowds().letOut('school', at([420, 420]))!;
    expect(t.until(() => !!tell().none, 30)).toBeLessThan(30);
  });
});

describe('a downtown crossing', () => {
  it('fills up at both curbs and is crossed as one pack', () => {
    const t = crowdTown(NOON);
    let [waits, across, reds] = [0, 0, 0];
    t.until(
      () => false,
      70,
      0.05,
      () => {
        const [wave] = t.parts().waves.all;
        if (!wave) return;
        waits = Math.max(waits, wave.waits[0].length + wave.waits[1].length);
        across = Math.max(across, wave.across.length);
        reds += +!wave.across.length;
      },
    );
    expect(waits).toBeGreaterThan(8);
    expect(across).toBeGreaterThan(5);
    // In between the street belongs to the cars.
    expect(reds).toBeGreaterThan(300);
  });
});

describe('when rain starts', () => {
  it('whoever has no umbrella runs for cover, and goes on once it stops', () => {
    const t = crowdTown(RUSH);
    t.until(() => false, 3);
    Object.assign(t.env, { rain: 0.7 });
    t.until(() => false, 30);
    const under = () => t.parts().walkers.all.filter(({ phase }) => phase === 'stands');
    const stood = under();
    expect(stood.length).toBeGreaterThan(8);
    expect(stood.every(({ umbrella }) => !umbrella)).toBe(true);
    // Not on top of each other.
    for (const [i, a] of stood.entries())
      for (const b of stood.slice(i + 1)) expect(dist(a, b)).toBeGreaterThan(0.25);
    Object.assign(t.env, { rain: 0 });
    t.until(() => false, 20);
    expect(under()).toEqual([]);
  });
});

describe('what is seen and said of them', () => {
  it('shows them only close up, and gives some of them a bubble', () => {
    const t = crowdTown(NOON);
    const said = new Set<string>();
    t.until(
      () => false,
      60,
      0.1,
      () => {
        for (const { emoji, speech } of t.sees())
          if ((emoji ?? speech)?.id.startsWith('crowds:'))
            said.add(emoji?.mood ?? speech!.exchangeId);
      },
    );
    expect(said.size).toBeGreaterThan(3);
    expect(said).toContain('calling');
    const drawn = t.sees().filter(({ fieldLabel }) => fieldLabel?.includes('Tricycle'));
    expect(drawn.length).toBeGreaterThan(5);
    t.world.step(0.05, undefined, 15, undefined, undefined, t.env, 4);
    expect(t.sees(15).some(({ fieldLabel }) => fieldLabel?.includes('Tricycle'))).toBe(false);
  });

  it('has them answer a click, and lose their patience', () => {
    const t = crowdTown(NOON);
    t.until(() => false, 1);
    t.sees();
    const { cues } = t.crowds(),
      patience = new Patience();
    const all = [...t.crowds().cabs(t.bounds), ...t.crowds().onFoot(t.bounds, 1)];
    const tap = (one: (typeof all)[number], clock: number) =>
      cues!.tapped(one, clock, NOON, patience);
    const cab = all.find(({ agent }) => agent.vehicle === 'tricycle')!,
      someone = all.find(({ agent }) => agent.kind === 'person')!;
    expect(tap(cab, 1)).toEqual({ mood: 'calling', temper: 0 });
    expect(tap(cab, 2)?.temper).toBe(1);
    expect(tap(someone, 1)).toEqual({ mood: 'wave', temper: 0 });
    expect(tap({ ...someone, owner: {} }, 1)).toBeUndefined();
  });
});
