/**
 * Traffic lights as the visitor finds and clicks them (SPEC.md §4 "Taps"): which one a click is on,
 * how it shows that before its junction answers (life/signal-taps.ts), and where those are that have
 * broken down.
 */
import { STAMPS, stampSize, type StampKind } from '../drawings/furniture';
import type { StreetFixture } from '../life/fixtures';
import type { LngLatBounds } from '../life/procession';
import { isBroken, litSince, signalIdentity, type SignalOffsets } from '../life/signals';
import type { LampFixture } from '../power/lamps';
import type { Surroundings } from '../surroundings';
import type { Touch } from './touches';

export type SignalFixture = Extract<StreetFixture, { kind: 'signal' | 'pedestrian-signal' }>;
type Point = readonly [number, number];

/** How far beside its drawing a click may still be: CSS px, and m. A finger is not as sure as a mouse. */
const REACH = { mouse: 10, finger: 20, meters: 12 } as const;
/** How long a clicked one shows it, s, and in what. */
const PRESSED = { seconds: 0.3, color: 0xffffff } as const;

const stampOf = ({ kind }: SignalFixture): StampKind => (kind === 'signal' ? 'red' : 'walk');
const rowsOf = (kind: StampKind, size: number) => (STAMPS[kind][size + 2] ?? '').split('\n');
const nameOf = ({ seed, midBlock }: SignalFixture) => signalIdentity(seed, midBlock);

/**
 * The picture on screen, in CSS px: where a place is, a character's box, and the ground in one, m.
 * `walk`: whether it has the lights for people, which Low quality leaves out.
 */
export type Sight = { project: (at: Point) => Point; box: Point; meters: number; walk: boolean };
/** How far a point is from the drawing of what stands somewhere, CSS px: 0 on it. */
function away([px, py]: Point, kind: StampKind, at: Point, sight: Sight): number {
  const [wide, tall] = sight.box;
  const rows = rowsOf(kind, stampSize(sight.meters * wide));
  const columns = Math.max(...rows.map((row) => row.length));
  // From far out some have no drawing.
  if (!columns) return Infinity;
  const [x, y] = sight.project(at);
  const half = (columns * wide) / 2;
  // It stands on the middle of its last row.
  const across = Math.max(0, Math.abs(px - x) - half);
  const down = Math.max(0, y - (rows.length - 0.5) * tall - py, py - y - tall / 2);
  return Math.hypot(across, down);
}
const within = ([west, south, east, north]: LngLatBounds, [lng, lat]: Point) =>
  lng >= west && lng <= east && lat >= south && lat <= north;

export class TrafficLights {
  private fixtures?: readonly StreetFixture[];
  private heads: SignalFixture[] = [];
  /** The controllers that were broken in the last frame. */
  private broken: string[] = [];

  /** Those among all that stands there, which only changes with the tiles. */
  private among(fixtures: readonly StreetFixture[]): readonly SignalFixture[] {
    if (fixtures !== this.fixtures) {
      this.fixtures = fixtures;
      this.heads = fixtures.filter(
        (fixture) => fixture.kind === 'signal' || fixture.kind === 'pedestrian-signal',
      );
    }
    return this.heads;
  }

  /**
   * The light a click is on, for vehicles or for people, and whether right `on` it; none where the
   * streetlight there (`lampAt`) is nearer.
   */
  under(
    fixtures: readonly StreetFixture[],
    point: Point,
    sight: Sight,
    finger: boolean,
    lampAt: () => LampFixture | undefined,
  ): { signal: SignalFixture; on: boolean } | undefined {
    let least = Math.min(finger ? REACH.finger : REACH.mouse, REACH.meters / sight.meters),
      signal: SignalFixture | undefined;
    for (const head of this.among(fixtures)) {
      if (head.kind === 'pedestrian-signal' && !sight.walk) continue;
      const off = away(point, stampOf(head), head.base, sight);
      if (off > least || (signal && off === least)) continue;
      least = off;
      signal = head;
    }
    if (!signal) return undefined;
    const lamp = least ? lampAt() : undefined;
    if (lamp) {
      const [kind, at] =
        lamp.style === 'lantern'
          ? (['lantern', lamp.base] as const)
          : (['lamp', lamp.tip] as const);
      if (away(point, kind, at, sight) < least) return undefined;
    }
    return { signal, on: least === 0 };
  }

  /** Where the lights in view are that blink, one place for each controller. */
  faults(
    fixtures: readonly StreetFixture[],
    offsets: SignalOffsets,
    clock: number,
    bounds: LngLatBounds,
  ): Surroundings['faults'] {
    return Object.entries(offsets).flatMap(([name, shift]) =>
      isBroken(shift, clock)
        ? this.places([name], fixtures, bounds).map(([lng, lat]) => ({
            lng,
            lat,
            lit: litSince(shift.broken! - clock),
          }))
        : [],
    );
  }
  /** Where those in view are that have come to work again since the last frame. */
  mended(
    fixtures: readonly StreetFixture[],
    offsets: SignalOffsets,
    clock: number,
    bounds: LngLatBounds,
  ): Point[] {
    const before = this.broken;
    this.broken = Object.keys(offsets).filter((name) => isBroken(offsets[name], clock));
    const mended = before.filter((name) => offsets[name] && !this.broken.includes(name));
    return this.places(mended, fixtures, bounds);
  }
  /** Nobody knows of them any more. */
  clear() {
    this.broken = [];
  }
  private places(names: string[], fixtures: readonly StreetFixture[], bounds: LngLatBounds) {
    return names.flatMap((name) => {
      const head = this.among(fixtures).find(
        (head) => nameOf(head) === name && within(bounds, head.base),
      );
      return head ? [head.base] : [];
    });
  }
}

/** Its housing lights up, or two brackets beside it from where it is only a mark. */
export const pressed = (signal: SignalFixture): Touch => ({
  at: signal.base,
  seconds: PRESSED.seconds,
  layer: 'over',
  key: 'signal',
  draw({ wide, mark }) {
    const rows = rowsOf(stampOf(signal), stampSize(wide));
    const middle = Math.max(...rows.map((row) => row.length)) >> 1;
    const lit = (glyph: string, across: number, down: number) =>
      mark(glyph, across, down, PRESSED.color, true);
    if (!middle) {
      lit('(', -1, 0);
      lit(')', 1, 0);
      return;
    }
    rows.forEach((row, y) =>
      [...row].forEach((glyph, x) => {
        // Its lenses go on showing what they do.
        if (glyph === ' ' || (x === middle && '@.i'.includes(glyph))) return;
        lit(glyph, x - middle, y - rows.length + 1);
      }),
    );
  },
});
