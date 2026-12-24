/**
 * The wire of a line that came down (storm/cuts.ts), seen from above: it lies in a loose curve along
 * the side of its street, from the pole out toward the road. It whips about as it falls and jerks
 * whenever it spits; sparks run down it to its end, which glows. The crew hauls it in.
 */
import { localMetricProjection } from '@atlas/shared';
import { SHIFT } from '../life/line-repair';
import { sample } from '../life/random';
import type { FallenWire, Outage } from '../power/outage';
import type { StreetTile } from '../power/block';
import { between, faded } from '../touch/ink';
import type { LiveTouch, Pen } from '../touch/touches';
import type { Sight, SightScene } from './sights';
import { along, stretches, type Meters } from './street';

type LngLat = readonly [number, number];

export const WIRE = {
  /** How long it is, m, and where the street ends sooner; and how far out from the pole its curve goes, as a share of the way to the middle of the street, but so many m at least and at most. */
  length: [10, 13],
  least: 6,
  out: { share: 0.75, least: 2.6, most: 3.8 },
  /** From this zoom on. */
  zoom: 17.8,
  /** As it falls it swings so many m to either side at first, so many times a second, and is still after so long, s. */
  whip: { reach: 3.6, rate: 1.7, seconds: 1.9 },
  /** How far it jerks when it spits, m, and for how long, s. */
  jerk: { reach: 0.9, rate: 7, seconds: 0.55 },
  /** A spark runs down it so fast, m/s, so many characters long, and then flies off its end for so long, s, so far, m. */
  runs: 24,
  tail: 4,
  burst: { seconds: 0.6, sparks: 9, reach: 2.6 },
  /** How often its end takes another shape, times a second (at most two of those are brighter), and how far it lights the ground in the dark, m. */
  flickers: 4,
  glow: 2.7,
  /** The crew takes it in between these moments, s after the truck stopped, in so many pulls. */
  hauled: { from: SHIFT.up, to: SHIFT.folds - 1.5, pulls: 7 },
  /** It is gone so soon if the light comes back without them, s. */
  gone: 0.8,
} as const;

const COPPER = { day: 0xff4a1c, night: 0xf2683a } as const;
const BLUE = [0xffffff, 0xbfe4ff, 0x74b6ff, 0x3f78d8] as const;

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

/**
 * The points of the wire, m east and south of its pole, as far as a `share` of it; `aside` pushes it
 * off its way toward its end.
 */
export function curveOf(
  { toward, way, length, street }: FallenWire,
  seed: number,
  share: number,
  aside: number,
): Meters[] {
  const { least, most, share: part } = WIRE.out;
  const wide = Math.min(most, Math.max(least, part * street));
  const lean = 0.35 + 0.25 * sample(seed, 0, 42);
  // Which way is out onto the street, with the way along it to the left or to the right.
  const turn = Math.sign(toward[0] * way[0]![1] - toward[1] * way[0]![0]) || 1;
  const count = Math.max(2, Math.ceil((length * share) / 0.3));
  return Array.from({ length: count + 1 }, (_, i) => {
    const s = (share * i) / count;
    // Out into the street, back to the kerb, and out again: its end curls a little.
    const curl = 0.5 - 0.5 * Math.cos(2 * Math.PI * Math.min(1, s / 0.62));
    const end = Math.max(0, (s - 0.62) / 0.38);
    const kerb = 0.35 * Math.min(1, s / 0.12);
    const off = wide * (kerb + 0.45 * curl + lean * end ** 1.4) + aside * s ** 1.6 - street;
    const on = length * (0.92 * s - 0.05 * Math.sin(4 * Math.PI * s));
    const k = Math.min(way.length - 2, Math.max(0, Math.floor(on)));
    const [a, b] = [way[k]!, way[k + 1]!];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const long = Math.hypot(dx, dy) || 1;
    return [
      a[0] + dx * (on - k) - (turn * dy * off) / long,
      a[1] + dy * (on - k) + (turn * dx * off) / long,
    ];
  });
}

