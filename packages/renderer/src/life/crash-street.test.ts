import { describe, expect, it } from 'vitest';
import { beaconOf } from './crash-actors';
import { Bump, BUMP, bumpFor, CrashStreet, curve, Drive, rearOf, type Pair } from './crash-street';
import { LifeLine } from './geometry';
import { metres } from './testing/accident';
import { at, serviceTown, type Streets } from './testing/service';
import { VEHICLES } from './vehicles';

/** One street that goes east, then a little to the south. */
const BENT: Streets = [
  { id: 'bent', points: [[100, 300], [300, 300], [500, 340]], width: 8, kind: LifeLine.roadMinor }, // prettier-ignore
];
const streetAt = (along: number, dir: 1 | -1 = 1, streets = BENT) => {
  const t = serviceTown(streets, [150, 200, 450, 400]);
  const life = t.lives()[0]!;
  return { t, life, street: new CrashStreet({ life, line: 0, dir, at: along }) };
};
const place = ([lng, lat]: [number, number]) => metres({ lng, lat });

describe('the street of an accident', () => {
  it('counts along the way they drive, and to the right of its middle', () => {
    const { street } = streetAt(100);
    expect(place(street.at({ along: 0, right: 0 })).x).toBeCloseTo(200, 1);
    const { x, y } = place(street.at({ along: 10, right: 2 }));
    expect([x, y].map((v) => Math.round(v * 100) / 100)).toEqual([210, 302]);
    // From the other end, right is the other side.
    const length = 200 + Math.hypot(200, 40);
    const back = place(streetAt(length - 100, -1).street.at({ along: 10, right: 2 }));
    expect([back.x, back.y].map((v) => Math.round(v * 10) / 10)).toEqual([190, 298]);
  });

  it('finds what stands there again, also round a bend and on past its end', () => {
    for (const dir of [1, -1] as const) {
      const { street, life } = streetAt(210, dir);
      for (const along of [-40, -12, 0, 7.5, 30])
        for (const turn of [0, 0.4, -2]) {
          const { lng, lat, ahead } = street.pose({ along, right: 1.6, turn }),
            [p, q] = [metres({ lng, lat }), place(ahead)];
          const { perMeter: pm } = life;
          const found = street.of({ x: p.x * pm, y: p.y * pm, hx: q.x - p.x, hy: q.y - p.y });
          expect(found.along).toBeCloseTo(along, 1);
          expect(found.right).toBeCloseTo(1.6, 2);
          expect(found.turn).toBeCloseTo(turn, 2);
          const spot = street.inTile({ along, right: 1.6 });
          expect(Math.hypot(spot.x - p.x, spot.y - p.y)).toBeLessThan(0.02);
        }
    }
    // The street ends 40 m on, but what drives out of it goes straight ahead.
    const { street } = streetAt(40, -1);
    const [on, past] = [30, 60].map((along) => place(street.at({ along, right: 0 })));
    expect(Math.hypot(past!.x - on!.x, past!.y - on!.y)).toBeCloseTo(30, 1);
  });

  it('lets nobody twitch who drives round its bend', () => {
    const { street } = streetAt(200);
    let was = street.pose({ along: -20, right: 2, turn: 0 });
    for (let along = -19.9; along < 20; along += 0.1) {
      const now = street.pose({ along, right: 2, turn: 0 });
      const [p, q, a, b] = [metres(was), metres(now), place(was.ahead), place(now.ahead)];
      expect(Math.hypot(q.x - p.x, q.y - p.y)).toBeLessThan(0.13);
      const turn = (a.x - p.x) * (b.y - q.y) - (a.y - p.y) * (b.x - q.x);
      expect(Math.abs(turn)).toBeLessThan(0.01);
      was = now;
    }
  });

  it('knows who drives there which way, and where their lane is', () => {
    const { t, life, street } = streetAt(100);
    const [own, other] = [t.car(0, 110, 1), t.car(0, 130, -1)];
    expect(street.along(own)).toBeCloseTo(10, 1);
    expect(street.along(own, -1)).toBeUndefined();
    expect(street.along(other)).toBeUndefined();
    expect(street.along(other, -1)).toBeCloseTo(30, 1);
    const lane = street.lane('car', 0);
    expect(lane).toBeGreaterThan(1);
    expect(street.lane('car', 0, false, -1)).toBeCloseTo(-lane, 5);
    // Round something that stands in it, but only for whoever goes round it.
    t.world.narrows.set('test', [
      { id: 'here', at: at([200, 300]), heading: [1, 0], length: 24, across: [0.3, 4.7] },
    ]);
    t.until(() => !!t.world.narrows.get('here')?.placed, 5);
    expect(life.narrows).toBeDefined();
    expect(street.lane('car', 0)).toBeCloseTo(lane, 5);
    expect(street.lane('car', 0, true)).toBeLessThan(0);
    expect(street.lane('car', 60, true)).toBeCloseTo(lane, 1);
  });
});

