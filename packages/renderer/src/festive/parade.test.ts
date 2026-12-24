import type { StreetRoute } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { formationLayout } from '../life/formation-layout';
import type { VisibleAgent } from '../life/simulate';
import { SALUTE } from './parade/ranks';
import { parade } from './parade';
import { drawn, frameOf, place, viewOf } from './stage.test-utils';
import type { FestiveClick, FestiveFrame } from './types';

const LONG = 4000,
  DOWN = 20;
/** A straight street east, `DOWN` m south of the top of the stage. */
const route = {
  ...{ id: 'parade', kind: 'parade', title: { en: 'Parade' }, blocked: [], length_m: LONG },
  route: [place(0, DOWN), place(LONG, DOWN)],
  segments: [{ id: 'way', width_m: 10, clear_m: 10, sidewalk_m: 0, verge_m: { left: 5, right: 5 } }], // prettier-ignore
  formation: { contingents: 72, ranks: 8, columns: 6, bands: 6, band: 24, color_guard: 8, vehicles: [] }, // prettier-ignore
} as unknown as StreetRoute;
const layout = formationLayout(route);
const at = (progress: number, over: Partial<FestiveFrame> = {}) =>
  frameOf({ ...over, event: { route, progress, replay: false } });
/** When its head is `s` m along. */
const progressAt = (s: number) => {
  const [start, end] = [layout.head(0), layout.head(1)];
  return (s - start) / (end - start);
};
/** The stage from `from` m along on, a character so many meters wide. */
const from = (east: number, cols: number, wide = 1) => {
  const view = viewOf(cols, Math.ceil(40 / (wide * 1.65)), wide, wide * 1.65);
  const left = Math.floor(east / wide);
  const project = (lng: number, lat: number) => {
    const [x, y] = view.project(lng, lat);
    return [x - left, y] as const;
  };
  return { ...view, project, base: [left, 0] as const };
};

const head = 3000;
const now = at(progressAt(head), { time: 10 });
const { blocks, bands, floats } = layout;
/** A click `s` m along, `off` m beside the middle of the road. */
const click = (s: number, off = 0, over: Partial<FestiveClick> = {}) => ({
  ...{ at: place(s, DOWN + off), ...over },
});

