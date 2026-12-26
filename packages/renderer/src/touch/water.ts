/**
 * A click on water: a plop, three rings one after the other, and the fish that were there dart off,
 * each a few characters that swims to where there is water for it. In a river brown with mud nobody
 * sees them, and the water says why.
 */
import { eachOfRing, RINGS } from '../life/rings';
import { GroundKind } from '../raster/grounds';
import type { TouchedGround } from './ground';
import { between, characterMeters, easeOut, faded } from './ink';
import type { Pen, Reaction, TouchScene } from './touches';

const PLOP = { seconds: 0.35, color: 0xf2f8ff } as const;
/** `reach`: how far each ring opens in its time, characters; `gaps`: from there on it has some. */
const OPENING = {
  reach: [4.9, 3.6, 2.3],
  apart: 0.35,
  seconds: 1.7,
  gaps: 2.8,
  color: 0xc9e6ff,
} as const;
/**
 * How long a fish is seen and how long after the click it starts, s; how far it swims, m, but at
 * least and at most so many characters; and with less room than `room` characters there is none.
 */
const FISH = {
  seconds: 1.6,
  after: 0.12,
  swims: [3, 5],
  least: 8,
  most: 13,
  room: 4,
  silver: 0xe4edf5,
  orange: 0xff9a3c,
  wake: 0x86aed0,
} as const;
/** So muddy, 0–1, hides them; and how long the water speaks of it, s. */
const MUDDY = { from: 0.35, says: 3 } as const;
/** How long the last ring takes to be gone, s. */
export const OPENED = OPENING.apart * (OPENING.reach.length - 1) + OPENING.seconds;
const SECONDS = Math.max(OPENED, FISH.after + FISH.seconds);

/** The drops that fly off to every side, by how far each goes, characters. */
const DROPS = [3.2, 2.3, 2.9, 2.1, 2.7];

export function plop({ age, mark }: Pen, color: number = PLOP.color) {
  if (age >= PLOP.seconds) return;
  mark(age < 0.12 ? 'o' : ':', 0, 0, color);
  DROPS.forEach((reach, i) => {
    const turn = (2 * Math.PI * (i + 0.3)) / DROPS.length;
    const far = reach * easeOut(age / PLOP.seconds, 2);
    const down = (Math.sin(turn) * far) / RINGS.aspect;
    mark(down < 0 ? "'" : '.', Math.cos(turn) * far, down, color);
  });
}

export function rings({ age, mark }: Pen, fresh: number = OPENING.color) {
  OPENING.reach.forEach((reach, ring) => {
    const t = (age - ring * OPENING.apart) / OPENING.seconds;
    if (t < 0 || t >= 1) return;
    const radius = 0.2 + (reach - 0.2) * easeOut(t, 1.4);
    const color = faded(fresh, Math.max(Math.floor(t * 3), ring - 1));
    eachOfRing(radius, (part, dx, dy) => {
      // A wide one breaks up, a twelfth of the way round at a time.
      const twelfth = Math.floor((Math.atan2(dy, dx) / Math.PI + 1) * 6);
      if (radius > OPENING.gaps && (twelfth * 5 + ring * 3) % 4 === 0) return;
      mark(part, dx, dy, color);
    });
  });
}

/** What of a fish reaches how far from its middle, characters. */
const ROUND = [[-1.7, 0], [1.7, 0], [0, -1.2], [0, 1.2]] as const; // prettier-ignore

/** What a splash goes by, of the ground and of the click. */
type Pool = Pick<TouchedGround, 'at' | 'kindAt'> & Partial<Pick<TouchedGround, 'feature'>>;
type Click = Pick<TouchScene, 'zoom' | 'again' | 'chance'>;
type Fish = { way: readonly [number, number]; swims: number; color: number };

