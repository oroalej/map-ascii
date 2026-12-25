/**
 * The water of a flood behind what stands in it (SPEC.md §4 "Storms"): poles and lamp posts, trees at
 * the kerb, parked cars and the corners of houses. It piles up on the one side and curls on the other,
 * left and right by turns, and each curl is carried off down the street; leaves and trash go round
 * there. Which way the water goes is the street's (runoff/flood-flow.ts). Nobody counts these: they
 * follow from where the things stand and from how far the water has run.
 */
import { areasOf } from '../life/areas';
import { FOAM } from '../life/flood';
import { hashString, sample } from '../life/random';
import { ramp } from '../life/sky';
import { VEHICLES } from '../life/vehicles';
import { ROAD_TREE_STRIDE } from '../raster/road-trees';
import { insidePolygon, metersPerUnit } from '../raster/tile-space';
import type { SoundingPlace } from '../surroundings';
import { between, characterMeters } from '../touch/ink';
import type { LiveTouch, Pen } from '../touch/touches';
import { inside } from '../wildlife/plane';
import { inView, lngLatOf, metersApart, nearTo, onTile, streetsOf } from './kerbs';
import type { Flowing, Sight, SightScene, WideStreets } from './sights';
import { whirlArt } from './whirls';

export const SWIRLS = {
  /** How deep it has to be, m, and how fast it has to go, m/s, for the water to curl. */
  deep: 0.1,
  pace: 0.45,
  /** How far from the street what makes it do so may stand, m, and how far apart two of them are. */
  beside: 1.8,
  apart: 9,
  /** So many are seen at once, the nearest to the middle of the view; and looked for this often, s. */
  most: 10,
  looks: 1,
  /** How far it is from one curl to the next, and how far one is carried until it is gone, m. */
  next: 4.4,
  long: 9.5,
  /** Of the water's own speed, how fast they go; and how far each turns with every m, turns. */
  carried: 0.55,
  turns: 0.2,
  /** How large one is as it is let go, and at its largest, m. */
  size: [0.9, 2],
  /** From how much ground a character covers, m, there is none to be seen: from about zoom 18.8 on. */
  far: 1.15,
  /** Leaves and trash go round in the first curl, this far from its middle, of its size; none by some. */
  circles: 0.85,
  floats: 0.7,
  /** From how fast it goes on the street is heard to rush, m/s, and where it does so at its loudest. */
  rushes: [0.8, 2.4],
} as const;

type LngLat = readonly [number, number];
/** What stands in the way: how far it reaches to either side, m, and a number of its own. */
type Obstacle = { at: LngLat; half: number; seed: number };
type Curling = Obstacle & { flow: Flowing; went: number };

const corners = new WeakMap<WideStreets['life'], readonly Obstacle[]>();
/** What stands by the streets of a tile for good: its houses' corners, and its trees. */
export function standingIn(wide: WideStreets): readonly Obstacle[] {
  const { tile, life } = wide;
  const known = corners.get(life);
  if (known) return known;
  const streets = streetsOf(wide);
  const unit = metersPerUnit(tile);
  const out: Obstacle[] = [];
  const byStreet = (x: number, y: number) => {
    const place = { x: x * unit, y: y * unit };
    return onTile(tile, place, 0) && streets.some((street) => nearTo(street, place, SWIRLS.beside));
  };
  const add = (x: number, y: number, half: number) => {
    const place = { x: x * unit, y: y * unit };
    const at = lngLatOf(tile, place);
    out.push({ at, half, seed: hashString(`swirl:${at[0].toFixed(5)},${at[1].toFixed(5)}`) });
  };
  for (const { kind, rings, water, seating } of areasOf(life) ?? []) {
    if (kind !== 'blocked' || water || seating) continue;
    // Some rings end where they begin.
    const ring = (rings[0] ?? []).filter(({ x, y }, i, all) => {
      const next = all[(i + 1) % all.length]!;
      return x !== next.x || y !== next.y;
    });
    if (ring.length < 3) continue;
    ring.forEach(({ x, y }, i) => {
      if (!byStreet(x, y)) return;
      const [a, b] = [ring.at(i - 1)!, ring[(i + 1) % ring.length]!];
      const [ax, ay, bx, by] = [x - a.x, y - a.y, b.x - x, b.y - y];
      // A real corner that juts out, and no bend of a wall.
      const turn = (ax * by - ay * bx) / (Math.hypot(ax, ay) * Math.hypot(bx, by) || 1);
      const middle = { x: x + 0.05 * (bx - ax), y: y + 0.05 * (by - ay) };
      if (Math.abs(turn) > 0.6 && insidePolygon(rings, middle)) add(x, y, 0.5);
    });
  }
  const { roadTrees = [] } = life;
  for (let i = 0; i < roadTrees.length; i += ROAD_TREE_STRIDE)
    if (byStreet(roadTrees[i]!, roadTrees[i + 1]!)) add(roadTrees[i]!, roadTrees[i + 1]!, 0.35);
  corners.set(life, out);
  return out;
}

