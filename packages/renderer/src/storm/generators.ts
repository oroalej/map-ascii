/**
 * Generators in a storm's power cut: which buildings of the dark neighborhood have one (a hospital
 * always, no home ever), and how it looks from above, a small box that shivers beside the wall, with
 * its exhaust drifting off in the wind. Its light is for power/generators.ts. Illustrative, not a
 * record of who has one.
 */
import { localMetricProjection } from '@atlas/shared';
import { project } from '../camera';
import { areasOf } from '../life/areas';
import { PLACE_CODES, PLACE_STRIDE } from '../life/geometry';
import { placeSeed, SHOP_STRIDE } from '../life/lights';
import { boundsOf } from '../life/occupancy';
import { sample } from '../life/random';
import type { LifeTile } from '../life/simulate';
import { AREA } from '../power/area';
import { lights, runs, type Generator } from '../power/generators';
import { cellAt, orderAt, type Outage } from '../power/outage';
import {
  EXTENT,
  insidePolygon,
  placeOn,
  ringCentroid,
  signedArea,
  type TilePoint,
} from '../raster/tile-space';
import { between } from '../touch/ink';
import type { LiveTouch, Pen } from '../touch/touches';
import type { Sight, SightScene } from './sights';
import { inView, nearestOn, roundIt, stretches } from './street';

export const GENERATORS = {
  /** Besides the hospitals it is shops and schools at least so large, m², but only up to so many in all. */
  large: 300,
  most: 3,
  /** How far from the lamp any of the dark may be, m, and by how much, m, one that is farther off has to be luckier. */
  reach: AREA.reach,
  farther: 200,
  /** When they start, s after the cut, so that all is dark at first; and how long after the one before: a place between two of them would flash too often while both falter. */
  starts: [25, 45],
  apart: 2.1,
  /** While lightning is near none starts sooner than so long from now, ms, for the same reason. */
  waits: 500,
  /** How far from the wall it stands, m: from one whose front the map shows a bit more; how much room it needs there, and how far from the middle of a street it is. */
  off: [1.5, 3],
  room: 1.1,
  street: 4.5,
  /** Along its walls a building shines from a place every so many m, but no more than so many in all, and that far before them. */
  shines: { every: 6, most: 24, off: 0.6 },
  /** By night warm light lies on the ground before those, so far, m; no more than that is `beside` them, degrees. */
  spill: 3,
  beside: 3e-5,
  /** From this zoom on. */
  zoom: 17.8,
  /** It shivers by so much, m, so many times a second. */
  shiver: 0.09,
  rate: 11,
  /** Its smoke: how many puffs, for how long, s, and how fast they go by themselves and in a wind of strength 1, m/s. */
  puffs: 11,
  lasts: 4,
  pace: 0.9,
  drift: 1.5,
  /** How long that takes to follow a gust, s. */
  follows: 2.5,
} as const;

/** Its smoke goes no farther than that, degrees. */
const DRIFTS = 2e-4;
const SCHOOL = PLACE_CODES.indexOf('school');

type Building = {
  /** In meters east and south of the lamp. */
  outline: TilePoint[][];
  middle: TilePoint;
  hospital: boolean;
};

/** All that is built there, or lies in the way as water does. */
type Solid = { outline: TilePoint[][]; bounds: readonly number[]; built: boolean };

