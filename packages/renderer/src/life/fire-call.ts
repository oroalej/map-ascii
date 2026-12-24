/**
 * A house on fire (SPEC.md §4 "House fires"), as the main thread and the simulation tell each other
 * of it. The main thread keeps the fire itself (fire/fires.ts): which house, how hard it burns and
 * when it is out. The simulation has whoever comes (life/fire-crew.ts): the fire trucks, those who
 * hold the hoses, and the neighbors.
 */
type LngLat = readonly [number, number];

/** Sent with every step from the moment it smokes until everybody has gone home, and before that to `scout`. */
export type FireCall = {
  /** New for every one; one that only asks has another one, below zero. */
  id: number;
  /** The middle of the house, [lng, lat], and its outline, round it once. */
  at: LngLat;
  ring: readonly LngLat[];
  /** Nothing burns yet: it only asks whether a fire truck could get near. */
  scout?: true;
  /** How long it has burned by now, s of Life's clock, and how hard it burns, 0-1. */
  age: number;
  heat: number;
  /** The houses that caught it from there, in the order they did, and how hard each of them burns. */
  more?: readonly { at: LngLat; ring: readonly LngLat[]; heat: number }[];
  /** All of it is out: they cheer, roll up their hoses and leave. */
  out?: true;
};

/** What they make of it, with every frame while the call is sent. */
export type FireReceipt = {
  id: number;
  /**
   * `able`, `refused`: whether a truck could get near, for all that is known. `called`: none has come
   * into its street yet. `coming`: one is on its way. `there`: one stands at it. `leaving`: they pack
   * up. `gone`: everybody is home.
   */
  state: 'able' | 'refused' | 'called' | 'coming' | 'there' | 'leaving' | 'gone';
  /** How much water comes down on it just now, and on each that caught it from there, 0-1: a hose is a half, a bucket a little. */
  water: readonly number[];
};

/** A hose in somebody's hands, as it is seen from above (`VisibleAgent.hose`). */
export type Hose = {
  /** The way it lies on the street, from the truck to the nozzle, [lng, lat]. */
  way: [number, number][];
  /** Where its water comes down, while it runs. */
  to?: [number, number];
};