/** Of a drink and of what else is thrown away, and leaves. */
const FLOATS = [
  ['%', 0x86b83a],
  ['u', 0xcfe6f2],
  ['*', 0xc99a35],
  ['=', 0xe8dcc0],
  ['&', 0x9a7434],
  ['o', 0xe0604a],
] as const;
/** Foam, what trails behind it, and its middle. */
const PAINTS = [FOAM.crest, 0xb08a5a, 0xc8a878] as const;
/** In how many steps one goes round to where its other arm was. */
const STEPS = 8;

/** The curl number `turn` behind one, with the water having gone so far: where, how large, which way round. */
export function curlAt(
  { half, went, seed }: Pick<Curling, 'half' | 'went' | 'seed'>,
  turn: number,
) {
  const on = went - turn * SWIRLS.next;
  const grown = Math.min(1, on / (0.45 * SWIRLS.long));
  const hand = (turn + seed) & 1 ? 1 : -1;
  const size = between(SWIRLS.size, grown) * Math.min(1.25, 0.85 + 0.3 * half);
  return { on: half + 0.4 + on, right: hand * (0.75 * half + 0.35 * size), size, hand, turned: on * SWIRLS.turns }; // prettier-ignore
}
const lastTurn = (went: number) => Math.floor(went / SWIRLS.next);

/** What one of them makes of the water, all but what floats there. */
export function drawSwirl(pen: Pen, one: Curling) {
  const { flow, half, went } = one;
  const [east, south] = flow.way;
  const { wide, tall } = pen;
  const put = (on: number, right: number) =>
    [(east * on - south * right) / wide, (south * on + east * right) / tall] as const;
  for (let turn = lastTurn(went); ; turn--) {
    const { on, right, size, hand, turned } = curlAt(one, turn);
    const away = on - half - 0.4;
    if (away > SWIRLS.long || turn < 0) break;
    const [across, down] = put(on, right);
    if (away > 0.72 * SWIRLS.long || size < wide) {
      pen.mark('~', across, down, PAINTS[1]);
      continue;
    }
    const cols = Math.min(3, Math.max(1, Math.round(size / wide)));
    const rows = Math.min(2, Math.max(1, Math.round(size / tall - 0.2)));
    const step = Math.floor((((turned * 2) % 1) + 1) * STEPS) % STEPS;
    const key = `swirl/${cols}/${rows}/${hand}/${step}`;
    pen.art({ key, art: () => whirlArt(cols, rows, hand, (step * 24) / STEPS, false), bare: true }, across, down, PAINTS); // prettier-ignore
  }
  // It piles up white on the side that the water comes from.
  const front = Math.abs(east) / wide > Math.abs(south) / tall ? (east > 0 ? '(' : ')') : '"';
  const beat = Math.floor(went * 2);
  for (const side of [-1, 0, 1]) {
    if (side && half < 0.4 && (beat + side) & 1) continue;
    const [across, down] = put(-half - 0.35 * tall, side * (half + 0.3 * wide));
    pen.mark(side && (beat + side) % 3 === 0 ? '*' : front, across, down, FOAM.crest);
  }
}
/** And the leaf or the cup that goes round in the first curl, and is let go with it. */
export function drawFloat(pen: Pen, one: Curling) {
  const { flow, seed, went } = one;
  const turn = lastTurn(went);
  if (turn < 0 || sample(seed, turn, 591) > SWIRLS.floats) return;
  const { on, right, size, hand, turned } = curlAt(one, turn);
  const [glyph, color] = FLOATS[Math.floor(sample(seed, turn, 592) * FLOATS.length)]!;
  const round = hand * 2 * Math.PI * (1.7 * turned + sample(seed, turn, 593));
  const far = SWIRLS.circles * Math.max(size, 1.1 * pen.wide);
  const [x, y] = [on + Math.cos(round) * far, right + Math.sin(round) * far];
  const [east, south] = flow.way;
  pen.mark(glyph, (east * x - south * y) / pen.wide, (south * x + east * y) / pen.tall, color);
}

