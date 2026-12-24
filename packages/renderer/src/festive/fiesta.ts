/**
 * The days of a city's feast between its processions, and a season's carnival: the flags and lamps
 * over the streets (fiesta/banderitas.ts), and the rides, booths and people of a perya
 * (fiesta/perya.ts).
 */
import { Banderitas } from './fiesta/banderitas';
import { Perya } from './fiesta/perya';
import type { Festivity } from './types';

/** The carnival's people, its rides' squeals and its booths' bells; and flags in a gust. */
export type FiestaSound = 'perya' | 'squeal' | 'ding' | 'flags';
/** A ride leapt ahead, a booth gave a prize away, a gust went through the flags. */
export type FiestaTap = 'ride' | 'booth' | 'flags';
export type FiestaSeen = 'perya';

/** From where on any of it is more than a dot. */
const FROM_ZOOM = 15.6;

export function fiesta(): Festivity {
  const perya = new Perya();
  const banderitas = new Banderitas();
  return {
    decks: true,
    on: (frame) =>
      frame.zoom >= FROM_ZOOM &&
      !!frame.season &&
      (!!frame.season.bunting || perya.of(frame).length > 0),
    draw(stage, frame) {
      perya.draw(stage, frame);
      if (frame.season?.bunting) banderitas.draw(stage, frame);
    },
    tap: (click, frame) =>
      perya.tap(click, frame) ?? (banderitas.tap(click, frame) ? 'flags' : undefined),
    sounds: (frame) => [...perya.sounds(frame), ...banderitas.sounds(frame)],
    seen: (frame) => (perya.seen(frame) ? ['perya'] : []),
    clear() {
      perya.clear();
      banderitas.clear();
    },
  };
}
