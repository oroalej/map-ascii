/**
 * The city's church bells (SPEC.md §4 "Sound"): they ring by its clock, whether or not Sound is on,
 * and swing over the churches in reach of the view. What is heard of them goes by `ringing`.
 */
import {
  ringingDue,
  strokesOf,
  tileToLngLat,
  type BellHours,
  type EmojiMood,
  type TileAddress,
} from '@atlas/shared';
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

type Tiles = readonly {
  tile: TileAddress;
  life: {
    roofs?: {
      items: readonly { id: string; anchor: { x: number; y: number }; height?: number }[];
    };
  };
}[];

export class ChurchBells {
  /** The due time already rung, until its minutes pass: a held clock rings it once. */
  private rung: string | undefined;
  private now: (Ringing & { service: boolean }) | undefined;
  /** The churches whose bells swing already. */
  private readonly swinging = new Map<string, Touch['at']>();
  /** When people are to answer it still, ms. */
  private parts: number[] = [];

  constructor(
    private readonly places: readonly string[],
    private readonly hours: BellHours,
    /** Has the people near a place show a mood each. */
    private readonly feel: (
      at: Touch['at'],
      moods: readonly EmojiMood[],
      reach: number,
      cap: number,
    ) => void,
  ) {}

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

  /** The bells that begin to swing now, or have come within reach meanwhile; `tall`: m a character. */
  swings(tiles: Tiles, now: number, tall: number): Touch[] {
    if (!this.now) return [];
    const { at, strokes, service } = this.now;
    const out: Touch[] = [];
    for (const { tile, life } of tiles)
      for (const { id, anchor, height = 0 } of life.roofs?.items ?? []) {
        if (!this.places.includes(id) || this.swinging.has(id)) continue;
        const own = strokesOf(id, strokes).map((s) => s + (at - now) / 1000);
        const place = tileToLngLat(tile, anchor);
        this.swinging.set(id, place);
        if (own.at(-1)! <= 0) continue;
        out.push({ ...ringBell(place, `building/${id}`, own, tall), high: raisedOf(height) });
      }
    const begun = this.parts.filter((part) => part <= now);
    if (begun.length) {
      this.parts = this.parts.filter((part) => part > now);
      for (const place of this.swinging.values())
        this.feel(place, HEARD[service ? 'service' : 'prayer'], HEARD.within, HEARD.by);
    }
    return out;
  }
}