/** The buildings with their middle in the dark that may have one, all that is solid there, and the streets. */
function townOf({ lamp, block }: Outage, tiles: readonly Pick<LifeTile, 'tile' | 'life'>[]) {
  const { from } = localMetricProjection(lamp);
  const solid: Solid[] = [];
  const buildings: Building[] = [];
  const inBlock = ({ x, y }: TilePoint) => orderAt(block, from([x, -y])) > 0;
  const reach = GENERATORS.reach;
  for (const { tile, life } of tiles) {
    const round = roundIt(tile, lamp, reach);
    if (!round) continue;
    const { unit, x: x0, y: y0 } = round;
    const local = ({ x, y }: TilePoint) => ({ x: (x - x0) * unit, y: (y - y0) * unit });
    const points = (list: Float32Array, stride: number, wanted: (i: number) => boolean) => {
      const out: TilePoint[] = [];
      for (let i = 0; i < list.length; i += stride)
        if (wanted(i)) out.push({ x: list[i]!, y: list[i + 1]! });
      return out;
    };
    const busy = [
      ...points(life.shops, SHOP_STRIDE, () => true),
      ...points(life.places, PLACE_STRIDE, (i) => life.places[i + 2] === SCHOOL),
    ];
    for (const { kind, rings, water, seating } of areasOf(life) ?? []) {
      const ring = rings[0];
      if (kind !== 'blocked' || !ring?.length) continue;
      const outline = rings.map((points) => points.map(local));
      const bounds = boundsOf(outline[0]!);
      if (bounds[0] > reach || bounds[1] > reach || bounds[2] < -reach || bounds[3] < -reach)
        continue;
      const built = !water && !seating;
      solid.push({ outline, bounds, built });
      if (!built) continue;
      const holds = (p: TilePoint) => insidePolygon(rings, p);
      const hospital = !!life.hospitals?.some(holds);
      const large = Math.abs(signedArea(outline[0]!)) / 2 >= GENERATORS.large;
      if (!hospital && !(large && busy.some(holds))) continue;
      // One that lies in two tiles is in both, and counts where its middle is; but of a large one each
      // has only a part, with a middle of its own (`partsOf`).
      const middle = ringCentroid(ring);
      const here = middle.x >= 0 && middle.x < EXTENT && middle.y >= 0 && middle.y < EXTENT;
      if (!here || !inBlock(local(middle))) continue;
      buildings.push({ outline, middle: placeOn(outline), hospital });
    }
  }
  const streets = stretches(lamp, reach, tiles);
  const clear = (p: TilePoint) =>
    inBlock(p) &&
    !solid.some(
      ({ outline, bounds: [west, north, east, south] }) =>
        p.x >= west! && p.x <= east! && p.y >= north! && p.y <= south! && insidePolygon(outline, p),
    ) &&
    streets.every((stretch) => nearestOn(stretch, [p.x, p.y]).away >= GENERATORS.street);
  return { buildings, solid, clear, from };
}

/** Where it stands: beside the longest wall with room before it, rather one to the north or west, as the map shows the fronts of the others. */
function standOf({ outline: [ring] }: Building, clear: (p: TilePoint) => boolean) {
  const side = Math.sign(signedArea(ring!));
  const [near, far] = GENERATORS.off;
  let best: { at: TilePoint; out: TilePoint; rank: number } | undefined;
  ring!.forEach((a, i) => {
    const b = ring![(i + 1) % ring!.length]!;
    const wide = Math.hypot(b.x - a.x, b.y - a.y);
    const out = { x: (side * (b.y - a.y)) / wide, y: (-side * (b.x - a.x)) / wide };
    const front = out.y > 0.3 || out.x > 0.3;
    const rank = Math.min(wide, 12) - (front ? 8 : 0);
    if (wide < 2 || rank <= (best?.rank ?? -Infinity)) return;
    for (const share of [0.5, 0.25, 0.75]) {
      const off = front ? far : near;
      const at = {
        x: a.x + (b.x - a.x) * share + out.x * off,
        y: a.y + (b.y - a.y) * share + out.y * off,
      };
      const round = [
        [0, 0],
        [GENERATORS.room, 0],
        [-GENERATORS.room, 0],
        [0, GENERATORS.room],
        [0, -GENERATORS.room],
      ].every(([x, y]) => clear({ x: at.x + x!, y: at.y + y! }));
      if (!round) continue;
      best = { at, out, rank };
      break;
    }
  });
  return best;
}

/** Places all round a building, just before its walls. */
function glowOf(ring: readonly TilePoint[]): TilePoint[] {
  const { every, most, off } = GENERATORS.shines;
  const side = Math.sign(signedArea(ring));
  const walls = ring.map((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    return { a, dx: b.x - a.x, dy: b.y - a.y, wide: Math.hypot(b.x - a.x, b.y - a.y) };
  });
  const round = walls.reduce((sum, { wide }) => sum + wide, 0);
  const step = round / Math.min(most, Math.max(3, Math.round(round / every)));
  const out: TilePoint[] = [];
  let next = step / 2;
  for (const { a, dx, dy, wide } of walls) {
    for (; next < wide; next += step)
      out.push({
        x: a.x + (dx * next + side * dy * off) / wide,
        y: a.y + (dy * next - side * dx * off) / wide,
      });
    next -= wide;
  }
  return out;
}

