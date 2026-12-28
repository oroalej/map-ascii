/**
 * What is under a roof on columns (layout.ts), as lines and flat pieces: the columns and the band round
 * its edge, the pumps of a gas station, and the floor, lanes, rings and benches of a covered court. How far
 * apart things are is as such places are built; which of these courts has benches nobody looked up.
 */
import type { Spot, Uprights } from '../drawings/upright';
import { Raised } from '../raster/raised-records';
import type { East, Plot, Roof } from './layout';
import type { StandPicture } from './pictures';

export const COLUMNS = {
  /** How far in from the edge they stand, how far apart at most, and what is too short for one of its own, m. */
  inset: 0.45,
  apart: 6,
  walk: 4,
  least: 2.4,
  ink: 0xb9c2cf,
  /** How high the band round the edge is, m, by what it is of. */
  band: { truss: 1, board: 0.8 },
} as const;
export const COURT = {
  /** A full one, and how small one may be, m; and what is left free round it. */
  full: [28, 15],
  least: [11, 7],
  round: 1.2,
  /** Under the ring: how long and wide the lane is, m, on a full court; and how high a ring is, always. */
  lane: [5.8, 4.9],
  ring: 3.05,
  /** The post behind the line, how far its arm brings the board in, and the board, m. */
  post: 0.8,
  board: [1.2, 1.8, 1.05],
  /** Benches: how much room they need beside it, how many rows, how deep and high each is, m. */
  benches: { room: 2.6, rows: 3, deep: 0.8, high: 0.45 },
  floors: [0x3f8f5c, 0x3f77b0, 0x9a5a3c],
  lanes: [0xc9563a, 0xd9a23c, 0x3f77b0],
  line: 0xf2f2e6,
  steel: 0xd8a24a,
  rim: 0xff7a30,
} as const;
/**
 * The lamps under a roof: so far apart and so far below it, m; and how light a court is by them, and
 * how much of its color is left by night without them.
 */
export const LAMPS = { apart: { court: 9, fuel: 5 }, below: 0.6, floor: 0.8, off: 0.45 } as const;
/** What light there is under a roof: the day's, that of its lamps, or none. */
export type Under = 'day' | 'lamps' | 'dark';
const dimmed = (ink: number, by: number) =>
  [16, 8, 0].reduce((sum, at) => sum | (Math.round(((ink >> at) & 255) * by) << at), 0);
export const STATION = {
  /** From a row of pumps to the next, and from a pump to the next along it, m. */
  rows: 8,
  every: 8.5,
  /** Its curb, m, and a pump on it: how far off its middle, how wide, deep and high. */
  curb: [4.6, 1.1, 0.15],
  pump: [1.2, 0.9, 0.5, 1.6],
  /** From how wide a roof on there are two rows, m. */
  wide: 15,
  paints: [0xff5a48, 0x4f8fe8, 0xf2c23c, 0x48b870],
  board: 0xf4f0e2,
} as const;

type List = Uprights<StandPicture>;
type Put = (along: number, across: number, high?: number) => Spot;
export const spotsOf =
  (list: List, plot: Plot): Put =>
  (along, across, high = 0) =>
    list.at(plot.at(along, across), high);

/** The court that fits under a roof: half as long and as wide as it is, m. */
export function courtOf({ kind, half }: Pick<Roof, 'kind' | 'half'>): East | undefined {
  if (kind !== Raised.court) return undefined;
  const { full, least, round } = COURT;
  const long = Math.min(full[0], 2 * (half[0] - round));
  const wide = Math.min(full[1], 2 * (half[1] - round), long * 0.62);
  return long >= least[0] && wide >= least[1] ? [long / 2, wide / 2] : undefined;
}
/** The rows of benches beside it, m across from its middle, from the lowest up; none without room. */
export function benchesOf(roof: Pick<Roof, 'kind' | 'half'>): readonly number[] {
  const court = courtOf(roof);
  const { room, rows, deep } = COURT.benches;
  if (!court || roof.half[1] - court[1] < room + COURT.round) return [];
  return Array.from({ length: rows }, (_, i) => court[1] + COURT.round + (i + 0.5) * deep);
}

/** Where the pumps of a gas station are, m along it and across: a curb each. */
export function pumpsOf({ kind, half }: Pick<Roof, 'kind' | 'half'>): readonly East[] {
  if (kind !== Raised.fuel) return [];
  const { rows, every, wide } = STATION;
  const across = 2 * half[1] >= wide ? [-rows / 2, rows / 2] : [0];
  const many = Math.max(1, Math.floor((2 * half[0] - 2) / every));
  return across.flatMap((y) =>
    Array.from({ length: many }, (_, i): East => [(i - (many - 1) / 2) * every, y]),
  );
}

