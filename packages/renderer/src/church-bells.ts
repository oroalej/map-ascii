/**
 * The city's church bells (SPEC.md §4 "Sound"): they ring by its clock, whether or not Sound is on,
 * and swing over the churches in reach of the view. What is heard of them goes by `ringing`.
 */
import {
  localMetricProjection,
  ringingDue,
  strokesOf,
  tileToLngLat,
  type BellHours,
  type EmojiMood,
} from '@atlas/shared';
import type { LngLatBounds } from './life/procession';
import type { RoofTiles } from './surroundings';
import { raisedOf } from './tilt';
import { ringBell } from './touch/bell';
import type { Touch } from './touch/touches';

/** Since when they ring, ms by the page's clock, and how many s into that a bell is struck. */
export type Ringing = { at: number; strokes: readonly number[] };

/** They begin a moment after their time, so that the first stroke is seen and heard at once, ms. */
const LEAD = 500;
/** The last stroke is over after so many s, also of the slowest and farthest one. */
const DIES_AWAY = 15;

/** People answer at the first stroke and again so many s on: at each of the Angelus's three prayers. */
const PART = 5;
/** Each time up to so many people, no farther from a church than this, m, say a prayer or hurry to Mass. */
const HEARD = {
  by: 3,
  within: 70,
  prayer: ['pray'],
  service: ['rushing', 'pray', 'rushing'],
} as const;

/** The middle of a church's grounds is no farther than that from its roof, m. */
const BESIDE = 45;

/** A bell this far past the edge of the view, degrees, swings already: some 40 m. */
const PAST_EDGE = 0.0004;

export class ChurchBells {
  /** The due time already rung, until its minutes pass: a held clock rings it once. */
  private rung: string | undefined;
  private now: (Ringing & { service: boolean }) | undefined;
  private readonly places: ReadonlySet<string>;
  /** The churches found so far, and in which tiles they have been looked for. */
  private readonly churches = new Map<string, { place: Touch['at']; high: number }>();
  private readonly searched = new WeakSet<object>();
  /** The churches whose bells swing already. */
  private readonly swinging = new Map<string, Touch['at']>();
  /** When people are to answer it still, ms. */
  private parts: number[] = [];

  constructor(
    places: readonly string[],
    private readonly hours: BellHours,
    /** Has the people near a place show a mood each. */
    private readonly feel: (
      at: Touch['at'],
      moods: readonly EmojiMood[],
      reach: number,
      cap: number,
    ) => void,
  ) {
    this.places = new Set(places);
  }

  /** What is ringing, if anything is. `quiet`: no bell rings then. */
  step(clock: { minutes: number; weekday: number }, now: number, quiet: boolean) {
    const due = ringingDue(this.hours, clock);
    if (due?.time !== this.rung) this.rung = undefined;
    if (quiet) this.now = undefined;
    else if (due && !this.rung) {
      this.rung = due.time;
      this.now = { at: now + LEAD, strokes: due.strokes, service: due.service };
      this.swinging.clear();
      this.parts = [];
      let last = -PART;
      for (const stroke of due.strokes)
        if (stroke - last >= PART) this.parts.push(now + 1000 * (last = stroke));
    }
    if (this.now && now > this.now.at + 1000 * (this.now.strokes.at(-1)! + DIES_AWAY))
      this.now = undefined;
  }

  get ringing(): Ringing | undefined {
    return this.now;
  }

  /**
   * The bells in view that begin to swing now, or have come into view meanwhile; `tall`: m a
   * character.
   */
  swings(tiles: RoofTiles, view: LngLatBounds, now: number, tall: number): Touch[] {
    if (!this.now) return [];
    this.find(tiles);
    const { at, strokes, service } = this.now;
    const [west, south, east, north] = view;
    const out: Touch[] = [];
    for (const [id, { place, high }] of this.churches) {
      const [lng, lat] = place;
      if (this.swinging.has(id)) continue;
      if (lng < west - PAST_EDGE || lng > east + PAST_EDGE) continue;
      if (lat < south - PAST_EDGE || lat > north + PAST_EDGE) continue;
      this.swinging.set(id, place);
      const own = strokesOf(id, strokes).map((s) => s + (at - now) / 1000);
      if (own.at(-1)! > 0) out.push({ ...ringBell(place, `building/${id}`, own, tall), high });
    }
    const begun = this.parts.filter((part) => part <= now);
    if (begun.length) {
      this.parts = this.parts.filter((part) => part > now);
      for (const place of this.swinging.values())
        this.feel(place, HEARD[service ? 'service' : 'prayer'], HEARD.within, HEARD.by);
    }
    return out;
  }

  /** The church there that has a bell. */
  near(tiles: RoofTiles, at: Touch['at']): { id: string; at: Touch['at'] } | undefined {
    this.find(tiles);
    const { to } = localMetricProjection(at);
    for (const [id, { place }] of this.churches)
      if (Math.hypot(...to(place)) < BESIDE) return { id, at: place };
    return undefined;
  }

  /** Looks through the roofs of each tile once. */
  private find(tiles: RoofTiles) {
    for (const { tile, life } of tiles) {
      if (!life.roofs || this.searched.has(life.roofs)) continue;
      this.searched.add(life.roofs);
      for (const { id, anchor, height = 0 } of life.roofs.items)
        if (this.places.has(id))
          this.churches.set(id, { place: tileToLngLat(tile, anchor), high: raisedOf(height) });
    }
  }
}
