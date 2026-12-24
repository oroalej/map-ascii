/**
 * The dawn Masses of the nine days before Christmas: from every street around they come to the
 * church with lights in the dark, stand before its doors, and go home again; beside the doors stalls
 * bake rice cakes over charcoal, and there is a crib with the Child in it.
 */
import { ARTS } from '../../drawings/stamps';
import { flame, isGone, isMark, person, roomOf } from '../../scenes/people';
import {
  clamp,
  ease,
  mix,
  On,
  scaleOf,
  type Ink,
  type Paints,
  type Stage,
} from '../../scenes/stage';
import type { WindNow } from '../../life/wind';
import type { Hours } from './hours';
import { GOLD, RED, shine, WARM, WHITE } from './light';
import { parol } from './parol';
import type { Church } from './places';

/** How many go along so much of a street, and how fast, m a second: the lattice of places.ts is as wide. */
const EACH = 12,
  LANES = 4,
  PACE = 1.15;
/** How far apart the stalls are, and how many there are on each side of the way to the doors, m. */
const APART = 5.5;
export const STALLS = 4;
/** How long a click on one has it steam, s. */
export const STEAMS = 5;

const LIGHTS: readonly Ink[] = [0xffb050, 0xffd070, 0xffb050, RED, 0x60e080];

/** Those on their way, with their lights. */
export function stream(stage: Stage, church: Church, { part, gone }: NonNullable<Hours['dawn']>) {
  if (part === 'prays') return;
  const way = part === 'comes' ? 1 : -1;
  // The streets fill up from the first ones on, and are empty again at the end.
  const full = part === 'comes' ? ease(0, 0.35, gone) * (1 - 0.6 * ease(0.85, 1, gone)) : 1 - ease(0.5, 1, gone); // prettier-ignore
  const walked = stage.time * PACE;
  const small = isGone(stage) || isMark(stage);
  for (const { at, ux, uy, half, row, far } of church.ways) {
    const [x, y] = stage.spot([...at]);
    if (!stage.sees(x, y, EACH + 3)) continue;
    // Fewer the farther out.
    const share = full * clamp(1.15 - far / 190);
    for (let lane = 0; lane < LANES; lane++) {
      const pace = 1 + 0.12 * (lane % 3);
      const on = walked * pace + (lane * EACH) / LANES;
      // Whoever leaves this place is in the next one, and still the same.
      const own = ((row * way - Math.floor(on / EACH)) * LANES + lane) & 0xffff;
      if (stage.dice(own, 91) > share) continue;
      const along = ((on % EACH) - EACH / 2) * way;
      const aside = (lane % 2 ? 1 : -1) * half * (0.35 + 0.5 * stage.dice(own, 92));
      const [px, py] = [x + ux * along - uy * aside, y + uy * along + ux * aside];
      const angle = Math.atan2(uy * way, ux * way);
      const ink = LIGHTS[Math.floor(stage.dice(own, 93) * LIGHTS.length)]!;
      shine(stage, px, py, 4.5, ink, 0.7);
      if (!isGone(stage))
        person(stage, stage.dice(own, 94) < 0.2 ? 'child' : 'townsfolk', own, px, py, angle, { walks: stage.beat(3.2, stage.dice(own, 95)) & 3, on: On.land }); // prettier-ignore
      // A little star in the hand.
      const [col, line] = [Math.floor(px / stage.wide), Math.floor(py / stage.tall)];
      const beside = small ? 0 : 2;
      stage.set(col + beside, line, '*', stage.dice(own, stage.beat(3, stage.dice(own, 96))) < 0.3 ? WHITE : ink, On.lit); // prettier-ignore
    }
  }
}

/** The way from the church's middle to the street, and on along that, m, to a place on the stage. */
export function before(stage: Stage, { at, fx, fy }: Church, out: number, along: number) {
  const [x, y] = stage.spot([...at]);
  return [x + fx * out - fy * along, y + fy * out + fx * along] as const;
}

