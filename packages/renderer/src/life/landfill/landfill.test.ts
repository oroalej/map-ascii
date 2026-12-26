import { beforeEach, expect, it } from 'vitest';
import type { Landfill } from '@atlas/shared';
import { lngLatToTile } from '../../raster/geometry';
import { activityLevels } from '../config';
import type { VisibleAgent } from '../simulate';
import { at, home, homePm, serviceTown } from '../testing/service';

const place = ([x, y]: readonly [number, number]) => at([x, y]) as [number, number];
/** At the end of a street that turns off a longer one: the way in, and a face of 50 m. */
const LANDFILL: Landfill = {
  id: 'heap',
  yard: [[270, 180], [390, 180], [390, 340], [270, 340]].map((p) => place(p as [number, number])), // prettier-ignore
  heap: [[280, 262], [370, 262], [370, 330], [280, 330]].map((p) => place(p as [number, number])), // prettier-ignore
  way: [
    [300, 180],
    [306, 210],
    [306, 238],
  ].map((p) => place(p as [number, number])),
  face: [place([306, 266]), place([356, 274])],
  deep: 32,
  push: [place([380, 200]), place([330, 212])],
  hours: [6, 18],
};
const STREETS = [
  {
    id: 'road',
    points: [
      [40, 60],
      [300, 60],
      [560, 60],
    ] as const,
  },
  {
    id: 'spur',
    points: [
      [300, 60],
      [300, 180],
    ] as const,
  },
];

type Town = ReturnType<typeof serviceTown>;
let t: Town;
beforeEach(() => {
  t = serviceTown(STREETS, [200, 110, 430, 360]);
  t.env = { rain: 0, minutes: 600, today: 20_000 };
  t.world.setGrounds({ landfills: [LANDFILL] });
});
const seen = () =>
  t.world
    .visible(19, activityLevels(1), at([310, 230]), undefined, undefined, 1)
    .filter(({ vehicle, prop }) => vehicle || prop === 'works');
const spot = ({ lng, lat }: Pick<VisibleAgent, 'lng' | 'lat'>) => {
  const { x, y } = lngLatToTile(home, lng, lat);
  return [x / homePm, y / homePm] as const;
};
const facing = (agent: VisibleAgent) => {
  const [[x, y], [ax, ay]] = [spot(agent), spot({ lng: agent.ahead![0], lat: agent.ahead![1] })];
  return [ax - x, ay - y] as const;
};
const LONG = { garbagetruck: 7.5, bulldozer: 6.2 } as Record<string, number>;
/** Three circles along a body are as good as its outline. */
const discs = (agent: VisibleAgent) => {
  const [[x, y], [hx, hy]] = [spot(agent), facing(agent)],
    off = LONG[agent.vehicle!]! / 2 - 1.3;
  return [-off, 0, off].map((by) => [x + hx * by, y + hy * by] as const);
};
const label = (agents: readonly VisibleAgent[]) => agents.map(({ fieldLabel }) => fieldLabel ?? '');

it('is at work as one comes there: a truck tips, and two bulldozers push', () => {
  t.step();
  const all = seen();
  expect(all.filter(({ vehicle }) => vehicle === 'bulldozer')).toHaveLength(2);
  const [truck, ...more] = all.filter(({ vehicle }) => vehicle === 'garbagetruck');
  expect(more).toEqual([]);
  expect(truck).toMatchObject({ loading: true });
  // Its tail is to the face, which lies south of it.
  expect(facing(truck!)[1]).toBeLessThan(-0.9);
  expect(spot(truck!)[1]).toBeLessThan(273);
});

