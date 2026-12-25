/**
 * The alarms of parked cars that go on and on (life/car-alarms.ts, and those a flood drowns): as long as
 * a car's lamps blink it wails, each in its own way and pitch, over the others.
 */
import type { SoundingAgent, Surroundings } from '@atlas/renderer';
import { carryOf } from './carry';
import { SHOT_GAIN } from './mix';
import { ALARM_BARS } from './takes';
import { closeness, fade, hearFrom, nearness } from './view';
import { trait, type Cry } from './wild';

/** So many of the nearest are heard. */
const MOST = 3;
const FAINT = 0.004;

const rings = ({ kind, parked, lamps, beacon }: SoundingAgent) =>
  kind === 'vehicle' && !!parked && lamps?.kind === 'hazard' && !beacon;

export class Alarms {
  /** When the next bar of each is due, s. */
  private due = new Map<number, number>();

  /** The bars that begin before `now + ahead` s, with whose they are, and whoever has just stopped. */
  step(s: Surroundings, now: number, ahead: number, busy: ReadonlyMap<number, number>) {
    const bars: (Cry & { whose: number })[] = [];
    const was = this.due;
    this.due = new Map();
    const near = s.past
      ? []
      : s.agents
          .filter((agent) => rings(agent) && agent.inspectionId !== undefined)
          .map((agent) => {
            const from = hearFrom(s, agent);
            return { id: agent.inspectionId!, from, near: closeness(from, carryOf('carAlarm')) };
          })
          .sort((a, b) => b.near - a.near)
          .slice(0, MOST);
    for (const { id, from, near: close } of near) {
      const who = Math.floor(1000 * trait(id, 7));
      const rate = 0.9 + 0.22 * trait(id, 8);
      let at = Math.max(now, was.get(id) ?? now);
      // It has just answered a click by itself.
      if (busy.has(id)) at = now + ahead;
      else if (at < now + ahead) {
        const gain = SHOT_GAIN.carAlarm * nearness(s.zoom) * fade(close);
        if (gain > FAINT)
          bars.push({
            ...{ name: 'carAlarm', whose: id, who, rate, delay: at - now },
            level: { gain, pan: 0.7 * from.pan, near: close },
          });
        at += ALARM_BARS[who % ALARM_BARS.length]! / rate;
      }
      this.due.set(id, at);
    }
    return { bars, ended: [...was.keys()].filter((id) => !this.due.has(id)) };
  }
}
