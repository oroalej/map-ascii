import { describe, expect, it } from 'vitest';
import { EVERGREEN } from '../../life/year';
import type { VisibleAgent } from '../../life/simulate';
import type { LiveTouch, Pen } from '../../touch/touches';
import type { LngLat } from '../../wildlife/scene';
import { Look } from '../farms';
import type { Cover } from '../cover';
import { farmWith, fieldOn, ground } from '../testing';
import type { FieldScene } from '../scene';
import { Cattle } from './cattle';
import { DustWhirls, dustiness, DUSTY } from './whirls';

const farm = farmWith('burn');
const wind = { from: 270, dir: [1, 0] as [number, number], strength: 0.2 };
const everywhere = { at: () => true } as unknown as Cover;
const field = (time: number, more: Partial<FieldScene> = {}): FieldScene => ({
  ...fieldOn(farm),
  ...{ time, clock: time, wide: 0.8, tall: 1.4, wind, whirls: true, cover: everywhere },
  year: { ...EVERGREEN, dry: 0.5 },
  minutes: 13 * 60,
  sunAltitude: 60,
  covers: () => Look.stubble,
  ...more,
});
/** All that is seen of them in some minutes. */
function watched(more: Partial<FieldScene> = {}, seconds = 600, from = 0) {
  const whirls = new DustWhirls();
  const seen: { time: number; touches: readonly LiveTouch[]; cues: number }[] = [];
  for (let time = from; time < from + seconds; time += 0.5) {
    const { touches = [], cues = [] } = whirls.update(field(time, more));
    seen.push({ time, touches, cues: cues.length });
  }
  return seen;
}
const some = (seen: ReturnType<typeof watched>) => seen.filter(({ touches }) => touches.length);

describe('whirls of dust', () => {
  it('get up on hot, still, dry afternoons only', () => {
    expect(dustiness(field(0))).toBe(1);
    const never: Partial<FieldScene>[] = [
      { minutes: 9 * 60 },
      { minutes: 17 * 60 },
      { sunAltitude: 20 },
      { rain: 0.2 },
      { wet: 0.5 },
      { storm: true },
      { wind: { ...wind, strength: 0.7 } },
      { year: EVERGREEN },
    ];
    for (const more of never) expect(dustiness(field(0, more))).toBe(0);
  });

  it('are there now and then, no more than a few at a time', () => {
    const seen = watched();
    expect(some(seen).length).toBeGreaterThan(seen.length * 0.2);
    expect(Math.max(...seen.map(({ touches }) => touches.length))).toBeLessThanOrEqual(DUSTY.most);
  });

  it('stray slowly, and are heard', () => {
    const seen = watched();
    const paths = new Map<number, { time: number; at: readonly [number, number] }[]>();
    for (const { time, touches } of seen)
      for (const { id, at } of touches)
        paths.set(id, [...(paths.get(id) ?? []), { time, at: ground.meters(at) }]);
    for (const path of paths.values())
      path.slice(1).forEach(({ at: [x, y] }, i) => {
        const [u, v] = path[i]!.at;
        expect(Math.hypot(x - u, y - v)).toBeLessThan(1.6);
      });
    expect(seen.reduce((sum, { cues }) => sum + cues, 0)).toBeGreaterThan(2);
  });

  it('rise from bare ground, and fall apart where the fields end', () => {
    expect(some(watched({ covers: () => Look.green }))).toHaveLength(0);
    expect(some(watched({ whirls: false }))).toHaveLength(0);
    // A road, some way east.
    const road = ground.boxOf(field(0).bounds)[0] + 90;
    const cover = { at: (at: LngLat) => ground.meters(at)[0] < road } as unknown as Cover;
    for (const { touches } of watched({ cover }))
      for (const { at } of touches) expect(ground.meters(at)[0]).toBeLessThan(road + 1);
  });

  it('burst under a click', () => {
    const whirls = new DustWhirls();
    let time = 0;
    let touches: readonly LiveTouch[] = [];
    while (!touches.length || touches[0]!.age < 8) touches = whirls.update(field((time += 0.5))).touches!; // prettier-ignore
    whirls.poke(touches[0]!.at);
    const { cues } = whirls.update(field((time += 0.1)));
    expect(cues).toContainEqual(expect.objectContaining({ kind: 'dustwhirl', asked: true }));
    for (let n = 0; n < 5; n++) whirls.update(field((time += 0.5)));
    const left = whirls.update(field(time)).touches!;
    expect(left.map(({ id }) => id)).not.toContain(touches[0]!.id);
  });

  it('leave the cattle in it without a word', () => {
    const herded = farmWith('graze');
    const { added = [] } = new Cattle().update(fieldOn(herded));
    const moods = (agents: VisibleAgent[]) => {
      const whirls = new DustWhirls();
      let asked = 0;
      for (let time = 0; time < 1500; time += 0.5) {
        const { changed } = whirls.update({ ...field(time, { agents }), bounds: fieldOn(herded).bounds }); // prettier-ignore
        asked += changed?.size ?? 0;
      }
      return asked;
    };
    expect(moods([...added])).toBe(0);
    // Whoever stands there on two legs does.
    expect(moods(added.map(({ vehicle: _, ...one }) => one))).toBeGreaterThan(0);
  });

  it('are drawn a character at a time, and less and less of them at the end', () => {
    const drawn = (touch: LiveTouch) => {
      const marks: string[] = [];
      touch.draw!({ mark: (glyph: string) => marks.push(glyph), wide: 0.8, tall: 1.4 } as unknown as Pen); // prettier-ignore
      expect(marks.every((glyph) => [...glyph].length === 1)).toBe(true);
      return marks.length;
    };
    const seen = some(watched());
    const { id } = seen[0]!.touches[0]!;
    const counts = seen.flatMap(({ touches }) => touches.filter((touch) => touch.id === id).map(drawn)); // prettier-ignore
    expect(Math.max(...counts)).toBeGreaterThan(30);
    expect(counts.at(-1)!).toBeLessThan(Math.max(...counts) * 0.6);
  });
});

it('stands as a funnel on a map that leans', () => {
  const reach = (tilt?: FieldScene['tilt']) => {
    const [west, south, east, north] = field(0).bounds;
    // All of them are to the south-east of its middle.
    const bounds = [west - (east - west), south, east, north + (north - south)] as FieldScene['bounds']; // prettier-ignore
    const seen = some(watched({ tilt, ...(tilt && { bounds }) }, 900));
    const { touches } = seen[Math.floor(seen.length / 2)]!;
    const marks: [number, number][] = [];
    const pen = { wide: 0.8, tall: 1.4, mark: (_: string, col: number, row: number) => marks.push([col * 0.8, row * 1.4]) }; // prettier-ignore
    touches[0]!.draw!(pen as unknown as Pen);
    return Math.max(...marks.map(([x, y]) => Math.hypot(x, y)));
  };
  expect(reach({ middle: [500, 400], each: 0.005 })).toBeGreaterThan(reach() + 1);
});
