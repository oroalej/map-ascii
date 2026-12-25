/**
 * What the bubbles say: every wording of the city's conversations, its short words for a mood, and
 * the emoji for each. The page loads it as one file once someone is near enough to speak, so none of
 * it is in the page itself or in a script. Which conversation or mood it is, the simulation decides;
 * which of its wordings shows, the page picks (apps/web/lib/voice.ts).
 */
import { z } from 'zod';
import { VEHICLE_TYPES, type VehicleType } from './constants';
import type { DialogueCatalog } from './dialogue';
import {
  EMOJI_MOODS,
  EMOJI_SUBJECTS,
  THINGS_MOODS,
  type EmojiMood,
  type EmojiSubject,
} from './emoji';
import { EMOJI_MOVES, EMOJI_VARIANTS, flairOf, OWN_VARIANTS } from './emoji-variants';
import { localizedText, Source } from './schemas';
import { TRAITS, type Trait } from './traits';

/** A line by language code. */
export type SpokenLine = Record<string, string>;
/** Short words for someone in one of these moods, on foot or at the wheel, or for a cloud. */
export type MoodWords = {
  moods: EmojiMood[];
  subjects: EmojiSubject[];
  /** Only for adults, or only for children. */
  figure?: 'adult' | 'child' | undefined;
  /** Only for who drives one of these. */
  rides?: VehicleType[] | undefined;
  /** Said in answer to somebody else in one of these moods, and never otherwise. */
  to?: EmojiMood[] | undefined;
  /** Only from somebody who is like that. */
  traits?: Trait[] | undefined;
  /** Only from a driver on the way there, an end of one of the pack's `life.routes`. */
  bound?: string | undefined;
  lines: SpokenLine[];
};
/** How the emoji in a bubble moves. */
export type EmojiMove = 'shake' | 'hop' | 'sway' | 'tremble' | 'beat' | 'drift' | 'nod';
export type Voices = {
  /** By conversation, for each turn its wordings. */
  lines: Record<string, SpokenLine[][]>;
  /** By conversation, the emoji that may go with what is said. */
  flair: Record<string, string[]>;
  words: MoodWords[];
  emoji: Record<EmojiMood, string[]>;
  /** What an animal or a driver shows instead. */
  own: Partial<Record<EmojiSubject, Partial<Record<EmojiMood, string[]>>>>;
  moves: Partial<Record<EmojiMood, EmojiMove>>;
};

/** A city's `mood-words.json`. */
export function moodWords(languages?: readonly string[]) {
  const text = localizedText(languages).refine(
    (line) => Object.values(line).every((words) => words.length <= 32 && !/[\r\n]/.test(words)),
    'words for a mood must be at most 32 characters on one line',
  );
  const codes = ['en', ...(languages ?? [])];
  return z
    .object({
      sources: z.array(Source).min(1),
      words: z
        .array(
          z
            .object({
              moods: z.array(z.enum(EMOJI_MOODS)).min(1),
              subjects: z.array(z.enum(EMOJI_SUBJECTS)).min(1),
              figure: z.enum(['adult', 'child']).optional(),
              rides: z.array(z.enum(VEHICLE_TYPES)).min(1).optional(),
              to: z.array(z.enum(EMOJI_MOODS)).min(1).optional(),
              traits: z.array(z.enum(TRAITS)).min(1).optional(),
              bound: z.string().min(1).optional(),
              lines: z.array(text).min(1).max(40),
            })
            .strict()
            .refine((set) => !set.figure || set.subjects.every((s) => s === 'person'), {
              message: 'only people are adults or children',
            })
            .refine(
              ({ moods, subjects }) =>
                subjects.every((subject) => {
                  const own = THINGS_MOODS[subject];
                  return (
                    !own || (subjects.length === 1 && moods.every((mood) => own.includes(mood)))
                  );
                }),
              { message: 'a cloud and water have words of their own, and only their own moods' },
            )
            .refine((set) => !set.rides || set.subjects.every((s) => s === 'driver'), {
              message: 'only drivers have a ride',
            })
            .refine((set) => !set.bound || !!set.rides, {
              message: 'only who drives something is bound for anywhere',
            }),
        )
        .min(1)
        .max(400),
    })
    .strict()
    .superRefine(({ words }, ctx) => {
      words.forEach((set, i) =>
        set.lines.forEach((line, j) => {
          for (const code of codes)
            if (!line[code])
              ctx.addIssue({
                code: 'custom',
                path: ['words', i, 'lines', j, code],
                message: 'missing translation',
              });
        }),
      );
    });
}
export type MoodWordsFile = z.infer<ReturnType<typeof moodWords>>;

/** The bubbles of a city. One without conversations or words of its own still has all the emoji. */
export function voicesOf(
  dialogue: DialogueCatalog | undefined,
  words: MoodWordsFile | undefined,
): Voices {
  const lines: Voices['lines'] = {},
    flair: Voices['flair'] = {};
  for (const exchange of dialogue?.exchanges ?? []) {
    lines[exchange.id] = exchange.lines.map((line, i) => [line, ...(exchange.also?.[i] ?? [])]);
    const emoji = flairOf(exchange);
    if (emoji) flair[exchange.id] = emoji;
  }
  return {
    lines,
    flair,
    words: words?.words ?? [],
    emoji: EMOJI_VARIANTS,
    own: OWN_VARIANTS,
    moves: EMOJI_MOVES,
  };
}
