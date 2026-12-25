import { describe, expect, it } from 'vitest';
import type { Pen } from '../touch/touches';
import type { Blaze } from './blaze';
import { Calm } from '../rise/calm';
import { Cells, type Mark, Over } from './cells';
import { Smoke } from './smoke';
import { luminance } from './testing';

/** A house of 100 m² that burns as fires.ts has it: water from `water` s on, out `burns` s after that. */
const FIRE = { smokes: 7, grows: 24, water: 40, burns: 26 };
function at(age: number, water: number = FIRE.water): Blaze {
  const fought = Math.max(0, age - water);
  const heat = Math.max(0, Math.min(1, (age - FIRE.smokes) / FIRE.grows) - fought / FIRE.burns);
  const out = age - water - FIRE.burns;
  return {
    id: 1,
    seed: 77,
    house: { id: 'a', at: [0, 0], ring: [[-5, -5], [5, -5], [5, 5], [-5, 5]], area: 100, high: 5 }, // prettier-ignore
    seat: [-1, 1],
    age,
    heat,
    wet: Math.min(1, fought / 5) * Math.exp(-Math.max(0, out) / 16),
    burnt: Math.min(0.4, age / 100),
    faded: 0,
    ...(out >= 0 && { out }),
  };
}

type Look = { wide: number; night: number; blow: readonly [number, number]; water?: number };
const LOOK: Look = { wide: 0.72, night: 0, blow: [2.4, -1] };
/** Runs it from its first second on; `see` gets every picture from `from` s to `to` s. */
function burn(
  { wide, night, blow, water }: Look,
  [from, to]: readonly [number, number],
  see: (cells: Cells, age: number) => void = () => undefined,
  fps = 15,
) {
  const smoke = new Smoke();
  let cells = new Cells(wide, 1.65 * wide);
  for (let frame = 0; frame <= to * fps; frame++) {
    const age = frame / fps;
    const blaze = at(age, water);
    smoke.step(blaze, 1 / fps, () => blow);
    if (age < from) continue;
    cells = new Cells(wide, 1.65 * wide);
    smoke.draw(cells, blaze, { time: 500 + age, zoom: 19.5, night, lean: [0, 0] });
    see(cells, age);
  }
  return marksOf(cells);
}
/** All there is in a picture. */
function marksOf(cells: Cells): Mark[] {
  const marks: Mark[] = [];
  for (let row = -260; row <= 260; row++)
    for (let col = -260; col <= 260; col++) {
      const mark = cells.at(col, row);
      if (mark) marks.push(mark);
    }
  return marks;
}
const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

