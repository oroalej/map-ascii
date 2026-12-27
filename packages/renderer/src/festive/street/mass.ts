/**
 * A Mass in the open air before a church, from straight above: light from the doors of the church,
 * and aisles that keep the crowd in blocks. For a while lines of people walk up them to the front.
 * Where a city's pack has an altar outside, that is there too: on a lit platform under a canopy,
 * with priests in white and a choir. Without one all face the church, where the Mass is.
 */
import { localMetricProjection, type MassRoute } from '@atlas/shared';
import { eventGroundAllows, groundForRoute } from '../../life/ground-events';
import { bust, flame, isMark } from '../../scenes/people';
import { closeOf } from '../../scenes/ranks';
import { On, type Ink, type Stage } from '../../scenes/stage';
import type { LngLat } from '../types';
import { DRY, type FestiveWeather } from '../weather';
import { block, from, placed, type Dressed, type Place } from './block';
import { canvas } from './canvas';
import { image } from './image';

/** When what happens, as shares of it: the altar bells of the consecration, peace is given, they walk up, and they wave farewell. */
export const MASS = {
  bells: [0.48, 0.5, 0.52],
  peace: [0.56, 0.6],
  lines: [0.62, 0.72],
  farewell: [0.73, 0.775],
} as const;
export const during = (progress: number, [from, to]: readonly [number, number]) =>
  progress >= from && progress < to;

/** The platform: half of how broad it is and how deep, m; and how far it is to those in front. */
const PLATFORM = { broad: 7, deep: 4 } as const;
const APRON = 5;
/** Aisles: half their width, how far apart they are across, and along, m, and to where they run. */
const AISLE = { half: 1.3, across: 17, along: 19, first: 24, far: 130 } as const;
/** From how large a character on the crowd is but a grain, without aisles, m. */
const NONE = 2.4;
/** The choir: the ground it stands on beside the platform, m. */
const CHOIR = { out: [-1.5, 4.5], aside: [10, 21] } as const;
/** How far the altar's light reaches, m. */
const SHINES = 24;

/** Where the altar is, and the way from it to the people, radians clockwise from east. */
export type Altar = { at: LngLat; angle: number };
const altars = new WeakMap<MassRoute, Altar>();
/**
 * As close to the church as there is open ground, on the way to it from where they gather; or where
 * the city says.
 */
export function altarOf(route: MassRoute): Altar {
  const saved = altars.get(route);
  if (saved) return saved;
  const { site } = route;
  const frame = localMetricProjection(site.location);
  const [x, y] = frame.to(site.anchor);
  const off = Math.hypot(x, y) || 1;
  const [hx, hy] = [x / off, y / off];
  const ground = groundForRoute(route);
  let near = off;
  while (near > 1 && off - near < 40 && eventGroundAllows(ground, [frame.from([hx * (near - 1), hy * (near - 1)])])) near--; // prettier-ignore
  const middle = near + PLATFORM.deep;
  const at = site.altar?.at ?? frame.from([hx * middle, hy * middle]);
  const altar = { at, angle: Math.atan2(-hy, hx) };
  altars.set(route, altar);
  return altar;
}

/** The altar on a stage, ahead of it the people. */
function onStage(stage: Stage, { at, angle }: Altar): Place {
  const [x, y] = stage.spot([at[0], at[1]]);
  return { x, y, cos: Math.cos(angle), sin: Math.sin(angle) };
}
const nearestOf = (value: number, every: number) => Math.abs(value - Math.round(value / every) * every); // prettier-ignore

/** Whether the ushers keep a place free: the platform and what is before it, the choir, and the aisles. */
export function keepsFree(stage: Stage, altar: Altar, outside: boolean) {
  const place = onStage(stage, altar);
  // From farther up an aisle is a character at least.
  const [half, deep] = [Math.max(AISLE.half, 0.5 * stage.wide), Math.max(AISLE.half, 0.5 * stage.tall)]; // prettier-ignore
  const [upright, level] = Math.abs(place.cos) > 0.7 ? [half, deep] : [deep, half];
  return (x: number, y: number) => {
    const [out, aside] = from(place, x, y);
    const side = Math.abs(aside);
    if (outside && out < PLATFORM.deep + APRON && out > -PLATFORM.deep - 2 && side < 24) return true; // prettier-ignore
    if (out < 0 || out > AISLE.far || stage.wide > NONE) return false;
    return (
      nearestOf(aside, AISLE.across) < level ||
      (out > AISLE.first - 4 && nearestOf(out - AISLE.first, AISLE.along) < upright)
    );
  };
}

const GOLD: Ink = 0xffd062,
  LINEN: Ink = 0xfffaf0;
const BLOOMS: readonly Ink[] = [0xfff6ee, 0xffa6c0, 0xffdc6a, 0xfff6ee];
/** What one sees of the platform `out` m toward the people of its middle and `aside` m to its right. */
function boards(out: number, aside: number, own: number): readonly [string, Ink] | undefined {
  const [a, b] = [Math.abs(out) / PLATFORM.deep, Math.abs(aside) / PLATFORM.broad];
  if (a >= 1 || b >= 1) return undefined;
  // The table in the middle of it, under its white cloth.
  if (out > -0.6 && out < 1.1 && Math.abs(aside) < 2)
    return Math.abs(aside) > 1.4 ? ['#', GOLD] : ['#', LINEN];
  // Flowers all along its front, and at its corners.
  if (out > PLATFORM.deep - 1.3 || (b > 0.84 && a > 0.4))
    return [own < 0.4 ? '*' : own < 0.7 ? '%' : '&', BLOOMS[Math.floor(own * 97) % BLOOMS.length]!];
  // The canopy over the back of it, in strips of white and gold.
  if (out < -1.4) return [a > 0.8 || b > 0.8 ? '#' : '=', Math.floor((aside + 40) / 1.6) & 1 ? GOLD : LINEN]; // prettier-ignore
  if (b > 0.9) return ['#', 0xc99a5c];
  return ['=', 0xb8383e];
}

