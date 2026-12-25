/**
 * The dust behind a vehicle on a map that leans (SPEC.md §3 "Tilt"), beside the grains by its wheels
 * (dust-trails.ts): a cloud that is thickest and lowest right behind it, climbs, and is carried off by
 * the wind over the fields and houses beside the road until it has thinned out. The low sun shines
 * through it. On a flat map there is none.
 */
import { localMetricProjection, METERS_PER_DEGREE } from '@atlas/shared';
import { ramp } from '../characters';
import type { WindNow } from '../life/wind';
import { sample } from '../life/random';
import { type Climb, climbed, leanAt, windAt } from '../rise/lean';
import { type Head, type Look, Plume, viewFrom } from '../rise/plume';
import { between } from '../touch/ink';
import type { LiveTouch } from '../touch/touches';
import type { LngLat, WildScene } from './scene';

type Meters = readonly [east: number, south: number];
const southward = (at: LngLat) => localMetricProjection([...at], { north: -METERS_PER_DEGREE });

export const CLOUDS = {
  /** A puff comes up every so many m, and so many hang in the air in a view at most. */
  every: 2.2,
  most: 72,
  /** How long one hangs there, s, and how much of that the smallest vehicle's do. */
  seconds: [8, 14],
  small: 0.6,
  /** How wide it is as it comes up behind a car, m, and how much it grows, m for each √s. */
  size: 0.9,
  grows: 1,
  /** How high it comes behind a car at a crawl and at full speed, m, and how soon, s. */
  tops: [1.5, 6],
  soon: 4,
  /** How thick it is at first, 0-1. */
  dense: 0.85,
  /** How fast it is drawn along after the vehicle, as a share of its speed, and how soon that is over, s. */
  drawn: 0.22,
  slows: 0.6,
  /** How fast the air takes it along in a wind of 1, m/s, how much slower in a calm; and a gust of 1 by so much more. */
  steady: 2.4,
  bends: 1.2,
  gust: 3,
  /** How fast they drift apart, m/s. */
  spreads: 0.22,
  /** They move on so often, 1/s, as a cloud is drawn (rise/plume.ts), and never by more than so many s at once. */
  steps: 12,
  gap: 1,
  /** Whoever it drifts over shows it: it is this old by then, s, and so near, m; and looked at so often, s. */
  coughs: { from: 1.5, to: 7, reach: 5, chance: 0.5, again: 1 },
  /** So far out of the view it is forgotten, m; and what hangs here starts anew so far from where it began. */
  beyond: 30,
  strays: 3000,
} as const;
const TAGS = { long: 461, wide: 462, way: 463, out: 464, pick: 465 } as const;
/** Pale earth in the light, and brown where it shades itself. */
const DUST: Look = { tones: [0x6b5636, 0xecd9b4], glyphs: "&%*o+=:~'." };

/** What raises it: from which place on, m/s, beside a car 1; how dry the ground is, 0-1; and who. */
export type Wheels = {
  id: number;
  at: LngLat;
  way: Meters;
  far: number;
  pace: number;
  size: number;
  width: number;
  dry: number;
};
type Puff = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  own: Meters;
  n: number;
  born: number;
  seconds: number;
  size: number;
  dense: number;
  climb: Climb;
};
/** How far a vehicle still goes until its next puff, m, and how many it wants to hang behind it. */
type Track = { left: number; wants: number; seen: number };

const airOf = ({ strength }: WindNow) => CLOUDS.steady * strength ** CLOUDS.bends;

export class DustClouds {
  private puffs: Puff[] = [];
  private readonly tracks = new Map<number, Track>();
  private plume = new Plume();
  /** The place they are counted from, m. */
  private anchor: LngLat = [0, 0];
  private metric = southward([0, 0]);
  private serial = 0;
  private moved = -Infinity;
  private looked = -Infinity;

  /** A vehicle has gone a step. */
  raise({ id, at, way, far, pace, size, width, dry }: Wheels, { clock }: WildScene) {
    const seconds = CLOUDS.seconds[1] * Math.max(CLOUDS.small, Math.min(1, size));
    const wants = (pace * seconds) / CLOUDS.every;
    const track = this.tracks.get(id) ?? { left: 0, wants, seen: clock };
    this.tracks.set(id, Object.assign(track, { wants, seen: clock }));
    // They share what may be in the air.
    let all = 0;
    for (const [one, { wants, seen }] of this.tracks)
      if (clock - seen < 2) all += wants;
      else this.tracks.delete(one);
    track.left -= far;
    if (track.left > 0) return;
    track.left = Math.max(0, track.left + CLOUDS.every * Math.max(1, all / CLOUDS.most));
    if (this.puffs.length >= CLOUDS.most) return;
    if (!this.puffs.length) this.settle(at);
    const [x, y] = this.metric.to([...at]);
    const n = ++this.serial;
    const dice = (tag: number) => sample(n, id, tag);
    const hard = Math.min(1.7, Math.max(0.55, size)),
      fast = ramp(pace, [1.5, 9]);
    const [turn, out] = [2 * Math.PI * dice(TAGS.way), CLOUDS.spreads * Math.sqrt(dice(TAGS.out))];
    const off = (dice(TAGS.wide) - 0.5) * 0.5 * width;
    this.puffs.push({
      x: x - way[1] * off,
      y: y + way[0] * off,
      vx: way[0] * pace * CLOUDS.drawn,
      vy: way[1] * pace * CLOUDS.drawn,
      own: [Math.cos(turn) * out, Math.sin(turn) * out],
      n,
      born: clock,
      seconds: between(CLOUDS.seconds, dice(TAGS.long)) * Math.max(CLOUDS.small, Math.min(1, size)),
      size: CLOUDS.size * hard * (0.8 + 0.4 * dice(TAGS.wide)),
      dense: CLOUDS.dense * dry * (0.55 + 0.45 * fast) * (0.7 + 0.3 * hard),
      climb: { top: between(CLOUDS.tops, fast) * hard, soon: CLOUDS.soon },
    });
  }

