import { expect, it } from 'vitest';
import { placeAt, sceneOn } from '../wildlife/frog-testing';
import type { WildScene } from '../wildlife/scene';
import { courseOf } from './course';
import { Golfers } from './golfers';
import { COURSE, GROUND } from './testing';

const VIEW = sceneOn(() => 'grass', { size: [400, 600], middle: [60, -130], sunAltitude: 40, minutes: 600, crowd: 1 }); // prettier-ignore
const golfers = () => new Golfers([courseOf(COURSE, GROUND)], GROUND);
/** Two minutes of it, ten looks a second. */
const play = (them: Golfers, more: Partial<WildScene> = {}, seconds = 120) =>
  Array.from({ length: seconds * 10 }, (_, i) =>
    them.update({ ...VIEW, clock: i / 10, time: 5000 + i / 10, ...more }),
  );
const kinds = (frames: ReturnType<typeof play>) =>
  new Set(frames.flatMap(({ added = [] }) => added.map(({ vehicle, kind }) => vehicle ?? kind)));

it('has carts and players out by day, and flags on the greens', () => {
  const frames = play(golfers());
  expect(kinds(frames)).toEqual(new Set(['golfcart', 'person']));
  expect(frames[0]!.seen).toEqual(expect.arrayContaining(['golf', 'golfcart']));
  const heard = frames.flatMap(({ cues = [] }) => cues.map(({ kind }) => kind));
  expect(heard).toContain('golfhit');
  // One stroke is heard once.
  expect(heard.length).toBeLessThan(80);
});

it('keeps the players in their carts in the rain, and sends everybody home by night', () => {
  expect(kinds(play(golfers(), { rain: 0.4 }, 20))).toEqual(new Set(['golfcart']));
  expect(kinds(play(golfers(), { rain: 0.9 }, 5))).toEqual(new Set());
  const night = play(golfers(), { minutes: 1200, sunAltitude: -30, wide: 1 }, 5);
  expect(kinds(night)).toEqual(new Set());
  expect(night[0]!.touches).toHaveLength(0);
});

it('draws only the carts from farther off, and nothing from high up', () => {
  expect(kinds(play(golfers(), { wide: 2 }, 5))).toEqual(new Set(['golfcart']));
  expect(play(golfers(), { wide: 6 }, 1)[0]).toEqual({});
});

it('answers a click on a cart', () => {
  const them = golfers();
  const cart = play(them, {}, 1).at(-1)!.added!.find(({ vehicle }) => vehicle === 'golfcart')!; // prettier-ignore
  them.poke([cart.lng, cart.lat]);
  const now = them.update({ ...VIEW, clock: 1, time: 5001 });
  expect(now.added!.find(({ drawSeed }) => drawSeed === cart.drawSeed)!.emoji).toMatchObject({ mood: 'golf', poke: true }); // prettier-ignore
  them.poke(placeAt(-300, -300));
  expect(them.update({ ...VIEW, clock: 9, time: 5009 }).added!.filter(({ emoji }) => emoji?.poke)).toHaveLength(0); // prettier-ignore
});
