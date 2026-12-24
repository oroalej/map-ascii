import { describe, expect, it } from 'vitest';
import { drawAshes } from './ashes';
import type { Blaze } from './blaze';
import { drawFlames, FLAMES, SPARKS } from './flames';
import { ROOF } from './roof';
import { blazeOf, luminance, seenOf } from './testing';
import type { View } from './view';

const flames = (more: Partial<Blaze> = {}, view: Partial<View> = {}) =>
  seenOf([drawFlames], blazeOf(more), view).all;
type All = ReturnType<typeof flames>;
/** Those of the roof, and those that fly off. */
const beside = ({ x, y }: All[number]) => Math.max(Math.abs(x) - 6, Math.abs(y) - 4.5);
const over = (all: All) => all.filter((at) => beside(at) <= ROOF.over);
const away = (all: All) => all.filter((at) => beside(at) > ROOF.over + 0.01);
/** The two hottest bands, and what is as dim as embers. */
const hot = (all: All) => all.filter(({ color }) => luminance(color) > 0.55);
/** So many moments of it. */
const moments = (count: number, more: Partial<Blaze>, view: Partial<View> = {}) =>
  Array.from({ length: count }, (_, i) => flames(more, { ...view, time: 50 + 0.7 * i }));
const mean = (all: readonly number[]) => all.reduce((sum, n) => sum + n, 0) / all.length;

describe('how it looks', () => {
  it('begins small where the fire began, and grows with its heat over the whole roof', () => {
    expect(flames({ heat: 0, burnt: 0 })).toEqual([]);
    const sizes = [
      [0.06, 0.02],
      [0.3, 0.07],
      [0.6, 0.12],
      [1, 0.4],
    ].map(([heat, burnt]) => {
      // prettier-ignore
      const all = moments(12, { heat: heat!, burnt: burnt! });
      if (heat === 0.06)
        for (const { x, y } of all.flat()) expect(Math.hypot(x + 2, y - 1)).toBeLessThan(4);
      return mean(all.map((at) => over(at).length));
    });
    expect(sizes[0]).toBeGreaterThan(1);
    for (let i = 1; i < sizes.length; i++) expect(sizes[i]).toBeGreaterThan(1.5 * sizes[i - 1]!);
    // The roof has 16 by 7 characters.
    expect(sizes[3]).toBeGreaterThan(90);
  });

  it('is plain ASCII that shines by itself, white hot to deep red, and stays within its reach', () => {
    const all = moments(12, {});
    expect(new Set(all.flatMap(over).map(({ color }) => color)).size).toBeGreaterThanOrEqual(5);
    for (const { glyph, glows, color } of all.flat()) {
      expect(glyph).toMatch(/^[!-~]$/);
      expect(glows).toBe(true);
      // Never blue nor green, as the city is.
      expect((color >> 16) & 255).toBeGreaterThan((color >> 8) & 255);
      expect((color >> 8) & 255).toBeGreaterThan(color & 255);
    }
    expect(mean(all.map((at) => hot(at).length))).toBeGreaterThan(25);
  });

  it.each([
    ['east', [1, 0]],
    ['west', [-1, 0]],
    ['south', [0, 1]],
  ] as const)('licks out over the eaves to the %s where the wind blows there', (_way, lean) => {
    const all = moments(30, { seat: [0, 0], burnt: 0.5 }, { lean, zoom: 20.5 }).flatMap(over);
    const beyond = (sign: number) =>
      all.filter(({ x, y }) => (lean[0] ? sign * lean[0] * x > 6 : sign * y > 4.5)).length;
    expect(beyond(1)).toBeGreaterThan(1.6 * beyond(-1));
  });

  it('shows its glowing bed as it dies down, which goes out soon after it', () => {
    const dim = (more: Partial<Blaze>) =>
      mean(moments(8, { burnt: 0.6, ...more }).map((all) => all.length - hot(all).length));
    const bed = (more: Partial<Blaze>) => dim({ heat: 0, ...more });
    expect(mean(moments(8, { heat: 0.2, burnt: 0.6 }).map((all) => hot(all).length))).toBeLessThan(
      8,
    );
    expect(bed({})).toBeGreaterThan(25);
    expect(bed({ out: 5 })).toBeLessThan(0.6 * bed({}));
    expect(bed({ out: 5 })).toBeGreaterThan(5);
    expect(bed({ out: 40 })).toBe(0);
  });

  it.each([15.5, 16, 17])('is a few of its hottest characters from afar, at z%s', (zoom) => {
    for (const all of moments(12, {}, { zoom })) {
      const [cols, rows] = [hot(all).map(({ col }) => col), hot(all).map(({ row }) => row)];
      expect(Math.max(...cols) - Math.min(...cols)).toBeGreaterThanOrEqual(3);
      expect(Math.max(...rows) - Math.min(...rows)).toBeGreaterThanOrEqual(1);
      expect(all.length).toBeLessThan(40);
    }
  });
});