/** Where the lamps under it hang, m along it and across: over a court or the pumps; no other roof has any. */
export function lampsUnder(roof: Pick<Roof, 'kind' | 'half'>): readonly East[] {
  const court = courtOf(roof);
  if (!court && roof.kind !== Raised.fuel) return [];
  const pitch = court ? LAMPS.apart.court : LAMPS.apart.fuel;
  const row = (half: number) => {
    const many = Math.max(1, Math.round((2 * half) / pitch));
    return Array.from({ length: many }, (_, i) => ((i + 0.5) / many - 0.5) * 2 * half);
  };
  const [long, wide] = court ?? roof.half;
  return row(long).flatMap((x) => row(wide).map((y): East => [x, y]));
}

/** Where its columns stand, m along it and across. */
export function columnsUnder(roof: Pick<Roof, 'kind' | 'half' | 'corners'>): readonly East[] {
  // Those of a gas station stand between its pumps, so nobody has to drive round them.
  if (roof.kind === Raised.fuel) {
    const { every, curb } = STATION;
    const pumps = pumpsOf(roof),
      many = new Set(pumps.map(([x]) => x)).size;
    const out = Math.min(every / 2, roof.half[0] - 0.6);
    if (many === 1)
      return pumps.flatMap(([x, y]) => [-1, 1].map((way): East => [x + way * Math.min(out, curb[0] / 2 + 0.5), y])); // prettier-ignore
    return pumps.filter(([x]) => x < roof.half[0] - every / 2 - 0.6).map(([x, y]) => [x + every / 2, y]); // prettier-ignore
  }
  const { inset, apart, walk, least } = COLUMNS;
  const { corners } = roof;
  const most = roof.kind === Raised.walk ? walk : apart;
  const turn = Math.sign(area(corners)) || 1;
  const out: East[] = [];
  const add = (at: East) => {
    if (!out.some(([x, y]) => Math.hypot(at[0] - x, at[1] - y) < least / 2)) out.push(at);
  };
  corners.forEach((a, i) => {
    const b = corners[(i + 1) % corners.length]!;
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]],
      long = Math.hypot(dx, dy);
    if (long < least) return;
    const [x, y] = [dx / long, dy / long];
    const many = Math.max(1, Math.ceil((long - 2 * inset) / most));
    for (let one = 0; one <= many; one++) {
      const on = inset + ((long - 2 * inset) * one) / many;
      add([a[0] + x * on - y * turn * inset, a[1] + y * on + x * turn * inset]);
    }
  });
  return out;
}
const area = (ring: readonly East[]) =>
  ring.reduce((sum, [x, y], i) => {
    const [nx, ny] = ring[(i + 1) % ring.length]!;
    return sum + (x * ny - nx * y) / 2;
  }, 0);

/** All that stands under it, in `list`, and what is painted on its floor, in `flat`, in its `light`. */
export function raiseRoof(list: List, flat: List, roof: Roof, powered: boolean, light: Under) {
  const { kind, plot, high, corners } = roof;
  const put = spotsOf(list, plot);
  for (const [x, y] of columnsUnder(roof))
    list.line(put(x, y), put(x, y, high - 0.1), { ink: COLUMNS.ink, thick: true });
  const fuel = kind === Raised.fuel;
  const band = kind === Raised.walk ? 0 : fuel ? COLUMNS.band.board : COLUMNS.band.truss;
  if (band)
    corners.forEach((a, i) => {
      const b = corners[(i + 1) % corners.length]!;
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1) return;
      const [from, to] = [put(...a, high - band), put(...b, high - band)];
      list.sheet(from, to, put(...a, high), {
        front: fuel ? 'fascia' : 'truss',
        every: 3,
        ...(fuel && { ink: STATION.board, lit: powered ? 0.9 : 0 }),
      });
    });
  if (fuel) raisePumps(list, roof, powered);
  const court = courtOf(roof);
  if (court) raiseCourt(list, flat, roof, court, light);
  for (const at of lampsUnder(roof))
    list.stamp(put(...at, high - LAMPS.below), 'lamp', { on: light === 'lamps' ? 1 : -1 });
}