/** What is stretched over the altar, and over the choir. */
const CANVAS: readonly Ink[] = [0xf4efe2, 0xe8c25a, 0xf4efe2],
  SHEET: readonly Ink[] = [0x5a8fd8, 0x4f80c4];
const SINGERS: Dressed = {
  coats: [0xf4f0fa, 0xf4f0fa, 0xd8404a, 0xe4dcf4],
  caps: [0x7a5c4c, 0x86665a, 0x6c5146],
};

/** Draws it all but the crowd; `outside`: with an altar there. */
export function altarScene(
  stage: Stage,
  altar: Altar,
  progress: number,
  night: number,
  { outside, follows }: { outside: boolean; follows: boolean },
  { cover, gale }: FestiveWeather = DRY,
) {
  const place = onStage(stage, altar);
  const { x, y } = place;
  if (!stage.sees(x, y, AISLE.far)) return;
  const { wide, tall, time } = stage;
  if (!outside) {
    stage.glow(...placed(place, -PLATFORM.deep, 0), SHINES * 1.2, 0xffd08a, 0.8 * night);
    if (!isMark(stage) && during(progress, MASS.lines)) lines(stage, place);
    return;
  }
  stage.glow(x, y, SHINES, 0xffdca0, 0.35 + 0.75 * night, 3.5);
  if (night > 0.2) stage.glow(...placed(place, 3, 0), 12, 0xfff0d0, 0.45 * night);
  const reach = Math.hypot(PLATFORM.broad, PLATFORM.deep);
  const [col0, row0] = [Math.floor(x / wide), Math.floor(y / tall)];
  const [across, down] = [Math.ceil(reach / wide), Math.ceil(reach / tall)];
  for (let row = row0 - down; row <= row0 + down; row++)
    for (let col = col0 - across; col <= col0 + across; col++) {
      const [out, aside] = from(place, (col + 0.5) * wide, (row + 0.5) * tall);
      const seen = boards(out, aside, stage.grain(col, row, 81));
      if (seen) stage.set(col, row, seen[0], seen[1], On.land | On.lit);
    }
  const candles = [-1.7, 1.7, -5.8, 5.8];
  candles.forEach((aside, n) => {
    const [px, py] = placed(place, Math.abs(aside) > 3 ? 1.6 : 0.3, aside);
    flame(stage, n + 40, Math.floor(px / wide), Math.floor(py / tall), On.land);
  });
  if (follows && wide < 2) {
    const [px, py] = placed(place, -0.4, -PLATFORM.broad - 4.4);
    image(stage, 'statue', px, py, altar.angle, cover);
    stage.glow(px, py, 7, 0xffc65a, 0.3 + 0.5 * night);
  }
  // Rows of singers beside it, who sway together.
  block(stage, place, CHOIR.out, CHOIR.aside, SINGERS, Math.sin(time * 1.2) * 0.8);
  // Once it rains canvas is drawn over the altar from behind, and over most of the singers; the priests are under it.
  if (cover) {
    const [back, front] = [-PLATFORM.deep, PLATFORM.deep - 1.4];
    canvas(stage, place, [back, back + (front - back) * cover], [-PLATFORM.broad, PLATFORM.broad], CANVAS, gale); // prettier-ignore
    canvas(stage, place, [CHOIR.out[0] - 0.8, CHOIR.out[0] + 4.4 * cover], [CHOIR.aside[0] - 0.8, CHOIR.aside[1] + 0.8], SHEET, gale); // prettier-ignore
  }
  if (isMark(stage)) return;
  // The priests, in a short row behind the table.
  const [apart] = closeOf(stage);
  const step = Math.max(1.5, Math.abs(place.sin) * apart + Math.abs(place.cos) * tall);
  if (cover < 0.5) {
    const [half, bows] = [Math.min(3, Math.floor((PLATFORM.broad - 1) / step)), Math.sin(time * 0.35) > 0.8]; // prettier-ignore
    for (let i = -half; i <= half; i++) {
      const [px, py] = placed(place, -1.3 + (bows ? 0.4 : 0), i * step);
      bust(stage, 'priest', i + 7, Math.floor(px / wide), Math.floor(py / tall), i || Math.sin(time * 0.6) < 0.2 ? '##' : '\\/', On.land); // prettier-ignore
    }
  }
  if (during(progress, MASS.lines)) lines(stage, place);
}
/** How fast they come forward in the aisles, m/s, and how far they are from each other, m. */
const WALKS = 0.4,
  BEHIND = 1.9;
function lines(stage: Stage, place: Place) {
  const come = stage.time * WALKS;
  const step = Math.max(BEHIND, 1.3 * stage.tall);
  for (let aisle = -2; aisle <= 2; aisle++) {
    // Who gives it to them, at the front of each line.
    const front = PLATFORM.deep + 1.6;
    const [px, py] = placed(place, front, aisle * AISLE.across * 0.8);
    put(stage, 'priest', aisle + 90, px, py);
    for (let n = Math.ceil(come / step); n * step - come < 58; n++) {
      const out = front + 1.8 + (n * step - come);
      const near = Math.min(1, (out - front) / 12);
      const aside = aisle * AISLE.across * (0.8 + 0.2 * near);
      put(stage, 'pilgrim', n * 5 + aisle + 400, ...placed(place, out, aside));
    }
  }
}
const put = (stage: Stage, who: 'priest' | 'pilgrim', n: number, x: number, y: number) =>
  bust(stage, who, n, Math.floor(x / stage.wide), Math.floor(y / stage.tall), '##', On.land);