/** Those who no longer fit in, before its open doors, and the light that falls on them. */
export function faithful(stage: Stage, church: Church, hours: Hours, night: number) {
  const { dawn } = hours;
  if (!dawn) return;
  const full = dawn.part === 'comes' ? ease(0.25, 1, dawn.gone) : dawn.part === 'prays' ? 1 : 1 - ease(0, 0.45, dawn.gone); // prettier-ignore
  const middle = Math.max(8, church.far - church.half - 9);
  const [x, y] = before(stage, church, middle, 0);
  if (!stage.sees(x, y, 40)) return;
  if (night > 0.3) {
    stage.glow(
      x - church.fx * 5,
      y - church.fy * 5,
      26,
      0xffc870,
      0.85 * night * (0.4 + 0.6 * full),
    );
  }
  if (isGone(stage)) return;
  const [roomX, roomY] = isMark(stage) ? [stage.wide * 2, stage.tall] : roomOf(stage);
  const facing = Math.atan2(-church.fy, -church.fx);
  const [columns, lines] = [Math.floor(24 / roomX), Math.floor(18 / roomY)];
  for (let line = -lines; line <= lines; line++)
    for (let column = -columns; column <= columns; column++) {
      const own = (line + 64) * 128 + column + 64;
      const [dx, dy] = [(column + 0.5 * (line & 1)) * roomX, line * roomY];
      const [out, along] = [dx * church.fx + dy * church.fy, -dx * church.fy + dy * church.fx];
      const off = Math.hypot(out / 7, along / 17);
      if (off > 1 || stage.dice(own, 97) > full * (1.1 - 0.5 * off)) continue;
      const [px, py] = [x + dx + (stage.dice(own, 98) - 0.5) * 0.5, y + dy];
      person(stage, stage.dice(own, 99) < 0.15 ? 'child' : 'townsfolk', own, px, py, facing, { on: On.land, bare: true }); // prettier-ignore
      if (stage.dice(own, 100) < 0.4)
        flame(stage, own, Math.floor(px / stage.wide) + (isMark(stage) ? 0 : 2), Math.floor(py / stage.tall), On.land); // prettier-ignore
    }
}

const AWNINGS: readonly Paints[] = [
  { paint: 0xe8604a, accent: 0xfff0d8, crown: 0xffd080 },
  { paint: 0x4fae5a, accent: 0xfff0d8, crown: 0xffd080 },
  { paint: 0xe8b040, accent: 0xb8543a, crown: 0xc080e0 },
  { paint: 0xe8604a, accent: 0xffe08a, crown: 0xc080e0 },
];
/** Where the `n`th stall of a church is: along the street before it, on its side. */
export const stallAt = (stage: Stage, church: Church, n: number) =>
  before(stage, church, church.far - church.half - 2.6, (n < STALLS / 2 ? -1 : 1) * (5 + APART * (n % (STALLS / 2)))); // prettier-ignore

