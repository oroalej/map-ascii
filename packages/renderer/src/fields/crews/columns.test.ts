import { describe, expect, it } from 'vitest';
import { Together } from '../../rise/calm';
import { drawnBy, Flashes } from '../../rise/testing';
import type { LiveTouch } from '../../touch/touches';
import type { FieldScene } from '../scene';
import { farmsOn, farmWith, fieldOn } from '../testing';
import { Fires } from './fires';

const farms = farmsOn();
/** The last three of them have two heaps. */
const farmsThatBurn = [0, 5, 6, 7].map((nth) => farmWith('burn', nth, farms));
const tilt = { middle: [500, 400], each: 0.005 } as const;
const wind = (strength: number) => ({ from: 270, dir: [1, 0] as [number, number], strength });
/** A view with the farm to the south of its middle, in the afternoon. */
function scene(more: Partial<FieldScene> = {}, farm = farmsThatBurn[0]!): FieldScene {
  const base = fieldOn(farm, { minutes: 15 * 60, sunAltitude: 40, gust: () => 0, wind: wind(0.2) });
  const [west, south, east, north] = base.bounds;
  return { ...base, bounds: [west, south, east, north + (north - south)], tilt, ...more };
}
const LOOK = { wide: 0.8, tall: 1.3 } as const;
/** The smoke after some seconds, each character m from the first of its heaps; and what `each` frame shows. */
function smoke(
  more: Partial<FieldScene> = {},
  seconds = 5,
  each?: (seen: ReturnType<typeof drawnBy>, time: number) => void,
  farm = farmsThatBurn[0]!,
) {
  const [fires, together] = [new Fires(), new Together()];
  let now = scene(more, farm),
    shown = fires.update(now),
    from: LiveTouch['at'] | undefined;
  const columns = () => (shown.touches ?? []).filter(({ calm }) => calm);
  for (let i = 0; i < seconds * 20; i++) {
    now = { ...now, clock: now.clock + 0.05, time: now.time + 0.05 };
    shown = fires.update(now);
    from ??= columns()[0]?.at;
    each?.(drawnBy(columns(), { ...LOOK, time: now.clock }, { from, together }), now.clock);
  }
  const marks = drawnBy(columns().slice(0, 1), LOOK);
  return { shown, many: columns().length, marks: marks.map((one) => ({ ...one, x: one.col * LOOK.wide, y: one.row * LOOK.tall })) }; // prettier-ignore
}
const mean = (all: readonly number[]) => all.reduce((sum, one) => sum + one, 0) / all.length;

describe('burning straw on a map that leans', () => {
  it('has the puffs of the flat map there, and columns only where it leans', () => {
    const flat = new Fires().update(scene({ tilt: undefined }));
    expect(flat.puffs!.length).toBeGreaterThan(0);
    expect((flat.touches ?? []).filter(({ seconds }) => seconds === Infinity)).toEqual([]);
    const { shown, marks } = smoke();
    expect(shown.puffs).toEqual([]);
    expect(marks.length).toBeGreaterThan(60);
  });

  it('stands away from the middle of the view, and farther with more wind', () => {
    const { marks } = smoke();
    expect(mean(marks.map(({ y }) => y))).toBeGreaterThan(1.5);
    expect(mean(smoke({ wind: wind(0.9) }).marks.map(({ x }) => x))).toBeGreaterThan(mean(marks.map(({ x }) => x)) + 3); // prettier-ignore
  });

  it('gets no place brighter more than twice a second, where the columns of two heaps cross either', () => {
    let most = 0;
    for (const night of [0, 1])
      for (const farm of farmsThatBurn) {
        const flashes = new Flashes();
        const gusts = { wind: wind(0.8), gust: (lng: number) => 0.5 + 0.5 * Math.sin(lng * 30000) };
        const { many } = smoke(gusts, 5, (seen, time) => flashes.see(seen, time, night), farm); // prettier-ignore
        most = Math.max(most, many);
        expect(flashes.worst, `${night} ${farm.seed}`).toBeLessThanOrEqual(2);
      }
    expect(most).toBeGreaterThan(1);
  });
});
