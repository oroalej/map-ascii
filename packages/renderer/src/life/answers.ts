/** What a mood does to whoever is near enough to notice it. The words for it are the city pack's. */
import type { EmojiMood, EmojiSubject } from '@atlas/shared';

/** Who answers, from how far off at most, m, and with what: one of the moods, at random. */
type Answer = { by: EmojiSubject; reach: number; moods: readonly EmojiMood[] };
const near = (...moods: EmojiMood[]): Answer => ({ by: 'person', reach: 6, moods });

export const ANSWERS = {
  /** How often somebody who could answer does. */
  chance: 0.6,
  /** They take that long to notice, s: the page holds their bubble back, and both last longer. */
  after: 1.3,
  /** A driver looks to the one ahead in the same lane: so far to the side at most, m. */
  lane: 3,
} as const;

const TO_PERSON: Partial<Record<EmojiMood, Answer>> = {
  sneeze: near('curious'),
  tired: near('relaxed'),
  hungry: near('yummy'),
  hot: near('cool'),
  melting: near('cool'),
  scared: near('laugh'),
  yawn: near('yawn'),
  sleepy: near('yawn'),
  laugh: near('laugh'),
  music: near('party', 'sideeye'),
  karaoke: near('party', 'sideeye'),
  angry: near('hush'),
  furious: near('hush'),
  impatient: near('hush'),
  crying: near('love'),
  silly: near('laugh'),
  playful: near('laugh'),
  bored: near('playful'),
  rained: near('rained'),
  windy: near('windy'),
  cold: near('cold', 'coffee'),
  sprout: near('sprout', 'love'),
  leafy: near('leafy', 'love'),
  overgrown: near('overgrown', 'mosquito'),
  fluffy: near('fluffy', 'sneeze'),
  flocking: near('flocking'),
  flushed: near('flushed'),
  noisy: near('noisy', 'laugh'),
  blossom: near('blossom', 'love'),
  strawy: near('strawy', 'hot'),
  shady: near('shady', 'relaxed'),
  paddling: near('paddling', 'love'),
  crossing: near('crossing', 'laugh'),
  clogged: near('clogged'),
  purple: near('purple', 'love'),
  chilly: near('chilly'),
  gray: near('gray', 'relaxed'),
  moonlit: near('moonlit', 'love'),
  goldfog: near('goldfog', 'love'),
  flooding: near('flooding'),
  gossip: near('curious'),
  phone: near('sideeye'),
  happy: near('happy'),
  love: near('love'),
  confused: near('thumbs'),
  mosquito: near('laugh'),
  coffee: near('coffee'),
  sunrise: near('sunrise'),
  sunset: near('sunset'),
  soaked: near('laugh', 'laugh', 'curious'),
};
const ahead = (...moods: EmojiMood[]): Answer => ({ by: 'driver', reach: 16, moods });
const TO_DRIVER: Partial<Record<EmojiMood, Answer>> = {
  impatient: ahead('sorry', 'impatient', 'sideeye'),
  angry: ahead('sorry', 'impatient', 'sideeye', 'angry'),
  furious: ahead('sorry', 'angry'),
  honk: ahead('sorry', 'impatient', 'sideeye', 'angry'),
  happy: ahead('wave'),
  music: ahead('wave'),
  // Whoever sees a driver bounce over a hump.
  bumped: { by: 'person', reach: 9, moods: ['laugh', 'sideeye'] },
  calling: { by: 'person', reach: 12, moods: ['wave'] },
  smoke: { by: 'person', reach: 8, moods: ['sneeze'] },
};
/** Nobody has an answer to an animal but their own kind (emoji.ts). */
export const answerTo = (subject: EmojiSubject, mood: EmojiMood): Answer | undefined =>
  subject === 'person' ? TO_PERSON[mood] : subject === 'driver' ? TO_DRIVER[mood] : undefined;
