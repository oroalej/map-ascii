/**
 * The mud that rain washes off the pack's mountain, on its way through the city's rivers (SPEC.md §4
 * "Muddy river"). Loaded by itself, only for a city whose mountain it rains on, and its program only
 * once some of it is on its way.
 */
import { siltLine, type LngLat, type Silt, type SiltReach } from '@atlas/shared';
import type { DrawingFrame } from '../drawings/frame';
import type { GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { drawSilt, siltRecords, type SiltRecords } from './drawing';
import { fallsAt, mudIn, type Fall } from './flow';

const DEGREE = 111_320;
/** No further from the middle of a river than half its width and this is one by it, m. */
const BESIDE = 40;

type Place = { reach: SiltReach; along: number; off: number };

export class MuddyWater {
  private readonly records: SiltRecords;
  private readonly lines: [number, number][][];
  /** How far the city is down the rivers from the mountain, m: where its river is watched. */
  private readonly way: number;
  private falls: Fall[] = [];

  constructor(
    private readonly silt: Silt,
    watched: LngLat,
  ) {
    this.records = siltRecords(silt);
    this.lines = silt.reaches.map(siltLine);
    const at = this.nearest(watched, Infinity);
    this.way = Math.max(1, at ? ((at.reach.own ?? at.reach.joins)?.from ?? 0) + at.along : 1);
  }

  /** `falls` are the times that it rains up there, now or lately; true while any mud is about. */
  follow(falls: readonly Fall[], seconds: number): boolean {
    this.falls = fallsAt(this.falls, falls, seconds);
    return this.falls.length > 0;
  }
  /** The rivers are to be as they always are, at once. */
  settle() {
    this.falls = [];
  }

  /** Whether any mud is on its way. */
  get runs(): boolean {
    return this.falls.length > 0;
  }

  /** How muddy the river is that a place is in or by, 0–1; nothing where none is. */
  at(place: LngLat, seconds: number, beside: number = BESIDE): number | undefined {
    if (!this.falls.length) return undefined;
    const near = this.nearest(place, beside);
    return near && mudIn(near.reach, near.along, this.way, this.falls, seconds);
  }

  /** The same for a place that is asked about again and again: where it is on the river is looked up once. */
  gauge(place: LngLat, beside: number): (seconds: number) => number {
    const near = this.nearest(place, beside);
    return (seconds) =>
      near && this.falls.length ? mudIn(near.reach, near.along, this.way, this.falls, seconds) : 0;
  }

  /** Before the map is drawn: how muddy each character of a river is, if any is. */
  draw(gl: GL, programs: Programs, frame: DrawingFrame, seconds: number): WebGLTexture | undefined {
    const { records, falls, way } = this;
    if (!falls.length || frame.focused) return undefined;
    return drawSilt(gl, programs, frame, { records, falls, seconds, way });
  }

  /** The river nearest to a place, no further than `beside` m from its banks. */
  private nearest([lng, lat]: LngLat, beside: number): Place | undefined {
    const east = DEGREE * Math.cos((lat * Math.PI) / 180);
    let best: Place | undefined;
    this.lines.forEach((line, i) => {
      const reach = this.silt.reaches[i]!;
      let along = 0;
      let [ax, ay] = [(line[0]![0] - lng) * east, (line[0]![1] - lat) * DEGREE];
      for (let k = 1; k < line.length; k++) {
        const [bx, by] = [(line[k]![0] - lng) * east, (line[k]![1] - lat) * DEGREE];
        const [dx, dy] = [bx - ax, by - ay];
        const long = Math.hypot(dx, dy) || 1;
        const t = Math.min(1, Math.max(0, -(ax * dx + ay * dy) / (long * long)));
        const wide = (reach.half[k - 1]! + (reach.half[k]! - reach.half[k - 1]!) * t) / 10;
        const off = Math.hypot(ax + dx * t, ay + dy * t) - wide;
        if (off <= beside && (!best || off < best.off))
          best = { reach, along: along + long * t, off };
        along += long;
        [ax, ay] = [bx, by];
      }
    });
    return best;
  }
}