/** The middle of each wall, and a bit further in. */
function* justInside(ring: readonly TilePoint[]) {
  const side = Math.sign(signedArea(ring));
  for (const [i, a] of ring.entries()) {
    const b = ring[(i + 1) % ring.length]!;
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const off = side / 2 / (Math.hypot(dx, dy) || 1);
    yield { x: (a.x + b.x) / 2 - dy * off, y: (a.y + b.y) / 2 + dx * off };
  }
}
/** The outlines of a building with what else is a part of it: from the next tile, where a large one goes on, or the same one twice. */
function partsOf({ outline }: Building, all: readonly Solid[]) {
  const parts = [outline];
  for (const part of parts) {
    const [west, north, east, south] = boundsOf(part[0]!);
    for (const { outline: other, bounds, built } of all) {
      const [left, top, right, bottom] = bounds as [number, number, number, number];
      if (!built || left > east || right < west || top > south || bottom < north) continue;
      if (parts.includes(other)) continue;
      const holds = ([of, to]: readonly TilePoint[][][]) =>
        [...justInside(to![0]!)].some((p) => insidePolygon(of!, p));
      if (holds([part, other]) || holds([other, part])) parts.push(other);
    }
  }
  return parts;
}

/** The buildings that make their own light in the dark, the first to start first. */
export function generatorsIn(
  outage: Outage,
  tiles: readonly Pick<LifeTile, 'tile' | 'life'>[],
): Generator[] {
  const { farther, most, starts, apart } = GENERATORS;
  const { buildings, solid, clear, from } = townOf(outage, tiles);
  const dice = (seed: number, tag: number) => sample(seed, outage.id, tag);
  const able = buildings
    .map((building) => {
      const { middle, hospital } = building;
      const seed = placeSeed(middle.x, middle.y);
      // Rather those near the middle of the dark, which are in view.
      const rank = hospital ? -Infinity : dice(seed, 51) + Math.hypot(middle.x, middle.y) / farther;
      return { building, seed, rank };
    })
    .sort((a, b) => a.rank - b.rank);
  const found: Generator[] = [];
  const taken = new Set<TilePoint[][]>();
  for (const { building, seed } of able) {
    if (found.length >= most && !building.hospital) break;
    const stand = !taken.has(building.outline) && standOf(building, clear);
    if (!stand) continue;
    const whole = partsOf(building, solid);
    for (const part of whole) taken.add(part);
    const parts = whole.map((outline) =>
      outline.map((ring) =>
        ring.map(({ x, y }) => {
          const [px, py] = project(...from([x, -y]), 0);
          return { x: px, y: py };
        }),
      ),
    );
    const all = parts.flatMap(([ring]) => ring!);
    const [xs, ys] = [all.map(({ x }) => x), all.map(({ y }) => y)];
    const { x, y } = building.middle;
    found.push({
      at: from([stand.at.x, -stand.at.y]),
      out: [stand.out.x, stand.out.y],
      middle: from([x, -y]),
      glow: whole.flatMap((outline) => {
        const others = whole.filter((other) => other !== outline);
        // None where one part goes over into the other.
        return glowOf(outline[0]!)
          .filter((p) => !others.some((other) => insidePolygon(other, p)))
          .map((p) => from([p.x, -p.y]));
      }),
      parts,
      box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
      cell: cellAt(outage.block, from([x, -y])),
      starts: 0,
      seed,
    });
  }
  // One after another, each in its own part of the time there is.
  const [soonest, latest] = starts;
  const part = Math.max(apart, (latest - soonest) / Math.max(1, found.length));
  return found.map((generator, i) => ({
    ...generator,
    starts: 1000 * (soonest + i * part + (part - apart) * dice(generator.seed, 52)),
  }));
}

const BODY = 0xffd23e,
  ENGINE = 0xff5a3c,
  WARM = [0xffb03a, 0xb9782a] as const,
  SMOKE = [0xf0ebe0, 0xb4aea6] as const;
/** From the thick to the thin. */
const PUFFS = ['%', '&', '%', 'o', ':', ':', "'"] as const;

/** The box, a frame round an engine: from farther off only the engine's lid. */
const box =
  (beat: number) =>
  ({ wide, mark }: Pen) => {
    if (wide > 1) return mark('#', 0, 0, BODY, true);
    mark('[', -1, 0, BODY, true);
    mark(beat % 2 ? '#' : '%', 0, 0, ENGINE, true);
    mark(']', 1, 0, BODY, true);
  };
