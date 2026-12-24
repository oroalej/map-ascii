/**
 * What a season puts on in the streets by the city's clock (shared `SeasonShow`): a corps in the
 * morning, dancers in the afternoon, a stage and a procession with candles in the evening. None of
 * it is simulated, and all of it makes way for an event.
 */
import { seasonDay, type RuntimeSeasonShow } from '@atlas/shared';
import type { Stage } from '../../scenes/stage';
import type { FestiveClick, FestiveFrame, FestiveSound } from '../types';
import type { FestiveBubble } from '../bubbles';
import { Halts } from '../shelter';
import type { WeatherSeen } from '../weather';
import { says, type Voices } from './says';
import { concert } from './shows/concert';
import { dancers } from './shows/dancers';
import type { Shows as Draws } from './shows/kit';
import { corps } from './shows/corps';
import { vigil } from './shows/vigil';

const DRAWS: Readonly<Record<RuntimeSeasonShow['kind'], Draws>> = {
  band: corps,
  dance: dancers,
  concert,
  vigil,
};
/** What each is called where it is heard, clicked, and listed. */
const NAMES = { band: 'corps', dance: 'dancers', concert: 'concert', vigil: 'vigil' } as const;
export type ShowName = (typeof NAMES)[keyof typeof NAMES];

/** What they say (bubbles.ts), and how they feel. */
const SAYS: Readonly<Record<ShowName, Pick<Voices, 'topic' | 'moods'>>> = {
  corps: { topic: 'fiesta', moods: ['music', 'happy', 'festive'] },
  dancers: { topic: 'fiesta', moods: ['festive', 'photo', 'love'] },
  concert: { topic: 'fiesta', moods: ['music', 'karaoke', 'party'] },
  vigil: { topic: 'mass', moods: ['pray', 'candle', 'moved'] },
};
/** And while they wait for a storm to pass: all but those of a procession. */
const WAITS = { topic: 'gale', moods: ['windy', 'rained', 'happy'] } as const satisfies Pick<Voices, 'topic' | 'moods'>; // prettier-ignore
const waits = (kind: RuntimeSeasonShow['kind'], { weather }: FestiveFrame) =>
  kind !== 'vigil' && weather.gale > 0.5;
/** From how many umbrellas on the legend names them. */
const SEVERAL = 4;

/**
 * Whether it is on now. On a day the visitor only looks at a season, that is the best for the light, and a
 * procession of the evening.
 */
export function isOn({ kind, hours, days }: RuntimeSeasonShow, frame: FestiveFrame) {
  const { event, season, preview, minutes, night, date } = frame;
  if (event || !season) return false;
  if (preview) {
    const best = night > 0.4 ? 'concert' : minutes < 12 * 60 ? 'band' : 'dance';
    return kind === best || (kind === 'vigil' && hours[0] >= 12 * 60);
  }
  if (minutes < hours[0] || minutes >= hours[1]) return false;
  return !days || days.includes(seasonDay(season.window, date) ?? NaN);
}

type Laid = ReturnType<Draws>;
export class Shows {
  private stage: Stage | undefined;
  private readonly laid = new Map<string, Laid>();
  private readonly halts = new Halts();
  private readonly taps = new Map<string, { at: readonly [number, number]; from: number }>();

  of = (frame: FestiveFrame) => (frame.season?.shows ?? []).filter((show) => isOn(show, frame));

  draw(stage: Stage, frame: FestiveFrame) {
    this.stage = stage;
    this.laid.clear();
    for (const show of this.of(frame)) {
      const tap = this.taps.get(show.id);
      const since = tap ? frame.time - tap.from : Infinity;
      const at = tap ? stage.spot([tap.at[0], tap.at[1]]) : ([0, 0] as const);
      // Nobody marches on in a storm.
      const pace = show.kind === 'band' ? 1 - frame.weather.gale : 1;
      const walked = this.halts.time(show.id, frame.time, pace);
      this.laid.set(show.id, DRAWS[show.kind](stage, show, { frame, since, at, walked }));
    }
  }

  /** `canvas`: they wait under a sheet, which sheds its water. */
  tap({ at, agent, crowd }: FestiveClick, frame: FestiveFrame): ShowName | 'canvas' | undefined {
    if (agent || crowd || !this.stage) return undefined;
    const [x, y] = this.stage.spot([at[0], at[1]]);
    // Whoever is drawn last is on top.
    const hit = this.of(frame)
      .reverse()
      .find(({ id }) => this.laid.get(id)?.hit(x, y));
    if (!hit) return undefined;
    this.taps.set(hit.id, { at, from: frame.time });
    return waits(hit.kind, frame) ? 'canvas' : NAMES[hit.kind];
  }
  sounds = (frame: FestiveFrame): FestiveSound[] =>
    this.of(frame).flatMap(({ id, kind }) => {
      const heard = this.laid.get(id)?.heard;
      const { cover, gale } = frame.weather;
      // Softer in the rain; what waits for a storm to pass is silent.
      const level = (1 - 0.3 * cover) * (kind === 'vigil' ? 1 - 0.3 * gale : 1 - gale);
      return heard && level ? [{ of: NAMES[kind], lng: heard[0], lat: heard[1], level }] : [];
    });
  bubbles = (frame: FestiveFrame): FestiveBubble[] =>
    this.of(frame).flatMap(({ id, kind }) => {
      const laid = this.laid.get(id);
      if (!laid) return [];
      const mind = waits(kind, frame) ? WAITS : SAYS[NAMES[kind]];
      const voices = { id, ...mind, at: laid.heard, others: laid.others };
      return says(voices, frame.time, this.taps.get(id)?.from);
    });
  seen(frame: FestiveFrame): (ShowName | WeatherSeen)[] {
    const [west, south, east, north] = frame.bounds;
    return this.of(frame).flatMap(({ id, kind, path }) => {
      if (!path.some(([lng, lat]) => lng >= west && lng <= east && lat >= south && lat <= north))
        return [];
      const { umbrellas = 0, canvas } = this.laid.get(id) ?? {};
      return [NAMES[kind], ...(umbrellas > SEVERAL ? (['umbrellas'] as const) : []), ...(canvas ? (['tents'] as const) : [])]; // prettier-ignore
    });
  }
  clear() {
    this.taps.clear();
    this.halts.clear();
    this.laid.clear();
  }
}
