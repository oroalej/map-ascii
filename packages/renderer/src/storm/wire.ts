/**
 * The wire of a line that came down (storm/cuts.ts), seen from above: it lies in a loose curve along
 * the side of its street, from the pole out toward the road. Now and then it jerks to another side;
 * sparks run down it to its end, which glows (sparks.ts has it burst). The crew hauls it in.
 */
import { localMetricProjection } from '@atlas/shared';
import { SHIFT } from '../life/line-repair';
import { sample } from '../life/random';
import type { Burst, FallenWire, Outage } from '../power/outage';
import type { StreetTile } from '../power/block';
import { between, easeOut } from '../touch/ink';
import type { LiveTouch, Pen } from '../touch/touches';
import type { Sight, SightScene } from './sights';
import { along, inView, stretches, type Meters } from './street';

type LngLat = readonly [number, number];

export const WIRE = {
  /** How long it is, m, and where the street ends sooner; and how far out from the pole its curve goes, as a share of the way to the middle of the street, but so many m at least and at most. */
  length: [10, 13],
  least: 6,
  out: { share: 0.75, least: 2.6, most: 3.8 },
  /** From this zoom on. */
  zoom: 17.8,
  /** It falls for so many seconds, its loose end first and the rest of it so much later, hits the street, and slides on for the last share of its way. */
  falls: { seconds: 0.62, after: 0.15, slides: 0.12, rests: 0.3 },
  /** A strike at its end throws it to its other side, so far off its way at most, m, and as slowly as a heavy cable goes. */
  jerk: 1.8,
  thrown: { seconds: 0.45, after: 0.2 },
  /** A spark runs down it so fast, m/s, so many characters long. */
  runs: 24,
  tail: 4,
  /** How far its end lights the ground in the dark, m, once it lies still. */
  glow: 2.7,
  /** The crew takes it in between these moments, s after the truck stopped, in so many pulls. */
  hauled: { from: SHIFT.up, to: SHIFT.folds - 1.5, pulls: 7 },
  /** It is gone so soon if the light comes back without them, s. */
  gone: 0.8,
} as const;

/** That much, in degrees, is more than it is long. */
const BESIDE = 2e-4;
/** What burns with electricity, from white hot on. */
export const BLUE = [0xffffff, 0xbfe4ff, 0x74b6ff, 0x3f78d8] as const;
const COPPER = { day: 0xff4a1c, night: 0xf2683a } as const;
/** Its light on the ground, so dark that it may come and go: that flashes nowhere. */
const SHINE = [0x2d56a4, 0x1f3c72] as const;

/**
 * How the wire of the pole at `at` lies: on from the crew's truck, which stops short of it
 * (life/line-repair.ts), if the street goes on far enough there.
 */
export function fallen(
  at: LngLat,
  street: LngLat,
  seed: number,
  tiles: readonly StreetTile[],
): FallenWire {
  const [x, north] = localMetricProjection(at).to(street);
  const middle: Meters = [x, -north];
  const far = Math.max(1e-6, Math.hypot(...middle));
  const [ox, oy] = [middle[0] / far, middle[1] / far];
  const length = between(WIRE.length, sample(seed, 0, 41));
  const streets = stretches(at, far + length + 5, tiles);
  const [on, back] = ([[-oy, ox], [oy, -ox]] as const).map((way) => along(middle, way, length, streets)) as [Meters[], Meters[]]; // prettier-ignore
  const ahead = on.length > length || on.length >= back.length;
  const way = ahead ? on : back;
  return {
    toward: ahead ? [-oy, ox] : [oy, -ox],
    way: way.length > 1 ? way : [middle, [middle[0] - oy, middle[1] + ox]],
    length: Math.max(WIRE.least, Math.min(length, way.length - 1)),
    street: far,
  };
}

/** How far a part of it, `s` of the way to its end, has come from where it hung to where it lies, 0-1, so many seconds after it tore. */
export function downBy(s: number, fell: number): number {
  const { seconds, after, slides, rests } = WIRE.falls;
  const t = Math.max(0, fell - after * (1 - s));
  if (t < seconds) return (1 - slides) * (t / seconds) ** 2;
  return 1 - slides + slides * easeOut((t - seconds) / rests);
}
/** How far off its way it lies at `s` by now, m at its end: a strike that throws it does so from its end on. */
export function swayAt(burst: Burst | undefined, now: number) {
  if (!burst) return () => 0;
  const { was, sway, since, lit } = burst;
  const { seconds, after } = WIRE.thrown;
  const t = (now - since - (lit[0] ?? 0)) / 1000;
  return (s: number) => between([was, sway], easeOut((t - after * (1 - s)) / seconds));
}

