import { describe, expect, it } from 'vitest';
import { Patience, POKED, takesIt } from './pokes';

describe('how people take being clicked', () => {
  it('loses patience with each poke, up to a point, and finds it again when left alone', () => {
    const patience = new Patience();
    const who = {};
    expect([0, 1, 2, 3, 4].map((clock) => patience.poke(who, clock))).toEqual([0, 1, 2, 3, 3]);
    // One poke is forgiven at a time.
    expect(patience.poke(who, 4 + POKED.coolS)).toBe(3);
    expect(patience.poke(who, 11 + 2 * POKED.coolS)).toBe(2);
    expect(patience.poke(who, 25 + 3 * POKED.coolS)).toBe(0);
    expect(patience.poke({}, 25)).toBe(0);
  });

  it('starts out annoyed with whoever is in the way, and only gets worse from there', () => {
    const patience = new Patience();
    const who = {};
    expect(patience.poke(who, 0, 1)).toBe(1);
    // Out of the road by now, but it still counts.
    expect(patience.poke(who, 1)).toBe(2);
    expect(patience.poke(who, 2, 1)).toBe(3);
    expect(patience.poke(who, 1000, 1)).toBe(1);
  });

  it('greets, looks askance, and then fumes, while children are frightened instead', () => {
    const moods = (who: 'adult' | 'child' | 'driver', inRoad?: boolean) =>
      [0, 1, 2, 3].map((temper) => takesIt(who, temper, inRoad).mood);
    expect(moods('adult')).toEqual(['wave', 'sideeye', 'angry', 'furious']);
    expect(moods('child')).toEqual(['wave', 'sideeye', 'scared', 'crying']);
    expect(moods('driver')).toEqual(['honk', 'impatient', 'angry', 'furious']);
    expect(moods('adult', true).slice(1)).toEqual(['angry', 'angry', 'furious']);
    expect(takesIt('adult', 1, true)).toEqual({ mood: 'angry', temper: 1 });
  });
});
