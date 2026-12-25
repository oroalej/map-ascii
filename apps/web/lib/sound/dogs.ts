/**
 * The dogs that bark in a round at night, and howl at a siren (life/barking.ts): each is heard from
 * where it is, in the street or behind the houses, the farther off the later and the softer.
 */
import type { SoundingAgent, Surroundings } from '@atlas/renderer';
import { Arrivals } from './arrivals';
import { metersBetween } from './view';
import { trait, type Cry } from './wild';

const FROM = [15.5, 18] as const;
/** One behind a house is heard through it. */
const BEHIND = 0.75;
/** Its bubble and what is told of it are the same dog's if they are no farther apart than this, m. */
const SAME = 5;

export class Dogs {
  private readonly voices = new Arrivals<Surroundings['dogs'][number]>(({ does, who, unseen }) => ({
    name: does,
    // Small dogs and big ones, and each of them keeps its voice.
    rate: does === 'howl' ? 0.86 + 0.3 * trait(who, 6) : 0.84 + 0.34 * trait(who, 6),
    gain: unseen ? BEHIND : 1,
    from: FROM,
  }));
  /** What gets here before `now + ahead` ms. */
  step(s: Surroundings, now: number, ahead: number): Cry[] {
    return this.voices.step(s, s.dogs, now, ahead);
  }
}

/** Whether the bark in its bubble is told of anyway (`Surroundings.dogs`), and need not be heard twice. */
export const toldOf = ({ dogs }: Pick<Surroundings, 'dogs'>, agent: SoundingAgent): boolean =>
  agent.kind === 'dog' && dogs.some((dog) => metersBetween(dog, agent) < SAME);
