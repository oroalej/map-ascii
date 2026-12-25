/**
 * A click on a lawn, a pitch or a field: the blades part in a ring that opens outward and stand up
 * again, and out of them leap grasshoppers, or in the dark fireflies rise.
 */
import { cellHash } from '../glyphs/select';
import { strawAround } from '../life/patches';
import { RINGS } from '../life/rings';
import { DUSK, FIREFLY, glow } from './fireflies';
import type { TouchedGround } from './ground';
import { between, easeOut, faded } from './ink';
import type { Pen, React, TouchScene } from './touches';

/**
 * How far the ring opens, characters, and how long it takes, s; how long the blades lie over before
 * they get up, the outer ones later; and how much of the ground is bare between them.
 */
const PARTED = {
  reach: 4.8,
  opens: 0.7,
  lies: 0.85,
  later: 0.09,
  rises: 0.16,
  bare: 0.22,
  green: { color: 0x9fd858, crest: 0xd6f58a },
  straw: { color: 0xe0b85c, crest: 0xf6e0a0 },
  leaves: { color: 0xb8743a, crest: 0xe6a350 },
} as const;
/** How many, how far one leaps, characters, how high, how long it takes, s, and its rest before the next. */
const HOPPERS = {
  count: [2, 3],
  leap: [4, 6],
  high: 1.7,
  seconds: 0.42,
  rest: 0.3,
  color: 0xdcff5a,
} as const;
/** How many, for how long, s, how far they rise in it, characters, and how far they stray. */
const FIREFLIES = { count: [4, 7], seconds: 4, rise: 3.5, stray: 4 } as const;

type Part = (pen: Pen) => void;

/** What a blade looks like that leans away from the middle, seen from `dx`, `dy` characters off. */
function leaning(dx: number, dy: number, dice: number): string {
  const [x, y] = [Math.abs(dx), Math.abs(dy) * RINGS.aspect];
  if (x > 0.7 * y) return dx < 0 ? '\\' : '/';
  return dy > 0 ? (dice < 0.6 ? '_' : ',') : dice < 0.5 ? "'" : '"';
}

function parted(
  { kindAt, classAt }: TouchedGround,
  seed: number,
  { straw, fallen = 0 }: Pick<TouchScene, 'straw' | 'fallen'>,
): Part {
  const rows = Math.floor(PARTED.reach / RINGS.aspect);
  return ({ age, wide, tall, mark }) => {
    const open = PARTED.reach * easeOut(age / PARTED.opens);
    for (let dy = -rows; dy <= rows; dy++)
      for (let dx = -Math.floor(PARTED.reach); dx <= PARTED.reach; dx++) {
        const far = Math.hypot(dx, dy * RINGS.aspect);
        const hash = cellHash(dx + seed, dy);
        const dice = (hash & 255) / 256;
        // Only what is grass has blades; and the ring runs over them, brighter where it is by now.
        if (far > open || kindAt(dx * wide, dy * tall) !== 'grass') continue;
        const up = age - PARTED.lies - PARTED.later * far - 0.15 * (((hash >>> 8) & 255) / 256);
        if (up > PARTED.rises) continue;
        if (dice < PARTED.bare) {
          // Or the lawn's own blades would stand upright in it.
          mark(' ', dx, dy, PARTED.green.color);
          continue;
        }
        const crest = age < PARTED.opens && open - far < 1.2;
        const at = [dx * wide, dy * tall] as const;
        const cls = classAt(...at);
        // A field has its crop's stages instead.
        const leaf = cls === 'trees' && ((hash >>> 24) & 255) / 256 < fallen;
        const dry = straw && cls !== 'farmland' && strawAround(straw, ...at, cls) > 0.5;
        const { [crest ? 'crest' : 'color']: color } =
          PARTED[leaf ? 'leaves' : dry ? 'straw' : 'green'];
        mark(
          leaf
            ? "~*',"[(hash >>> 16) & 3]!
            : up > 0
              ? '|'
              : far < 1
                ? '.'
                : leaning(dx, dy, ((hash >>> 16) & 255) / 256),
          dx,
          dy,
          // As they are by day: the night falls on them as on all that is on the ground.
          faded(color, up > 0 ? 1 : 0),
        );
      }
  };
}
const PARTED_SECONDS = PARTED.lies + PARTED.later * PARTED.reach + 0.15 + PARTED.rises;

