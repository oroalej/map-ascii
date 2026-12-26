// @vitest-environment node
import { expect, it } from 'vitest';
import type { Call } from './mix';
import { Singers } from './singers';

const chirp: Call = { name: 'chirp', perMinute: 12, pan: null, gain: 0.1 };

/** Every call in so many `minutes`, by when it is heard. */
function listen(call: Call, minutes: number, until = Infinity) {
  const singers = new Singers();
  const out = [];
  for (let now = 0; now < 60 * minutes; now += 0.25) {
    for (const cry of singers.step(now, now < until ? [call] : [])) out.push({ now, ...cry });
    if (now < until && Math.random() < singers.begins(call) / 240)
      out.push({ now, ...singers.begin(call, now) });
  }
  return out;
}

it('has a bird sing a few times from one place, in one voice, and as often in all as it should', () => {
  const heard = listen(chirp, 200);
  expect(heard.length / 200).toBeGreaterThan(10);
  expect(heard.length / 200).toBeLessThan(14);
  const birds = new Map<number, typeof heard>();
  for (const cry of heard) birds.set(cry.level.pan, [...(birds.get(cry.level.pan) ?? []), cry]);
  expect(birds.size).toBeLessThan(0.6 * heard.length);
  for (const songs of birds.values()) {
    expect(songs.length).toBeLessThanOrEqual(4);
    expect(new Set(songs.map(({ who, level }) => `${who} ${level.near}`)).size).toBe(1);
    songs.slice(1).forEach(({ now }, i) => expect(now - songs[i]!.now).toBeGreaterThan(2));
  }
});

it('hears what has no place from near and far, the far ones softer', () => {
  const singers = new Singers();
  const levels = Array.from({ length: 300 }, () => singers.begin(chirp, 0).level);
  const nears = levels.map(({ near }) => near!);
  expect(Math.min(...nears)).toBeLessThan(0.55);
  expect(Math.max(...nears)).toBeGreaterThan(0.85);
  const [near, far] = [Math.max(...nears), Math.min(...nears)].map((at) =>
    levels.find((level) => level.near === at)!,
  );
  expect(far!.gain).toBeLessThan(0.7 * near!.gain);
  // Whoever has a place is heard from there.
  const dog = singers.begin({ name: 'bark', perMinute: 1, pan: -0.5, near: 0.7, gain: 0.1 }, 0);
  expect(dog.level).toMatchObject({ pan: -0.35, near: 0.7 });
});

it('falls silent with the others: nobody sings on in the rain, or where the visitor no longer is', () => {
  expect(listen(chirp, 20, 600).every(({ now }) => now < 600)).toBe(true);
});
