import { expect, it } from 'vitest';
import type { VisibleAgent } from '../life/simulate';
import { river } from './river';
import { drawn, eventOf, frameOf, place } from './stage.test-utils';
import type { FestiveFrame } from './types';
import { DRY } from './weather';

/** The river runs east through the middle of the view, 40 m wide. */
const event = eventOf('fluvial', 0.5, {
  ...{ route: [place(0, 50), place(100, 50)], banks: [[20, 20], [20, 20]] }, // prettier-ignore
  ...{ length_m: 100, width_m: 20, departure_m: 0, landing_m: 100 },
});
const boat = (vehicle: string, east: number, south: number) => {
  const [[lng, lat], ahead] = [place(east, south), place(east + 1, south)];
  return { kind: 'boat', event: true, vehicle, lng, lat, ahead } as unknown as VisibleAgent;
};
const escorts = Array.from({ length: 12 }, (_, i) => boat('baroto', 4 + (i % 6) * 6, i < 6 ? 58 : 42)); // prettier-ignore
const fleet = [boat('pagoda', 50, 50), boat('voyador', 75, 50), ...escorts];
const RAIN = { rain: 1, wet: 1, storm: false, cover: 1, gale: 0 };
const STORM = { ...RAIN, storm: true, gale: 1 };
const flowing = (weather = DRY, over: Partial<FestiveFrame> = {}) =>
  frameOf({ event, agents: fleet, minutes: 17.8 * 60, night: 0.7, time: 10, weather, ...over });
const clickOn = (east: number, south: number) => ({ at: place(east, south), ground: 'water' }) as const; // prettier-ignore

it('goes on in the rain with rings on the water, umbrellas in the boats and fewer candles', () => {
  const [dry, wet] = [drawn(river(), flowing()), drawn(river(), flowing(RAIN))];
  const text = (lines: string[]) => lines.join('\n');
  expect(text(dry.lines)).not.toMatch(/\(@\)|\( \)/);
  expect(text(wet.lines)).toMatch(/\(@\)/);
  expect(text(wet.lines)).toMatch(/\( \)/);
  expect(wet.count('*')).toBeLessThan(0.7 * dry.count('*'));
  // The images are to be seen through the sheet over them.
  expect(wet.lines[25]).toMatch(/\(O\).*\[O\]/);
  expect(river().seen!(flowing(RAIN))).toContain('umbrellas');
});

it('has fewer escorts in a storm, closer to the barge, and all of them off their line', () => {
  const said = (weather: typeof DRY) => {
    const part = river();
    drawn(part, flowing(weather));
    // Whichever of them speak up in an hour.
    const at = Array.from({ length: 200 }, (_, i) => part.bubbles!(flowing(weather, { time: 10 + i * 8 }))).flat(); // prettier-ignore
    return new Set(at.map((bubble) => bubble.id.split('-').at(-1)!).filter((name) => name.startsWith('small'))); // prettier-ignore
  };
  const [dry, wet, storm] = [said(DRY), said(RAIN), said(STORM)];
  expect(wet.size).toBe(dry.size);
  expect(storm.size).toBeGreaterThan(3);
  expect(storm.size).toBeLessThan(dry.size);
  const lines = (time: number) => drawn(river(), flowing(STORM, { time })).lines;
  expect(lines(10)).not.toEqual(lines(12));
});

it('answers a click on a boat where it is drawn in a storm, and takes any other for one on the water', () => {
  const answers = (weather: typeof DRY) => {
    const part = river();
    const shown = flowing(weather);
    drawn(part, shown);
    return escorts.map((agent, i) => part.tap!({ at: [agent.lng, agent.lat], agent }, flowing(weather, { time: 10 + i / 10 }))); // prettier-ignore
  };
  expect(new Set(answers(DRY))).toEqual(new Set(['river-boat']));
  const storm = answers(STORM);
  expect(storm).not.toContain(undefined);
  expect(storm).toContain('river-candle');
  // Without anybody of the simulation's under the click, as they are elsewhere now.
  const part = river();
  const found = Array.from({ length: 41 * 21 }, (_, i) => part.tap!(clickOn(5 + (i % 41), 40 + Math.floor(i / 41)), flowing(STORM, { time: 10 }))); // prettier-ignore
  expect(found.filter((of) => of === 'river-boat').length).toBeGreaterThan(20);
});

it('has the wind blow out a visitor’s candle, who is told so, and the rain much later', () => {
  const lasts = (weather: typeof DRY) => {
    const part = river();
    part.tap!(clickOn(35, 40), flowing(weather, { time: 0 }));
    expect(part.bubbles!(flowing(weather, { time: 0 }))[0]).toMatchObject({ topic: 'river-candle' }); // prettier-ignore
    for (let time = 0; time < 180; time += 1) {
      drawn(part, flowing(weather, { time, agents: [] }));
      const told = part.bubbles!(flowing(weather, { time, agents: [] })).at(0);
      if (told?.id.startsWith('out')) return [time, 'mood' in told && told.mood];
    }
    return [Infinity];
  };
  const [storm, rain, dry] = [lasts(STORM), lasts(RAIN), lasts(DRY)];
  expect(storm[1]).toBe('windy');
  expect(storm[0]).toBeGreaterThan(8);
  expect(storm[0]).toBeLessThan(40);
  expect(rain[0]).toBeGreaterThan(storm[0] as number);
  expect(rain[1]).toBe('rained');
  expect(dry[0]).toBe(Infinity);
});

it('sends up few fireworks in the rain and none in a storm, but the bell still rings', () => {
  const heard = (weather: typeof DRY) => {
    const part = river();
    const lands = { ...event, progress: 0.97 };
    const all = Array.from({ length: 60 }, (_, i) => part.sounds!(flowing(weather, { event: lands, time: 10 + i / 2 }))).flat(); // prettier-ignore
    const count = (of: string) => new Set(all.filter((sound) => sound.of === of).map(({ id }) => id)).size; // prettier-ignore
    return [count('river-burst'), count('river-bell')] as const;
  };
  const [dry, rain, storm] = [heard(DRY), heard(RAIN), heard(STORM)];
  expect(rain[0]).toBeGreaterThan(0);
  expect(rain[0]).toBeLessThan(0.5 * dry[0]);
  expect(storm[0]).toBe(0);
  expect(storm[1]).toBe(dry[1]);
});
