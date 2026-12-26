import { buffer, type Build, filter, noise, nth, SOUND_RATE } from '../dsp';
import type { GATHERINGS_SHOTS } from './gatherings';

export const GATHERINGS_SHOT_BUILDS: Record<keyof typeof GATHERINGS_SHOTS, Build> = {
  // The door of a tent, pulled open in one go or in two: teeth that part faster and faster, each a tick.
  zipper(rand, take) {
    const pulls = nth([[[0.02, 0.62]], [[0.02, 0.26], [0.36, 0.42]]], take); // prettier-ignore
    const out = buffer(0.9);
    const air = noise(out.length, rand);
    for (const [start, long] of pulls) {
      const count = long! * SOUND_RATE;
      let tooth = 0;
      for (let i = 0; i < count; i++) {
        const share = i / count;
        tooth += (95 + 130 * share) / SOUND_RATE;
        // In quickly, and it stops short at the end of the slide.
        const loud = Math.min(1, share * 9, (1 - share) * 14);
        out[Math.floor(start! * SOUND_RATE) + i]! += air[i]! * loud * Math.exp(-7 * (tooth % 1));
      }
    }
    return filter(filter(out, 'band', [0, 1900, 0.7, 3600, 1, 3600], 0.7), 'high', 700);
  },
};
