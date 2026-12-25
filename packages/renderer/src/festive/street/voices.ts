/** What somebody in the crowd calls out or feels: after a click, and now and then by themselves. */
import { localMetricProjection, type EmojiMood } from '@atlas/shared';
import type { BubbleTopic, FestiveBubble } from '../bubbles';
import type { FestiveFrame, LngLat } from '../types';
import { during, MASS } from './mass';

/** How long one shows, s, and how often one comes up by itself. */
const SHOWS = 3.6,
  EVERY = 8;
/** What a bubble above somebody covers, to either side of them and up from them, px: not what all came to see. */
const COVERS = { aside: 100, up: 62 } as const;
/** How far what they came to see reaches, m, and where it is seen that stands up on a map that leans. */
const SIGHT = 3,
  LEANS = 11;
const TRIES = 8;
/** Those the visitor's last clicks were answered with. */
const KEPT = 6;

type Says = { topic: BubbleTopic } | { mood: EmojiMood };
/** `after` so many s, from somebody `east` and `south` of the place, m. */
type Reply = { says: Says; after?: number; east?: number; south?: number };
type Said = { id: string; at: LngLat; from: number; turn: number; says: Says };

/** What they do by themselves, in turn, and once it is dark; words of the event's own come in between. */
const FEELS: Readonly<Record<'procession' | 'mass', readonly (EmojiMood | undefined)[]>> = {
  procession: ['pray', undefined, 'wave', 'moved', undefined, 'photo', 'love'],
  mass: ['pray', undefined, 'candle', 'moved', 'pray', undefined, 'angelic'],
};

export class Voices {
  private said: Said[] = [];
  private turn = 0;
  private count = 0;
  /** The one who speaks up by themselves, and for which `EVERY` s. */
  private one: Said | undefined;
  private which = -1;

  /** Answers a click at a place, with the picture and the sound of it. */
  answer(at: LngLat, time: number, replies: readonly Reply[]) {
    for (const { says, after = 0, east = 0, south = 0 } of replies) {
      const id = `street-${++this.count}`;
      const place = localMetricProjection([at[0], at[1]]).from([east, -south]);
      this.said.unshift({ id, at: place, from: time + after, turn: this.turn, says });
    }
    this.turn++;
    this.said.length = Math.min(this.said.length, KEPT);
  }

  /** Those on the screen now; nobody speaks up by themselves in front of the `sights`. */
  now(frame: FestiveFrame, sights: readonly LngLat[] = []): FestiveBubble[] {
    const { time } = frame;
    const shows = ({ from }: Said) => time >= from && time < from + SHOWS;
    this.said = this.said.filter(({ from }) => time < from + SHOWS);
    const which = Math.floor(time / EVERY);
    if (which !== this.which) {
      this.which = which;
      this.one = this.somebody(frame, which, sights);
    }
    const all = this.said.filter(shows);
    const told = ({ id, at, turn, says }: Said): FestiveBubble => ({ id, at, ...('topic' in says ? { ...says, turn } : says) }); // prettier-ignore
    const out = all.map(told);
    if (this.one && shows(this.one)) out.push({ ...told(this.one), own: true });
    return out;
  }

  /** One of those on the screen, whom the river's and the parade's own parts speak for elsewhere. */
  private somebody(
    { event, crowd, night, zoom, stands }: FestiveFrame,
    which: number,
    sights: readonly LngLat[],
  ): Said | undefined {
    const kind = event?.route.kind;
    const cells = crowd?.cells;
    if ((kind !== 'procession' && kind !== 'mass') || !cells?.length) return undefined;
    const px = 78_000 / 2 ** zoom;
    const reach = stands ? LEANS : SIGHT;
    const free = (at: LngLat) => {
      const to = localMetricProjection([at[0], at[1]]);
      return sights.every((sight) => {
        const [east, north] = to.to([sight[0], sight[1]]);
        const [aside, up] = [COVERS.aside * px + reach, COVERS.up * px + reach];
        return Math.abs(east) > aside || north < -reach || north > up;
      });
    };
    let at: LngLat | undefined;
    for (let n = 0; n < TRIES && !at; n++) {
      const { lng, lat } = cells[(which * 7919 + n * 613 + 13) % cells.length]!.agent;
      if (free([lng, lat])) at = [lng, lat];
    }
    if (!at) return undefined;
    const mood = FEELS[kind][which % FEELS[kind].length];
    // At the peace they turn to each other.
    const peace = kind === 'mass' && during(event!.progress, MASS.peace);
    const feels = peace ? 'love' : mood === 'photo' && night > 0.6 ? 'candle' : mood;
    return {
      id: `street-by-${which}`,
      at,
      from: which * EVERY,
      turn: which,
      says: feels ? { mood: feels } : { topic: kind },
    };
  }

  clear() {
    this.said = [];
    this.one = undefined;
    this.which = -1;
  }
}
