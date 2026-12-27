/**
 * Where something that a visitor called for will be (SPEC.md §4 "Set off"): corners round the place,
 * which close in on it once and then blink until it is on its way, and a bubble that says what it is.
 */
import type { EmojiMood } from '@atlas/shared';
import type { OrderKind } from '../life/orders';
import { easeOut, faded } from './ink';
import type { Touch } from './touches';

const CALLED = {
  /** How long they stay, and how long they take to close in and to fade, s. */
  seconds: 9,
  /** And at most where they wait for something until it is there, s. */
  waits: 600,
  comes: 0.5,
  fades: 1.2,
  /** How far from the middle they are at first and then, m; and never nearer than so many characters. */
  from: 16,
  to: 5,
  least: [5, 3],
  /** So many characters each corner is long, across and down. */
  arms: [3, 1],
  /** Once every so many s they are dimmer for a while. */
  beats: 1.4,
  colors: [0xffd166, 0x8f7434],
} as const;

const MOODS: Record<OrderKind, EmojiMood> = {
  accident: 'watch',
  repair: 'roadwork',
  train: 'train',
  garbage: 'garbage',
  letout: 'bell',
  vendor: 'calling',
  kites: 'playful',
};

/** With a `key` of its own it stays until it is dropped. */
export function calledFor(kind: OrderKind, at: readonly [number, number], key?: string): Touch {
  const seconds = key ? CALLED.waits : CALLED.seconds;
  return {
    bubble: {
      ...{ subject: 'spot', mood: MOODS[kind], from: CALLED.comes, to: seconds },
      ...{ up: 2, sign: true, afar: true },
    },
    ...{
      at,
      seconds,
      layer: 'over',
      above: true,
      fore: true,
      key: key ?? 'called',
      ...(key && { stays: true as const }),
    },
    draw({ age, wide, tall, mark }) {
      const far = CALLED.from + (CALLED.to - CALLED.from) * easeOut(age / CALLED.comes),
        [x, y] = [
          Math.max(CALLED.least[0], Math.round(far / wide)),
          Math.max(CALLED.least[1], Math.round(far / tall)),
        ],
        left = seconds - age,
        bright = CALLED.colors[age % CALLED.beats < CALLED.beats * 0.65 ? 0 : 1],
        color = left < CALLED.fades ? faded(bright, left < CALLED.fades / 2 ? 2 : 1) : bright;
      for (const [across, down] of [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ] as const) {
        mark('+', across * x, down * y, color, true);
        for (let i = 1; i <= CALLED.arms[0]; i++)
          mark('-', across * (x - i), down * y, color, true);
        for (let i = 1; i <= CALLED.arms[1]; i++)
          mark('|', across * x, down * (y - i), color, true);
      }
    },
  };
}
