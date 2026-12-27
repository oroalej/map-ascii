/**
 * What lies or stands about on the ground where people live and work, all of it seen from above and
 * as large as it is: nets that dry, heaps of what they build with, a garden, a well, the ways they
 * have worn between their houses.
 */
import type { SceneActOf } from '@atlas/shared';
import type { Act } from '../act';
import { TINY } from '../../characters';
import { carve, type Dot, type Pose, type Size } from '../crafts';
import { noise } from '../noise';
import { flame } from '../people';
import { clamp, dimmed, leanOf, mix, On, type Ink, type Route, type Stage } from '../stage';
import { ashore } from '../vessels';

type Thing = SceneActOf<'props'>['of'];
/** What is drawn at a place, and not from one to the next. */
type Lone = Exclude<Thing, 'fence' | 'trail'>;
/** One of them, the `own`th, and where it lies. */
type Draw = (stage: Stage, pose: Pose, own: number) => void;

const BAMBOO: Ink = 0xe0c070,
  SHADE: Ink = 0x7a5f30,
  TWINE: Ink = 0x9cc4c8,
  STONE: Ink = 0xd8ccb4,
  WATER: Ink = 0x3f86c0,
  SOIL: Ink = 0x7a5434,
  CLAY: Ink = 0xc0683c;

/** 0 or 1 by turns, so many m at a time. */
const turns = (at: number, each: number) => Math.floor(at / each) & 1;
/** What a character covers across a thing that lies a way, m: nothing in it is finer than that. */
const grid = ({ wide, tall }: Stage, angle: number) =>
  Math.abs(Math.cos(angle)) * tall + Math.abs(Math.sin(angle)) * wide;

/** Something flat with its edges, each place of it as `at` says. */
const flat = (
  stage: Stage,
  pose: Pose,
  size: Size,
  at: (u: number, v: number) => Dot | undefined,
) => carve(stage, pose, size, at, { flat: true, on: On.land });

/** Hung out on poles to dry; the air goes through it in waves. */
const nets: Draw = (stage, pose, own) => {
  const [long, broad] = [6.4, 2.8];
  flat(stage, pose, [long, broad], (u, v) => {
    if (Math.abs(v) > broad / 2 - 0.35) return ['=', turns(u + 20, 1.6) ? BAMBOO : SHADE];
    const wave = noise(u * 0.7 - stage.time * 0.8 + own, v * 0.9, 61);
    const mesh = turns(u + v + 40, 0.5) ^ turns(u - v + 40, 0.5);
    return [mesh ? 'x' : '#', mix(dimmed(TWINE, 0.62), TWINE, wave)];
  });
};

/** Long things in a heap, one beside the other, their ends in the light. */
const heaped =
  (size: Size, ink: Ink, each: number): Draw =>
  (stage, pose, own) =>
    flat(stage, pose, size, (u, v) => {
      const row = Math.floor((v + 20) / Math.max(each, grid(stage, pose.angle)));
      // They are not as long as each other.
      const end = (size[0] / 2) * (0.86 + 0.14 * stage.dice(own * 16 + (row & 15), 62));
      if (Math.abs(u) > end) return undefined;
      const lit = 0.45 + 0.55 * stage.dice(own * 16 + (row & 15), 63);
      return end - Math.abs(u) < stage.wide ? ['O', ink] : ['=', dimmed(ink, 0.6 * (1 - lit))];
    });

/** Cut stones in their rows. */
const stones: Draw = (stage, pose) =>
  flat(stage, pose, [3.6, 2.6], (u, v) => {
    const row = Math.floor((v + 9) / 0.8);
    const joint = (u + 40 + (row & 1) * 0.7) % 1.4 < 0.35;
    return [joint ? '|' : '#', dimmed(STONE, joint ? 0.5 : 0.12 * (row & 1))];
  });

/** Bundles of palm leaves for a roof, each tied in its middle. */
const thatch: Draw = (stage, pose, own) =>
  flat(stage, pose, [4.2, 2.8], (u, v) => {
    const straw = mix(0x8a6c34, 0xe8c878, noise(u * 2.2 + own * 5, v * 1.4, 64));
    return Math.abs(u) < 0.35 ? ['#', SHADE] : [turns(v + 9, 0.7) ? '%' : '=', straw];
  });

const LEAVES: readonly Ink[] = [0x6fc04a, 0x4f9e50, 0x9ac84a, 0x58b078];
const BUDS: readonly Ink[] = [0xffe070, 0xf4f0ff, 0xf090b0];
/** Beds of herbs and greens, a row of each, with bare earth to walk on between them. */
const garden: Draw = (stage, pose, own) =>
  flat(stage, pose, [7.5, 6], (u, v) => {
    const each = Math.max(0.75, grid(stage, pose.angle));
    const row = Math.floor((v + 20) / each);
    const plant = Math.floor((u + 20) / Math.max(0.6, stage.wide));
    const [here, there] = [own * 97 + row * 31 + plant, own * 7 + row];
    if (row & 1 || Math.abs(u) < 0.4) return [stage.dice(here, 65) < 0.6 ? '.' : ':', dimmed(SOIL, 0.2)]; // prettier-ignore
    if (stage.dice(here, 66) < 0.12) return ['*', BUDS[there % BUDS.length]!];
    // Leaves stir.
    const stirs = stage.dice(here, stage.beat(0.8, stage.dice(here, 67)) & 255) < 0.12;
    return ['%&*8'[(plant + there) & 3]!, mix(LEAVES[there % LEAVES.length]!, 0xffffff, stirs ? 0.3 : 0)]; // prettier-ignore
  });