describe('how it moves', () => {
  it('licks from one shape into the next, and never jumps', () => {
    const blaze = blazeOf();
    const at = (time: number) =>
      new Map(over(seenOf([drawFlames], blaze, { time }).all).map((mark) => [`${mark.col} ${mark.row}`, mark])); // prettier-ignore
    const changed = (dt: number, of: 'color' | 'glyph') =>
      mean(
        Array.from({ length: 20 }, (_, i) => {
          const [before, after] = [at(60 + 3 * i), at(60 + 3 * i + dt)];
          return [...before].filter(([key, mark]) => after.get(key)?.[of] !== mark[of]).length / before.size; // prettier-ignore
        }),
      );
    expect(changed(1 / 30, 'color')).toBeLessThan(0.15);
    expect(changed(0.4, 'color')).toBeGreaterThan(0.3);
    expect(changed(0.4, 'glyph')).toBeGreaterThan(0.6);
  });

  it('throws sparks downwind once it is hot enough, but not from afar', () => {
    const lean = [1, 0] as const;
    const flying = (more: Partial<Blaze>, view: Partial<View> = {}) =>
      moments(40, more, { lean, ...view }).map(away);
    expect(flying({ heat: SPARKS.heat - 0.05 }).flat()).toEqual([]);
    const all = flying({});
    expect(mean(all.map((at) => at.length))).toBeGreaterThan(1.5);
    for (const { x } of all.flat()) expect(x).toBeGreaterThan(0);
    // From afar flames are drawn beyond the house as well, but none of them as a spark.
    for (const { glyph } of moments(40, {}, { lean, zoom: 17 }).flat())
      expect('*+').not.toContain(glyph);
  });

  it('flares up where something breaks, and sparks fly all round for a second', () => {
    const [heat, burnt] = [0.4, 0.2];
    const place = [3, -2] as const;
    const at = (since: number, did: 'bursts' | 'cracks' = 'cracks') =>
      flames(
        { heat, burnt, broke: { did, at: 40, place, nth: 0 }, age: 40 + since },
        { lean: [0, 0] },
      );
    const count = (all: All) => away(all).length;
    expect(count(flames({ heat, burnt }))).toBe(0);
    expect(count(at(0.5))).toBeGreaterThan(5);
    expect(count(at(SPARKS.flies))).toBe(0);
    const near = (all: All) => hot(over(all).filter(({ x, y }) => Math.hypot(x - 3, y + 2) < 2));
    expect(near(at(0.4)).length).toBeGreaterThan(near(at(FLAMES.flares[1] + 1)).length);
    // Those of a window go to its own side.
    for (const { x, y } of away(at(0.5, 'bursts'))) expect(x * 3 - y * 2).toBeGreaterThan(0);
  });
});

describe('how safe it is', () => {
  it.each([16, 18, 19.5, 21])('lights up no place more than twice a second at z%s', (zoom) => {
    for (const night of zoom === 19.5 ? [0, 1] : [1]) {
      const blaze = blazeOf({ heat: 0, burnt: 0, age: 0 });
      const places = new Map<string, { up: boolean; edge: number; ups: number[] }>();
      let worst = 0;
      const dt = 1 / 24;
      for (let time = 0; time < 26; time += dt) {
        // It grows, breaks twice, is put out, and glows on.
        const heat = Math.max(0, time < 8 ? time / 8 : time < 14 ? 1 : 1 - (time - 14) / 8);
        Object.assign(blaze, {
          heat,
          age: time,
          burnt: Math.min(0.6, time / 24),
          wet: +(time > 14),
        });
        if (heat <= 0 && time > 8) blaze.out = (blaze.out ?? 0) + dt;
        for (const at of [3, 9])
          if (time >= at && (blaze.broke?.at ?? 0) < at)
            blaze.broke = { did: at < 5 ? 'bursts' : 'cracks', at, place: [2, 1.5], nth: 0 };
        const lean = [0.7 * Math.cos(time / 9), 0.7 * Math.sin(time / 9)] as const;
        const { all } = seenOf([drawAshes, drawFlames], blaze, { zoom, time, night, lean });
        const marks = new Map(all.map(({ col, row, color, glows }) => [`${col} ${row}`, luminance(color) * (night && !glows ? 0.5 : 1)])); // prettier-ignore
        for (const at of marks.keys())
          if (!places.has(at)) places.set(at, { up: false, edge: 0.05, ups: [] });
        for (const [at, place] of places) {
          const bright = marks.get(at) ?? 0.05;
          // As WCAG has it: up by a tenth of all there is, and down again before the next.
          if (place.up) {
            place.edge = Math.max(place.edge, bright);
            if (bright < place.edge - 0.1) Object.assign(place, { up: false, edge: bright });
          } else {
            place.edge = Math.min(place.edge, bright);
            if (bright <= place.edge + 0.1) continue;
            Object.assign(place, { up: true, edge: bright });
            place.ups = [...place.ups.filter((was) => time - was < 1), time];
            worst = Math.max(worst, place.ups.length);
          }
        }
      }
      expect(places.size).toBeGreaterThan(10);
      expect(worst).toBeLessThanOrEqual(2);
    }
  });
});
