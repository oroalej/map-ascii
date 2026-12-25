/**
 * Traffic lights as the visitor finds and clicks them (SPEC.md §4 "Taps"): which one a click is on,
 * how it shows that before its junction answers (life/signal-taps.ts), where those are that have
 * broken down, and the sparks that jump from them.
 */
import { STAMPS, stampSize, type StampKind } from '../drawings/furniture';
import { sample } from '../life/exhaust';
import type { StreetFixture } from '../life/fixtures';
import type { LngLatBounds } from '../life/procession';
import {
  isBlinking,
  isBroken,
  litSince,
  signalIdentity,
  type SignalOffsets,
} from '../life/signals';
import type { LampFixture } from '../power/lamps';
import type { Surroundings } from '../surroundings';
import { between, easeOut } from './ink';
import type { Touch } from './touches';

export type SignalFixture = Extract<StreetFixture, { kind: 'signal' | 'pedestrian-signal' }>;
type Point = readonly [number, number];

/** How far beside its drawing a click may still be: CSS px, and m. A finger is not as sure as a mouse. */
const REACH = { mouse: 10, finger: 20, meters: 12 } as const;
/** How long a clicked one shows it, s, and in what. */
const PRESSED = { seconds: 0.3, color: 0xffffff } as const;
/** What jumps from one that breaks, and now and then from one that is broken. */
export const SPARKS = {
  /** So many at once, the last so long after the first, s; and of the odd ones. */
  burst: [16, 0.8],
  odd: [5, 0.3],
  /** How long each flies, s, and how far, m; from far out as if a character covered this much. */
  flies: [0.5, 1.1],
  far: [1.2, 4],
  least: 0.9,
  /**
   * One goes from the first of these to the last, and dies on the road: an electric blue, which
   * nothing in the visitor's flashlight has, and then the glow of hot metal.
   */
  turns: "***''.",
  colors: [0xe4f6ff, 0x8fdcff, 0x5cb8ff, 0xffa030, 0xff6a24, 0xc84420],
  /** Every so many s, by the shared clock, a broken one may have an odd one; how often it does. */
  every: 2.5,
  often: 0.7,
} as const;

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
  /** The last moment for an odd spark (`SPARKS.every`). */
  private sparked = 0;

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
      isBlinking(shift, clock)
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
  /** The odd sparks of this moment, from those in view that are broken; asked again, there are none. */
  crackles(
    fixtures: readonly StreetFixture[],
    offsets: SignalOffsets,
    clock: number,
    bounds: LngLatBounds,
  ): Touch[] {
    const moment = Math.floor(clock / SPARKS.every);
    if (moment === this.sparked) return [];
    this.sparked = moment;
    return Object.keys(offsets).flatMap((name) => {
      if (!isBlinking(offsets[name], clock)) return [];
      const heads = this.among(fixtures).filter(
        (head) => head.kind === 'signal' && nameOf(head) === name && within(bounds, head.base),
      );
      const chance = (tag: number) => sample(heads[0]!.seed, moment, tag);
      if (!heads.length || chance(1) > SPARKS.often) return [];
      return [sparks(heads[Math.floor(chance(2) * heads.length)]!.base, chance, SPARKS.odd)];
    });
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

/** They jump from its lens every way, slow down, and go out where they land. */
export const sparks = (
  at: Point,
  chance: (tag: number) => number,
  [count, spread]: readonly [number, number] = SPARKS.burst,
): Touch => ({
  at,
  seconds: spread + SPARKS.flies[1],
  layer: 'over',
  draw({ age, wide, tall, mark }) {
    const { turns, colors, flies, far, least } = SPARKS;
    // It stands on its place, so its lens is so many rows above it.
    const lens = [-3, -1, 0, 0][stampSize(wide)]!;
    for (let i = 0; i < count; i++) {
      const own = (tag: number) => chance(10 + 4 * i + tag);
      const t = (age - spread * own(0) ** 2) / between(flies, own(1));
      if (t < 0 || t >= 1) continue;
      const turn = (2 * Math.PI * (i * 5 + own(2))) / count;
      const out = (between(far, own(3)) * easeOut(t)) / Math.min(wide, least);
      const step = Math.floor(turns.length * t);
      const [across, down] = [Math.cos(turn) * out, (Math.sin(turn) * out * wide) / tall];
      mark(turns[step]!, across, down + lens * (1 - t * t), colors[step]!, true);
    }
  },
});