/** A ring of stones round dark water, a beam over it with the rope of its bucket. */
const well: Draw = (stage, pose) => {
  const reach = Math.max(1.25, stage.tall * 1.3);
  flat(stage, pose, [reach * 2, reach * 2], (u, v) => {
    const far = Math.hypot(u, v) / reach;
    if (far > 1) return undefined;
    if (far > 0.62) return [turns(Math.atan2(v, u) + 9, 0.7) ? '#' : 'O', STONE];
    if (Math.abs(v) < stage.tall / 2) return ['=', BAMBOO];
    return [noise(u * 2 + stage.time * 0.4, v * 2, 68) > 0.6 ? '~' : ' ', WATER];
  });
};

/** Mats with rice spread on them in the sun. */
const mats: Draw = (stage, pose, own) =>
  flat(stage, pose, [3.4, 2.6], (u, v) => {
    const edge = Math.max(Math.abs(u) / 1.7, Math.abs(v) / 1.3) > 0.78;
    if (edge) return ['=', 0xb89a5c];
    const raked = noise(u * 1.5 + own, v * 3, 69);
    return [raked > 0.5 ? '%' : ':', mix(0xd8a83c, 0xffe9a0, raked)];
  });

/** Big ones and small ones of clay, close together, each a dark mouth. */
const jars: Draw = (stage, { x, y }, own) => {
  const { wide, tall } = stage;
  const [col, row] = [Math.floor(x / wide), Math.floor(y / tall)];
  for (let n = 0; n < 5; n++) {
    const at = [col + (n % 3) * 2 - 2 + (n > 2 ? 1 : 0), row + (n > 2 ? 1 : 0)] as const;
    stage.set(...at, stage.dice(own * 8 + n, 60) < 0.6 ? 'O' : 'o', dimmed(CLAY, 0.35 * stage.dice(own * 8 + n, 59)), On.land); // prettier-ignore
  }
};

/** A fire to cook on between its stones, with a pot at it. */
const hearth: Draw = (stage, { x, y }, own) => {
  const [col, row] = [Math.floor(x / stage.wide), Math.floor(y / stage.tall)];
  stage.glow(x, y, 4, 0xff9a3a, 0.4 + 0.08 * Math.sin(stage.time * 8 + own), 0.3);
  for (const side of [-2, 2]) stage.set(col + side, row, 'o', 0x9a9288, On.land);
  stage.set(col, row - 1, 'O', 0x8a7a70, On.land);
  for (let side = -1; side <= 1; side++) flame(stage, own * 8 + side + 1, col + side, row, On.land);
};

const LONE: Readonly<Record<Lone, Draw>> = {
  nets,
  poles: heaped([6.5, 2], BAMBOO, 0.35),
  timber: heaped([7, 2.4], 0xb87a48, 0.5),
  stones,
  thatch,
  garden,
  well,
  mats,
  banca: ashore,
  jars,
  hearth,
};

/** Posts and what is woven between them. */
function fence(stage: Stage, route: Route) {
  const step = Math.min(stage.wide, stage.tall) / 2;
  let last = '';
  for (let gone = 0, n = 0; gone <= route.length; gone += step) {
    const { x, y, angle } = route.after(gone);
    const here = `${Math.floor(x / stage.wide)}/${Math.floor(y / stage.tall)}`;
    if (here === last) continue;
    last = here;
    const post = n++ % 3 === 0;
    const lean = leanOf(Math.cos(angle), Math.sin(angle));
    stage.mark(x, y, post ? '#' : lean === '-' ? '=' : lean, post ? BAMBOO : 0x9a7c48, On.land);
  }
}

/** Earth that many feet have worn bare, its edges ragged. */
function trail(stage: Stage, route: Route, wide: number) {
  const step = Math.min(stage.wide, stage.tall) * 0.7;
  const half = wide / 2;
  for (let gone = 0; gone <= route.length; gone += step) {
    const { x, y, angle } = route.after(gone);
    if (!stage.sees(x, y, wide)) continue;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    for (let v = -half; v <= half; v += step) {
      const [col, row] = [Math.floor((x - sin * v) / stage.wide), Math.floor((y + cos * v) / stage.tall)]; // prettier-ignore
      const grain = stage.grain(col, row, 57);
      if (grain < 0.08 + 0.55 * clamp(Math.abs(v) / half) ** 4) continue;
      stage.set(col, row, grain > 0.9 ? ',' : grain > 0.35 ? ':' : '.', mix(0x6a4e32, 0xc09a68, stage.grain(col, row, 58)), On.land); // prettier-ignore
    }
  }
}

/** How broad a way is that people have worn, m, if the scene doesn't say. */
const WORN = 2.2;

export const props: Act<'props'> = (stage, { of, spots, lies, wide = WORN }, _time, seed) => {
  if (stage.wide > TINY.foot) return;
  if (of === 'fence') return fence(stage, stage.route(spots));
  if (of === 'trail') return trail(stage, stage.route(spots), wide);
  spots.forEach((at, n) => {
    const own = seed * 64 + n;
    const [x, y] = stage.spot(at);
    if (!stage.sees(x, y, 6)) return;
    // As somebody left them: about across the screen, unless the scene says which way.
    const angle = lies === undefined ? (stage.dice(own, 56) - 0.5) * 0.5 : ((lies - 90) * Math.PI) / 180; // prettier-ignore
    LONE[of](stage, { x, y, angle }, own);
  });
};
