/** What each of the festive files says of its sounds. How they are made is in its `-synth` file, for the worker. */
import type { LoopName, ShotName } from '../synth';
import type { Answer } from '../taps';

/**
 * New sounds by name: how loud (mix.ts), how many meters each carries (carry.ts), and how many
 * versions there are (takes.ts), if more than one.
 */
export type Sounds = Readonly<Record<string, { gain: number; carry: number; takes?: number }>>;
/**
 * How something to hear is played: the loop it goes on as, or what is played once for each `id`, by
 * turns with what is in `or`.
 */
export type FestiveVoice = { gain?: number; rate?: number } & (
  { loop: LoopName } | { shot: ShotName; or?: ShotName }
);
export type FestiveVoices<Kind extends string> = Readonly<Record<Kind, FestiveVoice>>;
export type FestiveAnswers<Kind extends string> = Readonly<Record<Kind, readonly Answer[]>>;