/** The light from its windows on the ground, given in meters east and south of the box. */
const spill =
  (glow: readonly (readonly [number, number])[]) =>
  ({ wide, tall, night, mark }: Pen) => {
    if (night < 0.5) return;
    const [across, down] = [Math.ceil(GENERATORS.spill / wide), Math.ceil(GENERATORS.spill / tall)];
    for (const [east, south] of glow) {
      const [col, row] = [Math.round(east / wide), Math.round(south / tall)];
      for (let y = -down; y <= down; y++)
        for (let x = -across; x <= across; x++) {
          const far = Math.hypot(x * wide, y * tall) / GENERATORS.spill;
          const close = far < 0.65;
          if (far >= 1 || (!close && (col + x + row + y) % 2)) continue;
          mark(close ? ':' : '.', col + x, row + y, WARM[close ? 0 : 1], true);
        }
    }
  };
const smoke =
  ({ out, seed }: Generator, seconds: number, blown: readonly [number, number]) =>
  ({ wide, tall, mark }: Pen) => {
    const { puffs, lasts, pace } = GENERATORS;
    for (let i = 0; i < puffs; i++) {
      const turn = seconds / lasts + i / puffs;
      const age = turn % 1;
      // Not before the engine has run for long enough.
      if (turn - age < 1) continue;
      const own = Math.floor(turn) * puffs + i;
      const far = age * lasts;
      const sway = (sample(seed, own, 53) - 0.5) * 1.6 * age;
      const east = out[0] * (0.9 + pace * far * 0.5) + blown[0] * far - blown[1] * sway,
        south = out[1] * (0.9 + pace * far * 0.5) + blown[1] * far + blown[0] * sway;
      if (Math.abs(east) < 1.7 * wide && Math.abs(south) < 0.6 * tall) continue;
      const color = age < 0.45 ? SMOKE[0] : SMOKE[1];
      // It has no light of its own: one puff after another would have the places by the box flash.
      mark(PUFFS[Math.floor(age * PUFFS.length)]!, east / wide, south / tall, color);
    }
  };

/** Those that haven't started yet wait for lightning to pass, each as long after the one before as ever. */
export function holdBack({ generators = [], since }: Outage, now: number) {
  const waiting = generators.filter(({ starts }) => now < since + starts);
  const late = now + GENERATORS.waits - since - Math.min(...waiting.map(({ starts }) => starts));
  if (late > 0) for (const generator of waiting) generator.starts += late;
}

export class Generators implements Sight {
  /** How their smoke is blown, m/s east and south, and when it was last asked, ms. */
  private smokes: { blown: readonly [number, number]; at: number } | undefined;

  step({ now, camera, bounds, wind, outage }: SightScene): readonly LiveTouch[] {
    if (!outage?.generators || camera.zoom < GENERATORS.zoom) return (this.clear(), []);
    const { drift, follows } = GENERATORS;
    const { dir = [0, 0], strength = 0 } = wind ?? {};
    const [east, south] = [dir[0] * strength * drift, dir[1] * strength * drift];
    const last = this.smokes ?? { blown: [east, south], at: now };
    const share = Math.min(1, (now - last.at) / 1000 / follows);
    const blown = [between([last.blown[0], east], share), between([last.blown[1], south], share)] as const; // prettier-ignore
    this.smokes = { blown, at: now };
    return outage.generators.flatMap((generator, i): LiveTouch[] => {
      const { at, starts } = generator;
      if (!runs(generator, outage, now)) return [];
      const seconds = (now - outage.since - starts) / 1000;
      const beat = Math.floor(seconds * GENERATORS.rate);
      const shift = GENERATORS.shiver * (beat % 2 ? 1 : -1);
      const { from, to } = localMetricProjection(at);
      const glow = lights(generator, outage, now) ? generator.glow : [];
      const seen = glow.filter((place) => inView(place, bounds, GENERATORS.beside));
      const ground = seen.map((place) => {
        const [east, north] = to(place);
        return [east, -north] as const;
      });
      const it = { age: seconds, seconds: Infinity } as const;
      const light: LiveTouch = { ...it, id: 3 * i, at, layer: 'flood', under: true, draw: spill(ground) }; // prettier-ignore
      // The box may be out of view with the building's front still in it, or its smoke.
      if (!inView(at, bounds, DRIFTS)) return ground.length ? [light] : [];
      return [
        light,
        { ...it, id: 3 * i + 1, at, layer: 'over', draw: smoke(generator, seconds, blown) },
        { ...it, id: 3 * i + 2, at: from([shift, shift / 2]), layer: 'over', glides: true, draw: box(beat) }, // prettier-ignore
      ];
    });
  }
  clear() {
    this.smokes = undefined;
  }
}
