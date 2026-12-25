import { describe, expect, it } from 'vitest';
import { farmsOn, fieldOn, placeIn } from '../testing';
import type { Farm } from '../farms';
import { OPEN } from '../lay';
import { tallOf } from '../stand/heights';
import { pairAt, RowWalkers, walked } from './rows';

const farms = farmsOn(200);
const all: Farm[] = [];
for (let i = 0; i < 40; i++)
  for (let j = 0; j < 40; j++)
    for (const half of [0, 1] as const) all.push(farms.at([OPEN, i, j], half));
const farm = all.find(walked)!;

describe('whoever leads a carabao through the rows', () => {
  it('goes where the crop is over their heads, and nobody works', () => {
    const tall = all.filter(walked);
    expect(tall.length).toBeGreaterThan(5);
    for (const { look, tone, job, plant } of tall) {
      expect(job).toBeUndefined();
      expect(tallOf(look, tone)).toBeGreaterThan(1.6);
      expect(['corn', 'sugarcane']).toContain(plant);
    }
    // Not in all of them.
    const high = all.filter(({ look, tone, job, mixed }) => !job && !mixed && tallOf(look, tone) > 1.7); // prettier-ignore
    expect(tall.length / high.length).toBeGreaterThan(0.3);
    expect(tall.length / high.length).toBeLessThan(0.7);
  });

  it('walks on without a jump, the animal always as far behind', () => {
    let last = pairAt(farm, 0);
    for (let t = 0.2; t < 1200; t += 0.2) {
      const now = pairAt(farm, t);
      for (const who of ['farmer', 'animal'] as const) {
        const [a, b] = [now[who].at, last[who].at];
        expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(0.6);
      }
      const [x, y] = [0, 1].map((axis) => now.farmer.at[axis]! - now.animal.at[axis]!);
      expect(Math.hypot(x!, y!)).toBeLessThan(3);
      last = now;
    }
  });

  it('shakes the leaves over them on the way down a row, and is nowhere without a map that leans', () => {
    const time = Array.from({ length: 95 }, (_, i) => i).find((t) => pairAt(farm, t).stop === 1 && pairAt(farm, t).walks)!; // prettier-ignore
    // The farm's own start is not to be in the way.
    const at = (t: number, more = {}) => new RowWalkers().update(fieldOn(farm, { standing: [farm], worked: () => t, wide: 0.1, tall: 0.17, ...more })); // prettier-ignore
    const times = Array.from({ length: 95 }, (_, i) => at(time + i));
    expect(times.every(({ added }) => added!.length === 2)).toBe(true);
    const shakes = times.filter(({ touches }) => touches!.length > 0);
    expect(shakes.length).toBeGreaterThan(20);
    expect(shakes.length).toBeLessThan(95);
    expect(at(time, { standing: undefined })).toEqual({});
    expect(at(time, { wide: 5 })).toEqual({});
    expect(at(time, { out: () => false }).added).toEqual([]);
    const [animal, farmer] = at(time).added!;
    expect(animal!.vehicle).toBe('carabao');
    expect(farmer!.fieldLabel).toMatch(/^Farmer among the (corn|sugarcane) \(simulated\)$/);
  });

  it('stops and waves when clicked', () => {
    const crew = new RowWalkers();
    const scene = fieldOn(farm, { standing: [farm], worked: () => 300, wide: 0.1, tall: 0.17 });
    const farmer = crew.update(scene).added![1]!;
    expect(farmer.emoji).toBeUndefined();
    expect(placeIn(farm, farmer)[0]).toBeGreaterThan(-3);
    crew.poke([farmer.lng, farmer.lat]);
    expect(crew.update(scene).added![1]!.emoji).toMatchObject({ mood: 'wave', poke: true });
  });
});
