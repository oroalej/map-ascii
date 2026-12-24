/** New Year's Eve and the first of January: what goes on in the sky and down in the streets. */
import type { Festivity } from './types';
import { doingsOf } from './new-year/clock';
import { MOST, Sky } from './new-year/sky';
import { Wash } from './new-year/wash';

export type NewYearSound = never;
export type NewYearTap = never;
export type NewYearSeen = never;

export function newYear(): Festivity {
  const sky = new Sky();
  const wash = new Wash();
  return {
    on: (frame) => !!doingsOf(frame),
    draw(stage, frame) {
      const doings = doingsOf(frame)!;
      wash.open(stage);
      stage.aloft = true;
      sky.draw(stage, frame, doings.sky, wash);
      stage.aloft = false;
      wash.lay(stage, MOST);
    },
  };
}
