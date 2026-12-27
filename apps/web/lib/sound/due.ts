/**
 * What sounds of its own accord only when it is due, and then once: the bells of schools and altars,
 * and the chimes of malls and stations. A click is answered at any hour (taps.ts).
 */
import type { Surroundings } from '@atlas/renderer';
import { DEFAULT_SHOPS, dueAt, hasClasses, minutesOf } from '@atlas/shared';
import { atChurch, marketNear, type LocalGrounds } from './grounds';
import { ALTAR_BELLS } from './mass';
import { SHOT_GAIN } from './mix';
import type { ShotName } from './synth';
import { clamp, fade, hearFrom, nearness, ramp, spread } from './view';
import type { Cry } from './wild';

/** The altar servers ring with the priest: whoever comes this late, min, hears the next time. */
const ALTAR_MINUTES = 0.3;
/** A station announces a train this close, m, and none that comes so soon after, ms. */
const TRAIN = { near: 250, again: 60_000 } as const;
/** Nothing quieter than this is worth a voice, and it may still be heard once the visitor is closer. */
const FAINT = 0.004;

export class Due {
  /** What was told last, until its minutes pass: a held clock tells it once. */
  private readonly told = new Map<ShotName, number>();
  /** When a train was last at the station, ms, and whether the visitor was there already. */
  private arrived = -Infinity;
  private waits = false;

  /** What begins at `now` ms. */
  step(s: Surroundings, local: LocalGrounds, now: number): Cry[] {
    // Another year has other schools and shops, and in a time-lapse the hours pass in seconds.
    if (s.past || s.replay) return [];
    const { school, shops: { open, close } = DEFAULT_SHOPS } = local.schedules ?? {};
    const out: Cry[] = [];
    const tell = (name: ShotName, due: number | undefined, level: number, pan: number) => {
      if (due === undefined) this.told.delete(name);
      const gain = SHOT_GAIN[name] * level;
      if (due === undefined || this.told.get(name) === due || gain < FAINT) return;
      this.told.set(name, due);
      out.push({ name, rate: 1, level: { gain, pan } });
    };

    const classes = school && hasClasses(s, school) ? [school.in, school.out].map(minutesOf) : [];
    const heard = s.zoom >= 16 && (s.nearby.building_school?.share ?? 0) > 0.01;
    tell('schoolBell', dueAt(classes, s.minutes), heard ? nearness(s.zoom) : 0, 0);

    const near = ramp(15.5, 18.5, s.zoom);
    const { church, since } = atChurch(s, local);
    const rung = since === undefined ? undefined : dueAt(ALTAR_BELLS, since, ALTAR_MINUTES);
    // The Mass of an event has its own (festive/street.ts).
    tell('handbells', rung, s.event === 'mass' ? 0 : near * fade(church.level), church.pan);

    // No loudspeaker chimes without power.
    const power = s.dark ? 0 : near;
    const mall = spread(s, ['building_market']);
    const hall = Math.sqrt(clamp(4 * mall.share)) * (1 - marketNear(s, local).level);
    const doors = dueAt([open, close].map(minutesOf), s.minutes);
    tell('chime', doors, 0.6 * power * hall, mall.pan);

    const station = spread(s, ['building_station']);
    const level = power * Math.sqrt(clamp(20 * station.share));
    const waits = SHOT_GAIN.chime * level > FAINT;
    // One on a siding goes nowhere, and one that stood there before the visitor came has been called out.
    if (
      waits &&
      s.agents.some(
        (agent) =>
          agent.kind === 'train' && !agent.parked && hearFrom(s, agent).meters < TRAIN.near,
      )
    ) {
      // prettier-ignore
      if (this.waits && now - this.arrived > TRAIN.again)
        out.push({ name: 'chime', rate: 1, level: { gain: SHOT_GAIN.chime * level, pan: station.pan } }); // prettier-ignore
      this.arrived = now;
    }
    this.waits = waits;
    return out;
  }
}