  /** What hangs there now, as a touch of the frame; `over` is told a place it drifts across, now and then. */
  update(scene: WildScene, over: (at: LngLat, scene: WildScene) => void): LiveTouch | undefined {
    const { clock, tilt, bounds } = scene;
    if (!tilt) {
      if (this.tracks.size) this.clear();
      return undefined;
    }
    if (!this.puffs.length) return undefined;
    const middle: LngLat = [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2];
    const from = this.metric.to(middle);
    if (Math.hypot(...from) > CLOUDS.strays) {
      this.clear();
      return undefined;
    }
    const view = viewFrom(
      this.metric.to([bounds[0], bounds[3]]),
      this.metric.to([bounds[2], bounds[1]]),
      [0, 0],
    );
    this.drift(scene, view);
    if (!this.puffs.length) return undefined;
    const { coughs } = CLOUDS;
    if (clock - this.looked >= coughs.again || clock < this.looked) {
      this.looked = clock;
      const old = this.puffs.filter(({ born }) => clock - born > coughs.from && clock - born < coughs.to); // prettier-ignore
      const one = old[Math.floor(sample(this.serial, Math.floor(clock), TAGS.pick) * old.length)];
      if (one) over(this.metric.from([one.x, one.y]), scene);
    }
    const air = {
      ...{ clock, sun: scene.sunAltitude, minutes: scene.minutes, view },
      lean: leanAt(tilt, [-from[0], -from[1]]),
    };
    const { puffs, plume } = this;
    const heads = () => puffs.map((puff) => headOf(puff, clock));
    return {
      ...{ id: 4095, at: this.anchor, age: 0, seconds: Infinity, layer: 'over', calm: true },
      draw: (pen) => plume.draw(pen, heads, air),
    };
  }
  clear() {
    this.puffs = [];
    this.tracks.clear();
    this.moved = this.looked = -Infinity;
  }

  private settle(at: LngLat) {
    this.anchor = at;
    this.plume = new Plume();
    this.metric = southward(at);
  }

  /** The wind takes them along, and those that have thinned out or are far out of the view are gone. */
  private drift({ clock, wind, gust }: WildScene, view: ReturnType<typeof viewFrom>) {
    const gone = clock - this.moved;
    if (gone >= 0 && gone < 1 / CLOUDS.steps) return;
    this.moved = clock;
    if (gone < 0 || !Number.isFinite(gone)) return;
    const dt = Math.min(gone, CLOUDS.gap);
    const air = wind ? airOf(wind) : 0;
    const slows = 1 - Math.exp(-dt / CLOUDS.slows);
    const { beyond } = CLOUDS;
    this.puffs = this.puffs.filter((puff) => {
      const since = clock - puff.born;
      const { x, y } = puff;
      if (since >= puff.seconds || x < view[0] - beyond || x > view[2] + beyond || y < view[1] - beyond || y > view[3] + beyond) return false; // prettier-ignore
      const pushed = gust?.(...this.metric.from([x, y])) ?? 0;
      const blows = (air + CLOUDS.gust * pushed) * windAt(climbed(puff.climb, since));
      const [east, south] = wind?.dir ?? [0, 0];
      puff.vx += (east * blows + puff.own[0] - puff.vx) * slows;
      puff.vy += (south * blows + puff.own[1] - puff.vy) * slows;
      puff.x += puff.vx * dt;
      puff.y += puff.vy * dt;
      return true;
    });
  }
}

/** Up in no time, thickest right behind the wheels, and ever thinner as it grows. */
function headOf({ x, y, n, born, seconds, size, dense, climb }: Puff, clock: number): Head {
  const since = clock - born;
  const age = Math.min(1, since / seconds);
  return {
    ...{ x, y, n, age, since, climb, look: DUST },
    size: size + CLOUDS.grows * Math.sqrt(since),
    dense: dense * Math.min(1, 0.3 + 2 * since) * (1 - age) ** 1.2,
  };
}