it('has trucks come by the road, tip, and drive off, and nobody touches or jumps', () => {
  const labels = new Set<string>();
  let last = new Map<number, readonly [number, number]>();
  let [heaps, returned, came] = [0, 0, 0];
  const speeds = new Set<number>();
  const dt = 0.1;
  for (let time = 0; time < 420; time += dt) {
    t.step(dt);
    const all = seen(),
      movers = all.filter(({ vehicle }) => vehicle);
    label(all).forEach((one) => labels.add(one));
    heaps = Math.max(heaps, all.filter(({ works }) => works?.kind === 'dump').length);
    const here: typeof last = new Map();
    for (const agent of movers) {
      const [now, was] = [spot(agent), last.get(agent.inspectionId!)];
      if (was) expect(Math.hypot(now[0] - was[0], now[1] - was[1]), `${agent.fieldLabel} at ${time.toFixed(1)}`).toBeLessThan(1.2); // prettier-ignore
      here.set(agent.inspectionId!, now);
    }
    last = here;
    const yard = movers.filter((agent) => spot(agent)[1] > 186);
    for (const [i, one] of yard.entries())
      for (const other of yard.slice(i + 1))
        for (const [x, y] of discs(one))
          for (const [ox, oy] of discs(other))
            expect(Math.hypot(x - ox, y - oy), `${one.fieldLabel} and ${other.fieldLabel} at ${time.toFixed(1)}`).toBeGreaterThan(2.6); // prettier-ignore
    const streets = t.lives()[0]!.movers.filter(({ vehicle }) => vehicle === 'garbagetruck');
    came = Math.max(came, streets.filter(({ service }) => service).length);
    for (const { service, speed, extra } of streets)
      if (!service) {
        // Nor does anyone come for it once it has gone.
        expect(extra).toBe(true);
        speeds.add(Math.round((10 * speed) / homePm) / 10);
      }
    returned = Math.max(returned, streets.filter(({ service }) => !service).length);
  }
  for (const part of [
    'at the landfill',
    'backing up',
    'emptying its load',
    'pushing garbage',
    'pushing earth',
  ])
    // prettier-ignore
    expect([...labels].some((one) => one.includes(part)), part).toBe(true);
  expect(heaps).toBeGreaterThan(0);
  expect(came).toBe(1);
  expect([...speeds]).toEqual([4.2]);
  expect(returned).toBeGreaterThan(0);
});

it('rests at night, in a storm and in the past', () => {
  t.env = { ...t.env, minutes: 1200 };
  for (let i = 0; i < 40; i++) t.step(0.1);
  const dark = seen();
  expect(dark.filter(({ vehicle }) => vehicle === 'garbagetruck')).toEqual([]);
  expect(dark.map(({ parked }) => parked)).toEqual([true, true]);
  // Nobody sits in one of them, and a click has no answer.
  const [landfill] = t.world.landfills!;
  landfill!.show([], 19, undefined, (owner, agent) => {
    expect(landfill!.tapped(owner)).toBeUndefined();
    return agent;
  });
  t.env = { ...t.env, minutes: 600, windPreset: 'storm' };
  t.step();
  expect(seen().every(({ parked }) => parked)).toBe(true);
  const { today: _, ...past } = t.env;
  t.env = past;
  t.step();
  expect(seen()).toEqual([]);
});

it('is over once the view has moved on', () => {
  t.step();
  t.look([-800, 110, -600, 360]);
  for (let i = 0; i < 140; i++) t.step(0.1);
  t.look([200, 110, 430, 360]);
  const { landfills } = t.world;
  expect(landfills).toHaveLength(1);
  t.step();
  expect(seen().filter(({ vehicle }) => vehicle === 'garbagetruck')).toHaveLength(1);
  t.world.clearTiles();
  expect(seen()).toEqual([]);
});

it('calls a truck back to its place, has its driver say when it is empty, and answers a click', () => {
  const [landfill] = t.world.landfills!;
  const talk = {
    lines: new Map([['backing-up', [{ id: 'atras' }]], ['emptied', [{ id: 'tapos' }]]]) as never, // prettier-ignore
    emoji: true,
  };
  const owners = new Map<string, object>();
  const show = () => {
    const agents: VisibleAgent[] = [];
    const present = (owner: object, agent: VisibleAgent) => (owners.set(agent.vehicle!, owner), agent); // prettier-ignore
    landfill!.show(agents, 19, undefined, present, talk);
    return agents;
  };
  const said = new Map<string, string>();
  let moods = 0;
  for (let time = 0; time < 900 && said.size < 2; time += 0.2) {
    t.step(0.2);
    for (const { speech, fieldLabel, vehicle } of show())
      if (speech && vehicle === 'garbagetruck') said.set(speech.exchangeId, fieldLabel!);
  }
  expect(said.get('atras')).toContain('backing up');
  expect([...said.keys()].sort()).toEqual(['atras', 'tapos']);
  for (const [vehicle, mood] of [
    ['bulldozer', 'working'],
    ['garbagetruck', 'wave'],
  ] as const) {
    if (!owners.has(vehicle)) continue;
    const reply = landfill!.tapped(owners.get(vehicle)!);
    if (!reply) continue;
    expect(reply).toEqual({ mood, temper: 0 });
    moods += show().filter((agent) => agent.emoji?.mood === mood).length;
  }
  expect(moods).toBeGreaterThan(0);
  expect(landfill!.tapped({})).toBeUndefined();
});
