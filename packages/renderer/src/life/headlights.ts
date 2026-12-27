/**
 * What a vehicle's headlights light (drawings/headlights.ts draws it): how far and how wide, how much
 * of that fog turns into a short bright cone, and who in front of them is in the way.
 */
import { headlightLook, oneLamp } from './headlight-looks';
import { thrown } from './lamp-shadows';
import { flashLit } from './lamps';
import { SOURCES } from './light-sources';
import type { VisibleAgent } from './simulate';
import { ramp } from './sky';
import { hasTurnSignals } from './turn-signals';
import { VEHICLES } from './vehicles';

export const HEADLIGHTS = {
  /** How far they reach, m, and how much of that is left in the thickest fog, which swallows them. */
  reach: 24,
  swallowed: 0.55,
  /** With two lamps: how far from the middle each is, of the width, and how it widens, m a m. */
  pair: { off: 0.36, spread: 0.25 },
  /**
   * A motorcycle has one, narrower and weaker, and so has a tricycle, whose motorcycle is to the left of
   * its sidecar, m.
   */
  single: { reach: 21, spread: 0.27, strength: 0.9, left: 0.4 },
  /** From how dark on they shine, and where all the way, of `1 - lampDay` (life/lamp-day.ts). */
  dusk: [0.25, 0.7],
  /** From how hard a rain on drivers have them on by day, where all do, and how dark that is to them. */
  rain: { from: [0.45, 0.85], dark: 0.6 },
  /** How much of it still shows by day, under a storm. */
  day: 0.9,
  /** So many times as bright while the driver blinks them (lamps.ts `FLASH`). */
  flash: 1.6,
  /** The cone of lit fog: how long before sunrise and in full daylight, m, and how much daylight leaves of it. */
  cone: { long: [18, 9.5], day: 0.9, spread: 0.36 },
  /** Where a driver sees this little already, the fog in their light is as bright as it gets. */
  thick: 0.45,
  /** From how much daylight on it shortens, and where it is at its shortest. */
  sunrise: [0.3, 0.9],
  /** The red round tail lamps in fog: how far, m, and how bright, going and braking. */
  tail: { far: 3.2, glow: [0.6, 1] },
  /** So much of the edge of a roof they light, m, as if it were its wall; and of a crown. */
  wall: 1.3,
  /** How high up a wall they light, m, where it is seen (tilt.ts). */
  high: 2.6,
  crown: 3,
} as const;

/** The light of one vehicle: m, and 0-1, but its strength may be a little more. */
export type Headlights = {
  /** How far to the right of its middle they are, how far each is from there, how far they reach, how they widen, and how bright they are. */
  side: number;
  off: number;
  reach: number;
  spread: number;
  strength: number;
  /** Their color and how crisp the light's edge is (headlight-looks.ts), and how much of that its left and right lamp give. */
  cool: number;
  hard: number;
  lamps: readonly [left: number, right: number];
  /** The lit fog's length and strength, and the glow round its tail lamps. */
  cone: number;
  fog: number;
  tail: number;
};

/** How far to the right of the middle between them most of their light comes from: from the side of the one that burns. */
export const leaning = ({ off, lamps: [left, right] }: Pick<Headlights, 'off' | 'lamps'>): number =>
  (off * (right - left)) / (left + right);

/** The daylight that drivers go by: that of the lamps, and in hard rain no more than so much. */
export const driversDay = (lampDay: number, rain: number): number =>
  Math.min(lampDay, 1 - HEADLIGHTS.rain.dark * ramp(rain, ...HEADLIGHTS.rain.from));

/** Whether a vehicle has its lamps on when it is dark: a motor vehicle that is out on the road, and runs. */
export const hasHeadlights = ({ kind, vehicle, parked, dim }: VisibleAgent): boolean =>
  kind === 'vehicle' && !parked && !dim && hasTurnSignals(vehicle);

/**
 * What a vehicle's lamps do where a driver sees `blind` little (life/street-fog.ts), or undefined if
 * nothing shows. `lampDay`: the daylight lamps go by; `daylight`: the sun's own.
 */
