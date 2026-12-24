import type { SoundingAgent, Surroundings } from '@atlas/renderer';
import type { ShotName } from './synth';
import { metersBetween } from './view';
import { type Cry, heardAt, within } from './wild';

/**
 * The driver tries the starter so long after the engine has died, s, still at the wheel, and once
 * more so long after that, if nobody pushes by then.
 */
const TRIES = [
  [0.4, 0.8],
  [8, 13],
] as const;
/** Those who push it heave together as it starts to move, and now and then after that, s. */
const HEAVES = [6, 10] as const;
/** Whoever waves for the rescue boat calls it once it is so close, m. */
const HAIL_M = 20;

type Engine = NonNullable<SoundingAgent['engine']>;
/** What its engine did at the last look, how often it has been tried, and when that or a heave is next, s. */
type Car = { engine: Engine; tries: number; next: number };

/** Whom the flood holds up: the car that dies in it, and those who wait for the rescue boat. */
export class Stranded {
  private cars = new Map<number, Car>();
  /** Those who have called the boat, for as long as they wave. */
  private called = new Set<number>();

  /** What is heard of them at `now` (s). */
  step(s: Surroundings, now: number): Cry[] {
    const out: Cry[] = [];
    const cars: typeof this.cars = new Map();
    const called: typeof this.called = new Set();
    const boat = s.agents.find(({ vehicle }) => vehicle === 'rescueboat');
    for (const agent of s.agents) {
      const { engine, inspectionId: id, people } = agent;
      if (id === undefined) continue;
      const hear = (name: ShotName) => void out.push(...heardAt(s, agent, name));
      if (engine) cars.set(id, goesOn(engine, this.cars.get(id), now, hear));
      if (!boat || !people?.some(({ pose }) => pose === 'wave')) continue;
      const before = this.called.has(id);
      if (!before && metersBetween(agent, boat) > HAIL_M) continue;
      if (!before) hear('shout');
      called.add(id);
    }
    this.cars = cars;
    this.called = called;
    return out;
  }
}

/** On from what there `was` of a car, unless it has only just come into view. */
function goesOn(
  engine: Engine,
  was: Car | undefined,
  now: number,
  hear: (name: ShotName) => void,
): Car {
  let { tries, next } = was ?? { tries: 0, next: Infinity };
  if (engine !== was?.engine) {
    if (engine === 'coughs') hear('sputter');
    if (engine === 'starts' && was) hear('restart');
    if (engine === 'dead') {
      // The first try is over where nobody saw it die.
      tries = was ? 0 : 1;
      next = now + within(TRIES[tries]!);
    }
    if (engine === 'pushed') next = was ? now : now + within(HEAVES);
  }
  if (now < next) return { engine, tries, next };
  if (engine === 'dead') {
    hear('crank');
    const again = TRIES[++tries];
    next = again ? now + within(again) : Infinity;
  } else if (engine === 'pushed') {
    hear('hup');
    next = now + within(HEAVES);
  }
  return { engine, tries, next };
}
