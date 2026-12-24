import { many, recite, speak, throats, type Syllable } from '../devotion';
import {
  between,
  bubble,
  buffer,
  type Build,
  echo,
  filter,
  mix,
  noise,
  nth,
  puff,
  swell,
} from '../dsp';
import type { RIVER_LOOPS, RIVER_SHOTS } from './river';

export const RIVER_LOOP_BUILDS: Record<keyof typeof RIVER_LOOPS, Build> = {
  // Small water slaps at planks in ones and twos, with a knock of wood and air that comes up.
  hulls(rand) {
    const seconds = 5.6;
    const out = buffer(seconds);
    const water = filter(filter(noise(16384, rand), 'band', 330, 0.7), 'low', 620, 0.6);
    const laps = 11;
    for (let k = 0; k < laps; k++) {
      const time = ((k + 0.7 * rand()) / laps) * seconds;
      const gain = between(rand, 0.3, 1);
      puff(out, water, time, 0.07, between(rand, 0.05, 0.12), 1.1 * gain, rand);
      for (let i = 0; i < 5; i++)
        bubble(out, time + 0.05 + 0.3 * rand(), between(rand, 240, 780), gain * between(rand, 0.1, 0.4)); // prettier-ignore
    }
    // So the end of the lap is never quite still.
    const calm = swell(out.length, 4, rand);
    const eddy = filter(noise(out.length, rand), 'band', 300, 0.6);
    for (let i = 0; i < out.length; i++) out[i]! += 0.06 * calm[i]! * eddy[i]!;
    return filter(out, 'high', 90);
  },
};

/** How each boat calls: the note its men are on, and how far up the first goes before the rest. */
const CREWS = [
  { pitch: 138, up: 3, late: 0.05 },
  { pitch: 117, up: 5, late: 0.08 },
  { pitch: 156, up: 2, late: 0.04 },
] as const;
export const RIVER_SHOT_BUILDS: Record<keyof typeof RIVER_SHOTS, Build> = {
  // "Hoy!": one of them, and at once all the others.
  hoy(rand, take) {
    const out = buffer(1.5);
    const { pitch, up, late } = nth(CREWS, take);
    const [deep] = throats();
    const cry = (note: number, wait: number): Syllable[] => [
      ['-', 0, wait],
      ['o', note, 0.24],
      ['i', note - 3, 0.13, 0.7],
      ['-', note - 5, 1.5 - wait - 0.37],
    ];
    const first = cry(up, 0.03);
    const lead = new Float32Array(out.length);
    recite(lead, deep, first, pitch * 1.12, 1, rand, { breath: 0.25, legato: 0.8 });
    mix(out, speak(lead, first, 1, 0.35, false), 0.9);
    const rest = cry(0, 0.34);
    const crew = new Float32Array(out.length);
    for (const own of [0.84, 0.94, 1, 1.09, 1.2])
      recite(crew, deep, rest, pitch * own, between(rand, 0.7, 1), rand, { late: late * rand(), loose: 0.03, breath: 0.4, legato: 0.8 }); // prettier-ignore
    mix(out, many(speak(crew, rest, 1, 0.2, false), 3, 0.07, 1300, rand, false), 0.55);
    return filter(echo(out, [[0.13, 0.12]], 1000, false), 'low', 2400, 0.6, false);
  },
};
