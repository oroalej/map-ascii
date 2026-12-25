/**
 * How the waves of a boat go through a clump of water hyacinths (wildlife/hyacinths.ts): which way they
 * travel, told from how they move the water (`WildScene.heaves`), and where along that way there is a
 * crest or a trough in it now, which lights its leaves or leaves them dark (wildlife/hyacinth-look.ts).
 */
import type { Spot } from './hyacinth-waters';
import type { Heave } from './scene';

export const SWELLS = {
  /** The lowest waves that show in the leaves, 0-1, and from how high on they show in full. */
  shows: 0.1,
  full: 0.35,
  /** How fast the highest of them move whatever floats, m/s (pacing.ts `outpacesIdle`). */
  pace: 2,
  /** How often they are looked at, s, and how long what was found is remembered, s. */
  every: 0.09,
  keeps: 1.5,
  /** At how many places along their way at most, and how close by to tell how the water draws apart, m. */
  most: 15,
  near: 0.15,
  /** From what share of the steepest slope on it is a crest or a trough, 0-1. */
  steep: 0.4,
  /** How far past the middle between two of the eight ways it takes the next, in eighths of a turn. */
  holds: 0.2,
} as const;

/** How the waves go through a clump, as far as it is known. */
export type Swell = {
  /** When they were last looked at, s, and how far they had moved the water in its middle, m. */
  at: number;
  last: Spot;
  /** Which way they travel: the longer, the surer. */
  run: Spot;
  /** The steepest slope of late. */
  peak: number;
  /** Which of eight ways that is, from the east round to the south. */
  way: number;
  /**
   * What there is in it, from where they come in to where they go out, in even parts: `^` a crest, `v` a
   * trough, `-` neither. Empty while nothing is known.
   */
  crests: string;
  /** Whether they are high. */
  full: boolean;
};
/** What the waves do at a place, m east and south. */
export type Moves = (x: number, y: number) => Heave | undefined;

/** One of eight ways as a step of one meter, east and south. */
export const stepOf = (way: number): readonly [number, number] => [
  Math.cos((way * Math.PI) / 4),
  Math.sin((way * Math.PI) / 4),
];

/** The way they travel by `run`, but the one they had while it is not well on another. */
function wayOf({ x, y }: Spot, before: number | undefined): number {
  const way = (Math.atan2(y, x) * 4) / Math.PI;
  if (before !== undefined) {
    const turned = (((way - before + 4) % 8) + 8) % 8;
    if (Math.abs(turned - 4) < 0.5 + SWELLS.holds) return before;
  }
  return (Math.round(way) + 8) % 8;
}

/**
 * How they go through a clump `size` m long, `at` a place and drawn at another, where a character covers
 * `wide` by `tall` m; `before` is what was last known of them.
 */
export function rippled(
  before: Swell | undefined,
  size: number,
  { x, y }: Spot,
  drawn: Spot,
  [wide, tall]: readonly [number, number],
  moves: Moves,
  clock: number,
): Swell | undefined {
  if (before && clock - before.at < SWELLS.every) return before;
  const here = moves(x, y);
  if (!here || here.size < SWELLS.shows) return undefined;
  const { near, steep, most } = SWELLS;
  // At a crest the water draws apart, for it is moved on ahead of it and back behind it; and what is
  // there goes back as the crest goes on. So the two together tell which way that is.
  const apart =
    (moves(x + near, y)?.east ?? here.east) -
    here.east +
    ((moves(x, y + near)?.south ?? here.south) - here.south);
  const kept = before ? Math.exp((before.at - clock) / SWELLS.keeps) : 0;
  const run = { x: 0, y: 0 };
  if (before) {
    run.x = before.run.x * kept - (here.east - before.last.x) * apart;
    run.y = before.run.y * kept - (here.south - before.last.y) * apart;
  }
  const swell: Swell = {
    ...{ at: clock, last: { x: here.east, y: here.south }, run },
    ...{ peak: (before?.peak ?? 0) * kept, way: before?.way ?? 0 },
    ...{ crests: '', full: here.size > SWELLS.full },
  };
  if (!run.x && !run.y) return swell;
  swell.way = wayOf(run, before?.crests ? before.way : undefined);
  const [east, south] = stepOf(swell.way);
  // Once a character along the way, but no more often than it takes to tell them.
  const parts = Math.round(size * Math.max(Math.abs(east) / wide, Math.abs(south) / tall));
  const count = Math.max(1, Math.min(most, parts));
  /** How far on the water is there, m. */
  const along = (i: number) => {
    const off = ((i + 0.5) / count - 0.5) * size;
    const heave = moves(drawn.x + east * off, drawn.y + south * off);
    return heave ? heave.east * east + heave.south * south : 0;
  };
  const slopes: number[] = [];
  let [behind, now] = [along(-1), along(0)];
  for (let i = 0; i < count; i++) {
    const next = along(i + 1);
    slopes.push(next - behind);
    swell.peak = Math.max(swell.peak, Math.abs(next - behind));
    [behind, now] = [now, next];
  }
  const least = steep * swell.peak;
  swell.crests = slopes.map((by) => (by > least ? '^' : by < -least ? 'v' : '-')).join('');
  return swell;
}
