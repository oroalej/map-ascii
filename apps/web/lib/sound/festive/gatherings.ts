/** The flag ceremony and the sports meet: what each part and each click is heard as (festive.ts of the renderer). All of it is in the city's own recordings already. */
import type { AssemblySound, AssemblyTap, MeetSound, MeetTap } from '@atlas/renderer';
import type { FestiveAnswers, FestiveVoices } from './types';

export const GATHERINGS_HEARD: FestiveVoices<AssemblySound | MeetSound> = {
  'assembly-bell': { shot: 'schoolBell' },
  'assembly-yard': { loop: 'schoolyard', gain: 0.8 },
  // No anthem is played, in a recording or by us: one hears the flag, and the hush.
  'assembly-flag': { loop: 'paradeFlags', gain: 0.8 },
  // Many voices together, of which no word is understood.
  'assembly-pledge': { loop: 'lesson', gain: 0.9 },
  'assembly-dismissed': { loop: 'schoolyard' },
  'meet-crowd': { loop: 'throng', gain: 0.42 },
  'meet-whistle': { shot: 'whistle' },
  'meet-cheer': { shot: 'cheer', gain: 0.75, or: 'applause' },
};
export const GATHERINGS_TAPS: FestiveAnswers<AssemblyTap | MeetTap> = {
  'assembly-flag': [{ name: 'paradeUnfurl' }],
  'assembly-wave': [{ name: 'kids', gain: 0.8 }],
  'assembly-giggle': [{ name: 'kids', gain: 0.45 }],
  'meet-cheer': [{ name: 'cheer' }, { name: 'whistle', after: 0.7, gain: 0.5 }],
  'meet-wave': [
    { name: 'cheer', gain: 0.8 },
    { name: 'applause', after: 1.1, gain: 0.7 },
  ],
  'meet-team': [{ name: 'kids' }, { name: 'cheer', after: 0.35, gain: 0.45 }],
};
/** While a flag goes up and they pledge, a yard is still: the school's own noise is held back to this, 0-1. */
export const HUSHED = 0.15;
export const isHushed = (sounds: readonly { of: string }[]) =>
  sounds.some(({ of }) => of === 'assembly-flag' || of === 'assembly-pledge');
