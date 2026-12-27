/** Whether what a season put up somewhere runs, plays and has people at the city's hour (its `hours`). */
import type { RuntimeSeasonConfig } from '@atlas/shared';

/**
 * How far it is open, 0-1: it fills over so many minutes, and empties over as many before it closes.
 * One without hours is always open.
 */
export function openAt(
  season: Pick<RuntimeSeasonConfig, 'installations'> | undefined,
  installation: string,
  minutes: number,
  eases = 0,
): number {
  const hours = season?.installations?.find(({ id }) => id === installation)?.hours;
  if (!hours) return 1;
  const [from, to] = hours;
  const past = (since: number) => (((minutes - since) % 1440) + 1440) % 1440;
  const open = past(from);
  const left = ((to - from + 1440) % 1440) - open;
  if (left <= 0) return 0;
  // Its first minute counts, or somebody who sets the clock to it would find it shut.
  return eases ? Math.min(1, (open + 1) / eases, left / eases) : 1;
}
