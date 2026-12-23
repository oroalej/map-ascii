/**
 * Picking someone up and setting them down elsewhere (SPEC.md §4 "Holds"): what they take along, and
 * the places near by where they could stand. `LifeWorld` moves them, and checks each place.
 */
import { lngLatToTile } from '../raster/tile-space';
import { usableLines, WALK_LANE } from './config';
import { inTile, LifeLine } from './geometry';
import { LIGHT } from './hold';
import { bodiesOverlap, segmentBody, type Body } from './occupancy';
import type { Gatherer, Mover, TileLife } from './simulate';

export const LIFTING = {
  /** They come down at most this far from where they were let go, m. */
  reach: 60,
  /** Along a line they try the nearest point first, and then so far on either side of it, m. */
  along: [0, 2, -2, 4, -4, 8, -8, 14, -14],
  /** Places checked in one step, at most. */
  tries: 24,
  /** Whoever is in the way may walk on: they go on trying for so long, s. */
  patience: 2,
  /** From open ground they walk back to a path at most this far off, m, unless that is where they were. */
  footpath: 25,
  /** Nobody comes down this near to the middle of a track, m. */
  track: 2.5,
  /** This near to where they were let go still counts as right there, m. */
  there: 3,
  /** They stand about dazed for so long, s. */
  dizzy: 3,
  /** Someone who stood about walks on at this pace, m/s. */
  stroll: 1.2,
  /** Those who look up when someone is lifted: how far off, m, and how many. */
  stare: { reach: 12, most: 5 },
} as const;

type Point = { x: number; y: number };
type Spot = { at: readonly [number, number]; hx: number; hy: number };

/** Someone in the visitor's hand, who is in no tile until they are set down. */
export type Lifted = {
  /** The hold's. */
  id: number;
  mover: Mover;
  /** Their pace, m/s: tiles differ in scale. */
  pace: number;
  life: TileLife;
  from: Spot;
  drop?: Drop;
};
/** Where they were let go, or go back to, and the places there that are left to try. */
type Drop = Spot & { back: boolean; since: number; next: number; places?: Place[] };

/** Somewhere to stand: on a line of a tile, in its units. */
export type Place = Point & {
  life: TileLife;
  line: number;
  along: number;
  /** The way the line runs. */
  hx: number;
  hy: number;
  /** Right of the line's middle, m: walkers use its whole width. */
  off: number;
  /** How far it is from where they were let go, m, which may be `on` the line itself. */
  way: number;
  on: boolean;
  /** They stay right where they were let go, off the line, and walk to it from there. */
  open?: Point;
};

/** Whoever the visitor can pick up: the main thread asks `holdOf`, which goes by what is drawn. */
export const liftable = (owner: Mover | Gatherer) =>
  'kind' in owner
    ? owner.kind === 'vehicle'
      ? LIGHT.has(owner.vehicle)
      : owner.kind === 'person' && !owner.vehicle
    : !owner.seasonal &&
      owner.place !== 'worship' &&
      owner.carabao === undefined &&
      !owner.sent?.stays;

/** What someone takes along. All the rest has to do with where they were. */
const KEPT: ReadonlySet<string> = new Set<keyof Mover>([
  ...([
    'kind',
    'vehicle',
    'paint',
    'lane',
    'speed',
    'rank',
    'group',
    'district',
    'walked',
  ] as const),
  ...(['routing', 'line', 'from', 'dir', 'd', 'x', 'y', 'hx', 'hy'] as const),
]);
export function pickUp(m: Mover) {
  const all: Record<string, unknown> = m;
  for (const key of Object.keys(m)) if (!KEPT.has(key)) all[key] = undefined;
  m.pause = 0;
  if (m.routing) m.routing = { seed: m.routing.seed, turns: m.routing.turns };
}

/** Someone who stood about at a place, as a passer-by on the nearest path. */
export function passerBy(life: TileLife, g: Gatherer): Mover | undefined {
  const [path] = linesNear(life, { kind: 'person' }, g).sort((a, b) => a.way - b.way);
  return (
    path &&
    life.placeSeed(
      {
        kind: 'person',
        line: path.line,
        from: 0,
        dir: 1,
        d: 0,
        x: 0,
        y: 0,
        hx: 1,
        hy: 0,
        speed: LIFTING.stroll * life.perMeter,
        paint: 0,
        lane: 0,
        pause: 0,
        // They stay in sight however few people are out by then.
        rank: g.rank * 0.01,
        group: [{ ...g.walker, lateral: 0, back: 0 }],
        walked: g.walked,
      },
      path.along,
    )
  );
}

const metric = ({ perMeter }: TileLife, p: Point) => ({ x: p.x / perMeter, y: p.y / perMeter });
/** Whether a body, in meters, is over a tile's lines of some kinds, which are so wide, m. */
function overLines(life: TileLife, body: Body, kinds: readonly LifeLine[], wide?: number): boolean {
  const { geo } = life;
  const vertex = (v: number) => metric(life, { x: geo.coords[v * 2]!, y: geo.coords[v * 2 + 1]! });
  for (let line = 0; line < geo.kinds.length; line++) {
    if (!kinds.includes(geo.kinds[line]! as LifeLine)) continue;
    const width = wide ?? (geo.widths[line] || 4);
    for (let v = geo.starts[line]!; v < geo.starts[line + 1]! - 1; v++)
      if (bodiesOverlap(body, { ...segmentBody(vertex(v), vertex(v + 1)), width }, 0)) return true;
  }
  return false;
}
/** Whether a straight way leads over a river or a canal, which a tile knows as lines. */
export const overWater = (life: TileLife, a: Point, b: Point) =>
  overLines(life, segmentBody(metric(life, a), metric(life, b)), usableLines.boat);