describe('a vehicle on its way to a place there', () => {
  const [from, to] = [
    { along: 2, right: -1.5, turn: 0 },
    { along: 20, right: 2, turn: 0.2 },
  ];
  it('goes along a curve that begins and ends the way it stands', () => {
    const path = curve(from, to),
      slope = (along: number) => (path.right(along + 1e-4) - path.right(along - 1e-4)) / 2e-4;
    expect([path.right(2), path.right(20)]).toEqual([-1.5, 2]);
    expect(slope(2.001)).toBeCloseTo(0, 2);
    expect(slope(19.999)).toBeCloseTo(Math.tan(0.2), 2);
    for (let along = 2; along < 20; along += 0.5)
      expect(Math.abs(slope(along + 0.25))).toBeLessThan(0.4);
  });

  it.each([1, -1] as const)('gets there and stops, no faster than it may (%i)', (way) => {
    const [a, b] = way === 1 ? [from, to] : [to, from],
      pace = { most: 4, picksUp: 1.2, slows: 1.5 };
    for (const dt of [1 / 60, 0.1]) {
      const { length } = VEHICLES.car,
        drive = new Drive(curve(rearOf(a, length), rearOf(b, length)), pace);
      let last = drive.stand(length),
        speed = 0,
        time = 0;
      for (; time < 30; time += dt) {
        const there = drive.step(dt);
        const now = drive.stand(length);
        const gone = Math.hypot(now.along - last.along, now.right - last.right) / dt;
        expect(Math.abs(now.turn - last.turn)).toBeLessThan(0.8 * dt);
        expect(drive.speed).toBeLessThanOrEqual(4);
        expect(drive.speed - speed).toBeLessThanOrEqual(1.2 * dt + 1e-9);
        // The nose of one that turns goes a little farther than its rear wheels.
        expect(gone).toBeLessThan(5.2);
        [last, speed] = [now, drive.speed];
        if (there) break;
      }
      expect(time).toBeLessThan(15);
      expect(drive.left).toBe(0);
      // Just as it was told to stand.
      for (const what of ['along', 'right', 'turn'] as const) expect(last[what]).toBeCloseTo(b[what], 2); // prettier-ignore
    }
  });

  it('stops short of whoever is before it, and goes on once they are gone', () => {
    const drive = new Drive(curve(from, to), { most: 4, picksUp: 1.5, slows: 2, ends: 3 });
    const wall = 10;
    for (let time = 0; time < 12; time += 0.1) {
      expect(drive.step(0.1, wall - (20 - drive.left))).toBe(false);
      expect(20 - drive.left).toBeLessThanOrEqual(wall + 1e-9);
    }
    expect(20 - drive.left).toBeGreaterThan(wall - 0.5);
    let time = 0;
    while (!drive.step(0.1) && time < 20) time += 0.1;
    expect(drive.left).toBe(0);
    // This one drives on from there, so it isn't to stand.
    expect(drive.speed).toBeGreaterThan(2.5);
  });
});

