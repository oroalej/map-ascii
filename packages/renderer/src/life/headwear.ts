/**
 * Who goes about in a hat: drawings/agents.ts puts it on their head, and the visitor's gust takes it
 * off again (life/blown.ts).
 */
import { sample } from './exhaust';
import type { PersonFigure, PersonLook } from './people';
import type { VisibleAgent } from './simulate';

const LOADED = new Set<PersonFigure>(['pole-buckets', 'basket', 'head-tray', 'chest-tray']);

/** What never changes about someone goes by this: `look` is the `i`th of those `agent` is. */
export const whoIs = (
  { inspectionId, drawSeed, candleSeed }: VisibleAgent,
  { paint }: PersonLook,
  i: number,
) =>
  // Without a name of their own, their shirt tells them apart.
  (inspectionId ?? drawSeed ?? candleSeed ?? paint) * 8 + i;

/** What `who` has on their head: a broad straw hat, mostly those who carry something, or a cap. */
export function headwear(
  figure: PersonFigure,
  kind: PersonLook['kind'],
  who: number,
): 'straw' | 'cap' | undefined {
  // An enforcer has a cap of their own, and a firefighter a helmet.
  if (kind === 'elder' || kind === 'enforcer' || kind === 'firefighter') return;
  if (kind === 'farmer') return 'straw';
  const head = sample(who, 2, 11);
  if (figure !== 'child' && head < (LOADED.has(figure) ? 0.4 : 0.08)) return 'straw';
  return kind === 'worker' || head < 0.25 ? 'cap' : undefined;
}
