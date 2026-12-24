import { describe, expect, it } from 'vitest';
import { filter } from '../dsp';
import { MARCH_TEMPO } from '../parade';
import { SOUND_RATE, synthesize, type SoundName } from '../synth';
import { answer } from '../taps';
import { takesOf } from '../takes';
import { PARADE_LOOPS, PARADE_SHOTS } from './parade';

const NAMES = [...Object.keys(PARADE_LOOPS), ...Object.keys(PARADE_SHOTS)] as SoundName[];
const power = (x: Float32Array) => x.reduce((sum, v) => sum + v * v, 0);

describe('the parade', () => {
  it('has a command, another and one stamp answer a click on a contingent', () => {
    const parts = answer({ kind: 'festive', of: 'parade-salute', lng: 0, lat: 0 });
    expect(parts.map(({ name }) => name)).toEqual(['paradeCommand', 'paradeCommand', 'paradeStamp']); // prettier-ignore
    const times = parts.map(({ after = 0 }) => after);
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  it('sounds round and soft: hardly anything of it is hiss', () => {
    for (const name of NAMES)
      for (let take = 0; take < takesOf(name); take++) {
        const x = synthesize(name, take);
        const top = filter(filter(x.slice(), 'high', 5000, 0.7, false), 'high', 5000, 0.7, false);
        expect(power(top) / power(x), `${name} ${take}`).toBeLessThan(0.02);
      }
  });

  it('beats every cadence in step', () => {
    const beats = (synthesize('paradeCadence').length / SOUND_RATE / 60) * MARCH_TEMPO;
    expect(beats).toBe(16);
  });
});