describe('Smoke', () => {
  it('begins as a thin light wisp from where it burns', () => {
    const marks = burn(LOOK, [5, 5]);
    expect(marks.length).toBeGreaterThan(8);
    expect(marks.length).toBeLessThan(120);
    expect(marks.some(({ glyph }) => '@8'.includes(glyph))).toBe(false);
    for (const { col, row } of marks) expect(Math.hypot(col * 0.72, row * 1.19)).toBeLessThan(16);
  });

  it.each([
    [2.4, -1],
    [-3.5, 1.5],
    [0, 5],
    [0.7, -0.5],
  ])('is carried off by a wind of %s, %s m/s, dense over the house and thin at its end', (x, y) => {
    const speed = Math.hypot(x, y);
    const marks = burn({ ...LOOK, blow: [x, y], water: 99 }, [60, 60]);
    const along = marks.map(({ col, row }) => (col * 0.72 * x + row * 1.188 * y) / speed);
    const long = Math.max(...along);
    expect(long).toBeGreaterThan(24);
    expect(long).toBeLessThan(105);
    // Hardly anything goes against the wind.
    expect(along.filter((far) => far < -7).length).toBeLessThan(0.02 * marks.length);
    const dense = (from: number, to: number) => {
      const there = marks.filter((_, i) => along[i]! >= from * long && along[i]! < to * long);
      return there.filter(({ glyph }) => '@8&%'.includes(glyph)).length / there.length;
    };
    expect(dense(0.1, 0.4)).toBeGreaterThan(0.5);
    expect(dense(0.8, 1)).toBeLessThan(0.35);
  });

  it('is light on the upper left of its billows, and dark in between', () => {
    const marks = burn({ ...LOOK, water: 99 }, [50, 50]);
    const light = marks.map(({ color }) => luminance(color));
    expect(Math.max(...light)).toBeGreaterThan(0.25);
    expect(Math.min(...light)).toBeLessThan(0.03);
    const key = ({ col, row }: Mark) => `${col} ${row}`;
    const there = new Map(marks.map((mark, i) => [key(mark), light[i]!]));
    const rim = (way: 1 | -1) =>
      mean(marks.flatMap((mark, i) => (there.has(key({ ...mark, row: mark.row + way })) ? [] : [light[i]!]))); // prettier-ignore
    expect(rim(-1)).toBeGreaterThan(2 * rim(1));
  });

  it('leaves the flames on the side the wind comes from, and hides those on the other', () => {
    const cells = new Cells(0.72, 1.188);
    const smoke = new Smoke();
    const blaze = at(39, 99);
    smoke.step(blaze, 0, () => [3, 0]);
    for (let row = -3; row <= 3; row++)
      for (let col = -6; col <= 6; col++) cells.set(col, row, '8', 0xffbe4a, Over.flame, true);
    smoke.draw(cells, blaze, { time: 1, zoom: 19.5, night: 0, lean: [1, 0] });
    const flames = marksOf(cells).filter(({ over }) => over === Over.flame);
    expect(flames.filter(({ col }) => col <= 0)).toHaveLength(7 * 7);
    expect(flames.filter(({ col }) => col >= 5).length).toBeLessThan(7);
  });

  it('turns to round white steam under water, and to wisps for a minute once it is out', () => {
    const steam = (marks: Mark[]) =>
      marks.filter(({ glyph, color }) => 'O0Cc()~8'.includes(glyph) && luminance(color) > 0.4);
    expect(steam(burn(LOOK, [39, 39]))).toHaveLength(0);
    expect(steam(burn(LOOK, [55, 55])).length).toBeGreaterThan(150);
    const out = FIRE.water + FIRE.burns;
    const wisps = burn(LOOK, [out + 45, out + 45]);
    expect(wisps.length).toBeGreaterThan(5);
    expect(wisps.length).toBeLessThan(400);
    expect(burn(LOOK, [out + 90, out + 90])).toHaveLength(0);
  });

  it.each([3.5, 6.5, 13])('is long enough to be seen at %s m a character', (wide) => {
    const cols = burn({ ...LOOK, wide }, [32, 32]).map(({ col }) => col);
    expect(Math.max(...cols) - Math.min(...cols)).toBeGreaterThanOrEqual(16);
    expect(Math.max(...cols)).toBeLessThan(40);
  });

  it('is lit by the fire at night, but only near it', () => {
    const marks = burn({ ...LOOK, night: 1 }, [39, 39]);
    for (const { col, row, glows, color } of marks) {
      const far = Math.hypot(col * 0.72, row * 1.188);
      expect(glows).toBe(far < 16);
      if (far < 8) expect(color >> 16).toBeGreaterThan(1.5 * (color & 255));
    }
  });

  it('is there for whoever comes later, as thick as if they had seen it grow', () => {
    const smoke = new Smoke();
    const blaze = at(38);
    smoke.step(blaze, 0, () => LOOK.blow);
    const cells = new Cells(0.72, 1.188);
    smoke.draw(cells, blaze, { time: 1, zoom: 19.5, night: 0, lean: [0, 0] });
    expect(cells.size).toBeGreaterThan(700);
  });

  // What it does within a second at one place, together with cells.ts, which stops it there.
  it.each([
    [0.72, 0, 2.4],
    [0.72, 1, 6],
    [1.9, 0, 6],
    [6.5, 0, 2.4],
  ])(
    'lights up no place more than twice a second at %s m a character, night %s, wind %s',
    (wide, night, wind) => {
      const calm = new Calm<Mark>();
      const places = new Map<string, { up: boolean; edge: number; ups: number[] }>();
      let [shown, held] = [0, 0];
      burn({ wide, night, blow: [wind, -0.4 * wind] }, [30, 48], (cells, now) => {
        const marks = new Map<string, number>();
        const mark: Pen['mark'] = (_, col, row, color, glows) => {
          const light = luminance(color) * (night && !glows ? 0.5 : 1);
          marks.set(`${col} ${row}`, light);
          shown++;
          if (cells.at(col, row)!.color !== color) held++;
        };
        cells.draw({ mark, night }, calm, now);
        for (const key of marks.keys())
          if (!places.has(key)) places.set(key, { up: false, edge: 0, ups: [] });
        for (const [key, place] of places) {
          const bright = marks.get(key) ?? 0.05;
          if (place.up ? bright < place.edge - 0.1 : bright > place.edge + 0.1) {
            if (!place.up) place.ups.push(now);
            Object.assign(place, { up: !place.up, edge: bright });
          } else
            place.edge = place.up ? Math.max(place.edge, bright) : Math.min(place.edge, bright);
        }
      });
      for (const { ups } of places.values())
        for (let i = 2; i < ups.length; i++) expect(ups[i]! - ups[i - 2]!).toBeGreaterThan(1);
      // It hardly ever has to: smoke that stood still in places would look torn.
      expect(shown).toBeGreaterThan(1000);
      expect(held / shown).toBeLessThan(0.05);
    },
  );
});
