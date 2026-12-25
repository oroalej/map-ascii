/**
 * The morning's fog where people drive (SPEC.md §4 "Fog in low places"). It is the fields' fog
 * (drawings/fog.ts), whose banks go on over the town: there they are thinner, and gone earlier. The
 * drawing, the drivers (simulate.ts) and the headlights (drawings/headlights.ts) all ask here how
 * thick it is at a place, so that whoever slows down does it where the fog is seen.
 */
import { FOG_BANKS, mistAt } from './mist';
import { ramp, skyMeters, type Meters, type skyAnchor } from './sky';

export const STREET_FOG = {
  /**
   * A street and what lies beside it count as this low (`LOW`), however far off fields and water are:
   * with hardly any fog left, and from how much of it on they do so in full. Then it is a little lower
   * than any field: between the houses there is less ground to see it on.
   */
  low: [0.8, 1.08],
  full: [0.04, 0.55],
  /** Wisps fill the gaps between the banks sooner than over a field (`FOG_BANKS.share`). */
  share: 0.35,
  /** From how thick on a driver sees less, and where hardly anything (`mistAt`). */
  blind: [-0.15, 0.35],
} as const;

/** How the fog lies in town. */
export const STREET_BANKS = { ...FOG_BANKS, share: STREET_FOG.share } as const;

/**
 * How low the town counts while there is so much fog (`mistAt`): less the thinner it gets, so that
 * it clears there before it does over the fields.
 */
export const streetLow = (amount: number): number => {
  const [least, most] = STREET_FOG.low;
  return least + (most - least) * ramp(amount, ...STREET_FOG.full);
};

/**
 * How it lies near by where so much of what is around is low ground, 0-1 (`LOW`): as over a field amid
 * them, and as in town where there is none (shaders/drawings/fog.ts has the same).
 */
export const fogOver = (amount: number, lowness: number) => ({
  lay: {
    ...STREET_BANKS,
    share: STREET_FOG.share + (FOG_BANKS.share - STREET_FOG.share) * lowness,
  },
  low: streetLow(amount) * (1 - lowness) + lowness,
});

/**
 * Where the fog is now, for whoever only knows places in Mercator: how much there is (0-1), the point
 * its banks are laid out from (`skyAnchor`), how many m a unit there is, and how far it has crept, m.
 * All of it can go to a worker.
 */
export type FogLies = Pick<ReturnType<typeof skyAnchor>, 'point' | 'meters'> & {
  amount: number;
  offset: Meters;
};

/** How little a driver sees at a place (m from `point`): 0 in clear air, 1 amid a thick bank. */
export const blindAt = (meters: Meters, { amount, offset }: Pick<FogLies, 'amount' | 'offset'>) =>
  amount > 0
    ? ramp(mistAt(meters, offset, amount, STREET_BANKS, streetLow(amount)), ...STREET_FOG.blind)
    : 0;

/** The same for someone whose place is known in degrees. */
export const blindIn = (lies: FogLies | undefined, at: readonly [number, number]): number =>
  lies ? blindAt(skyMeters(lies, at), lies) : 0;

/** Where else whoever listens is in it: so many m off, or the city would sound clear in every gap. */
const AROUND = 50;
/** How thick it is around a place, 0-1, for its sounds: over all the ground they come from. */
export const fogAround = (lies: FogLies | undefined, at: readonly [number, number]): number => {
  if (!lies) return 0;
  const [x, y] = skyMeters(lies, at);
  let sum = blindAt([x, y], lies);
  for (const off of [-AROUND, AROUND])
    sum += blindAt([x + off, y], lies) + blindAt([x, y + off], lies);
  return sum / 5;
};
