import type { PlaceKind } from '@atlas/shared';
import type { Activity } from './config';

/** Seasonal attendance follows its own clock; ordinary places retain their default share. */
export function gathererShare(
  owner: {
    place: PlaceKind;
    seasonal?: 'visitors' | 'congregations';
    buys?: object;
    sent?: object;
  },
  levels?: Activity,
): number {
  // Whoever came out to a vendor, or to do something, is out, whatever the hour.
  if (owner.buys || owner.sent) return 1;
  return owner.seasonal
    ? (levels?.season?.[owner.seasonal] ?? 0)
    : (levels?.places[owner.place] ?? 1);
}