export class Swirls implements Sight {
  places: SoundingPlace[] = [];
  private all: Curling[] = [];
  private looked = -Infinity;

  step(scene: SightScene): LiveTouch[] {
    const { time, dt, level, lively, camera } = scene;
    const [wide] = characterMeters({ at: [camera.lng, camera.lat] }, camera);
    if (!level || !lively || wide > SWIRLS.far) {
      this.clear();
      return [];
    }
    if (Math.abs(time - this.looked) >= SWIRLS.looks) {
      this.looked = time;
      this.look(scene);
    }
    const touches: LiveTouch[] = [];
    for (const one of this.all) {
      one.went += one.flow.pace * SWIRLS.carried * Math.min(dt, 0.25);
      const { at, seed } = one;
      const touch = { at, age: time, seconds: Infinity, layer: 'flood', under: true } as const;
      touches.push({ ...touch, id: seed, draw: (pen) => drawSwirl(pen, one) });
      touches.push({ ...touch, id: seed + 1, glides: true, draw: (pen) => drawFloat(pen, one) });
    }
    return touches;
  }
  clear() {
    this.all = [];
    this.places = [];
    this.looked = -Infinity;
  }

  /** What in the view the water goes round, and how it does so just now. */
  private look(scene: SightScene) {
    const { bounds, depth, flow } = scene;
    const middle: LngLat = [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2];
    const near = [...obstaclesIn(scene)]
      .map((one) => ({ one, far: metersApart(one.at, middle) }))
      .sort((a, b) => a.far - b.far);
    const before = new Map(this.all.map((one) => [one.seed, one]));
    const all: Curling[] = [];
    for (const { one } of near) {
      if (all.length >= SWIRLS.most) break;
      if (depth(...one.at) < SWIRLS.deep) continue;
      if (all.some((other) => metersApart(other.at, one.at) < SWIRLS.apart)) continue;
      const goes = flow?.(...one.at, SWIRLS.beside);
      if (!goes || goes.pace < SWIRLS.pace) continue;
      // One that has come into view has made them for a while.
      const went = before.get(one.seed)?.went ?? SWIRLS.long + sample(one.seed, 0, 594) * SWIRLS.next; // prettier-ignore
      all.push({ ...one, flow: goes, went });
    }
    this.all = all;
    this.places = all.flatMap(({ at: [lng, lat], flow: { pace } }) => {
      const force = ramp(pace, ...SWIRLS.rushes);
      return force ? [{ kind: 'torrent', lng, lat, force }] : [];
    });
  }
}

/** Everything in view that the water may have to go round. */
function* obstaclesIn({ bounds, streets, fixtures, agents }: SightScene): Iterable<Obstacle> {
  const seen = (at: LngLat) => inside(bounds, at);
  // One more tile with each look: it takes a moment.
  let fresh = 0;
  for (const wide of streets()) {
    if (!inView(wide.tile, bounds) || (!corners.has(wide.life) && fresh++)) continue;
    for (const one of standingIn(wide)) if (seen(one.at)) yield one;
  }
  for (const fixture of fixtures()) {
    const at =
      fixture.kind === 'utility-pole' ? fixture.pole.at : 'base' in fixture ? fixture.base : undefined; // prettier-ignore
    if (at && seen(at)) yield { at, half: 0.25, seed: seedOf(at) };
  }
  for (const { parked, vehicle, lng, lat } of agents)
    if (parked && vehicle && vehicle in VEHICLES && seen([lng, lat]))
      yield { at: [lng, lat], half: 1, seed: seedOf([lng, lat]) };
}
const seedOf = ([lng, lat]: LngLat) => hashString(`swirl:${lng.toFixed(6)},${lat.toFixed(6)}`);
