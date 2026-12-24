import { beforeAll, describe, expect, it, vi } from 'vitest';
import { bodiesOverlap } from './occupancy';
import type { Mover } from './simulate';
import { crashTown, Story, type Moment, type Vehicle } from './testing/accident';

/** One of an accident that some of those who are sent for never get to. */
function without(...crafts: string[]) {
  const t = crashTown(),
    { service } = t.world,
    send = service.send.bind(service);
  vi.spyOn(service, 'send').mockImplementation((order) =>
    crafts.includes(order.craft) ? { id: order.id, order, made: 0, over: 'no-way' } : send(order),
  );
  return new Story(t);
}
const outOf = ({ vehicles }: Moment) => vehicles.filter(({ out }) => out);
const crafts = (story: Story) =>
  new Set(story.moments.flatMap((now) => outOf(now).map(({ craft }) => craft)));
/** The two, in the order they stand in. */
const pairOf = (now: Moment): [Mover, Mover] => {
  const [a, b] = outOf(now) as [Vehicle, Vehicle];
  const front = (a.x - b.x) * a.hx + (a.y - b.y) * a.hy > 0;
  return front ? [a.m, b.m] : [b.m, a.m];
};
const clashes = ({ moments }: Story) =>
  moments.flatMap(({ vehicles, time }) =>
    vehicles.flatMap((a, i) =>
      vehicles
        .slice(i + 1)
        .filter((b) => !a.up && !b.up && bodiesOverlap(a, b, -0.05))
        .map((b) => `${a.craft}, ${b.craft} at ${time.toFixed(1)}`),
    ),
  );

describe('an accident that no help comes to', () => {
  let story: Story, lead: Mover, rear: Mover;
  beforeAll(() => {
    story = without('police', 'towtruck');
    [lead, rear] = pairOf(story.until(({ since }) => since !== undefined));
    story.until(({ open }) => open);
  });
  it('is settled by the two: one after the other drives on by itself', () => {
    expect(crafts(story)).toEqual(new Set(['car', story.path(lead)[0]!.craft]));
    const back = [lead, rear].map((m) => {
      const path = story.path(m),
        from = path.findIndex(({ out }) => out);
      return path.slice(from).find(({ out }) => !out)?.time;
    });
    expect(back[0]).toBeGreaterThan(0);
    expect(back[1]).toBeGreaterThan(back[0]!);
    expect(clashes(story)).toEqual([]);
  });
  it('leaves an open street', () => {
    const { t } = story;
    story.until(({ since }) => since === undefined, 60);
    expect(t.world.narrows.size).toBe(0);
    for (const { narrows, detours } of t.lives())
      expect([narrows, detours]).toEqual([undefined, undefined]);
  });
});

describe('the police, in the line on the wrong side of it', () => {
  it('have those ahead of them go one after the other, though nobody directs them yet', () => {
    const t = crashTown(),
      { service } = t.world,
      send = service.send.bind(service);
    // Whoever is last in the line behind the two is the one with the siren.
    const last = () => {
      const street = t.scene()?.street;
      if (!street) return;
      const line = street.place.life.movers
        .map((m) => ({ m, along: street.along(m) ?? 0 }))
        .filter(({ m, along }) => m.kind === 'vehicle' && along < -8 && along > -90);
      return line.sort((a, b) => a.along - b.along)[0]?.m;
    };
    vi.spyOn(service, 'send').mockImplementation((order) =>
      order.craft !== 'police'
        ? send(order)
        : {
            ...{ id: order.id, order, made: 0 },
            get mover() {
              return last();
            },
            get life() {
              return t.scene()!.street.place.life;
            },
          },
    );
    const story = new Story(t),
      past = new Set<Mover>();
    const { time } = story.until(() => vi.mocked(service.send).mock.calls.at(-1)?.[0].craft === 'police'); // prettier-ignore
    const { street } = t.scene()!;
    const passes = () => {
      for (const m of street.place.life.movers)
        if (m.kind === 'vehicle' && (street.along(m) ?? 0) > 6 && (street.along(m) ?? 0) < 20) past.add(m); // prettier-ignore
    };
    passes();
    const before = past.size;
    story.until((now) => (passes(), now.time > time + 45));
    expect(t.scene()!.directed).toBe(false);
    expect(past.size - before).toBeGreaterThanOrEqual(3);
  });
});

describe('an accident that no tow truck comes to', () => {
  let story: Story, lead: Mover, rear: Mover;
  beforeAll(() => {
    story = without('towtruck');
    [lead, rear] = pairOf(story.until(({ since }) => since !== undefined));
    story.until(({ directed }) => directed);
  });
  beforeAll(
    () => void story.until((now) => now.vehicles.every(({ m, out }) => m !== lead || !out)),
  );
  beforeAll(
    () => void story.until((now) => now.vehicles.every(({ m, out }) => m !== rear || !out)),
  );
  beforeAll(() => void story.until(({ open }) => open));
  it('is cleared by the police, once the other car has left by itself', () => {
    expect(crafts(story)).toEqual(new Set(['car', 'police', story.path(lead)[0]!.craft]));
    expect(story.moments.some(({ vehicles }) => vehicles.some(({ up }) => up))).toBe(false);
    const last = (m: Mover) => Math.max(...story.path(m).map(({ out, time }) => (out ? time : 0)));
    const police = story.moments.flatMap(outOf).find(({ craft }) => craft === 'police')!.m;
    expect(last(rear)).toBeGreaterThan(last(lead));
    expect(last(police)).toBeGreaterThan(last(rear));
    expect(clashes(story)).toEqual([]);
  });
});