/** One that leaps twice, `turn` way: up, over and down again. */
function hopper(turn: number, leap: number, after: number): Part {
  const [x, y] = [Math.cos(turn), Math.sin(turn) / RINGS.aspect];
  return ({ age, mark }) => {
    const beat = (age - after) / (HOPPERS.seconds + HOPPERS.rest);
    const hop = Math.floor(beat);
    if (beat < 0 || hop > 1) return;
    const t = Math.min(1, ((beat - hop) * (HOPPERS.seconds + HOPPERS.rest)) / HOPPERS.seconds);
    const far = 1 + leap * (hop + t);
    mark(
      t < 0.3 ? "'" : t < 0.7 ? '^' : ',',
      x * far,
      y * far - HOPPERS.high * 4 * t * (1 - t),
      faded(HOPPERS.color, t === 1 && hop ? 1 : 0),
    );
  };
}
const HOPPER_SECONDS = 0.3 + 2 * (HOPPERS.seconds + HOPPERS.rest);

/** One that rises and strays, and shines for a moment at a time. */
function firefly(dice: (k: number) => number): Part {
  const [across, down, pace] = [6 * dice(0) - 3, 2 * dice(1) - 0.5, 0.7 + 0.6 * dice(2)];
  const after = 0.6 * dice(3);
  return ({ age, mark }) => {
    const t = (age - after) / (FIREFLIES.seconds - 0.6);
    if (t < 0 || t >= 1) return;
    const strays = (k: number) => Math.sin(age * pace * (1.1 + 0.5 * k) + 7 * dice(4 + k)) - Math.sin(7 * dice(4 + k)); // prettier-ignore
    // Lit for somewhat more than half of the time, and brightest in the middle of that.
    const light = Math.sin(age * pace * 5 + 7 * dice(6));
    if (light < -0.2) return;
    const [glyph, dimmer] = glow((light + 0.2) / 1.2);
    mark(
      glyph,
      across + 0.5 * FIREFLIES.stray * strays(0),
      down - FIREFLIES.rise * t + 0.8 * strays(1),
      faded(FIREFLY, t < 0.85 ? dimmer : dimmer + 1),
      true,
    );
  };
}

/** Who was in the grass: fewer each time it is stirred again. */
function livesThere({ again, chance, night }: TouchScene): Part[] {
  const dark = night > DUSK;
  const most = Math.round(between((dark ? FIREFLIES : HOPPERS).count, chance(1)));
  const count = Math.max(0, most - 2 * again);
  return Array.from({ length: count }, (_, i) => {
    const dice = (k: number) => chance(10 + 8 * i + k);
    if (dark) return firefly(dice);
    const turn = ((i + 0.6 * dice(0)) * 2 * Math.PI) / count + 7 * chance(2);
    return hopper(turn, between(HOPPERS.leap, dice(1)), 0.3 * dice(2));
  });
}

export const brush: React = (ground, scene) => {
  const parts = [parted(ground, Math.floor(4096 * scene.chance(3)), scene), ...livesThere(scene)];
  const { fallen } = scene;
  const rustles = fallen !== undefined && ground.classAt(0, 0) === 'trees';
  const lively = parts.length > 1;
  const seconds = !lively
    ? PARTED_SECONDS
    : Math.max(PARTED_SECONDS, scene.night > DUSK ? FIREFLIES.seconds : HOPPER_SECONDS);
  return {
    touches: [
      {
        at: ground.at,
        seconds,
        layer: 'ground',
        draw(pen) {
          for (const part of parts) part(pen);
        },
      },
    ],
    reply: { kind: 'grass', ...(rustles && { leaves: fallen }) },
  };
};
