/** The flag ceremony, the sports meet and whoever trains at an oval: what each part and each click is heard as (festive.ts of the renderer). All of it is in the city's own recordings already. */
import type {
  AssemblySound,
  AssemblyTap,
  MeetSound,
  MeetTap,
  PracticeSound,
  PracticeTap,
} from '@atlas/renderer';
import type { FestiveAnswers, FestiveVoices } from './types';

export const GATHERINGS_HEARD: FestiveVoices<AssemblySound | MeetSound | PracticeSound> = {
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
  // Dawn is quiet enough to hear somebody's shoes.
  'practice-steps': { loop: 'steps', gain: 0.6 },
  'practice-lesson': { loop: 'schoolyard', gain: 0.5 },
  'practice-whistle': { shot: 'whistle', gain: 0.45 },
  'practice-kick': { shot: 'bounce', gain: 0.6 },
  'practice-goal': { shot: 'cheer', gain: 0.5, or: 'kids' },
};
export const GATHERINGS_TAPS: FestiveAnswers<AssemblyTap | MeetTap | PracticeTap> = {
  'assembly-flag': [{ name: 'paradeUnfurl' }],
  'assembly-wave': [{ name: 'kids', gain: 0.8 }],
  'assembly-giggle': [{ name: 'kids', gain: 0.45 }],
  'meet-cheer': [{ name: 'cheer' }, { name: 'whistle', after: 0.7, gain: 0.5 }],
  'meet-wave': [
    { name: 'cheer', gain: 0.8 },
    { name: 'applause', after: 1.1, gain: 0.7 },
  ],
  'practice-wave': [{ name: 'greeting', gain: 0.8 }],
  'practice-class': [{ name: 'kids', gain: 0.8 }],
  'practice-game': [
    { name: 'cheer', gain: 0.6 },
    { name: 'bounce', after: 0.5, gain: 0.7 },
  ],
  'meet-team': [{ name: 'kids' }, { name: 'cheer', after: 0.35, gain: 0.45 }],
};
/** While a flag goes up and they pledge, a yard is still: the school's own noise is held back to this, 0-1. */
export const HUSHED = 0.15;
export const isHushed = (sounds: readonly { of: string }[]) =>
  sounds.some(({ of }) => of === 'assembly-flag' || of === 'assembly-pledge');