/**
 * The points of the wire, m east and south of its pole, as far as a `share` of it; `aside` pushes it
 * off its way toward its end, and `down` says how far it has fallen.
 */
export function curveOf(
  { toward, way, length, street }: FallenWire,
  seed: number,
  share: number,
  aside: (s: number) => number = () => 0,
  down: (s: number) => number = () => 1,
): Meters[] {
  const { least, most, share: part } = WIRE.out;
  const wide = Math.min(most, Math.max(least, part * street));
  const lean = 0.35 + 0.25 * sample(seed, 0, 42);
  // Which way is out onto the street, with the way along it to the left or to the right.
  const turn = Math.sign(toward[0] * way[0]![1] - toward[1] * way[0]![0]) || 1;
  const count = Math.max(2, Math.ceil((length * share) / 0.15));
  return Array.from({ length: count + 1 }, (_, i) => {
    const s = (share * i) / count;
    // Out into the street, back to the kerb, and out again: its end curls a little.
    const curl = 0.5 - 0.5 * Math.cos(2 * Math.PI * Math.min(1, s / 0.62));
    const end = Math.max(0, (s - 0.62) / 0.38);
    const kerb = 0.35 * Math.min(1, s / 0.12);
    const off = wide * (kerb + 0.45 * curl + lean * end ** 1.4) + aside(s) * s ** 1.6 - street;
    const on = length * (0.92 * s - 0.05 * Math.sin(4 * Math.PI * s));
    const k = Math.min(way.length - 2, Math.max(0, Math.floor(on)));
    const [a, b] = [way[k]!, way[k + 1]!];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const long = Math.hypot(dx, dy) || 1;
    // It hung straight along the street.
    const fallen = down(s);
    return [
      between([toward[0] * on, a[0] + dx * (on - k) - (turn * dy * off) / long], fallen),
      between([toward[1] * on, a[1] + dy * (on - k) + (turn * dx * off) / long], fallen),
    ];
  });
}

export type Stroke = { glyph: string; col: number; row: number };
/** A thin line through points, a character for each it goes through, as it leans there; `whole`, at corners as well, which come and go as it moves. */
export function strokes(
  points: readonly Meters[],
  wide: number,
  tall: number,
  whole = false,
): Stroke[] {
  type Cell = { col: number; row: number; from: number; to: number };
  const cells: Cell[] = [];
  points.forEach(([east, south], i) => {
    const [col, row] = [Math.round(east / wide), Math.round(south / tall)];
    const last = cells.at(-1);
    if (last?.col === col && last.row === row) last.to = i;
    else cells.push({ col, row, from: i, to: i });
  });
  // Round a corner it goes straight from one to the next.
  for (let i = whole ? Infinity : 1; i < cells.length - 1; i++) {
    const [a, b] = [cells[i - 1]!, cells[i + 1]!];
    if (Math.abs(a.col - b.col) === 1 && Math.abs(a.row - b.row) === 1) cells.splice(i, 1);
  }
  return cells.map(({ col, row, from, to }) => {
    const [a, b] = [points[Math.max(0, from - 1)]!, points[Math.min(points.length - 1, to + 1)]!];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const steep = Math.abs(dy) / Math.max(1e-6, Math.abs(dx));
    const glyph = steep < 0.55 ? '-' : steep > 3.2 ? '|' : dx * dy < 0 ? '/' : '\\';
    return { glyph, col, row };
  });
}

/** Every place it goes over as it falls. */
export function sweeps(wire: FallenWire, seed: number, wide: number, tall: number) {
  const places = new Set<string>();
  for (let fell = 0; fell < 1.4; fell += 0.05)
    for (const { col, row } of strokes(
      curveOf(wire, seed, 1, undefined, (s) => downBy(s, fell)),
      wide,
      tall,
      true,
    ))
      // prettier-ignore
      places.add(`${col},${row}`);
  return places;
}

/** How much of it still lies there, `worked` s after the truck stopped, if it has: they take it in pull by pull. */
export function lying(worked: number | undefined): number {
  if (worked === undefined) return 1;
  const { from, to, pulls } = WIRE.hauled;
  const at = (Math.min(1, Math.max(0, (worked - from) / (to - from))) * pulls) % (pulls + 1);
  const pull = Math.floor(at);
  return Math.max(0, 1 - (pull + easeOut(1.6 * (at - pull))) / pulls);
}

