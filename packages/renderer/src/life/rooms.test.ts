import { expect, it } from 'vitest';
import { cellHash } from '../glyphs/select';
import { ROOM, roomLit, roomSpell } from './rooms';

/** Rooms as the shader numbers them: by their place, and their roof's paint. */
const ROOMS = Array.from({ length: 4000 }, (_, i) =>
  cellHash((i % 80) + (i % 7) * 4096, Math.floor(i / 80)),
);
const lit = (share: number, spell = 0) => ROOMS.filter((room) => roomLit(room, share, spell));
/** What homes have on in the evening, late, and in the small hours (drawings/roofs.ts `litWindows`). */
const [EVENING, LATE, SMALL] = [0.48, 0.21, 0.03];

it('lights as many rooms as it is asked for, all of them or none at the ends', () => {
  for (const share of [EVENING, LATE, SMALL])
    expect(Math.abs(lit(share).length / ROOMS.length - share)).toBeLessThan(0.03);
  for (const spell of [0, 1.4, 977]) {
    expect(lit(1, spell)).toHaveLength(ROOMS.length);
    expect(lit(0, spell)).toHaveLength(0);
  }
});

it('lets them go dark one by one, and none come on again while fewer are up', () => {
  // Two hours of an evening from its last full minute on, as the clock goes.
  const rooms = ROOMS.slice(0, 1000);
  const [seconds, step] = [7200, 20];
  let up = new Set(rooms.filter((room) => roomLit(room, EVENING, 300)));
  let [dark, again, atOnce] = [0, 0, 0];
  for (let at = step; at <= seconds; at += step) {
    const share = EVENING - ((EVENING - LATE) * at) / seconds;
    const next = new Set(rooms.filter((room) => roomLit(room, share, 300 + at / ROOM.seconds)));
    const gone = [...up].filter((room) => !next.has(room)).length;
    dark += gone;
    atOnce = Math.max(atOnce, gone);
    again += [...next].filter((room) => !up.has(room)).length;
    up = next;
  }
  expect(dark).toBeGreaterThan(200);
  expect(atOnce).toBeLessThan(8);
  expect(again / dark).toBeLessThan(0.01);
});

it('has a few night owls, who are up from evening to morning', () => {
  const spells = Array.from({ length: 40 }, (_, i) => 200 + i);
  const owls = ROOMS.filter((room) => spells.every((spell) => roomLit(room, SMALL, spell)));
  expect(owls.length / ROOMS.length).toBeGreaterThan(SMALL * 0.9);
});

it('keeps an evening alive: here and there a room changes from one spell to the next', () => {
  const [before, after] = [new Set(lit(EVENING, 5)), new Set(lit(EVENING, 6))];
  const changed = ROOMS.filter((room) => before.has(room) !== after.has(room)).length;
  expect(changed).toBeGreaterThan(0);
  expect(changed / ROOMS.length).toBeLessThan(0.05);
  // Not all at once, but each at a moment of its own.
  const halfway = ROOMS.filter((room) => before.has(room) !== roomLit(room, EVENING, 5.5)).length;
  expect(halfway).toBeGreaterThan(changed * 0.25);
  expect(halfway).toBeLessThan(changed * 0.75);
});

it('tells the spell by the clock, so whoever opens the map sees the same windows', () => {
  const at = Date.UTC(2026, 1, 17, 12);
  const spell = roomSpell(new Date(at));
  expect(roomSpell(new Date(at + ROOM.seconds * 1000)) - spell).toBeCloseTo(1);
  expect(spell).toBeLessThan(4096);
});
