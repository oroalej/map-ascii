import { expect, it } from 'vitest';
import type { EmojiCue } from '../life/emoji';
import type { VisibleAgent } from '../life/simulate';
import { PADDLE, WAVES, type FishBoat } from './fisher-boat';
import { PLACES, tossedBy, type Place } from './fisher-pose';
import { Fishers } from './fishers';
import { riverOn } from './fishing-testing';
import { metersTo, placeAt, sceneOn } from './frog-testing';
import type { Wild, WildScene } from './scene';
import { heavesAt, WAVES as MADE } from './wave-testing';

const river = riverOn({ degrees: 20 });
const base = sceneOn(river.land, { size: [300, 200], tiles: [river.tile], wide: 0.5 });
const NIGHT = { sunAltitude: -30, minutes: 20 * 60 } as const;
const START = 100;

/** Fishers in waves as high as `size` says, so many seconds on. */
function watch(size: (seconds: number) => number, over: Partial<WildScene> = {}) {
  const fishers = new Fishers();
  // They come one in a frame.
  for (let clock = START - 1; clock < START; clock += 0.1)
    fishers.update({ ...base, ...over, clock, time: clock });
  let frame = 0;
  const next = (): Wild & { at: number } => {
    const at = frame++ / 20;
    const clock = START + at;
    const heaves = heavesAt(clock, size(at), 1);
    return { ...fishers.update({ ...base, ...over, clock, time: clock, heaves }), at };
  };
  return { next };
}
const spotOf = ({ lng, lat }: Pick<VisibleAgent, 'lng' | 'lat'>) => metersTo([lng, lat]);
const apart = (a: readonly [number, number], b: readonly [number, number]) =>
  Math.hypot(a[0] - b[0], a[1] - b[1]);
/** The way someone faces, from the east to the south. */
const wayOf = (agent: VisibleAgent) => {
  const [[x, y], [east, south]] = [spotOf(agent), metersTo(agent.ahead!)];
  return Math.atan2(south - y, east - x);
};

it('rocks with the waves with all that is aboard, and lies as it did once they are gone', () => {
  // Not so high that the fish take fright.
  const [high, from, to] = [0.5, 2, 12];
  const [rocks, calm] = [(at: number) => (at > from && at < to ? high : 0), () => 0].map((size) =>
    watch(size, NIGHT),
  );
  let [moved, turned] = [0, 0];
  for (let i = 0; i < 16 * 20; i++) {
    const [now, still] = [rocks!.next(), calm!.next()];
    expect(now.added).toHaveLength(still.added!.length);
    for (let one = 0; one < now.added!.length; one += 2) {
      const [boat, who, was, whoWas] = [
        ...[now.added![one]!, now.added![one + 1]!],
        ...[still.added![one]!, still.added![one + 1]!],
      ] as const;
      const off = apart(spotOf(boat), spotOf(was));
      const turn = Math.abs(wayOf(boat) - wayOf(was));
      expect(off).toBeLessThan(MADE.far * high + 0.01);
      moved = Math.max(moved, off);
      turned = Math.max(turned, turn);
      if (now.at < from || now.at > to) expect(off + turn).toBeLessThan(1e-6);
      // Whoever is aboard sits where they sat, as far astern.
      const seat = apart(spotOf(who), spotOf(boat));
      expect(seat).toBeCloseTo(apart(spotOf(whoWas), spotOf(was)), 5);
      const [[x, y], [east, south]] = [spotOf(boat), spotOf(who)];
      expect(Math.cos(Math.atan2(south - y, east - x) - wayOf(boat))).toBeCloseTo(-1, 5);
      // And the lamp hangs at the bow.
      const { ahead } = boat.lantern!;
      expect(ahead).toBe(PLACES.lamp);
      const lamp = [x + Math.cos(wayOf(boat)) * ahead, y + Math.sin(wayOf(boat)) * ahead] as const;
      const lamps = now.touches!.filter(({ id }) => id === 303);
      expect(Math.min(...lamps.map(({ at }) => apart(metersTo(at), lamp)))).toBeLessThan(0.01);
    }
  }
  expect(moved).toBeGreaterThan(0.2);
  expect(turned).toBeGreaterThan(0.05);
  expect(turned).toBeLessThan(0.25);
});

