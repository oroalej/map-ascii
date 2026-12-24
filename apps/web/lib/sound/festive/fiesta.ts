/** The days of the fiesta: its own sounds, and what each part and each click is heard as (festive.ts of the renderer). */
import type { FiestaSound, FiestaTap } from '@atlas/renderer';
import type { FestiveAnswers, FestiveVoices, Sounds } from './types';

export const FIESTA_LOOPS = {
  // The scouts' corps, the drums of the dancers, and a stage with its loudspeakers.
  corps: { gain: 0.32, carry: 200, takes: 2 },
  tambol: { gain: 0.34, carry: 190 },
  eveningShow: { gain: 0.26, carry: 210, takes: 2 },
} satisfies Sounds;
export const FIESTA_SHOTS = {
  fanfare: { gain: 0.24, carry: 200 },
  squeal: { gain: 0.09, carry: 110, takes: 3 },
  prize: { gain: 0.14, carry: 90 },
  flutter: { gain: 0.2, carry: 70, takes: 2 },
} satisfies Sounds;
export const FIESTA_HEARD: FestiveVoices<FiestaSound> = {
  // The carousel's organ is the season's own already (air.ts); this is everybody round it.
  perya: { loop: 'crowd', gain: 0.5 },
  // Of whoever is on a ride that runs, some squeal and some laugh.
  squeal: { shot: 'squeal', or: 'carnivalLaugh' },
  ding: { shot: 'rideBell', gain: 0.35 },
  flags: { shot: 'flutter' },
  corps: { loop: 'corps' },
  dancers: { loop: 'tambol' },
  concert: { loop: 'eveningShow' },
  vigil: { loop: 'rosary', gain: 0.8 },
};
export const FIESTA_TAPS: FestiveAnswers<FiestaTap> = {
  ride: [{ name: 'squeal', gain: 2 }, { name: 'carnivalLaugh', gain: 1.6, after: 0.7 }], // prettier-ignore
  booth: [{ name: 'prize' }],
  flags: [{ name: 'flutter' }],
  corps: [{ name: 'fanfare' }, { name: 'cheer', gain: 0.6, after: 0.9 }],
  dancers: [{ name: 'viva', gain: 0.7 }, { name: 'cheer', gain: 0.5, after: 0.6 }], // prettier-ignore
  concert: [{ name: 'cheer' }],
  // Nobody squeals on it: iron creaks, and drops fall off it.
  'ride-rocks': [{ name: 'creak', gain: 0.8, rate: 0.8 }, { name: 'creak', gain: 0.5, rate: 0.9, after: 0.75 }, { name: 'splash', gain: 0.3, rate: 1.3, after: 0.3 }], // prettier-ignore
  canvas: [{ name: 'tarpFlap' }, { name: 'splash', gain: 0.45, rate: 1.15, after: 0.12 }],
  vigil: [{ name: 'flame' }, { name: 'amen', gain: 0.6, after: 0.5 }],
};
