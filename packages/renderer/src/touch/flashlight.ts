/**
 * The visitor's flashlight (SPEC.md §4 "Flashlight"): after dark the mouse carries a round of light.
 * Here is where it shines, how far and how brightly. The print pass lights the characters
 * (shaders/ascii.ts), and the simulation is told while it shines (life/dazzle.ts).
 */
import { FLASHLIGHT_ZOOM, type CameraState } from '@atlas/shared';
import { viewportFor } from '../camera';
import { ramp } from '../characters';
import { metersPerCssPx } from '../grid';
import type { LifeLight } from '../life/dazzle';
import { NIGHT } from '../shaders/glyph';
import type { LiveTouch, Pen } from './touches';

export const FLASHLIGHT = {
  /** How far it reaches, m, and at least and at most, CSS px. */
  reachM: 20,
  least: 120,
  most: 230,
  /** Between these zooms it comes on. */
  zoom: [FLASHLIGHT_ZOOM - 0.5, FLASHLIGHT_ZOOM],
  /** How far the hand is behind the mouse, and how long the light takes to go on or off, ms. */
  lag: 45,
  fade: 160,
  /** What it does to a color besides taking the night off it. */
  warmth: [1.06, 1, 0.88],
  /** Faster than this over the last `average` ms it is a quick one, CSS px a ms. */
  quick: 0.35,
  average: 120,
  /** Only from this strength on does anyone mind it. */
  seen: 0.5,
  /** Once it has been still for so long, ms, so many moths come. */
  still: 2000,
  moths: 3,
} as const;

const [NEAR_DARK, DARK] = [NIGHT.from, 1];
const MOTH = 0xe8dcc0;

/** Where the light points: at a place on the canvas, CSS px from its top left, or on the ground. */
export type Aim =
  { readonly px: readonly [number, number] } | { readonly at: readonly [number, number] };

/** What the print pass lights: canvas px, and what takes the night off a color. */
export type Beam = {
  at: readonly [number, number];
  reach: number;
  /** 0-1. */
  strength: number;
  day: readonly [number, number, number];
};

export type FlashlightView = {
  camera: CameraState;
  size: { width: number; height: number };
  dpr: number;
  daylight: number;
  /** With Life the hand is a little behind the mouse, and moths come. */
  lively: boolean;
  /** With reduced motion the light is there or not. */
  reducedMotion: boolean;
};

/** How strongly it can shine at this hour, from this far. */
export function mightOf(zoom: number, daylight: number): number {
  const dark = ramp(1 - daylight, [NEAR_DARK, DARK]);
  return ramp(zoom, FLASHLIGHT.zoom) * dark * dark * (3 - 2 * dark);
}

/**
 * What a color of the night is to be multiplied by for the one it has by day (`ambientGlsl`): of a
 * night with a full moon, whatever this one has. Whoever moves takes no more of the night than that,
 * and streets, paint and water only get darker: undoing more would turn them yellow.
 */
export function dayOver(daylight: number): [number, number, number] {
  const share = mightOf(Infinity, daylight) * (NIGHT.share - NIGHT.moonShare);
  return FLASHLIGHT.warmth.map((warm, i) => warm / (1 - share * (1 - NIGHT.moonlit[i]!))) as [
    number,
    number,
    number,
  ];
}

/** How far it reaches, CSS px. */
export const reachOf = (metersPerPx: number) =>
  Math.min(FLASHLIGHT.most, Math.max(FLASHLIGHT.least, FLASHLIGHT.reachM / metersPerPx));

/** They circle in from the dark, each on a way of its own; `reach` is how far the light does, characters. */
const flutter =
  (reach: number, tall: number) =>
  ({ age, mark }: Pen) => {
    for (let i = 0; i < FLASHLIGHT.moths; i++) {
      const turn = (2.1 + 0.6 * i) * age + 2.4 * i;
      const far = reach * (0.3 + 0.16 * Math.sin(1.7 * age + 2.3 * i) + Math.max(0, 0.8 - age));
      const [across, down] = [Math.cos(turn) * far, (Math.sin(1.3 * turn) * far) / tall];
      mark("',`"[(Math.floor(9 * age) + i) % 3]!, across, down, MOTH);
    }
  };