it('holds the net until high waves have passed, and then throws it', () => {
  /** Whether anyone throws in each second, in waves `size` high for 60 s. */
  const throws = (size: number) => {
    const { next } = watch((at) => (at > 1 && at < 61 ? size : 0));
    const at: number[] = [];
    let before: (number | undefined)[] = [];
    for (let i = 0; i < 90 * 20; i++) {
      const wild = next();
      const now = wild.added!.filter(({ people }) => people).map(({ fishes }) => fishes);
      if (now.some((what, one) => what === 1 && before[one] !== 1)) at.push(wild.at);
      before = now;
    }
    return at;
  };
  const during = (all: number[]) => all.filter((at) => at > 1.1 && at < 61).length;
  expect(during(throws(0))).toBeGreaterThan(2);
  expect(during(throws(WAVES.high - 0.05))).toBeGreaterThan(2);
  const held = throws(0.8);
  expect(during(held)).toBe(0);
  const [first] = held.filter((at) => at > 61);
  expect(first).toBeGreaterThan(61 + WAVES.waits - 0.1);
  expect(first).toBeLessThan(61 + WAVES.waits + 10);
});

it('shows once that high waves are a nuisance, and not for the next ones soon after', () => {
  /** When high waves come, s, and for how long. */
  const trains = [5, 40, 5 + WAVES.minds + 20] as const;
  const bubbles = (size: number) => {
    const { next } = watch((at) => (trains.some((from) => at > from && at < from + 6) ? size : 0));
    const shown = new Map<string, { cue: EmojiCue; from: number; to: number }>();
    let boat: number | undefined;
    for (let i = 0; i < (trains[2] + 12) * 20; i++) {
      const { added, at } = next();
      expect(added!.every(({ aboard, emoji }) => !aboard || !emoji)).toBe(true);
      boat ??= added![0]!.drawSeed;
      const cue = added!.find(({ drawSeed }) => drawSeed === boat)?.emoji;
      if (!cue) continue;
      const known = shown.get(cue.id);
      if (known) known.to = at;
      else shown.set(cue.id, { cue, from: at, to: at });
    }
    return [...shown.values()];
  };
  expect(bubbles(WAVES.high - 0.05)).toEqual([]);
  const all = bubbles(0.7);
  expect(all).toHaveLength(2);
  all.forEach(({ cue, from, to }, i) => {
    expect(cue).toMatchObject({ subject: 'person', mood: 'sideeye' });
    const came = trains[i ? 2 : 0];
    expect(from).toBeGreaterThan(came);
    expect(from).toBeLessThan(came + 1);
    expect(to - from).toBeGreaterThan(2.5);
    expect(to - from).toBeLessThan(4);
  });
});

it('has the fish dart out of the light as high waves come', () => {
  const fish = (size: number) => {
    const { next } = watch((at) => (at > 2 ? size : 0), NIGHT);
    let least = Infinity;
    for (let i = 0; i < 5 * 20; i++) {
      const { touches = [] } = next();
      least = Math.min(least, touches.filter(({ id }) => id < 100).length);
    }
    return least;
  };
  const calm = fish(0);
  expect(calm).toBeGreaterThan(5);
  expect(fish(WAVES.high - 0.1)).toBe(calm);
  expect(fish(0.7)).toBeLessThan(calm / 2);
});

it('is turned by waves from the side, and less the faster it is paddled into its own', () => {
  const heaves = (at: readonly [number, number]) => {
    const [east] = metersTo(at);
    // One end goes to the south as the other goes to the north.
    return { east: 0.1, south: 0.1 * east, size: 0.5 };
  };
  const at = (speed: number) => {
    const from = ({ x, y }: Place) => placeAt(x, -y);
    return tossedBy({ x: 0, y: 0, way: 0, speed, from } as FishBoat, heaves);
  };
  expect(at(0).x).toBeCloseTo(0.1);
  expect(at(0).yaw).toBeCloseTo(-0.1);
  expect(at(0.3).yaw).toBeCloseTo(-0.05);
  expect(at(PADDLE.speed)).toMatchObject({ x: 0, size: 0.5 });
  expect(Math.abs(at(PADDLE.speed).yaw)).toBe(0);
});
