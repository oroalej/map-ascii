/**
 * What else throws colored light by night, for the one drawing that adds all of it up (draw.ts): the
 * headlight of a train and its lit windows, the lamps on the roofs of emergency vehicles, and lines of
 * fire in the fields (fields/burning.ts) strings of bulbs over tables (nightlife/lights.ts), and
 * billboards on a map that leans (billboards/). Each is told in meters from where it is; `Shine` puts it on
 * the canvas.
 */
import type { DrawingFrame } from '../drawings/frame';
import type { VisibleAgent } from '../life/simulate';
import { BEACON_COLORS, HEAD_COLOR } from '../life/lamps';
import { isEmergencyCraft } from '../life/emergency';
import { VEHICLES } from '../life/vehicles';

type LngLat = readonly [number, number];
type Color = readonly number[];
/** A light, all of it in m; what it doesn't say it doesn't have. */
export type Shine = {
  at: LngLat;
  /** The way it shines on the screen, 1 long: right and down. Without one it shines all round. */
  way?: readonly [number, number];
  /** So far from `at` it begins, the way it shines, and to the right of it. */
  ahead?: number;
  half?: number;
  reach: number;
  /** How high up it is: what is lower doesn't stop it. */
  high: number;
  /** 0-1, and more for one that is still bright farther off. */
  bright: number;
  /** Its colors at its left and its right end, as one looks at it. */
  colors: readonly [Color, Color];
  /** A beam gets so much wider to either side, m a m; without it, it lights all that is before it. */
  widens?: number;
  /** It falls through rows of windows, so far from the middle of one to that of the next. */
  windows?: number;
  /** It lights what is behind it too, as a line of fire does. */
  both?: true;
};

export const TRAIN_LIGHT = {
  /**
   * The lamp at the front of a locomotive: it reaches four times as far as a car's, and widens slowly,
   * so in a bend it sweeps over whatever is beside the track.
   */
  beam: { half: 0.9, reach: 95, widens: 0.22, high: 3.4, bright: 1.5, color: HEAD_COLOR },
  /**
   * The windows down each side of a coach, and the white of its tubes: two long rows, with the dark of
   * the doors between them. At 14 m/s no place may get brighter more than twice a second, so single
   * windows, 2 m apart, can't be told in it.
   */
  windows: { half: 8, apart: 8, reach: 10, high: 2.4, bright: 1.05, color: [1, 0.9, 0.64] },
} as const;

/**
 * The lamps of emergency vehicles go round: a red beam and a blue one, back to back. No place may get
 * brighter more than twice a second, whatever is around it (SPEC.md §4), so they turn slowly, no more
 * than two vehicles light the street at once, and only one while a storm has its lightning.
 */
export const SIREN_LIGHT = {
  /** One turn, s: each place has a beam go over it twice in it, softly. */
  turn: 2.8,
  most: 2,
  storm: 1,
  /** As high as the eaves of a small house, whose roof it goes over; of a higher one it lights the wall. */
  high: 5,
  reach: 30,
  half: 0.4,
  widens: 0.9,
  bright: 1.15,
  /** The vehicle itself, whose own lamps blink, stays out of it: so far from its middle, m, more than half its width. */
  clear: 0.8,
  /** One whose place another is about to take is fainter: so near to its distance from the middle, m. */
  fades: 4,
} as const;

export const FIRE_LINE = {
  reach: 25,
  high: 3,
  bright: 0.95,
  color: [1, 0.46, 0.1],
} as const;

/** The bulbs over the tables of a place: as high as they hang, so its walls stop them. */
export const TABLE_LIGHT = { high: 3 } as const;

/** Which way on the screen a place is from another, 1 long. */
const wayTo = ({ placement, view: { cellDev } }: DrawingFrame, from: LngLat, to: LngLat) => {
  const [[a, b], [c, d]] = [placement.toCell(...from), placement.toCell(...to)];
  const [x, y] = [(c - a) * cellDev.w, (d - b) * cellDev.h];
  const long = Math.hypot(x, y) || 1;
  return [x / long, y / long] as const;
};

