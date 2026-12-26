/** What goes on at an oval at an hour (DATA.md `gatherings`, `practice`); the map asks before any of it is drawn. */
import type { VenuePractice } from '@atlas/shared';

const within = (hours: readonly [number, number] | undefined, minutes: number) =>
  !!hours && minutes >= hours[0] && minutes < hours[1];

export type Trains = { joggers: boolean; classes: boolean; games: boolean };
/** `school`: it is a day with classes. */
export const trainsAt = (
  practice: VenuePractice | undefined,
  minutes: number,
  school: boolean,
): Trains => ({
  joggers: within(practice?.joggers, minutes),
  classes: school && within(practice?.classes, minutes),
  games: within(practice?.games, minutes),
});
export const isPracticed = (
  practice: VenuePractice | undefined,
  minutes: number,
  school: boolean,
): boolean => {
  const { joggers, classes, games } = trainsAt(practice, minutes, school);
  return joggers || classes || games;
};
