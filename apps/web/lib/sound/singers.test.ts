// @vitest-environment node
import { expect, it } from 'vitest';
import type { Call } from './mix';
import { Singers } from './singers';

/** A view of a few hundred meters, `lng` degrees to the east. */
const view = (lng = 0, zoom = 19) => ({
  ...{ zoom, fog: 0, wallsTo: () => 0 },
  bounds: [lng - 0.001, -0.001, lng + 0.001, 0.001] as [number, number, number, number],
});
let voices = 0;
const voiceOf = () => ++voices;
const chirp: Call = { name: 'chirp', perMinute: 12, pan: null, gain: 0.1 };

/** Every call in so many `minutes`, by when it is heard; from `until` on something is different. */
function listen(
  minutes: number,
  until = Infinity,
  then: { call?: Call; view?: ReturnType<typeof view> } = {},
) {
  // prettier-ignore
  const singers = new Singers();
  const out = [];
  for (let now = 0; now < 60 * minutes; now += 0.25) {
    const late = now >= until;
    const [call, here] = [(late && then.call) || chirp, (late && then.view) || view()];
    for (const cry of singers.step(here, now, [call])) out.push({ now, ...cry });
    if (!late && Math.random() < singers.begins(call) / 240)
      out.push({ now, ...singers.begin(here, call, now, voiceOf) });
  }
  return out;
}

it('has a bird sing a few times from one place, in one voice, and as often in all as it should', () => {
  const heard = listen(200);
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
  const levels = Array.from({ length: 300 }, () => singers.begin(view(), chirp, 0, voiceOf).level);
  const nears = levels.map(({ near }) => near!);
  expect(Math.min(...nears)).toBeLessThan(0.55);
  expect(Math.max(...nears)).toBeGreaterThan(0.85);
  const [near, far] = [Math.max(...nears), Math.min(...nears)].map((at) =>
    levels.find((level) => level.near === at)!,
  );
  expect(far!.gain).toBeLessThan(0.7 * near!.gain);
  // Whoever has a place is heard from there.
  const bark: Call = { name: 'bark', perMinute: 1, pan: -0.5, near: 0.7, gain: 0.1 };
  const dog = singers.begin(view(), bark, 0, voiceOf);
  expect(dog.level).toMatchObject({ pan: -0.35, near: 0.7 });
});

it('falls silent with the others, and where the visitor no longer is', () => {
  const after = (then: Parameters<typeof listen>[2]) =>
    listen(12, 600, then).filter(({ now }) => now >= 600).length;
  // One time in three somebody is in the middle of it, so in a hundred times always.
  expect(Array.from({ length: 100 }, () => after({})).some((heard) => heard > 0)).toBe(true);
  for (let i = 0; i < 12; i++) {
    expect(after({ call: { ...chirp, perMinute: 0 } })).toBe(0);
    expect(after({ view: view(0.001) })).toBe(0);
    expect(after({ view: view(0, 18) })).toBe(0);
  }
});