function raisePumps(list: List, roof: Roof, powered: boolean) {
  const put = spotsOf(list, roof.plot);
  const { curb, pump, paints } = STATION;
  const [long, wide, up] = curb,
    [off, broad, deep, tall] = pump;
  const ink = paints[roof.own % paints.length]!;
  for (const [x, y] of pumpsOf(roof)) {
    list.sheet(put(x - long / 2, y - wide / 2, up), put(x + long / 2, y - wide / 2, up), put(x - long / 2, y + wide / 2, up), { front: 'curb', every: 3 }); // prettier-ignore
    for (const way of [-1, 1]) {
      const at = x + way * off;
      for (const side of [-1, 1]) {
        const [from, to] = [at + (side * broad) / 2, at - (side * broad) / 2];
        const by = y + (side * deep) / 2;
        list.sheet(put(from, by, up), put(to, by, up), put(from, by, up + tall), { front: 'pump', ink, lit: powered ? 1 : 0 }); // prettier-ignore
      }
    }
  }
}

function raiseCourt(list: List, flat: List, roof: Roof, [long, wide]: East, light: Under) {
  const put = spotsOf(list, roof.plot),
    paint = spotsOf(flat, roof.plot);
  const { floors, lanes, line, steel, rim, ring, post, board, round, benches } = COURT;
  const lit = light === 'lamps' ? LAMPS.floor : 0;
  // What nothing shines on has little of its color.
  const seen = (ink: number) => (light === 'dark' ? dimmed(ink, LAMPS.off) : ink);
  const dice = roof.own;
  flat.sheet(paint(-long - round / 2, -wide - round / 2), paint(long + round / 2, -wide - round / 2), paint(-long - round / 2, wide + round / 2), { front: 'floor', every: 5, ink: seen(floors[dice % floors.length]!), lit }); // prettier-ignore
  const share = long / (COURT.full[0] / 2);
  const [deep, broad] = COURT.lane.map((m) => m * share) as [number, number];
  const mark = (from: East, to: East) => flat.line(paint(...from, 0.02), paint(...to, 0.02), { ink: seen(line), lit }); // prettier-ignore
  mark([-long, -wide], [long, -wide]);
  mark([-long, wide], [long, wide]);
  mark([0, -wide], [0, wide]);
  // The ring in its middle.
  const about = 1.8 * share;
  for (let i = 0; i < 8; i++) {
    const [a, b] = [i, i + 1].map((at): East => {
      const turn = (at / 4) * Math.PI;
      return [Math.cos(turn) * about, Math.sin(turn) * about];
    }) as [East, East];
    mark(a, b);
  }
  for (const end of [-1, 1]) {
    const from = end * long,
      to = end * (long - deep);
    mark([from, -wide], [from, wide]);
    flat.sheet(paint(from, -broad / 2, 0.01), paint(to, -broad / 2, 0.01), paint(from, broad / 2, 0.01), { front: 'lane', every: 2, ink: seen(lanes[(dice >> 3) % lanes.length]!), lit }); // prettier-ignore
    mark([to, -broad / 2], [to, broad / 2]);
    // The post stands behind the line, and its arm brings the board over the court.
    const [reach, across, tall] = board;
    const [foot, face] = [from + end * post, from - end * reach];
    list.line(put(foot, 0), put(foot, 0, ring), { ink: seen(steel), thick: true });
    list.line(put(foot, 0, ring), put(face, 0, ring + 0.3), { ink: seen(steel) });
    list.sheet(put(face, -across / 2, ring - 0.15), put(face, across / 2, ring - 0.15), put(face, -across / 2, ring - 0.15 + tall), { front: 'board', lit }); // prettier-ignore
    list.stamp(put(face - end * 0.4, 0, ring), 'ring', { ink: seen(rim), on: -1 });
  }
  benchesOf(roof).forEach((across, i) => {
    const high = benches.high * (i + 1),
      half = benches.deep / 2;
    const [left, right] = [-long * 0.8, long * 0.8];
    list.sheet(put(left, across - half, high), put(right, across - half, high), put(left, across + half, high), { front: 'bench', every: 4, lit }); // prettier-ignore
    list.sheet(put(left, across - half, high - benches.high), put(right, across - half, high - benches.high), put(left, across - half, high), { front: 'boards', every: 4, lit }); // prettier-ignore
  });
}

/** The hose from a pump to the tank it is in. */
export function raiseHose(list: List, roof: Roof, { pump, tank }: { pump: East; tank: East }) {
  const put = spotsOf(list, roof.plot);
  list.line(put(...pump, 1.5), put(...tank, 0.9), { ink: 0x9aa4b4, sag: 0.4, glyph: 0 });
}
