/**
 * Where something that a visitor called for will be (SPEC.md §4 "Set off"): corners round the place,
 * which close in on it once and then blink until it is on its way.
 */
import { easeOut, faded } from './ink';
import type { Touch } from './touches';

const CALLED = {
  /** How long they stay, and how long they take to close in and to fade, s. */
  seconds: 9,
  comes: 0.5,
  fades: 1.2,
  /** How far from the middle they are at first and then, m; and never nearer than so many characters. */
  from: 16,
  to: 5,
  least: [3, 2],
  /** Once every so many s they are dimmer for a while. */
  beats: 1.4,
  colors: [0xffd166, 0x8f7434],
} as const;

export function calledFor(at: readonly [number, number]): Touch {
  return {
    ...{ at, seconds: CALLED.seconds, layer: 'over', above: true, fore: true, key: 'called' },
    draw({ age, wide, tall, mark }) {
      const far = CALLED.from + (CALLED.to - CALLED.from) * easeOut(age / CALLED.comes),
        [x, y] = [
          Math.max(CALLED.least[0], Math.round(far / wide)),
          Math.max(CALLED.least[1], Math.round(far / tall)),
        ],
        left = CALLED.seconds - age,
        bright = CALLED.colors[age % CALLED.beats < CALLED.beats * 0.65 ? 0 : 1],
        color = left < CALLED.fades ? faded(bright, left < CALLED.fades / 2 ? 2 : 1) : bright;
      for (const [across, down] of [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ] as const) {
        mark('+', across * x, down * y, color, true);
        mark('-', across * (x - 1), down * y, color, true);
        mark('|', across * x, down * (y - 1), color, true);
      }
    },
  };
}