export type Stroke = { glyph: string; col: number; row: number };
/** A thin line through points, a character for each it goes through, as it leans there. */
export function strokes(points: readonly Meters[], wide: number, tall: number): Stroke[] {
  type Cell = { col: number; row: number; from: number; to: number };
  const cells: Cell[] = [];
  points.forEach(([east, south], i) => {
    const [col, row] = [Math.round(east / wide), Math.round(south / tall)];
    const last = cells.at(-1);
    if (last?.col === col && last.row === row) last.to = i;
    else cells.push({ col, row, from: i, to: i });
  });
  // Round a corner it goes straight from one to the next.
  for (let i = 1; i < cells.length - 1; i++) {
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

/** How much of it still lies there, `worked` s after the truck stopped, if it has: they take it in pull by pull. */
export function lying(worked: number | undefined): number {
  if (worked === undefined) return 1;
  const { from, to, pulls } = WIRE.hauled;
  const at = (Math.min(1, Math.max(0, (worked - from) / (to - from))) * pulls) % (pulls + 1);
  const pull = Math.floor(at);
  return Math.max(0, 1 - (pull + Math.min(1, 2.5 * (at - pull))) / pulls);
}

/** What is known of it at a frame, besides how it lies. */
type Now = {
  /** Seconds since it fell, and since it last spat, if it has. */
  fell: number;
  spat: number;
  share: number;
  /** They are at it: it has no power any more. */
  dead: boolean;
};

const draw =
  (wire: FallenWire, seed: number, { fell, spat, share, dead }: Now) =>
  ({ wide, tall, night, mark }: Pen) => {
    const { whip, jerk, runs, tail, burst, flickers, glow } = WIRE;
    const swing = (reach: number, rate: number, age: number, seconds: number) =>
      age < seconds ? reach * (1 - age / seconds) ** 2 * Math.sin(2 * Math.PI * rate * age) : 0;
    const aside =
      swing(whip.reach, whip.rate, fell, whip.seconds) +
      (dead ? 0 : swing(jerk.reach, jerk.rate, spat, jerk.seconds));
    const points = curveOf(wire, seed, share, aside);
    const line = strokes(points, wide, tall);
    const end = points.at(-1)!;
    const [ex, ey] = [end[0] / wide, end[1] / tall];
    const dark = night >= 0.5;
    if (dark && !dead) {
      // The ground round its end is lit by it.
      const [across, down] = [Math.ceil(glow / wide), Math.ceil(glow / tall)];
      const bright = spat < 1 ? 2 : 3;
      for (let y = -down; y <= down; y++)
        for (let x = -across; x <= across; x++) {
          const far = Math.hypot(x * wide, y * tall) / glow;
          if (far >= 1 || (x + y) % 2) continue;
          mark(far < 0.55 ? ':' : '.', ex + x, ey + y, faded(BLUE[bright], far < 0.55 ? 0 : 1), true); // prettier-ignore
        }
    }
    // Nothing right beside it, or it would be lost among the waves and the marks of the road.
    for (const { col, row } of line.slice(1))
      for (const side of [col - 1, col + 1]) if (side || row) mark(' ', side, row, 0);
    // The head of the spark that runs down it, in characters from the pole.
    const at = dead ? -1 : Math.floor((spat * runs * line.length) / wire.length);
    line.forEach(({ glyph, col, row }, i) => {
      if (!i) return;
      const behind = at - i;
      if (behind >= 0 && behind < tail && at < line.length + tail)
        mark(behind ? glyph : '*', col, row, BLUE[Math.min(2, behind)]!, true);
      else mark(glyph, col, row, dark ? COPPER.night : COPPER.day, dark);
    });
    if (dead) return;
    const flown = (spat - wire.length / runs) / burst.seconds;
    if (flown >= 0 && flown < 1)
      for (let i = 0; i < burst.sparks; i++) {
        const way = ((i + sample(seed, i, 43)) / burst.sparks) * 2 * Math.PI;
        const off = Math.max(burst.reach, 3 * wide) * (0.35 + 0.65 * sample(seed, i, 44)) * Math.sqrt(flown); // prettier-ignore
        const step = Math.min(2, Math.floor(flown * 3));
        mark('*+.'[step]!, ex + (Math.cos(way) * off) / wide, ey + (Math.sin(way) * off) / tall, BLUE[step + 1]!, true); // prettier-ignore
      }
    // It never quite goes out, and never keeps still.
    const shape = Math.floor(sample(seed, Math.floor(fell * flickers), 45) * 4);
    mark('*x+*'[shape]!, ex, ey, BLUE[shape === 0 ? 0 : 1], true);
    for (const side of [-1, 1])
      if (sample(seed, Math.floor(fell * flickers), 46 + side) < 0.6)
        mark(side < 0 ? '<' : '>', ex + side, ey, BLUE[2], true);
  };

export class Wire implements Sight {
  /** Since when the crew is at it, by Life's clock, s, and at which line. */
  private worked: { id: number; since: number } | undefined;

  step({ now, time, camera, bounds, outage }: SightScene): readonly LiveTouch[] {
    const fault = outage?.fault;
    if (!fault?.wire) {
      this.worked = undefined;
      return [];
    }
    if (fault.tended && this.worked?.id !== outage!.id)
      this.worked = { id: outage!.id, since: time };
    const { at, wire } = fault;
    const share = lyingStill(outage!, now, this.worked?.id === outage!.id ? time - this.worked.since : undefined); // prettier-ignore
    if (share <= 0.03 || camera.zoom < WIRE.zoom || !inView(at, bounds)) return [];
    const { since, spat = since } = fault;
    const fell = Math.max(0, now - since) / 1000;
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
          spat: (now - spat) / 1000,
          share,
          dead: !!fault.tended || outage!.back !== undefined,
        }),
      },
    ];
  }
  clear() {
    this.worked = undefined;
  }
}

/** How much of it lies there: less and less as they take it in, and nothing once the light is back. */
function lyingStill({ back }: Outage, now: number, worked: number | undefined) {
  const left = back === undefined ? 1 : 1 - (now - back) / (1000 * WIRE.gone);
  return Math.min(left, lying(worked));
}
/** Whether any of it may be there: that much, in degrees, is more than it is long. */
const inView = ([lng, lat]: LngLat, [west, south, east, north]: SightScene['bounds']) =>
  lng > west - 2e-4 && lng < east + 2e-4 && lat > south - 2e-4 && lat < north + 2e-4;
