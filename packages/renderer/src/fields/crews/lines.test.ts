import { expect, it } from 'vitest';
import type { VisibleAgent } from '../../life/simulate';
import { BURN, burnClock, burningOn, burnsLate, linesOn, strawOf } from '../burning';
import type { FieldScene } from '../scene';
import { CROPS, farmsOn, farmWith, fieldOn, ground } from '../testing';
import { Lines, WATCH, watchers } from './lines';

const farms = farmsOn();
const farm = Array.from({ length: 30 }, (_, i) => farmWith('burn', i, farms)).find(
  (each) => burnsLate(each) && strawOf(each).length > 2,
)!;
const HOURS = CROPS.rice.harvest.nightBurning;
const minutes = 20 * 60;
/** When its line is so far into a plot. */
const when = (turn: number, done: number) => {
  const own = burnClock(farm, { time: 0, minutes }, HOURS)!;
  const round = (strawOf(farm).length + BURN.rest) * BURN.seconds;
  return ((((turn + done) * BURN.seconds - own) % round) + round) % round;
};
const at = (time: number, more: Partial<FieldScene> = {}, heat = 1): FieldScene =>
  fieldOn(farm, {
    ...{ time, clock: time, minutes, night: true, wide: 0.3 },
    lines: linesOn([farm], { time, minutes }, HOURS, heat),
    ...more,
  });
const puffsIn = ({ fumes }: Lines) => fumes.reduce((sum, { puffs }) => sum + puffs.length, 0);
const people = ({ added = [] }: ReturnType<Lines['update']>) =>
  added.filter(({ people }) => people);

it('has two farmers behind the line, and smoke over it', () => {
  const time = when(1, 0.5);
  const lines = new Lines(),
    shown = lines.update(at(time));
  expect(people(shown)).toHaveLength(2);
  expect(puffsIn(lines)).toBeGreaterThan(10);
  expect(shown.touches!.filter(({ calm }) => calm)).toHaveLength(1);
  expect(shown.seen).toEqual(['straw-fires']);
  const [{ at: middle, way }] = at(time).lines as [FieldScene['lines'][number]];
  for (const { lng, lat } of people(shown)) {
    const [x, y] = ground.meters([lng, lat]);
    const ahead = (x - middle[0]) * way[0] + (y - middle[1]) * way[1];
    expect(ahead).toBeLessThan(-0.5);
    expect(ahead).toBeGreaterThan(-WATCH.behind[1] - 1);
  }
});

it('has nobody by day, from afar, or without a fire', () => {
  const lines = new Lines(),
    time = when(1, 0.5);
  expect(lines.update(at(time, { night: false }))).toEqual({});
  expect(lines.update(at(time, { wide: 9 }))).toEqual({});
  expect(lines.update(at(time, { lines: [] }))).toEqual({});
  expect(lines.minds(ground.lngLat([0, 0]))).toBe(false);
});

it('walks them along without a jump, over to the next plot too', () => {
  const step = 0.1;
  const run = (from: number) => {
    let last: ReturnType<typeof watchers> | undefined;
    for (let clock = from; clock < from + 80; clock += step) {
      const now = watchers(farm, burningOn(farm, clock)!, clock);
      for (const who of [0, 1] as const) {
        const [a, b] = [last?.[who].at, now[who].at];
        if (a) expect(Math.hypot(b[0] - a[0], b[1] - a[1]), `${clock}/${who}`).toBeLessThan(0.6);
      }
      last = now;
    }
  };
  run(BURN.seconds - 30);
  run(BURN.seconds * 1.4);
});

it('sends sparks up where the fire is clicked, and the farmers wave', () => {
  const lines = new Lines(),
    time = when(1, 0.5);
  const first = lines.update(at(time));
  const fire = at(time).lines[0]!;
  const spot = ground.lngLat(fire.at);
  expect(lines.minds(spot)).toBe(true);
  expect(lines.minds(ground.lngLat([fire.at[0] + 40, fire.at[1]]))).toBe(false);
  lines.poke(spot);
  const next = lines.update(at(time + 0.05));
  expect(next.touches!.length).toBeGreaterThan(first.touches!.length);
  const [{ lng, lat }] = people(first) as [VisibleAgent];
  lines.poke([lng, lat]);
  const waved = people(lines.update(at(time + 0.1)));
  expect(waved.some(({ people: [who] = [] }) => who?.pose === 'hail')).toBe(true);
  expect(waved.some(({ emoji }) => emoji?.mood === 'fire')).toBe(true);
});

it('has them say so as they light the next plot', () => {
  const said = [0, WATCH.walk + 6, WATCH.walk + WATCH.says + 2].map((into) =>
    people(new Lines().update(at(when(1, into / BURN.seconds)))).filter(({ emoji }) => emoji),
  );
  expect(said.map(({ length }) => length)).toEqual([0, 1, 0]);
});

it('smokes less with the fire out, and nobody stirs it', () => {
  const time = when(1, 0.5);
  const [burns, out] = [new Lines(), new Lines()];
  burns.update(at(time));
  const shown = out.update(at(time, {}, 0));
  expect(puffsIn(out)).toBeLessThan(puffsIn(burns) / 3);
  expect(shown.touches!.filter(({ calm }) => !calm)).toEqual([]);
});

it('lets the last smoke drift off once a line is burnt out, with the farmers still there', () => {
  const lines = new Lines(),
    last = strawOf(farm).length - 1;
  lines.update(at(when(last, 0.9)));
  const start = when(last, 1.001);
  let shown = lines.update(at(start, { clock: 0 }));
  expect(puffsIn(lines)).toBeGreaterThan(0);
  expect(people(shown)).toHaveLength(2);
  const [{ flap }] = people(shown) as [VisibleAgent];
  for (let i = 1; i < 700; i++) shown = lines.update(at(start + i / 10, { clock: i / 10 }));
  expect(puffsIn(lines)).toBe(0);
  expect(people(shown)).toHaveLength(2);
  expect(flap).toBeGreaterThan(1);
});