export class Flashlight {
  /** What it lights now, if anything. */
  beam: Beam | undefined;
  /** Where the middle of it is on the canvas, CSS px, and on the ground. */
  private place: readonly [number, number] | undefined;
  private at: readonly [number, number] = [0, 0];
  private camera: CameraState | undefined;
  private glow = 0;
  private last = 0;
  private speed = 0;
  private stillSince = 0;

  /** Follows its aim up to `now`, or goes out without one. Whether it looks any different. */
  update(now: number, aim: Aim | null, view: FlashlightView): boolean {
    const { camera, dpr, reducedMotion } = view;
    // One that was out starts afresh.
    const ms = this.beam ? Math.min(100, Math.max(1, now - this.last)) : 16;
    this.last = now;
    const might = mightOf(camera.zoom, view.daylight);
    const step = reducedMotion ? 1 : ms / FLASHLIGHT.fade;
    this.glow = might ? Math.min(1, Math.max(0, this.glow + (aim ? step : -step))) : 0;
    const before = this.beam;
    if (!this.glow) {
      this.beam = this.place = undefined;
      this.speed = 0;
      return !!before;
    }
    this.follow(now, ms, aim, view);
    const [x, y] = this.place!;
    const beam: Beam = {
      at: [x * dpr, y * dpr],
      reach: reachOf(metersPerCssPx(camera)) * dpr,
      strength: might * this.glow,
      day: dayOver(view.daylight),
    };
    this.beam = beam;
    return (
      beam.at[0] !== before?.at[0] ||
      beam.at[1] !== before.at[1] ||
      beam.reach !== before.reach ||
      beam.strength !== before.strength
    );
  }

  private follow(now: number, ms: number, aim: Aim | null, view: FlashlightView) {
    const from = this.place;
    const { camera } = view;
    let port: ReturnType<typeof viewportFor> | undefined;
    if (aim) {
      const goal =
        'px' in aim
          ? aim.px
          : ((port = viewportFor(camera, view.size)).project([...aim.at]) as [number, number]);
      const share = from && view.lively && 'px' in aim ? 1 - Math.exp(-ms / FLASHLIGHT.lag) : 1;
      const [dx, dy] = from ? [goal[0] - from[0], goal[1] - from[1]] : [0, 0];
      this.place =
        !from || share === 1 || Math.hypot(dx, dy) < 0.3
          ? goal
          : [from[0] + dx * share, from[1] + dy * share];
    }
    let went = 0;
    if (this.place !== from || camera !== this.camera) {
      const was = from && this.at;
      this.at = (port ?? viewportFor(camera, view.size)).unproject([...this.place!]) as [
        number,
        number,
      ];
      this.camera = camera;
      if (was) {
        const degree = 111_320 / metersPerCssPx(camera);
        const east = (this.at[0] - was[0]) * Math.cos((camera.lat * Math.PI) / 180);
        went = Math.hypot(east, this.at[1] - was[1]) * degree;
      }
      if (!was || went > 1) this.stillSince = now;
    }
    this.speed += (went / ms - this.speed) * (1 - Math.exp(-ms / FLASHLIGHT.average));
  }

  /** What the simulation is to know of it, while it is bright enough to matter. */
  shines(): LifeLight | undefined {
    if (!this.beam || this.beam.strength < FLASHLIGHT.seen) return;
    const radiusM = reachOf(metersPerCssPx(this.camera!)) * metersPerCssPx(this.camera!);
    return {
      at: this.at,
      radiusM,
      ...(this.speed > FLASHLIGHT.quick && { quick: true as const }),
    };
  }

  /** The moths that have come to it by now; `box` is a character's, canvas px. */
  moths(now: number, [wide, tall]: readonly [number, number]): LiveTouch | undefined {
    const age = (now - this.stillSince - FLASHLIGHT.still) / 1000;
    if (age < 0 || !this.shines()) return;
    const draw = flutter(this.beam!.reach / wide, tall / wide);
    return { id: 0, age, seconds: Infinity, layer: 'over', at: this.at, draw };
  }
}
