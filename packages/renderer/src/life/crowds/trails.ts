/**
 * The way a crowd takes along the streets: beside the carriageway where there is room, along its
 * edge where walls leave none, on the side that has the fewest streets to cross; and the doors along
 * it, where people come out and go in.
 */
import { clamp, mod, type Point } from '../../math';
import type { CrowdGround } from './ground';
import { pointOn, type Link, type Place, type WayTo } from './streets';

export const TRAILS = {
  /** A way is known every so many m, and corners are rounded over so many m to either side. */
  step: 1.5,
  round: 4.5,
  /** How far off the edge of the carriageway they walk, m, the best first; below 0 is on it. */
  beside: [0.9, 0.5, 1.6, 2.4, -0.45],
  /** A door is no farther than this from the way, m, and they come out so far before the wall. */
  door: 12,
  sill: 0.35,
  /** Doors are looked for every so many m along the way. */
  doors: 7.5,
  /** So much farther than a street is wide they are out in it, m to either side. */
  curb: 0.8,
} as const;

/** Where the way goes across a street, m along it. */
export type Crossing = { from: number; to: number };
export type Trail = {
  xs: Float64Array;
  ys: Float64Array;
  /** How far along each point is, m. */
  along: Float64Array;
  length: number;
  crossings: readonly Crossing[];
  /** Doors by the way, the first first. */
  doors: readonly Door[];
};
/** `main`: on one of the streets that everyone comes out into. */
export type Door = Point & { at: number; main: boolean };

export type Leg = { link: Link; from: number; to: number };

/** The streets from one place to another, one after another. */
export function legsOf(start: Place, { place, steps }: WayTo): Leg[] | undefined {
  const { link, at } = start;
  const same =
    link === place.link ? place.at : link.back === place.link ? link.length - place.at : -1;
  if (same >= 0)
    return same >= at
      ? [{ link, from: at, to: same }]
      : [{ link: link.back, from: link.length - at, to: link.length - same }];
  const ahead = steps.get(link.to),
    behind = steps.get(link.from);
  if (!ahead && !behind) return;
  const forth = (ahead?.left ?? Infinity) + link.length - at <= (behind?.left ?? Infinity) + at;
  const first = forth ? link : link.back,
    legs: Leg[] = [{ link: first, from: forth ? at : link.length - at, to: link.length }];
  for (let corner = first.to; legs.length < 400;) {
    const step = steps.get(corner);
    if (!step) return;
    const last = step.by === place.link || step.by.back === place.link;
    if (last && step.left <= step.by.length) {
      legs.push({ link: step.by, from: 0, to: step.left });
      return legs;
    }
    legs.push({ link: step.by, from: 0, to: step.by.length });
    corner = step.by.to;
  }
  return;
}

/** The streets that leave a corner on the right (1) or left (-1) of whoever goes that way through it. */
function besideTurn(into: Link, on: Link, side: 1 | -1): Link[] {
  const heading = (link: Link, at: number) => {
    const { hx, hy } = pointOn(link, at);
    return Math.atan2(hy, hx);
  };
  const back = heading(into.back, 0),
    out = heading(on, 0),
    turn = 2 * Math.PI;
  const open = mod(side * (back - out), turn);
  return into.to.links.filter((link) => {
    if (link === on || link === into.back) return false;
    const off = mod(side * (heading(link, 0) - out), turn);
    return off > 0.01 && off < open - 0.01;
  });
}

/** The same way back. */
export const backAlong = (legs: readonly Leg[]): Leg[] =>
  legs
    .map(({ link, from, to }) => ({
      link: link.back,
      from: link.length - to,
      to: link.length - from,
    }))
    .reverse();

/**
 * On which side of the street a way goes, and how far off its edge over the `last` metres, the best
 * first, where something stands between.
 */
export type Onto = { side: 1 | -1; past: { last: number; beside: readonly number[] } };