/** What is known of it at a frame, besides how it lies. */
type Now = {
  /** Seconds since it fell, and since the last spark set out down it, if one has. */
  fell: number;
  ran: number;
  /** How far off its way each part of it lies, m at its end. */
  sway: (s: number) => number;
  /** White hot, and then blue, while it is flung about; `BLUE`'s number for that. */
  hot: 1 | 2 | undefined;
  share: number;
  /** They are at it: it has no power any more. */
  dead: boolean;
};

const draw =
  (wire: FallenWire, seed: number, { fell, ran, sway, hot, share, dead }: Now) =>
  ({ wide, tall, night, mark }: Pen) => {
    const { runs, tail, glow } = WIRE;
    const points = curveOf(wire, seed, share, sway, (s) => downBy(s, fell));
    const line = strokes(points, wide, tall, !!hot);
    const [east, south] = points.at(-1)!;
    const [ex, ey] = [east / wide, south / tall];
    const dark = night >= 0.5;
    if (dark && !dead && !hot) {
      // The ground round its end is lit by it.
      const [across, down] = [Math.ceil(glow / wide), Math.ceil(glow / tall)];
      for (let y = -down; y <= down; y++)
        for (let x = -across; x <= across; x++) {
          const far = Math.hypot(x * wide, y * tall) / glow;
          if (far >= 1 || (x + y) % 2) continue;
          mark(far < 0.55 ? ':' : '.', ex + x, ey + y, SHINE[far < 0.55 ? 0 : 1], true);
        }
    }
    // Nothing right beside it, or it would be lost among the waves and the marks of the road.
    // On its way it goes over them, or they would flash.
    for (const { col, row } of hot ? [] : line.slice(1))
      for (const side of [col - 1, col + 1]) if (side || row) mark(' ', side, row, 0);
    // The head of the spark that runs down it, in characters from the pole.
    const at = dead ? -1 : Math.floor((ran * runs * line.length) / wire.length);
    line.forEach(({ glyph, col, row }, i) => {
      if (!i) return;
      const behind = at - i;
      if (behind >= 0 && behind < tail && at < line.length + tail)
        mark(behind ? glyph : '*', col, row, BLUE[Math.min(2, behind)]!, true);
      else if (hot) mark(glyph, col, row, BLUE[hot], true);
      else mark(glyph, col, row, dark ? COPPER.night : COPPER.day, dark);
    });
    // It never quite goes out.
    if (!dead) mark('*', ex, ey, BLUE[1], true);
  };

export class Wire implements Sight {
  /** For how long the crew has been at which line, s, and when that was last counted, by Life's clock. */
  private worked: { id: number; seconds: number; at: number } | undefined;

  step({ now, time, camera, bounds, outage }: SightScene): readonly LiveTouch[] {
    const fault = outage?.fault;
    if (!fault?.wire) {
      this.worked = undefined;
      return [];
    }
    if (this.worked?.id !== outage!.id)
      this.worked = fault.tended ? { id: outage!.id, seconds: 0, at: time } : undefined;
    if (this.worked) {
      // Should they have to leave, it stays as it is.
      if (fault.tended) this.worked.seconds += time - this.worked.at;
      this.worked.at = time;
    }
    const { at, wire } = fault;
    const share = lyingStill(outage!, now, this.worked?.seconds);
    if (share <= 0.03 || camera.zoom < WIRE.zoom || !inView(at, bounds, BESIDE)) return [];
    const { since, burst } = fault;
    const fell = Math.max(0, now - since) / 1000;
    const dead = !!fault.tended || outage!.back !== undefined;
    return [
      {
        id: 0,
        at,
        age: fell,
        seconds: Infinity,
        layer: 'flood',
        under: true,
        draw: draw(wire, outage!.id, {
          fell,
          ran: burst?.kind === 'run' ? (now - burst.since) / 1000 : Infinity,
          sway: swayAt(burst, now),
          hot: dead ? undefined : hotNow(fell, burst, now),
          share,
          dead,
        }),
      },
    ];
  }
  clear() {
    this.worked = undefined;
  }
}

/** How hot it is: only what moves shines, and it dies down as it comes to rest. */
function hotNow(fell: number, burst: Burst | undefined, now: number) {
  const { falls, thrown } = WIRE;
  const flung = burst && burst.was !== burst.sway ? (now - burst.since) / 1000 : Infinity;
  if (fell < falls.after + falls.seconds || flung < thrown.after) return 1;
  return fell < falls.after + falls.seconds + falls.rests || flung < thrown.after + thrown.seconds
    ? 2
    : undefined;
}
/** How much of it lies there: less and less as they take it in, and nothing once the light is back. */
function lyingStill({ back }: Outage, now: number, worked: number | undefined) {
  const left = back === undefined ? 1 : 1 - (now - back) / (1000 * WIRE.gone);
  return Math.min(left, lying(worked));
}
