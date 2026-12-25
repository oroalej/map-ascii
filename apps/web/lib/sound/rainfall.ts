import type { Surroundings } from '@atlas/renderer';
import { PAVED, ROOFS, SHRUBS, TREES, WET } from './cover';
import type { LoopName } from './synth';
import { clamp, nearness, ramp, spread } from './view';

type RenderClass = keyof Surroundings['cover'];
type Surface = 'roofs' | 'leaves' | 'water' | 'street';

const SURFACES: Readonly<Record<Surface, readonly RenderClass[]>> = {
  roofs: ROOFS,
  leaves: [...TREES, ...SHRUBS],
  water: WET,
  street: PAVED,
};
/** The ground right below the visitor counts this much, 0-1, and all that is within earshot the rest. */
const BELOW = 0.65;
/** From how far down each is heard, and where in full: a street's small splats only from close by. */
const HEARD: Readonly<Record<Surface, readonly [from: number, full: number]>> = {
  roofs: [15.5, 19],
  leaves: [15.5, 19],
  water: [15.5, 19],
  street: [17, 19.5],
};
/** What is left of the rain in the air right over a roof, trees or water, which drown it out. */
const DROWNED = 0.55;

/** How hard rain falls on a surface, 0-1, by how hard it rains. */
const FALLS = {
  /** A light rain only ticks on iron sheets, and a steady one begins to drum. */
  tinRoof: (rain: number) => rain * ramp(0.1, 0.5, rain),
  tinDrops: (rain: number) => ramp(0, 0.15, rain) * ramp(0.75, 0.3, rain),
  // Elsewhere few drops are heard sooner than a drizzle in the air.
  rainLeaves: (rain: number) => rain ** 0.7,
  rainWater: (rain: number) => rain ** 0.8,
  rainStreet: (rain: number) => rain ** 0.8,
} as const satisfies Partial<Record<LoopName, (rain: number) => number>>;
type Fall = keyof typeof FALLS;
const ON: Readonly<Record<Surface, readonly Fall[]>> = {
  roofs: ['tinRoof', 'tinDrops'],
  leaves: ['rainLeaves'],
  water: ['rainWater'],
  street: ['rainStreet'],
};

/** How the roar on the roofs runs ahead of a hard rain: heard so many seconds before it is here, as loud and as near at its last as so much of it. */
const ROAR = { from: 5, level: 0.75, near: 0.7 } as const;

export type Rainfall = {
  /** What is left of the rain in the air, 0-1: 1 over open ground (`DROWNED`). */
  bare: number;
  loops: readonly { name: Fall; level: number; pan: number; near: number }[];
};

/** How loud rain on such a surface is that covers so much of the ground, 0-1. */
const drum = ({ zoom }: { zoom: number }, share: number, surface: Surface = 'roofs') =>
  ramp(...HEARD[surface], zoom) * Math.sqrt(clamp(1.6 * share));

/**
 * What the rain lands on around the visitor: iron roofs, leaves, water, a street, each from its own
 * side. What is right below is heard most, so that whoever moves over the city hears where they are.
 */
export function rainfall(
  s: Pick<Surroundings, 'zoom' | 'rain' | 'rainEdge' | 'nearby' | 'below'>,
): Rainfall {
  const loops: { name: Fall; level: number; pan: number; near: number }[] = [];
  if (s.rainEdge) {
    const { hard, comes, side } = s.rainEdge;
    const close = ramp(ROAR.from, 0, comes);
    const level = close ** 1.5 * drum(s, spread(s, ROOFS).share) * FALLS.tinRoof(hard);
    if (level > 0)
      loops.push({
        ...{ name: 'tinRoof', level: ROAR.level * level },
        ...{ pan: side * ramp(0, 1.5, comes), near: ROAR.near * close },
      });
  }
  if (s.rain <= 0) return { bare: 1, loops };
  let covered = 0;
  for (const surface of Object.keys(SURFACES) as Surface[]) {
    const [below, around] = [s.below, s.nearby].map((nearby) =>
      spread({ nearby }, SURFACES[surface]),
    ) as [ReturnType<typeof spread>, ReturnType<typeof spread>];
    const share = BELOW * below.share + (1 - BELOW) * around.share;
    if (share <= 0) continue;
    if (surface !== 'street') covered += ramp(...HEARD[surface], s.zoom) * share;
    const level = drum(s, share, surface);
    // Within earshot is only the middle of a wide view, where nothing is far to a side.
    const pan = clamp(2 * around.pan, -1, 1) * (1 - below.share);
    const near = 0.7 + 0.3 * clamp(2 * below.share);
    for (const name of ON[surface])
      loops.push({ name, level: level * FALLS[name](s.rain), pan, near });
  }
  return { bare: 1 - (1 - DROWNED) * clamp(1.3 * covered), loops };
}

/** What a visitor's own little cloud rains on, `level` loud: whatever lies under the middle of it. */
export function cloudFalls(
  s: Pick<Surroundings, 'zoom' | 'underfoot'>,
  { lng, lat, rain }: Surroundings['showers'][number],
): { name: Fall; level: number }[] {
  const cls = s.underfoot(lng, lat)?.cls;
  const surface = (Object.keys(SURFACES) as Surface[]).find(
    (one) => cls && SURFACES[one].includes(cls),
  );
  if (!surface) return [];
  return ON[surface].map((name) => ({ name, level: nearness(s.zoom) * FALLS[name](rain) }));
}