/** How far a fish can swim that `way` from the click, up to `most`: all of it stays on water. */
function room(
  { kindAt }: Pool,
  [wide, tall]: readonly [number, number],
  [x, y]: readonly [number, number],
  most: number,
): number {
  const step = 0.5 * wide;
  for (let far = 0; far <= most; far += step)
    for (const [across, down] of ROUND)
      if (kindAt(x * far + across * wide, y * far + down * tall) !== 'water')
        return Math.max(0, far - step);
  return most;
}

/** The fish that were there: each has a direction to itself. Once they are gone, hardly any is left. */
function shoal(ground: Pool, scene: Click): Fish[] {
  const { again, chance } = scene;
  const box = characterMeters(ground, scene);
  const count = again ? +(chance(1) < 0.35) : 3 + Math.floor(4 * chance(1));
  const first = 2 * Math.PI * chance(2);
  const fish: Fish[] = [];
  for (let i = 0; i < count; i++) {
    const swims = Math.min(
      FISH.most * box[0],
      Math.max(FISH.least * box[0], between(FISH.swims, chance(10 + i * 4))),
    );
    // A little to either side, where the bank is in its way.
    for (const aside of [0, 0.4, -0.4]) {
      const turn = first + ((i + 0.5 * chance(11 + i * 4) + aside) * 2 * Math.PI) / count;
      const way = [Math.cos(turn), Math.sin(turn)] as const;
      const far = room(ground, box, way, swims);
      if (far < FISH.room * box[0]) continue;
      fish.push({ way, swims: far, color: chance(12 + i * 4) < 0.15 ? FISH.orange : FISH.silver });
      break;
    }
  }
  return fish;
}

function swim({ way: [x, y], swims, color }: Fish, which: number, { age, wide, tall, mark }: Pen) {
  const t = (age - FISH.after) / FISH.seconds;
  if (t < 0 || t >= 1) return;
  const at = (t: number) => {
    const far = swims * easeOut(t, 2);
    return [(x * far) / wide, (y * far) / tall] as const;
  };
  const [across, down] = at(t);
  for (const ago of [0.12, 0.24]) {
    const [left, over] = at(t - ago);
    if (Math.hypot(across - left, ((down - over) * tall) / wide) >= 2)
      mark('.', left, over, faded(FISH.wake, ago > 0.12 ? 1 : 0));
  }
  // It dives in the end, dimmer and dimmer.
  const paint = faded(color, t > 0.88 ? 2 : t > 0.74 ? 1 : 0);
  const flick = Math.floor(age * (t < 0.5 ? 14 : 7) + which) & 1;
  // From above: its tail, which swings from side to side, its back and its head.
  if (Math.abs(y) > 1.6 * Math.abs(x)) {
    const head = y < 0 ? 0 : 1;
    mark('0', across, down + 1 - head, paint);
    mark(y < 0 ? '^' : 'v', across, down + head, paint);
    return;
  }
  const ahead = x > 0 ? 1 : -1;
  mark(flick ? '~' : '-', across - ahead, down, paint);
  mark('0', across, down, paint);
  mark(x > 0 ? '>' : '<', across + ahead, down, paint);
}

export const splash = (ground: Pool, scene: Click & Partial<Pick<TouchScene, 'mud'>>): Reaction => {
  const muddy = (scene.mud ?? 0) >= MUDDY.from;
  const bare = muddy || ground.feature?.kind === GroundKind.pool;
  const fish = bare ? [] : shoal(ground, scene);
  return {
    touches: [
      {
        at: ground.at,
        seconds: SECONDS,
        layer: 'water',
        // The fish and the rings go under a boat, and under the net that comes down for them.
        under: true,
        draw(pen) {
          rings(pen);
          plop(pen);
          fish.forEach((one, i) => swim(one, i, pen));
        },
      },
      ...(muddy
        ? [
            {
              at: ground.at,
              key: 'muddy',
              layer: 'over' as const,
              seconds: MUDDY.says,
              bubble: {
                subject: 'water' as const,
                mood: 'muddy' as const,
                from: 0.3,
                to: MUDDY.says,
                up: 2,
              },
            },
          ]
        : []),
    ],
    reply: { kind: 'water', ...(muddy && { muddy }) },
  };
};