export function headlightsOf(
  agent: VisibleAgent,
  lampDay: number,
  daylight: number,
  blind: number,
): Headlights | undefined {
  if (!hasHeadlights(agent)) return undefined;
  const { pair, single, cone, tail } = HEADLIGHTS;
  const look = headlightLook(agent);
  const two = !oneLamp(agent.vehicle);
  const by = ramp(daylight, ...HEADLIGHTS.sunrise);
  const one = (two ? 1 : single.strength) * look.strength;
  const blinks = flashLit(agent.flash) ? HEADLIGHTS.flash : 1;
  const strength =
    one * blinks * ramp(1 - lampDay, ...HEADLIGHTS.dusk) * (1 - (1 - HEADLIGHTS.day) * by);
  const fog = Math.min(one, 1) * Math.min(1, blind / HEADLIGHTS.thick) * (1 - (1 - cone.day) * by);
  if (Math.max(strength, fog) < 0.05) return undefined;
  const apart = two ? pair.off * VEHICLES[agent.vehicle!].width : 0;
  return {
    side: agent.vehicle === 'tricycle' ? -single.left : 0,
    off: apart,
    reach: (two ? HEADLIGHTS.reach : single.reach) * look.reach * (1 - (1 - HEADLIGHTS.swallowed) * blind), // prettier-ignore
    spread: (two ? pair.spread : single.spread) * look.spread,
    strength,
    cool: look.cool,
    hard: look.hard,
    lamps: look.lamps,
    cone: cone.long[0] + (cone.long[1] - cone.long[0]) * by,
    fog,
    tail: blind * tail.glow[+(agent.lamps?.kind === 'brake')]!,
  };
}

/** Whoever may stand in a beam: their middle and half their length and width, m, and the way they face. */
export type Stander = {
  x: number;
  y: number;
  half: readonly [along: number, across: number];
  way: readonly [number, number];
  /** How tall they are, m. */
  tall: number;
};
/** From how far ahead it is dark behind them, how far to the right they are, half how wide, and for how long, m. */
export type InWay = readonly [from: number, side: number, half: number, gap: number];

/** So many of those nearest to a vehicle leave a gap in its light. */
export const IN_WAY = 4;
/** Farther than any light goes, m. */
const FOREVER = 1000;
const GAP = {
  /** A vehicle is lit so far from its near end, m. */
  lit: 1.4,
} as const;

/** Those nearest ahead of lamps at `x`, `y` that shine `way`, `reach` m far and `spread` m a m wide. */
export function inTheWay(
  { x, y, way: [fx, fy] }: Pick<Stander, 'x' | 'y' | 'way'>,
  { off, reach, spread }: Pick<Headlights, 'off' | 'reach' | 'spread'>,
  others: readonly Stander[],
): InWay[] {
  const found: InWay[] = [];
  for (const other of others) {
    const dx = other.x - x,
      dy = other.y - y;
    const ahead = dx * fx + dy * fy;
    if (ahead < 0.3 || ahead > reach || Math.abs(dy * fx - dx * fy) > ahead + 6) continue;
    const side = dy * fx - dx * fy;
    const [long, wide] = other.half;
    const along = Math.abs(other.way[0] * fx + other.way[1] * fy);
    const aside = Math.abs(other.way[0] * fy - other.way[1] * fx);
    const half = along * wide + aside * long;
    if (Math.abs(side) > half + off + ahead * spread) continue;
    const deep = along * long + aside * wide;
    const from = ahead - deep + Math.min(2 * deep, GAP.lit);
    // Behind what is lower than the lamps it ends, as every shadow does.
    const gap = Math.min(FOREVER, 2 * deep + thrown(ahead + deep, SOURCES.headlight.high, other.tall)); // prettier-ignore
    const next: InWay = [from, side, half, gap];
    let at = found.length;
    while (at && found[at - 1]![0] > from) at--;
    if (at < IN_WAY) found.splice(at, 0, next);
    if (found.length > IN_WAY) found.pop();
  }
  return found;
}

export const IN_EYES = {
  /**
   * Someone on foot minds a light so near, m, times how bright it is, that is at least so bright, 0-1,
   * if they face it so much (a cosine).
   */
  near: 10,
  strength: 0.6,
  facing: 0.5,
  /** One of them at most every so many s; while nobody does, it is looked at again after so long. */
  apart: [14, 30],
  look: 0.5,
} as const;

/** Whether lamps at `x`, `y` that shine `way` are in the eyes of `other`. */
export function inTheEyes(
  { x, y, way: [fx, fy] }: Pick<Stander, 'x' | 'y' | 'way'>,
  { off, spread, strength }: Pick<Headlights, 'off' | 'spread' | 'strength'>,
  other: Pick<Stander, 'x' | 'y' | 'way'>,
): boolean {
  const dx = other.x - x,
    dy = other.y - y;
  const ahead = dx * fx + dy * fy;
  return (
    strength >= IN_EYES.strength &&
    ahead > 0.3 &&
    ahead < IN_EYES.near * strength &&
    Math.abs(dy * fx - dx * fy) < off + ahead * spread &&
    other.way[0] * fx + other.way[1] * fy < -IN_EYES.facing
  );
}

/** How strong they are, of what a pair of good ones gives: how far they are seen to reach goes by the cube root of that. */
export const powerOf = ({
  reach,
  strength,
  lamps: [left, right],
}: Pick<Headlights, 'reach' | 'strength' | 'lamps'>) =>
  // prettier-ignore
  (left + right) * strength * (reach / HEADLIGHTS.reach) ** 3;
