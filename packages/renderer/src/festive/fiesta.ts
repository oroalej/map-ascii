/**
 * The days of a city's feast between its processions, and a season's carnival: the flags and lamps
 * over the streets (fiesta/banderitas.ts), what goes on in them by the hour (fiesta/shows.ts), and
 * the rides, booths and people of a perya (fiesta/perya.ts).
 */
import { Banderitas } from './fiesta/banderitas';
import { Perya } from './fiesta/perya';
import { Shows, type ShowName } from './fiesta/shows';
import type { Festivity } from './types';
import type { WeatherSeen } from './weather';

/** The carnival's people, its rides' squeals and its booths' bells; flags in a gust; and the shows. */
export type FiestaSound = 'perya' | 'squeal' | 'ding' | 'flags' | ShowName;
/**
 * A ride leapt ahead, a booth gave a prize away, a gust went through the flags; in a storm a ride that
 * stands still rocked, and canvas shed its water; and the shows.
 */
export type FiestaTap = 'ride' | 'booth' | 'flags' | 'ride-rocks' | 'canvas' | ShowName;
/** The season's own rows say what its carnival and its flags are. */
export type FiestaSeen = 'light-arches' | ShowName | WeatherSeen;

/** From where on any of it is more than a dot. */
const FROM_ZOOM = 15.6;

export function fiesta(): Festivity {
  const perya = new Perya();
  const banderitas = new Banderitas();
  const shows = new Shows();
  return {
    decks: true,
    on: (frame) =>
      frame.zoom >= FROM_ZOOM &&
      !!frame.season &&
      (!!frame.season.bunting || !!frame.season.shows || perya.of(frame).length > 0),
    draw(stage, frame) {
      perya.draw(stage, frame);
      shows.draw(stage, frame);
      if (frame.season?.bunting) banderitas.draw(stage, frame);
    },
    // A lamp keeps its switch.
    tap: (click, frame) =>
      click.lamp
        ? undefined
        : (perya.tap(click, frame) ??
          shows.tap(click, frame) ??
          (banderitas.tap(click, frame) ? 'flags' : undefined)),
    sounds: (frame) => [
      ...perya.sounds(frame),
      ...shows.sounds(frame),
      ...banderitas.sounds(frame),
    ],
    bubbles: (frame) => [
      ...perya.bubbles(frame),
      ...shows.bubbles(frame),
      ...banderitas.bubbles(frame),
    ],
    seen: (frame) => [
      ...(perya.of(frame).length ? perya.seen() : []),
      ...(banderitas.seen(frame) ? (['light-arches'] as const) : []),
      ...shows.seen(frame),
    ],
    clear() {
      perya.clear();
      shows.clear();
      banderitas.clear();
    },
  };
}
