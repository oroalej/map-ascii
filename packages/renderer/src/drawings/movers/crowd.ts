/**
 * Who of a crowd shows. From above there is no room for all of them: people are drawn larger than they
 * are, so where they are close together some are left out. Who that is has to stay the same from one
 * frame to the next, or everybody at a busy crossing would blink.
 */
import { clamp } from '../../math';
import { frames, seen, type Seen } from './known';
import { ids } from './list';

export const CROWD = {
  /** How much of somebody others may have, 0-1, when they come into view and nothing is known of them. */
  first: 0.5,
  /** Whoever is there stays until it is this much, and whoever was left out is back from this on down. */
  leaves: 0.7,
  comes: 0.25,
  /** For so long, s, whoever was left out stays so. After as long again `first` will do for them. */
  away: 0.5,
  /** How long they take to come and go, s. */
  fades: 0.2,
  /** In how many steps. The dimming goes along in the fraction of a stamp's column (`dim`). */
  steps: 64,
} as const;

/** More of them than ever go as one. */
const COMPANY = 64;
/** How many of each who go as one there were in this frame so far. */
const company = new Map<number, number>();

/** What is known of each instance, while a frame is worked out. */
const known: (Seen | undefined)[] = [];

/** When the frame before was, s, and whether that is so short ago that whoever is new may take a moment. */
let last = -Infinity;
let runs = false;

/** Starts a frame's crowd over. */
export function gather(time: number) {
  company.clear();
  known.length = 0;
  runs = time > last && time - last < CROWD.fades;
  last = time;
}

/**
 * Finds what is known of an instance by whose it is, in the order they are laid out. Without a clock
 * (`time` is 0) nothing moves, and everybody is there or not at once.
 */
export function recall(one: number, time: number) {
  const id = ids[one];
  if (id === undefined || !time) return;
  const nth = company.get(id) ?? 0;
  company.set(id, nth + 1);
  const key = id * COMPANY + nth;
  let had = seen.get(key);
  if (!had || had.frame < frames - 1 || time < had.time)
    seen.set(key, (had = { since: -Infinity, light: runs ? 0 : 1, time, frame: frames }));
  had.frame = frames;
  known[one] = had;
}

/** Whether somebody was there in the frame before: they keep their place, and others give way. */
export const stayed = (one: number) => !!known[one]?.shows;

/**
 * Whether there is room for somebody, of whom others have `lost`, 0-1; there is none `under` something
 * that nobody is to be seen under.
 */
export function fits(one: number, lost: number, under: boolean, time: number): boolean {
  const had = known[one];
  const gone = had?.shows === false ? time - had.since : 0;
  const { first, leaves, comes, away } = CROWD;
  const most = had?.shows ? leaves : had?.shows === false && gone < 2 * away ? comes : first;
  const shows = !under && lost < most && (had?.shows !== false || gone >= away);
  if (had && shows !== had.shows) {
    // Whoever is new and has no room was never there.
    if (had.shows === undefined && !shows) had.light = 0;
    had.since = had.shows === undefined ? -Infinity : time;
    had.shows = shows;
  }
  return shows;
}

/** How much of their light somebody has by now, 0-1, in whole `steps`: they come and go bit by bit. */
export function lightOf(one: number, shows: boolean, time: number): number {
  const had = known[one];
  if (!had) return +shows;
  // Whoever is new is there a little already.
  const by = Math.max(time - had.time, had.light ? 0 : 0.04) / CROWD.fades;
  had.time = time;
  had.light = clamp(had.light + (shows ? by : -by));
  return Math.round(had.light * CROWD.steps) / CROWD.steps;
}

/** A stamp's column on the sheet with how dim its instance is in the fraction of it, for the shader. */
export const dim = (column: number, light: number) => Math.floor(column) + (light < 1 ? 1 - light : 0); // prettier-ignore
