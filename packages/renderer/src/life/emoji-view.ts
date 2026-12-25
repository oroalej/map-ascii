import type { Readback } from '../readback';
import type { EmojiCue } from './emoji';
import type { VisibleAgent } from './simulate';
import { CueController, type CueInView } from './cue';
import type { CueReadback } from './cue-readback';
/** `under`: a bubble that has no room above its point begins so far below it at least, CSS px. */
export type EmojiInView = CueInView<EmojiCue> & { under?: number };
export const EMOJI_SPREAD_PX = 80;
/** The mood of `agent` with who they are, which their words depend on. */
export function moodOf(
  { people, vehicle }: Pick<VisibleAgent, 'people' | 'vehicle'>,
  cue: EmojiCue,
): EmojiCue {
  if (cue.subject === 'driver') return vehicle ? { ...cue, ride: vehicle } : cue;
  const figure = cue.subject === 'person' && people?.[0]?.figure;
  return figure === 'adult' || figure === 'child' ? { ...cue, figure } : cue;
}
export class EmojiController extends CueController<EmojiCue> {
  constructor(
    readback: Pick<Readback, 'size' | 'request'>,
    attachment: number,
    emit: (cues: EmojiInView[]) => void,
    clock = () => performance.now(),
    arbiter?: CueReadback,
    speechPoints?: () => readonly (readonly [number, number])[],
  ) {
    super(
      readback,
      attachment,
      emit,
      {
        kind: 'emoji',
        displayed: [4, 2],
        spread: EMOJI_SPREAD_PX,
        pick: (a) =>
          !a.speech &&
          !a.aboard &&
          !a.prop &&
          (!a.parked || a.emoji?.poke || a.emoji?.mood === 'calling' || a.wails)
            ? a.emoji
            : undefined,
        key: (c) => `${c.id}/${c.mood}`,
        tell: moodOf,
        group: (c) => c.pair,
        order: (c) => c.order ?? 0,
        first: (c) => !!c.poke,
        member: (a) => (a.kind === 'person' ? 0 : undefined),
        requiresSpeakers: (a) => a.kind === 'person',
      },
      clock,
      arbiter,
      speechPoints,
    );
  }
}