const TRACKS = [LifeLine.rail, LifeLine.siding];
/** Whether a train would run through someone standing there, or stands there already. */
export const onTracks = (life: TileLife, m: Mover) =>
  life.railCrossings.onCrossing(m) ||
  life.groundBodies(m).some((body) => overLines(life, body, TRACKS, 2 * LIFTING.track));
/** Whether that is too close to where trains run, by a point and from the middle of a track, in meters. */
export const nearTracks = (life: TileLife, at: Point, clear = LIFTING.track + 0.5) =>
  overLines(life, segmentBody(at, at), TRACKS, 2 * clear);

/** The places along the lines someone uses, within reach of a point in tile units. */
function linesNear(life: TileLife, m: Pick<Mover, 'kind' | 'group'>, at: Point): Place[] {
  const { geo, perMeter } = life,
    places: Place[] = [];
  const beside = Math.max(0, ...(m.group ?? []).map((w) => Math.abs(w.lateral)));
  for (let line = 0; line < geo.kinds.length; line++) {
    if (!usableLines[m.kind].includes(geo.kinds[line]! as LifeLine) || geo.navigationOnly?.[line])
      continue;
    const half = (geo.widths[line] || 4) / 2,
      room = m.kind === 'person' ? Math.max(0, half - WALK_LANE.margin - beside) : 0,
      before = places.length;
    for (let v = geo.starts[line]!, start = 0; v < geo.starts[line + 1]! - 1; v++) {
      const ax = geo.coords[v * 2]!,
        ay = geo.coords[v * 2 + 1]!,
        dx = geo.coords[v * 2 + 2]! - ax,
        dy = geo.coords[v * 2 + 3]! - ay,
        length = Math.hypot(dx, dy);
      if (!length) continue;
      const hx = dx / length,
        hy = dy / length,
        ahead = (at.x - ax) * hx + (at.y - ay) * hy,
        across = ((at.y - ay) * hx - (at.x - ax) * hy) / perMeter,
        gap = Math.max(0, Math.abs(across) - half),
        nearest = Math.max(0, Math.min(length, ahead)),
        on = !gap && nearest === ahead;
      if (Math.hypot(gap, (ahead - nearest) / perMeter) <= LIFTING.reach)
        for (const step of LIFTING.along) {
          const d = nearest + step * perMeter;
          if (d < 0 || d > length) continue;
          places.push({
            life,
            line,
            along: start + d,
            x: ax + hx * d,
            y: ay + hy * d,
            hx,
            hy,
            off: Math.max(-room, Math.min(room, across)),
            way: Math.hypot(gap, (ahead - d) / perMeter),
            on,
          });
        }
      start += length;
    }
    // Nobody is left on a crossing that leads nowhere: they would pace to and fro on it.
    if (m.kind === 'person' && places.length > before && life.strandedWalk(line))
      places.length = before;
  }
  return places;
}

/**
 * Where someone could come down, the best first: where they were let go if that is on one of their
 * lines, or is ground they can walk back to a path from, and else the nearest places.
 */
export function placesNear(
  lives: Iterable<TileLife>,
  m: Mover,
  spot: Pick<Drop, 'at' | 'back'>,
): Place[] {
  const places: Place[] = [];
  const far = spot.back ? LIFTING.reach : LIFTING.footpath;
  for (const life of lives) {
    const at = lngLatToTile(life.tile, ...spot.at);
    const lines = linesNear(life, m, at);
    places.push(...lines);
    if (m.kind !== 'person' || !inTile(at)) continue;
    // The nearest point of each path that someone could walk to from there.
    const paths = new Map<number, Place>();
    const walk = (p: Place) => Math.hypot(p.x - at.x, p.y - at.y);
    for (const p of lines) {
      const best = paths.get(p.line);
      if (!p.on && walk(p) <= far * life.perMeter && !(best && walk(best) <= walk(p)))
        paths.set(p.line, p);
    }
    for (const p of paths.values()) if (!overWater(life, at, p)) places.push({ ...p, open: at });
  }
  const order = (p: Place) => (p.on ? 0 : p.open ? 1 : 2);
  return places.sort((a, b) => order(a) - order(b) || a.way - b.way);
}

/** `m` at a place, going the way that is closest to how they faced. */
export function standAt(m: Mover, place: Place, { hx, hy }: Spot): Mover | undefined {
  const { life, line, open } = place;
  const oneway = m.kind === 'vehicle' && life.geo.oneway?.[line];
  const dir = (oneway || (hx * place.hx + hy * place.hy < 0 ? -1 : 1)) as 1 | -1;
  const trial = life.placeSeed({ ...m, line, dir }, place.along);
  if (!trial || m.kind !== 'person') return trial;
  if (!open) trial.avoid = place.off * dir;
  else {
    const d = Math.hypot(place.x - open.x, place.y - open.y);
    if (!d) return;
    Object.assign(trial, open, { hx: (place.x - open.x) / d, hy: (place.y - open.y) / d });
  }
  return trial;
}
