/** Which families are at their graves, what they do there, and what they have over them in the rain. */
import { sample } from '../../life/random';
import type { Yard } from './ground';
import type { Hour } from './hours';

/** How far from a grave's middle its family is, m, on the side where its row has room. */
export const SITE = 1.4;
/** Whether a family is there: more of them where more candles are. */
export const comes = ({ own, warm }: Yard['graves'][number], { folk }: Hour) =>
  sample(own, 11, 631) < folk * (0.4 + 0.85 * warm);

/** What they are doing there while it is dry. */
function dryDoing(own: number, { eve, night }: Hour) {
  const kind = sample(own, 21, 631);
  if (eve && kind < 0.6) return kind < 0.4 ? 'paints' : 'sweeps';
  // In the shade by day, for the night a roof over the mats.
  if (kind > (night < 0.3 ? 0.8 : 0.7)) return 'camps';
  if (kind > 0.46 && kind < 0.62) return own % 3 ? 'eats' : 'plays';
  return kind < 0.2 ? 'kneels' : 'stands';
}

/** Each family has its own moment, by how many have taken cover: soon after the first drops, or at last. */
const takes = (own: number, cover: number) => cover > 0.08 + 0.88 * sample(own, 41, 631);
/** How many of those who only stood there have brought canvas; the others share umbrellas. */
const CANVAS = 0.42;
/** What a family has over it: canvas over the grave and all they brought, or an umbrella. */
export function shelterOf(own: number, hour: Hour): 'tent' | 'umbrella' | undefined {
  if (!hour.cover || !takes(own, hour.cover)) return undefined;
  const doing = dryDoing(own, hour);
  const sat = doing === 'camps' || doing === 'eats' || doing === 'plays';
  return sat || sample(own, 42, 631) < CANVAS ? 'tent' : 'umbrella';
}

/** What they are doing there. Nobody paints or sweeps in the rain, and who has canvas is under it. */
export function doingOf(own: number, hour: Hour) {
  const doing = dryDoing(own, hour);
  const shelter = shelterOf(own, hour);
  if (shelter === 'tent') return doing === 'eats' || doing === 'plays' ? doing : 'camps';
  return shelter && (doing === 'paints' || doing === 'sweeps') ? 'stands' : doing;
}

/** How large the canvas over a grave is, m along its row and across it, and how far below its middle. */
export const CANOPY = { size: [5.2, 3.9], below: 0.9 } as const;
/** The graves whose candles are under something of a family: under canvas those beside it are too. */
export function sheltered(yard: Yard, hour: Hour): ReadonlySet<number> {
  const out = new Set<number>();
  if (!hour.cover) return out;
  const [half, deep] = [CANOPY.size[0] / 2, CANOPY.size[1] / 2];
  for (const n of yard.sites) {
    const grave = yard.graves[n]!;
    if (!comes(grave, hour)) continue;
    const shelter = shelterOf(grave.own, hour);
    if (!shelter) continue;
    out.add(n);
    if (shelter === 'umbrella') continue;
    const { dx, dy } = grave;
    for (const i of yard.near(n)) {
      const [px, py] = [yard.graves[i]!.x - grave.x, yard.graves[i]!.y - grave.y];
      if (Math.abs(px * dx + py * dy) < half && Math.abs(py * dx - px * dy - CANOPY.below) < deep) out.add(i); // prettier-ignore
    }
  }
  return out;
}

/** So many of the candles stand in jars and lanterns, which no rain puts out. */
const JARS = 0.07;
/** From how much cover on a grave's candles are out, unless something is over them; never, in a jar. */
export const drownsAt = (own: number) =>
  sample(own, 43, 631) < JARS ? Infinity : 0.05 + 0.9 * sample(own, 44, 631);
