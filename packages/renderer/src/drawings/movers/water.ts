/**
 * Water on and round whoever is out in it: drops off the soaked, rings and wakes in the flood, spray.
 */
import type { VisibleAgent } from '../../life/simulate';
import { type CraftType, VEHICLES } from '../../life/vehicles';
import { Flag } from '../../shaders/drawings/agents';
import { hazardGlints } from '../hazards';
import { hullOf } from '../rescue-boat';
import { DRIPS, dripsOf } from '../soaked-drips';
import { deepIn, type Ripple, wades, WADING } from '../wading';
import { pxOf } from './facing';
import { SPRAY } from './figures';
import { idOf, ownOf, restOf, wash } from './known';
import { count, drawn, dripped, list } from './list';
import { mixed } from './looks';
import type { Pen } from './pen';
import { STRIDE } from './sheet';
import { mark } from './stamp';
import { WAITS } from './wear';

/**
 * The drops off whoever is soaked, who was laid out as `one`: they fall right beside them, or off the
 * rim of their umbrella, and lie where they fell, on the ground's own characters and under everybody.
 */
export function drip(
  pen: Pen,
  agent: VisibleAgent,
  member: number,
  x: number,
  y: number,
  one: number,
) {
  const { box, east, south, time } = pen;
  const id = idOf(agent);
  if (!agent.soaked || !time || id === undefined || one >= count) return;
  const theirs = [pen.flags, pen.anchor, pen.standing, pen.glides] as const;
  const at = [
    pen.lng0 + (x - pen.origin[0]) / east,
    pen.lat0 + (y - pen.origin[1]) / south,
  ] as const;
  // As far as the margin round them goes, where there is a drop between two characters.
  const [cols, rows] = [4, 5].map((n) => Math.max(1.5, list[one * STRIDE + n]! / 2));
  const edge = [(cols! * box[0]) / east, (rows! * box[1]) / south] as const;
  const drops = dripsOf(8 * id + member, agent.soaked, at, edge, time, pen.size);
  pen.standing = pen.below = pen.flat = true;
  pen.glides = false;
  for (const { glyph, lng, lat, age } of drops) {
    pen.flags = theirs[0];
    const next = count;
    mark(pen, glyph, ...pxOf(pen, lng, lat), mixed(...DRIPS.colors, age));
    if (count > next) dripped.push(next);
  }
  [pen.flags, pen.anchor, pen.standing, pen.glides] = theirs;
  pen.below = pen.flat = false;
}

/** How deep in the flood it goes or stands, m; dry from 0 down. On foot, only who wades has a speed. */
export const depthOf = (pen: Pen, { lng, lat, kind, speed }: VisibleAgent) =>
  pen.time && pen.frame.flooded && !pen.measured && !pen.aloft
    ? deepIn(pen.frame.flooded(lng, lat), kind === 'vehicle' || speed !== undefined)
    : 0;

/** Marks on the water round somebody at a place, under everyone. */
function float(pen: Pen, marks: readonly Ripple[], x: number, y: number, glows = false) {
  const { box } = pen;
  const before = pen.flags;
  pen.flags &= ~Flag.whole;
  pen.below = true;
  for (const { glyph, across, down, color } of marks)
    mark(pen, glyph, x + across * box[0], y + down * box[1], color, glows);
  pen.below = false;
  pen.flags = before;
}

/** The way it looks, a meter long, m east and south. */
const looks = (pen: Pen) => [pen.fx * pen.metersPerPx, pen.fy * pen.metersPerPx] as const;

/** The water round the legs of whoever is drawn there as the one instance `at`, if that shows. */
export function ripple(
  pen: Pen,
  agent: VisibleAgent,
  id: number | undefined,
  at: number,
  x: number,
  y: number,
  flap: number,
) {
  if (pen.size > WADING.whole || at >= count || id === undefined || agent.aboard) return;
  const deep = depthOf(pen, agent);
  if (!wades(deep)) return;
  const [ax, ay] = pxOf(pen, agent.lng, agent.lat);
  const place = { lng: agent.lng + (x - ax) / pen.east, lat: agent.lat + (y - ay) / pen.south };
  const walks = agent.speed === undefined ? restOf(agent, pen.time) < WAITS : agent.speed > 0;
  wash.treads({ id, ...place, deep, ahead: looks(pen) }, drawn[at]!, walks ? flap : undefined, ownOf(id, 27)); // prettier-ignore
}

/** What its rear wheels throw back off a wet street: a drop or two that come and go. */
export function spray(
  pen: Pen,
  agent: VisibleAgent,
  name: CraftType,
  x: number,
  y: number,
  speed: number,
) {
  const { tall, wide } = pen;
  const { length, width } = VEHICLES[name];
  const own = ownOf(idOf(agent), 23);
  // Two drops a wheel, or in all behind one that is only a character or two across.
  for (let i = 0; i < (width > wide + tall ? 4 : 2); i++) {
    const side = width > wide + tall ? (i & 1) * 2 - 1 : 0;
    const beat = pen.time * SPRAY.rate + own * 97 + i * 0.37 + (i >> 1) * 0.13;
    const flown = (beat % 1) / SPRAY.share;
    if (flown >= 1) continue;
    const back = length / 2 + wide * 0.6 + flown * speed * SPRAY.reach;
    const out = side * width * 0.35;
    const drop = SPRAY.drops[Math.floor(flown * SPRAY.drops.length)]!;
    mark(
      pen,
      drop,
      x - pen.fx * back + pen.rx * out,
      y - pen.fy * back + pen.ry * out,
      SPRAY.color,
    );
  }
}

/** What it does to the flood it goes or stands in. */
export function wade(
  pen: Pen,
  agent: VisibleAgent,
  name: CraftType,
  deep: number,
  x: number,
  y: number,
) {
  const { box, fx, fy, size } = pen;
  const id = idOf(agent);
  const { lng, lat, lamps } = agent;
  const hull = agent.rescue ? hullOf(Math.atan2(fy, fx), [pen.wide, pen.tall]) : VEHICLES[name];
  if (size <= WADING.hint && id !== undefined)
    float(
      pen,
      wash.drives({ id, lng, lat, deep, ahead: looks(pen) }, hull, size > WADING.whole),
      x,
      y,
    );
  if (lamps?.kind !== 'hazard' || !lamps.on) return;
  const [ahead, right] = [[fx / box[0], fy / box[1]] as const, [pen.rx / box[0], pen.ry / box[1]] as const]; // prettier-ignore
  float(pen, hazardGlints(VEHICLES[name], ahead, right, { size, night: pen.frame.daylight < 0.5, time: pen.time }), x, y, true); // prettier-ignore
}
