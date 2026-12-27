/** How high up things are, m: the top of a pole, its cross arm and its wires; and a lamp's post and head. */
export const POLE = {
  top: 9,
  arm: 8.5,
  /** Half as long as that arm. */
  reach: 0.9,
  /** How far a wire hangs through in its middle, as a share of its length. */
  sag: 0.03,
  /** The can of a transformer hangs beside the pole, under the arm. */
  can: 6.9,
  /** Telephone and cable lines are lower, and hang through more; some of their slack is in a coil. */
  lines: [5.9, 5.4],
  slack: 0.05,
  coil: 5.6,
  post: 7.4,
  lamp: 8,
  lantern: 3.6,
  parol: 5.6,
  signal: 4.6,
  walker: 2.6,
  flag: 9,
} as const;