function trainLights(frame: DrawingFrame, car: VisibleAgent, shine: (light: Shine) => void) {
  const { beam, windows } = TRAIN_LIGHT;
  const at = [car.lng, car.lat] as const;
  const { length, width } = VEHICLES[car.vehicle!];
  if (car.vehicle === 'locomotive') {
    const { half, reach, widens, high, bright, color } = beam;
    shine({ at, way: wayTo(frame, at, car.ahead!), ahead: length / 2, half, reach, widens, high, bright, colors: [color, color] }); // prettier-ignore
    return;
  }
  const { half, apart, reach, high, bright, color } = windows;
  const [x, y] = wayTo(frame, at, car.side!);
  for (const way of [[x, y], [-x, -y]] as const) // prettier-ignore
    shine({ at, way, ahead: width / 2, half, reach, windows: apart, high, bright, colors: [color, color] }); // prettier-ignore
}

function sirenLights(
  { time }: DrawingFrame,
  { lng, lat, beacon, vehicle, inspectionId = 0 }: VisibleAgent,
  share: number,
  shine: (light: Shine) => void,
) {
  const { turn, high, reach, half, widens, bright, clear } = SIREN_LIGHT;
  const from = VEHICLES[vehicle!].width / 2 + clear;
  // Each at an angle of its own.
  const angle = 2 * Math.PI * ((time - (beacon!.late ?? 0)) / turn + ((inspectionId * 0.618) % 1));
  beacon!.colors.forEach((which, i) => {
    const color = BEACON_COLORS[which];
    const to = angle + i * Math.PI;
    shine({ at: [lng, lat], way: [Math.cos(to), Math.sin(to)], ahead: from, half, reach, widens, high, bright: bright * share, colors: [color, color] }); // prettier-ignore
  });
}

/** Lists all that shines in the frame but the screens and the lone lamps. */
export function shining(frame: DrawingFrame, shine: (light: Shine) => void) {
  const {
    agents,
    view,
    placement,
    storms,
    metersPerPx,
    fieldFires = [],
    nightLights = [],
    boardLights = [],
  } = frame;
  let sirens: { agent: VisibleAgent; off: number }[] | undefined;
  for (const agent of agents) {
    if (agent.kind === 'train') {
      if (!agent.parked && agent.ahead && agent.side) trainLights(frame, agent, shine);
    } else if (agent.beacon && !agent.parked && isEmergencyCraft(agent.vehicle)) {
      // One that is parked, as at a checkpoint, only blinks: its beams would drown what stands there.
      const [col, row] = placement.toCell(agent.lng, agent.lat);
      const off = Math.hypot(col * view.cellDev.w - view.width / 2, row * view.cellDev.h - view.height / 2); // prettier-ignore
      (sirens ??= []).push({ agent, off });
    }
  }
  const most = storms ? SIREN_LIGHT.storm : SIREN_LIGHT.most;
  sirens?.sort((a, b) => a.off - b.off);
  const next = sirens?.[most]?.off ?? Infinity;
  for (const { agent, off } of sirens?.slice(0, most) ?? []) {
    const share = Math.min(1, ((next - off) * metersPerPx) / SIREN_LIGHT.fades);
    if (share > 0) sirenLights(frame, agent, share, shine);
  }
  const { reach, high, bright, color } = FIRE_LINE;
  for (const { at, before, half, strength } of fieldFires)
    shine({ at, way: wayTo(frame, at, before), half, reach, high, bright: bright * strength, colors: [color, color], both: true }); // prettier-ignore
  for (const { at, reach, bright, color } of nightLights)
    shine({ at, reach, bright, ...TABLE_LIGHT, colors: [color, color] });
  for (const light of boardLights) shine(light);
}
