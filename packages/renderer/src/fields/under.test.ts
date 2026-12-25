import { expect, it } from 'vitest';
import { sample } from '../life/exhaust';
import { cornerOf, coverOf, isToil, Look, plotLook, shiftOf, WORK, type Toil } from './farms';
import { laneAt } from './fronts';
import type { Spot } from './land';
import { OPEN } from './lay';
import { farmsOn, farmWith } from './testing';
import { tallOf } from './stand/heights';
import { lookAt, tallAt, underOf } from './under';

it('is what is behind whoever works there, and what is ahead of them', () => {
  for (const job of ['plow', 'plant', 'reap'] as const) {
    const farm = farmWith(job);
    let seen = 0;
    for (let time = 0; time < 5000; time += 97) {
      const { turn, done, rests } = shiftOf(farm, job, time);
      if (rests !== undefined || done === 0) continue;
      const plot = farm.order[turn]!;
      const { at, way, along } = laneAt(plot.size, WORK[job].lane, cornerOf(job, plot), done);
      if (along < 0.3 || along > plot.size[0] - 0.3) continue;
      const there = (far: number): Spot => [plot.at[0] + at[0] + way * far, plot.at[1] + at[1]];
      expect(lookAt(farm, there(-0.1), time)).toBe(WORK[job].after);
      expect(lookAt(farm, there(0.1), time)).toBe(WORK[job].before);
      seen++;
    }
    expect(seen).toBeGreaterThan(10);
  }
});

it('is as wet as the water has come, from the corner with its gate', () => {
  const farm = farmWith('fill');
  const plot = farm.order[0]!;
  const corner = cornerOf('fill', plot);
  const spot = (share: number): Spot => [
    plot.at[0] + plot.size[0] * (corner[0] ? 1 - share : share),
    plot.at[1] + plot.size[1] * (corner[1] ? 1 - share : share),
  ];
  let time = 0;
  while (plotLook(farm, plot, 0, time).done < 0.5 || shiftOf(farm, 'fill', time).turn) time++;
  expect(lookAt(farm, spot(0.05), time)).toBe(Look.water);
  expect(lookAt(farm, spot(0.95), time)).toBe(Look.dry);
});

it('is the look of a farm that nobody works, and nothing where no plot is', () => {
  const farms = farmsOn();
  for (let i = 0; i < 40; i++) {
    const farm = farms.at([OPEN, i, 7], 0);
    if (isToil(farm.job)) continue;
    const [first] = farm.order;
    const at = first!.at.map((v, axis) => v + first!.size[axis]! * sample(3, i, axis));
    expect(lookAt(farm, at as [number, number], 50)).toBe(coverOf(farm, first!));
  }
  const farm = farms.at([OPEN, 0, 0], 0);
  expect(lookAt(farm, [-1, 5], 50)).toBeUndefined();
  expect(lookAt({ ...farm, order: [] }, [5, 5], 50)).toBeUndefined();
});

it('ripples where it is wet, and has nothing to part where nothing stands', () => {
  expect([Look.water, Look.seedlings].map(underOf)).toEqual(['water', 'water']);
  expect([Look.green, Look.gold, Look.corn, Look.cane, Look.dry].map(underOf)).toEqual(Array(5).fill('crop')); // prettier-ignore
  for (const job of ['plow', 'reap', 'pick', 'cut'] satisfies Toil[])
    expect(underOf(WORK[job].after)).toBe('earth');
});

it('stands as high as its crop does, and lies flat where that is cut', () => {
  const farm = farmWith('reap');
  const [first, last] = [farm.order[0]!, farm.order.at(-1)!];
  const heart = ({ at, size }: typeof first): Spot => [at[0] + size[0] / 2, at[1] + size[1] / 2];
  let time = 0;
  while (shiftOf(farm, 'reap', time).turn !== 1) time++;
  expect(tallAt(farm, heart(first), time)).toBe(0);
  expect(tallAt(farm, heart(last), time)).toBe(tallOf(Look.gold, 1));
  expect(tallAt(farm, [-50, -50], time)).toBeUndefined();
});
