import type { DialogueChoice } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import type { VisibleAgent } from '../simulate';
import { LOT_BUBBLES, LotBubbles } from './bubbles';
import type { LotTalk } from './types';

const agent = (): VisibleAgent => ({ kind: 'vehicle', lng: 0, lat: 0, ahead: [0, 1], flap: 0 });
const shown = (bubbles: LotBubbles, owner: object, clock: number) => {
  const one = agent();
  bubbles.dress(owner, one, clock);
  return one;
};
const full: DialogueChoice = {
  ...{ id: 'full', kind: 'talk', turns: 1, profile: 'parking-full', delivery: 'utterance' },
};
const talk = (change: Partial<LotTalk> = {}) => ({
  talk: (): LotTalk => ({ emoji: true, dialogue: [full], ...change }),
});

describe('LotBubbles', () => {
  it('shows what a driver feels for a few seconds, with one id throughout', () => {
    const bubbles = new LotBubbles(),
      driver = {};
    expect(shown(bubbles, driver, 11).emoji).toBeUndefined();
    bubbles.feels(driver, 'impatient', 11);
    const cue = shown(bubbles, driver, 11).emoji;
    expect(cue).toMatchObject({ subject: 'driver', mood: 'impatient' });
    const [least, most] = LOT_BUBBLES.lasts;
    expect(shown(bubbles, driver, 11 + least - 0.01).emoji).toEqual(cue);
    expect(shown(bubbles, driver, 11 + most).emoji).toBeUndefined();
    expect(shown(bubbles, {}, 11).emoji).toBeUndefined();
    bubbles.feels(driver, 'angry', 11 + LOT_BUBBLES.again);
    const next = shown(bubbles, driver, 11 + LOT_BUBBLES.again).emoji;
    expect(next!.mood).toBe('angry');
    expect(next!.id).not.toBe(cue!.id);
  });

  it('never shows more than a few, however many feel something', () => {
    const bubbles = new LotBubbles();
    const drivers = Array.from({ length: 12 }, () => ({}));
    const started = new Map<string, number>();
    const last = new Map<object, number>();
    for (let clock = 0; clock < 200; clock += 0.25) {
      for (const driver of drivers) bubbles.feels(driver, 'bored', clock);
      let now = 0;
      for (const driver of drivers) {
        const { emoji } = shown(bubbles, driver, clock);
        if (!emoji) continue;
        now++;
        if (started.has(emoji.id)) continue;
        for (const before of started.values())
          expect(clock - before).toBeGreaterThanOrEqual(LOT_BUBBLES.between);
        expect(clock - (last.get(driver) ?? -Infinity)).toBeGreaterThanOrEqual(LOT_BUBBLES.again);
        started.set(emoji.id, clock);
        last.set(driver, clock);
      }
      expect(now).toBeLessThanOrEqual(1);
    }
    expect(started.size).toBeGreaterThan(20);
  });

  it('goes with whoever parks, and comes again after a clear', () => {
    const bubbles = new LotBubbles(),
      [mover, parked] = [{}, {}];
    bubbles.feels(mover, 'happy', 0);
    bubbles.pass(mover, parked);
    expect(shown(bubbles, mover, 1).emoji).toBeUndefined();
    expect(shown(bubbles, parked, 1).emoji!.mood).toBe('happy');
    bubbles.feels(parked, 'cool', LOT_BUBBLES.again - 1);
    expect(shown(bubbles, parked, LOT_BUBBLES.again - 1).emoji).toBeUndefined();
    bubbles.clear();
    expect(shown(bubbles, parked, 1).emoji).toBeUndefined();
    bubbles.feels(parked, 'cool', 2);
    expect(shown(bubbles, parked, 2).emoji!.mood).toBe('cool');
  });

  it('leaves alone what an agent shows already', () => {
    const bubbles = new LotBubbles(),
      driver = {},
      one = agent();
    bubbles.feels(driver, 'happy', 0);
    one.emoji = { id: 'tap', subject: 'driver', mood: 'angry', poke: true };
    bubbles.dress(driver, one, 0);
    expect(one.emoji.id).toBe('tap');
  });

  it('shows nothing where emoji are off', () => {
    const bubbles = new LotBubbles(talk({ emoji: false })),
      driver = {};
    bubbles.feels(driver, 'happy', 0);
    expect(shown(bubbles, driver, 0).emoji).toBeUndefined();
  });

  it('says a line of the city, one at a time and not twice in a row', () => {
    const bubbles = new LotBubbles(talk()),
      [one, other] = [{}, {}];
    expect(bubbles.says(one, 'parking-guide', 0)).toBe(false);
    expect(bubbles.says(one, 'parking-full', 0)).toBe(true);
    const { speech } = shown(bubbles, one, 1);
    expect(speech).toMatchObject({ exchangeId: 'full', line: 0, member: 0 });
    expect(shown(bubbles, one, 2).speech).toEqual(speech);
    expect(bubbles.says(other, 'parking-full', 1)).toBe(false);
    expect(shown(bubbles, one, 4).speech).toBeUndefined();
    expect(bubbles.says(one, 'parking-full', 8)).toBe(false);
    expect(bubbles.says(other, 'parking-full', 8)).toBe(true);
    expect(new LotBubbles().says(one, 'parking-full', 0)).toBe(false);
  });
});
