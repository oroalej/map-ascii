/**
 * The way of a car between its lane and a parking bay: a little to the far side where the bay is near,
 * round in one bend, and straight in. Out of it the same way back. Metres here, tile units where it says
 * so.
 */
import type { Pose } from '../curves';

/** Metres between the places of a track. */
const STEP = 0.1;
/** A car turns no wider than it likes to, and this much of its way in is straight. */
const BEND = { most: 5, straight: 0.3 } as const;
/**
 * To the far side first where the bay is less than `room` m across, by up to `most` m, over at least
 * `over` m, and `slope` times as long as it is wide.
 */
const SWING = { room: 4.5, most: 0.7, over: 2.4, slope: 4.5 } as const;
/** What is left to steer straight in, before the bend of a car that doesn't swing out. */
const LEAD = 0.4;
/** The bend is a quarter, more or less this, as a cosine. */
const SQUARE = 0.5;

/** Where a body's middle goes, tile units, each place `STEP` m or so on, and which way it moves there. */
export type Track = { readonly places: Float64Array; readonly length: number };

/** From 0 to 1, starting and ending gently. */
export const smooth = (t: number) => t * t * (3 - 2 * t);

/** How far a car swings out for a bay `across` m from the middle of its lane; not on its way out. */
export const swingFor = (across: number, leaving = false): number =>
  leaving ? 0 : Math.max(0, Math.min(SWING.most, SWING.room - across));

const overFor = (swing: number) =>
  swing > 0.01 ? Math.max(SWING.over, SWING.slope * swing) : LEAD;

/** How far before a bay `across` m from its lane a car starts to turn in, or is again in its lane, m. */
export function leadFor(across: number, leaving = false): number {
  const swing = swingFor(across, leaving);
  return overFor(swing) + Math.min(BEND.most, across + swing - BEND.straight);
}

/**
 * The way from one pose to another a quarter turn away, both as the car moves there: backwards, that
 * is against its heading. None if there is no room to turn between the two.
 */
export function trackBetween(
  from: Pose,
  to: Pose,
  perMeter: number,
  leaving = false,
): Track | undefined {
  const { hx, hy } = from;
  const turn = hx * to.hy - hy * to.hx,
    straight = hx * to.hx + hy * to.hy;
  if (Math.abs(straight) > SQUARE) return;
  const side = turn > 0 ? 1 : -1;
  const [dx, dy] = [(to.x - from.x) / perMeter, (to.y - from.y) / perMeter];
  // Along the lane, and across it to the side of the bay.
  const ahead = dx * hx + dy * hy,
    across = (dy * hx - dx * hy) * side;
  if (across <= BEND.straight) return;
  const swing = swingFor(across, leaving);
  const angle = Math.atan2(Math.abs(turn), straight);
  const reach = (across + swing) / Math.sin(angle);
  const half = Math.tan(angle / 2);
  const radius = Math.min(BEND.most, (reach - BEND.straight) / half);
  /** Where the bend begins, along the lane, and how long it is. */
  const bend = ahead - reach * Math.cos(angle) - radius * half;
  if (radius <= 0 || bend < 0) return;
  const over = Math.min(bend, overFor(swing));
  if (swing > 0 && over < (swing * SWING.slope) / 2) return;
  const arc = radius * angle,
    last = reach - radius * half;
  const length = bend + arc + last;
  const count = Math.max(2, Math.ceil(length / STEP) + 1);
  const places = new Float64Array(count * 4);
  for (let i = 0; i < count; i++) {
    const at = (i / (count - 1)) * length;
    let u: number, v: number, a: number;
    if (at <= bend) {
      const t = over ? Math.max(0, at - (bend - over)) / over : 0;
      u = at;
      v = -swing * smooth(t);
      a = over ? Math.atan((-swing * 6 * t * (1 - t)) / over) : 0;
    } else if (at <= bend + arc) {
      a = (at - bend) / radius;
      u = bend + radius * Math.sin(a);
      v = -swing + radius * (1 - Math.cos(a));
    } else {
      a = angle;
      const on = last - (at - bend - arc);
      u = ahead - on * Math.cos(a);
      v = across - on * Math.sin(a);
    }
    const c = Math.cos(a),
      s = Math.sin(a) * side;
    places[i * 4] = from.x + (hx * u - hy * v * side) * perMeter;
    places[i * 4 + 1] = from.y + (hy * u + hx * v * side) * perMeter;
    places[i * 4 + 2] = hx * c - hy * s;
    places[i * 4 + 3] = hy * c + hx * s;
  }
  return { places, length };
}

/** The pose of a body `at` m along a track; `back`, of one that goes along it in reverse gear. */
export function poseOn({ places, length }: Track, at: number, back: boolean, out: Pose): Pose {
  const last = places.length / 4 - 1;
  const place = Math.max(0, Math.min(1, at / length)) * last;
  const i = Math.min(last - 1, Math.floor(place)),
    t = place - i;
  const value = (k: number) =>
    places[i * 4 + k]! + (places[i * 4 + 4 + k]! - places[i * 4 + k]!) * t;
  const hx = value(2),
    hy = value(3);
  const norm = (Math.hypot(hx, hy) || 1) * (back ? -1 : 1);
  out.x = value(0);
  out.y = value(1);
  out.hx = hx / norm;
  out.hy = hy / norm;
  return out;
}