describe('parade', () => {
  it.each([1.86, 6.5])('draws every contingent apart from the next, %s m a character', (wide) => {
    const [start, cols] = [head - layout.tail - 20, Math.ceil((layout.tail + 60) / wide)];
    const view = from(start, cols, wide);
    const { lines } = drawn(parade(), now, view);
    const line = lines[Math.floor(DOWN / view.tall)]!;
    const glyph = (s: number) => line[Math.floor(s / wide) - view.base[0]];
    expect(blocks).toHaveLength(72);
    for (const { back, length } of blocks) {
      expect('#@').toContain(glyph(head - back - length / 2));
      const ahead = [1, 2, 5, 8].map((off) => glyph(head - back + off)!);
      expect(ahead.some((one) => !'#@'.includes(one))).toBe(true);
    }
  });

  it('marches with its band, its floats and its colors, and lists only what is on the screen', () => {
    const part = parade();
    const { count } = drawn(part, now, from(head - 100, 120));
    expect(count('O0o=*')).toBeGreaterThan(20);
    expect(part.seen!(now)).toEqual(
      expect.arrayContaining(['parade-bands', 'parade-colors', 'parade-contingents']),
    );
    expect(part.seen!(now)).not.toContain('parade-stand');
    drawn(part, now, from(LONG - 40, 40));
    expect(part.seen!(now)).toEqual(['parade-spectators', 'parade-stand']);
    drawn(part, now, from(head + 200, 40));
    expect(part.seen!(now)).toEqual(['parade-spectators']);
    drawn(part, now, from(LONG + 200, 40));
    expect(part.seen!(now)).toEqual([]);
    drawn(part, now, from(head - floats[0]!.back - 20, 40));
    expect(part.seen!(now)).toContain('parade-floats');
    part.clear!();
    expect(part.seen!(now)).toEqual([]);
  });

  it('marches out of sight at the end of its route', () => {
    const last = blocks.at(-1)!;
    const gone = (s: number) => at(progressAt(s), { time: 10 });
    const part = parade();
    drawn(part, gone(LONG + last.back + 4), from(LONG - 60, 60));
    expect(part.seen!(now)).toContain('parade-contingents');
    // Nobody piles up there: the colors that went first are gone.
    expect(part.seen!(now)).not.toContain('parade-colors');
    drawn(part, gone(LONG + layout.tail), from(LONG - 60, 60));
    expect(part.seen!(now)).toEqual(['parade-spectators', 'parade-stand']);
  });

  it('is on only while there is a parade, and near enough to tell what it is', () => {
    expect(parade().on(now)).toBe(true);
    expect(parade().on({ ...now, zoom: 13 })).toBe(false);
    expect(parade().on(frameOf())).toBe(false);
  });

  it('answers a click on each part of it with something to see', () => {
    const [band, block] = [bands[1]!, blocks[3]!];
    for (const [s, off, name] of [
      [head - band.back - 15, 1, 'parade-fanfare'],
      [head - block.back - 5, 1, 'parade-salute'],
      [head - floats[0]!.back - 4, 0, 'parade-flowers'],
      [head - 3, 0, 'parade-colors'],
      [head - block.back, 8, 'parade-cheer'],
    ] as const) {
      const part = parade();
      const view = from(s - 40, 80);
      const later = { ...now, time: now.time + 0.8 };
      const before = drawn(parade(), later, view).lines;
      expect(part.tap!(click(s, off), now)).toBe(name);
      expect(drawn(part, later, view).lines, name).not.toEqual(before);
      // And it is over again.
      const after = { ...now, time: now.time + 12 };
      expect(drawn(part, after, view).lines, name).toEqual(drawn(parade(), after, view).lines);
    }
  });

  it('salutes from front to back, and lowers its hands again', () => {
    const block = blocks[3]!;
    const part = parade();
    part.tap!(click(head - block.back - 5), now);
    const view = from(head - block.back - block.length, Math.ceil(block.length));
    const gloves = (age: number) => {
      const { lines } = drawn(part, { ...now, time: now.time + age }, view);
      const half = Math.ceil(block.length / 2);
      const of = (rows: string[]) => rows.join('').split('"').length - 1;
      return [of(lines.map((line) => line.slice(half))), of(lines.map((line) => line.slice(0, half)))]; // prettier-ignore
    };
    const [front, rear] = gloves(SALUTE.calls + SALUTE.runs / 2);
    expect(front).toBeGreaterThan(8);
    expect(rear).toBeLessThan(front! / 2);
    expect(gloves(SALUTE.calls + SALUTE.runs + 1)[1]).toBeGreaterThan(8);
    expect(gloves(SALUTE.stamps)).toEqual([0, 0]);
  });

  it('leaves other clicks to whoever answers them', () => {
    const part = parade();
    const walker = { kind: 'person' } as unknown as VisibleAgent;
    expect(part.tap!(click(head - 60, 30), now)).toBeUndefined();
    expect(part.tap!(click(head - 60, 0, { agent: walker }), now)).toBeUndefined();
    expect(part.tap!(click(head - 60, 8, { ground: 'building' as never }), now)).toBeUndefined();
    // Its own people are of its bands and colors.
    const player = { ...walker, eventGround: route.id } as VisibleAgent;
    expect(part.tap!(click(head - 3, 0, { agent: player }), now)).toBe('parade-colors');
    expect(part.draws!(player, now)).toBe(true);
    expect(part.draws!(walker, now)).toBe(false);
  });

  it('says something to every click, and now and then somebody at the rope does', () => {
    const [block, band] = [blocks[3]!, bands[1]!];
    const said = (s: number, off = 0) => {
      const part = parade();
      part.tap!(click(s, off), now);
      return part.bubbles!({ ...now, time: now.time + 1 }).map((bubble) => ('mood' in bubble ? bubble.mood : bubble.topic)); // prettier-ignore
    };
    expect(said(head - block.back - 5)).toEqual(['salute']);
    expect(said(head - band.back - 15)).toEqual(['parade', 'music']);
    expect(said(head - block.back, 8)).toEqual(['festive', 'parade']);
    const [west, south] = place(head - 200, DOWN + 60);
    const [east, north] = place(head - 80, DOWN - 60);
    const part = parade();
    const own = Array.from({ length: 120 }, (_, time) =>
      part.bubbles!({ ...now, time, bounds: [west, south, east, north] }),
    );
    expect(own.every((some) => some.length <= 1)).toBe(true);
    const ids = new Set(own.flat().map(({ id }) => id));
    expect(ids.size).toBeGreaterThan(5);
    for (const { at: where } of own.flat()) {
      expect(where[0]).toBeGreaterThan(west);
      expect(where[0]).toBeLessThan(east);
    }
    // Nobody calls out in a street that it has not come to.
    const early = at(progressAt(300), { bounds: [west, south, east, north] });
    for (let time = 0; time < 60; time++) expect(part.bubbles!({ ...early, time })).toEqual([]);
  });

  it('is heard where it goes: one drummed cadence, the large flag, and a whistle to each band', () => {
    const part = parade();
    const all = part.sounds!(now);
    expect(all.length).toBeLessThanOrEqual(2 + bands.length);
    expect(all.filter(({ of }) => of === 'parade-cadence')).toHaveLength(1);
    expect(all.filter(({ of }) => of === 'parade-flags')).toHaveLength(1);
    const ids = all.flatMap(({ of, id }) => (of === 'parade-whistle' ? [id] : []));
    expect(new Set(ids).size).toBe(bands.length);
    for (const { lng } of all) expect(lng).toBeLessThanOrEqual(place(head, 0)[0]);
    expect(part.sounds!(at(0))).toEqual([]);
  });
});
