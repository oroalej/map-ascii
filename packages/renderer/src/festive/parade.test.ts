import type { StreetRoute } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { formationLayout } from '../life/formation-layout';
import type { VisibleAgent } from '../life/simulate';
import { Stage } from '../scenes/stage';
import { SALUTE } from './parade/ranks';
import { parade } from './parade';
import { tracker } from './parade/track';
import { drawn, frameOf, place, viewOf } from './stage.test-utils';
import type { FestiveClick, FestiveFrame } from './types';

const LONG = 6000,
  DOWN = 20;
/** A straight street east, `DOWN` m south of the top of the stage. */
const route = {
  ...{
    id: 'parade',
    kind: 'parade',
    title: { en: 'Parade' },
    blocked: [],
    length_m: LONG,
    schedule: { duration_min: 180 },
  },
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

const head = 5400;
const now = at(progressAt(head), { time: 10 });
const { blocks, bands } = layout;
/** A click `s` m along, `off` m beside the middle of the road. */
const click = (s: number, off = 0, over: Partial<FestiveClick> = {}) => ({
  ...{ at: place(s, DOWN + off), ...over },
});

describe('parade', () => {
  it.each([1.86, 3])('draws every platoon apart from the next, %s m a character', (wide) => {
    const [start, cols] = [head - layout.tail - 20, Math.ceil((layout.tail + 60) / wide)];
    const view = from(start, cols, wide);
    const { lines } = drawn(parade(), now, view);
    const line = lines[Math.floor(DOWN / view.tall)]!;
    const glyph = (s: number) => line[Math.floor(s / wide) - view.base[0]];
    expect(blocks).toHaveLength(144);
    for (const { back, length } of blocks) {
      expect('8@').toContain(glyph(head - back - length / 2));
      const ahead = [1, 2, 3].map((off) => glyph(head - back + off)!);
      expect(ahead.some((one) => !'8@'.includes(one))).toBe(true);
    }
  });

  it('marches with its bands and its colors, and lists only what is on the screen', () => {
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
    part.clear!();
    expect(part.seen!(now)).toEqual([]);
  });

  it('seats guests on its stand with a head and two shoulders each, from close by', () => {
    const { stand } = layout;
    const guests = (wide: number) =>
      drawn(parade(), now, from(stand!.from, Math.ceil(24 / wide), wide))
        .lines.join('\n')
        .match(/8@8 8@8 8@8 8@8/g)?.length ?? 0;
    expect(guests(0.36)).toBeGreaterThan(0);
    expect(guests(1)).toBe(0);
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

  it('leaves what hangs over the road to the season, and in sight up close', () => {
    const flags = (wide: number) => {
      const stage = new Stage();
      const view = from(head + 200, 40, wide);
      stage.open(view, now.time);
      const row = Math.floor(DOWN / view.tall);
      stage.set(9, row, 'x', 0xffffff);
      stage.aloft = true;
      stage.set(10, row, 'v', 0xffffff);
      stage.aloft = false;
      parade().draw(stage, now);
      return [9, 10].map((col) => stage.isAloft(col, row));
    };
    expect(flags(1)).toEqual([false, true]);
    expect(flags(2)).toEqual([false, false]);
    const strung = { kind: 'season-bunting', seed: 1, from: place(head + 210, DOWN - 5), to: place(head + 210, DOWN + 5) }; // prettier-ignore
    const view = from(head + 200, 40);
    const fixtures = [strung] as unknown as FestiveFrame['fixtures'];
    expect(drawn(parade(), { ...now, fixtures }, view).lines).toEqual(drawn(parade(), now, view).lines); // prettier-ignore
  });

  it('keeps its street while the map pans, and moves it along', () => {
    const [stage, trackOf] = [new Stage(), tracker()];
    const track = (east: number, wide = 1) => {
      stage.open(from(east, 40, wide), 0);
      return trackOf(stage, route);
    };
    const first = track(head);
    const cell = first.cell(first.sliceAt(head + 20), 0)[0];
    expect(track(head + 7)).toBe(first);
    expect(first.cell(first.sliceAt(head + 20), 0)[0]).toBe(cell - 7);
    expect(track(head, 1.5)).not.toBe(first);
    const part = parade();
    drawn(part, now, from(head - 100, 60));
    const view = from(head - 73, 60);
    expect(drawn(part, now, view).lines).toEqual(drawn(parade(), now, view).lines);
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
    expect(front).toBeGreaterThan(5);
    expect(rear).toBeLessThan(front! / 2);
    expect(gloves(SALUTE.calls + SALUTE.runs + 1)[1]).toBeGreaterThan(5);
    expect(gloves(SALUTE.stamps)).toEqual([0, 0]);
  });

  it('looks up to those in the stand as it passes, and drills for them, without a click', () => {
    const { stand, contingents } = layout;
    const { back } = contingents[9]!;
    const [west, south] = place(LONG - 120, DOWN + 60);
    const [east, north] = place(LONG, DOWN - 60);
    const when = (s: number) => at(progressAt(s), { time: 10, bounds: [west, south, east, north] });
    const part = parade();
    const block = blocks.find(({ contingent }) => contingent === 9)!;
    /** Its first platoon when its front is so far past the start of the stand. */
    const platoon = (past: number) => {
      const front = stand!.from + past;
      const view = from(front - block.length, Math.ceil(block.length));
      const row = Math.floor(DOWN / view.tall);
      return drawn(part, when(front + block.back), view).lines.slice(row - 2, row + 3).join(''); // prettier-ignore
    };
    const [far, up, drills] = [platoon(-45), platoon(5), platoon(21)];
    const gloves = (text: string) => text.split('"').length;
    expect(gloves(up)).toBeGreaterThan(gloves(far) + 5);
    const spun = (text: string) => (text.match(/[-\\|/]/g) ?? []).length;
    expect(spun(drills)).toBeGreaterThan(spun(far) + 6);
    // Its officer calls it as they come to the stand: heard, and over the street.
    const now = when(stand!.from - 5 + 4.4 + back + 0.5);
    expect(part.sounds!(now).filter(({ of }) => of === 'parade-eyes')).toHaveLength(1);
    expect(part.bubbles!(now).filter((one) => 'topic' in one && one.topic === 'salute')).toHaveLength(1); // prettier-ignore
    const replay = { ...now, event: { ...now.event!, replay: true } };
    expect(part.sounds!(replay).filter(({ of }) => of === 'parade-eyes')).toEqual([]);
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
    // Nobody draws what drives along but the simulation.
    expect(part.draws!({ ...player, vehicle: 'truck' }, now)).toBe(false);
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
    expect(all.length).toBeLessThanOrEqual(5);
    expect(all.filter(({ of }) => of === 'parade-cadence')).toHaveLength(1);
    expect(all.filter(({ of }) => of === 'parade-flags')).toHaveLength(1);
    const ids = all.flatMap(({ of, id }) => (of === 'parade-whistle' ? [id] : []));
    expect(new Set(ids).size).toBe(3);
    for (const { lng } of all) expect(lng).toBeLessThanOrEqual(place(head, 0)[0]);
    expect(part.sounds!(at(0))).toEqual([]);
  });

  it('marches on in the rain in capes, and without its majorettes and its youngest in a storm', () => {
    const rain = { rain: 1, wet: 1, storm: false, cover: 1, gale: 0 };
    const storm = { ...rain, storm: true, gale: 1 };
    const [west, cols] = [head - 700, 700];
    const of = (weather: FestiveFrame['weather']) => {
      const part = parade();
      const frame = { ...now, weather };
      const picture = drawn(part, frame, from(west, cols));
      return { ...picture, part, frame };
    };
    const [dry, wet, gale] = [now.weather, rain, storm].map(of) as [ReturnType<typeof of>, ReturnType<typeof of>, ReturnType<typeof of>]; // prettier-ignore
    /** How many march in a block, and where its middle is. */
    const young = blocks.find(({ contingent }) => contingent === 8)!;
    const other = blocks.find(({ contingent }) => contingent === 7)!;
    const marching = ({ lines }: typeof dry, { back, length }: typeof young) =>
      lines.map((line) => line.slice(head - back - length - west, head - back - west)).join('').replace(/[^#@]/g, '').length; // prettier-ignore
    expect(marching(wet, young)).toBe(marching(dry, young));
    expect(marching(gale, young)).toBe(0);
    expect(marching(gale, other)).toBe(marching(dry, other));
    // Water jumps round their feet, and one color of cape goes for all of a contingent.
    expect(wet.count("',")).toBeGreaterThan(dry.count("',") + 20);
    // Whoever has gone home answers no click.
    const there = click(head - young.back - 5);
    expect(dry.part.tap!(there, dry.frame)).toBe('parade-salute');
    expect(gale.part.tap!(there, gale.frame)).toBeUndefined();
    const batons = ({ lines }: typeof dry) =>
      lines.map((line) => line.slice(head - bands[1]!.back - 7 - west, head - bands[1]!.back - west)).join('').replace(/[^@]/g, '').length; // prettier-ignore
    expect(batons(dry)).toBeGreaterThan(4);
    expect(batons(gale)).toBe(0);
    const drums = ({ part, frame }: typeof dry) => part.sounds!(frame).find(({ of }) => of === 'parade-cadence')!.level!; // prettier-ignore
    expect(drums(gale)).toBeLessThan(drums(wet));
    expect(drums(wet)).toBeLessThan(drums(dry));
  });
});