/** Rice cakes that bake between two fires of charcoal, and purple ones that steam in bamboo. */
export function stalls(
  stage: Stage,
  church: Church,
  { night, wind, busy, steams }: { night: number; wind: WindNow; busy: number; steams: (n: number) => number | undefined }, // prettier-ignore
) {
  const { wide, tall, time } = stage;
  for (let n = 0; n < STALLS; n++) {
    const [x, y] = stallAt(stage, church, n);
    if (!stage.sees(x, y, 12)) continue;
    const since = steams(n);
    const cheer = since === undefined ? 0 : 1 - since / STEAMS;
    const glows = 0.8 + 0.2 * Math.sin(time * 5 + n * 2) * Math.sin(time * 3.1 + n);
    if (night > 0.3) shine(stage, x, y, 6, 0xff8a30, (0.7 * glows + 0.5 * cheer) * night);
    const scale = scaleOf(stage);
    let [halfWide, halfTall] = [1.3, 1.1];
    if (wide < 1.3) {
      const drawings = ARTS.cart[Math.min(scale, 2)]!;
      stage.art(`rice${scale}`, drawings[0]!, x, y, AWNINGS[n % AWNINGS.length]!, { on: On.land });
      [halfWide, halfTall] = [(drawings[0]![0]![0].length * wide) / 2, (drawings[0]!.length * tall) / 2]; // prettier-ignore
    } else {
      stage.mark(x, y, '#', AWNINGS[n % AWNINGS.length]!.paint, On.land);
      stage.mark(x + wide, y, '#', 0xfff0d8, On.land);
    }
    // The charcoal, which breathes.
    const coals = wide < 1.3 ? 3 : 1;
    for (let i = 0; i < coals; i++) {
      const hot = stage.dice(n * 8 + i, stage.beat(2.2, stage.dice(n * 8 + i, 87)));
      stage.mark(x + (i - (coals - 1) / 2) * wide * 1.5, y, hot > 0.5 ? '*' : 'o', mix(0xff5a1e, 0xffd060, hot), On.lit); // prettier-ignore
    }
    // Steam goes up from it, and with the wind.
    const puffs = 4 + Math.round(12 * cheer);
    for (let i = 0; i < puffs; i++) {
      const at = (time * (0.35 + 0.2 * cheer) + stage.dice(n * 32 + i, 88)) % 1;
      const drift = at * (3.4 + 3 * cheer);
      const px = x + wind.dir[0] * drift + (stage.dice(n * 32 + i, 89) - 0.5) * (1.6 + 2 * at + 3 * cheer); // prettier-ignore
      const py = y - halfTall - drift * 0.6 + wind.dir[1] * drift * 0.5;
      const ink = mix(0xf4ecdc, 0x6a6a70, at);
      stage.mark(px, py, at < 0.3 ? 'o' : at < 0.65 ? '~' : "'", ink, On.over | (night > 0.3 ? On.lit : 0)); // prettier-ignore
    }
    if (isGone(stage) || wide > 1.5) continue;
    const [roomX, roomY] = roomOf(stage);
    person(stage, 'villager', 900 + n, x - halfWide - roomX * 0.4, y, 0, { does: 'claps' });
    const buyers = Math.round(1 + 2.4 * busy);
    for (let i = 0; i < buyers; i++) {
      const own = 910 + n * 8 + i + Math.floor(time / 40) * 64;
      person(stage, i === 2 ? 'child' : 'townsfolk', own, x + (i - 1) * roomX * 0.9, y + halfTall + roomY * 0.6, -Math.PI / 2, { stands: stage.dice(own + stage.beat(0.4, i / 3), 85) < 0.5 ? 0 : 8 }); // prettier-ignore
    }
  }
}

/** The crib: a hut thatched with palm, the Child on straw before it with his parents, shepherds, sheep. */
const CRIB = [
  ['   .*.   ', '   yWy   '],
  [' //=|=\\\\ ', ' ttTtTtt '],
  ['//==|==\\\\', 'tTttttTtt'],
  ['"\'o.@.o\'"', 'sSb.w.rSs'],
  [' "% " %" ', ' ss ss ss'],
] as const;
const CRIB_INKS: Readonly<Record<string, Ink>> = {
  ...{ y: GOLD, W: 0xffffff, t: 0xc8964a, T: 0xe0b468, s: 0xd8c070, S: 0xf0dc90 },
  ...{ b: 0x6aa8ff, r: 0xe08a5a, w: 0xffffff, '.': 0xffe08a },
};
export const cribAt = (stage: Stage, church: Church) =>
  before(stage, church, church.far - church.half - 7, 19);
export function crib(stage: Stage, church: Church, night: number, cheer: number) {
  const [x, y] = cribAt(stage, church);
  if (!stage.sees(x, y, 12)) return;
  const breath = 0.9 + 0.1 * Math.sin(stage.time * 1.4);
  if (night > 0.3) stage.glow(x, y + 1, 7 + 5 * cheer, WARM, (0.8 + 0.4 * cheer) * night * breath);
  const { wide, tall } = stage;
  const on = On.lit;
  if (wide > 0.9) {
    // Four m of it, as few characters as that is.
    stage.mark(x, y - tall, '*', stage.beat(1.3) & 1 ? 0xffffff : GOLD, on);
    stage.mark(x - wide, y, '/', 0xe0b468, on);
    stage.mark(x, y, '^', 0xe0b468, on);
    stage.mark(x + wide, y, '\\', 0xe0b468, on);
    if (wide < 1.6) stage.mark(x, y + tall, 'o', WHITE, on);
    return;
  }
  const [col, row] = [Math.floor(x / wide), Math.floor(y / tall)];
  CRIB.forEach(([glyphs, inks], down) =>
    [...glyphs].forEach((glyph, along) => {
      const at = [col + along - 4, row + down - 2] as const;
      if (glyph !== ' ') stage.set(...at, glyph, CRIB_INKS[inks[along]!]!, on);
      else if (down) stage.clear(...at);
    }),
  );
  parol(stage, 5, x, y - 3 * tall, 1.6, { night, shows: cheer });
}
