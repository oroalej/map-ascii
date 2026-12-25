import { beforeEach, expect, it } from 'vitest';
import { metersPerUnit, tileToLngLat } from '../raster/geometry';
import { LifeBuilder, LifeLine } from './geometry';
import type { OutingState } from './outings';
import { Voices } from './say';
import { LifeWorld, type TileLife, type VisibleAgent } from './simulate';
import { STORM_LINES } from './testing/bubbles';
import { left } from './testing/continuity';

const pm = 1 / metersPerUnit(left);
const at = (x: number, y: number) => ({ x: x * pm, y: y * pm });
const DOOR = { x: 304.5, y: 216 };
const PUSH = { profile: 'heave', act: 'push' } as const;
const DT = 0.1;

let world: LifeWorld;
let life: TileLife;
let voices: Voices;
let clock: number;
let how: OutingState;

/** Someone who comes out of a house by a street, to stay at its curb. */
function town(dialogue = STORM_LINES) {
  const b = new LifeBuilder();
  b.line([at(-15, 200), at(620, 200)], LifeLine.roadMid, 8);
  const house = [at(300, 217), at(309, 217), at(309, 225), at(300, 225), at(300, 217)];
  b.area('blocked', [house], false);
  world = new LifeWorld(undefined, undefined, { dialogue }, true);
  world.sync([{ key: 'town', tile: left, life: b.finish() }]);
  life = world.resident('town')!;
  life.movers.length = life.gatherers.length = life.stalls.length = life.parked.length = 0;
  life.flocks.length = life.pending.length = 0;
  clock = 0;
  voices = new Voices(world.outings, () => clock);
  how = world.outings.send({
    ...{ life, seed: 7, from: DOOR, pace: 1.2, who: 'crew', looks: [{}] },
    stops: [{ to: { x: 305, y: 205 }, pace: 1.2, stay: Infinity }],
  });
}
beforeEach(() => town());

/** What shows over them after so many s, or until something does. */
function shows(seconds: number, until: (shown?: string) => boolean = () => false) {
  let shown: string | undefined;
  for (let s = 0; s < seconds && !until(shown); s += DT) {
    clock += DT;
    // Dry, and nothing about the hour that anybody would make a face at.
    world.step(DT, undefined, 19, undefined, undefined, { rain: 0, minutes: 600 });
    const [one] = world
      .visible(19, 1, tileToLngLat(left, at(300, 210)))
      .filter(({ kind }) => kind === 'person');
    expect(one?.speech && one.emoji).toBeUndefined();
    shown = one?.speech?.exchangeId ?? one?.emoji?.mood;
  }
  return shown;
}
const there = () => {
  for (let s = 0; s < 40 && how.state !== 'there'; s += DT) shows(DT);
  expect(how.state).toBe('there');
  life.emoji.release(world.outings.whoIs(how)!.person);
};

it('has them say what they are at, and then show what they make of it', () => {
  there();
  voices.says(how, PUSH, 'impatient');
  voices.feels(how, 'thumbs');
  expect(shows(1)).toBe('push');
  expect(shows(2.4, (shown) => shown === 'thumbs')).toBe('thumbs');
  // A line so soon again is too much, so a mood has to do; and it waits for no other.
  shows(3);
  voices.says(how, PUSH, 'impatient');
  expect(shows(1)).toBe('push');
  voices.hush(how);
  expect(shows(DT)).toBeUndefined();
  voices.says(how, PUSH, 'impatient');
  expect(shows(1)).toBe('impatient');
  voices.hush(how);
  expect(shows(DT)).toBeUndefined();
});

it('keeps the words of every day away from a face that is about this moment', () => {
  there();
  const wordless = (mood: 'thumbs' | 'working') => {
    voices.hush(how);
    voices.feels(how, mood);
    let cue: VisibleAgent['emoji'];
    for (let s = 0; s < 3 && !cue; s += DT) {
      shows(DT);
      cue = world
        .visible(19, 1, tileToLngLat(left, at(300, 210)))
        .find(({ emoji }) => emoji?.mood === mood)?.emoji;
    }
    return cue?.wordless;
  };
  expect([wordless('thumbs'), wordless('working')]).toEqual([true, undefined]);
});

it('is a mood in a city without the words', () => {
  town([]);
  there();
  voices.says(how, PUSH, 'impatient');
  expect(shows(1)).toBe('impatient');
});

it('is nothing while the visitor holds them, nor before they are out', () => {
  const all = () => {
    voices.says(how, PUSH, 'impatient');
    voices.feels(how, 'thumbs');
  };
  expect(world.outings.whoIs(how)).toBeUndefined();
  all();
  expect(shows(1)).toBeUndefined();
  there();
  how.held = true;
  all();
  expect(shows(1)).toBeUndefined();
  how.held = false;
  all();
  expect(shows(1)).toBe('push');
});

it('ends when they turn back', () => {
  there();
  voices.says(how, PUSH, 'impatient');
  expect(shows(1)).toBe('push');
  world.outings.recall(how);
  expect(shows(2 * DT)).toBeUndefined();
});
