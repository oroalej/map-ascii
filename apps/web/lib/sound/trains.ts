import type { Surroundings } from '@atlas/renderer';
import { Arrivals } from './arrivals';
import type { Cry } from './wild';

/** From up here a train is no longer heard, and from here on in full. */
const FROM = [13.5, 17] as const;

/** Each train's horn at one crossing after another, in view or not (life/train-horns.ts). */
export class TrainHorns {
  private readonly horns = new Arrivals<Surroundings['trainHorns'][number]>(() => ({
    name: 'trainHorn',
    from: FROM,
  }));
  /** What gets here before `now + ahead` ms. */
  step(s: Surroundings, now: number, ahead: number): Cry[] {
    return this.horns.step(s, s.trainHorns, now, ahead);
  }
}