describe('a bump', () => {
  const pair: Pair = { front: -6, rear: -14, frontSpeed: 6.5, rearSpeed: 9 };
  it('comes about by how late the one behind notices, and is never a hard one', () => {
    for (const more of [{}, { rear: -12 }, { rear: -17, rearSpeed: 9.6 }, { frontSpeed: 5.4 }]) {
      const start = { ...pair, ...more },
        found = bumpFor(start);
      if (!found) throw new Error(JSON.stringify(start));
      expect(found.notices).toBeGreaterThanOrEqual(BUMP.notices[0]);
      expect(found.notices).toBeLessThanOrEqual(BUMP.notices[1]);
      const bump = new Bump({ ...start }, found.notices);
      for (let time = 0; time < 12 && !bump.over; time += 0.05) {
        bump.step(0.05);
        expect(bump.pair.rear).toBeLessThanOrEqual(bump.pair.front + 1e-9);
      }
      expect(bump.touched).toBeGreaterThan(0);
      expect(bump.hit).toBeGreaterThan(BUMP.hits - 1);
      expect(bump.hit).toBeLessThan(BUMP.hits + 1.1);
      expect(bump.pair.front).toBeCloseTo(found.ends, 1);
      expect(bump.pair.front - bump.pair.rear).toBeLessThan(0.3);
    }
  });

  it('goes the same at any frame rate', () => {
    const { notices } = bumpFor(pair)!;
    const ends = [1 / 144, 1 / 60, 1 / 30, 0.1].map((dt) => {
      const bump = new Bump({ ...pair }, notices);
      while (!bump.over) bump.step(dt);
      return [bump.pair.front, bump.pair.rear, bump.hit];
    });
    for (const one of ends) one.forEach((value, i) => expect(value).toBeCloseTo(ends[0]![i]!, 1));
  });

  it('is none where the one behind is too far off, or slower, or right on the other', () => {
    expect(bumpFor({ ...pair, rear: -60 })).toBeUndefined();
    expect(bumpFor({ ...pair, rearSpeed: 3 })).toBeUndefined();
    expect(bumpFor({ ...pair, rear: -6.1, rearSpeed: 12 })).toBeUndefined();
  });

  it('has the one behind leave its marks from where it brakes', () => {
    const { notices } = bumpFor(pair)!,
      bump = new Bump({ ...pair }, notices);
    bump.step(notices - 0.05);
    expect([bump.skids, bump.skidFrom]).toEqual([false, undefined]);
    bump.step(0.1);
    const from = bump.skidFrom!;
    expect(bump.skids).toBe(true);
    while (!bump.over) bump.step(0.05);
    expect([bump.skids, bump.skidFrom]).toEqual([false, from]);
    expect(bump.pair.rear - from).toBeGreaterThan(0.5);
  });
});

describe('the lamps on the roof of whoever comes to help', () => {
  it.each(['police', 'towtruck'] as const)('light up at most twice in any second: %s', (craft) => {
    for (const seed of [0, 1, 12_345, 2 ** 31, 2 ** 32 - 1]) {
      const lit: [number[], number[]] = [[], []];
      let was = beaconOf(craft, seed, 100).half;
      for (let i = 1; i <= 240 * 6; i++) {
        const { half } = beaconOf(craft, seed, 100 + i / 240);
        if (half !== was) lit[half].push(i / 240);
        was = half;
      }
      for (const times of lit) {
        expect(times.length).toBeGreaterThanOrEqual(5);
        // The third one comes no sooner than a second after the first.
        for (let i = 2; i < times.length; i++)
          expect(times[i]! - times[i - 2]!).toBeGreaterThan(1 - 2 / 240);
      }
    }
  });
  it('are of the colors that everyone knows them by', () => {
    expect(beaconOf('police', 1, 0).colors).toEqual([0, 1]);
    expect(beaconOf('towtruck', 1, 0).colors).toEqual([0, 0]);
  });
});