/** `spread`: chooses the side where both are as good, 0 to 1; `onto`: if that matters. */
export function trailAlong(
  legs: readonly Leg[],
  ground: CrowdGround,
  spread: number,
  onto?: Onto,
): Trail | undefined {
  const { step, round, beside, curb } = TRAILS;
  // The middle of the street, and how wide it is.
  const starts: number[] = [];
  let length = 0;
  for (const { from, to } of legs) {
    starts.push(length);
    length += to - from;
  }
  if (length < 4 * step) return;
  let leg = 0;
  const middle = (s: number) => {
    while (leg + 1 < legs.length && s >= starts[leg + 1]!) leg++;
    while (leg > 0 && s < starts[leg]!) leg--;
    const { link, from } = legs[leg]!;
    return { ...pointOn(link, from + s - starts[leg]!), width: link.width, main: link.main };
  };

  // Which side has less to cross; a main street counts twice.
  let side: 1 | -1 = onto?.side ?? (spread < 0.5 ? 1 : -1);
  const joints = legs
    .slice(1)
    .map((on, i) => ({ at: starts[i + 1]!, into: legs[i]!.link, on: on.link }));
  const cost = (way: 1 | -1) =>
    joints.reduce(
      (sum, { into, on }) =>
        besideTurn(into, on, way).reduce((all, l) => all + l.width * (l.main ? 2 : 1), sum),
      0,
    );
  const [right, left] = [cost(1), cost(-1)];
  if (!onto && Math.abs(right - left) > 1) side = right < left ? 1 : -1;

  const count = Math.ceil(length / step) + 1,
    at = (i: number) => (length * i) / (count - 1);
  const mids = Array.from({ length: count }, (_, i) => {
    const s = at(i),
      reach = Math.min(round, s, length - s);
    const taps = [-1, -0.5, 0, 0.5, 1].map((t) => middle(s + t * reach));
    const mean = (of: (p: (typeof taps)[number]) => number) =>
      taps.reduce((sum, p) => sum + of(p), 0) / taps.length;
    const [hx, hy] = [mean((p) => p.hx), mean((p) => p.hy)],
      run = Math.hypot(hx, hy) || 1;
    return {
      ...{ x: mean((p) => p.x), y: mean((p) => p.y), hx: hx / run, hy: hy / run },
      ...{ half: mean((p) => p.width) / 2, main: taps[2]!.main },
    };
  });
  // As far from the street as walls leave room for, with no sudden step aside.
  let offs = mids.map(({ x, y, hx, hy, half }, i) => {
    const past = onto && length - at(i) < onto.past.last ? onto.past.beside : [];
    for (const by of [...past, ...beside]) {
      const off = side * (half + by);
      const lie = ground.at({ x: x - hy * off, y: y + hx * off });
      if (lie === 'open' || lie === 'street') return off;
    }
    return side * (half + beside.at(-1)!);
  });
  for (let pass = 0; pass < 2; pass++)
    offs = offs.map((off, i) => (off + (offs[i - 1] ?? off) + (offs[i + 1] ?? off)) / 3);

  const xs = new Float64Array(count),
    ys = new Float64Array(count),
    along = new Float64Array(count);
  mids.forEach(({ x, y, hx, hy }, i) => {
    xs[i] = x - hy * offs[i]!;
    ys[i] = y + hx * offs[i]!;
    if (i) along[i] = along[i - 1]! + Math.hypot(xs[i] - xs[i - 1]!, ys[i] - ys[i - 1]!);
  });
  /** How far along their own way they are by where the street is `s` m on. */
  const own = (s: number) => {
    const i = clamp((s / length) * (count - 1), 0, count - 1),
      k = Math.min(count - 2, Math.floor(i));
    return along[k]! + (along[k + 1]! - along[k]!) * (i - k);
  };
  const crossings: { from: number; to: number }[] = [];
  for (const { at: s, into, on } of joints) {
    const arms = besideTurn(into, on, side);
    if (!arms.length) continue;
    const half = Math.max(...arms.map((l) => l.width)) / 2 + curb;
    const [from, to] = [own(s - half), own(s + half)];
    const last = crossings.at(-1);
    if (last && from < last.to + 0.5) last.to = to;
    else crossings.push({ from, to });
  }
  const doors: Door[] = [];
  const every = Math.max(1, Math.round(TRAILS.doors / step));
  for (let i = every; i < count - 1; i += every) {
    if (crossings.some(({ from, to }) => along[i]! > from - 1 && along[i]! < to + 1)) continue;
    const { hx, hy } = mids[i]!;
    const door = doorFrom({ x: xs[i]!, y: ys[i]! }, { x: -hy * side, y: hx * side }, ground);
    if (door) doors.push({ ...door, at: along[i]!, main: mids[i]!.main });
  }
  return { xs, ys, along, length: along[count - 1]!, crossings, doors };
}

/** Where the first wall is that way over open ground: just before it. */
export function doorFrom(
  from: Point,
  way: Point,
  ground: CrowdGround,
  reach: number = TRAILS.door,
): Point | undefined {
  for (let far = 0; far <= reach; far += 0.5) {
    const lie = ground.at({ x: from.x + way.x * far, y: from.y + way.y * far });
    if (lie === 'wall') {
      const by = Math.max(0, far - TRAILS.sill);
      return { x: from.x + way.x * by, y: from.y + way.y * by };
    }
    // Past the edge of its own street there is no other to cross.
    if (lie === 'shut' || (lie === 'street' && far > 1.5)) return;
  }
  return;
}
