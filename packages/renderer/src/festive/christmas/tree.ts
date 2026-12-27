/**
 * A Christmas tree from straight above: tiers of branches round its tip, a garland that winds down it,
 * bulbs, and a star in the middle; on the ground presents in a ring and a fence of lights, and from a
 * large one strings of bulbs that hang out to poles all round.
 */
import { isMark, roomOf } from '../../scenes/people';
import { clamp, dimmed, ease, mix, On, type Ink, type Stage } from '../../scenes/stage';
import { goer, swung, yields } from '../shelter';
import type { FestiveFrame } from '../types';
import { GLIMMERS, GOLD, GREEN, RED, shine, WARM, WHITE } from './light';

const NEEDLES: readonly Ink[] = [0x1f8a40, 0x34bc58, 0x6af08a];
const BULBS: readonly Ink[] = [RED, GOLD, WARM, WHITE, RED, GOLD];
const PRESENTS: readonly Ink[] = [RED, 0x58a8ff, GOLD, 0xf080c0, GREEN];
/** What its light makes of the ground, dimmer farther out. */
const LIT = [WARM, GREEN, GOLD, WARM].map((ink) => [0.35, 0.5, 0.62, 0.72].map((share) => dimmed(ink, share))); // prettier-ignore
const TURN = 2 * Math.PI;

/** How long the light takes up the garland once somebody clicks, s, and all of it. */
export const RISES = 1.5,
  SHOWS = 5;
/** How far the sparks fly out of the star, m. */
const SPARKS = 15;
/** From what radius on a tree has strings out to poles, m, and how many radii off those stand. */
const LARGE = 2.2,
  POLES = 3,
  STRINGS = 10;

export type Tree = {
  x: number;
  y: number;
  radius: number;
  own: number;
  night: number;
  out?: boolean;
  /** Seconds since somebody clicked it, while that shows. */
  since?: number | undefined;
  /** Round it so far out somebody dances, m from its middle: the strings are seen only beyond them. */
  dances?: number;
  /** Without the strings and the poles round it. */
  plain?: boolean;
  /** The sky over it. */
  sky: Pick<FestiveFrame, 'weather' | 'wind' | 'night'>;
};
/** How many of a tree's strings a storm puts out. */
const FAILS = 0.5;

export function drawTree(stage: Stage, tree: Tree) {
  const { x, y, radius, own, night, out, since } = tree;
  const { gale } = tree.sky.weather;
  if (!stage.sees(x, y, radius * POLES + SPARKS)) return;
  const lit = !out && night > 0.3;
  const { wide, tall, time } = stage;
  if (lit) {
    const breath = 0.9 + 0.1 * Math.sin(time * 1.3 + own);
    stage.glow(x, y, radius * 3.4 + 2, WARM, 0.5 * night * breath);
    stage.glow(x, y, radius * 1.7, GREEN, 0.25 * night);
  }
  if (radius >= LARGE && !tree.plain) strings(stage, tree, lit);
  // Somebody has brought them in before the storm.
  if (wide < 0.8 && gale < 0.5) presents(stage, tree);

  const on = lit ? On.lit : 0;
  const tiers = Math.max(1, Math.min(5, Math.round(radius / (1.1 * tall))));
  const winds = Math.max(1, Math.round(tiers * 0.8));
  const rise = since === undefined ? -1 : 1 - since / RISES;
  const run = time * 0.5;
  // Too few characters for bulbs too: it stays a green tree with gold round it.
  const cols = (2 * radius) / wide;
  for (let row = Math.floor((y - radius) / tall); row <= (y + radius) / tall; row++)
    for (let col = Math.floor((x - radius) / wide); col <= (x + radius) / wide; col++) {
      const dx = (col + 0.5) * wide - x,
        dy = (row + 0.5) * tall - y;
      const round = Math.atan2(dx, -dy) / TURN + 0.5;
      // Its rim is the tips of its lowest branches.
      // The wind goes round it, and tugs at them.
      const tug = gale && gale * Math.sin(time * 4 + round * TURN * 2);
      const rim = radius * (0.95 + 0.07 * Math.cos(round * TURN * 9 + own + 2 * tug) + 0.05 * tug);
      const off = Math.hypot(dx, dy) / rim;
      if (off > 1) continue;
      const grain = stage.grain(col, row, 31);
      const tier = off * tiers,
        out_ = tier % 1;
      // Each tier is in the shade of the one over it, and light at its tips.
      const tone = out_ < 0.25 ? 0 : out_ < 0.7 ? 1 : 2;
      let glyph = tone === 0 ? '%' : grain < 0.5 ? '&' : '#';
      let color = NEEDLES[tone]!;
      // How far down its garland this is, in windings from the tip.
      const down = off * winds + 0.12 + 0.17 * tug * off;
      const wind = Math.round(down - round) + round;
      // In a few characters a spiral is only a tangle: there it is a ring.
      const beside = cols > 14 ? Math.abs(down - wind) : 9 * Math.abs(off - 0.62) * (cols > 7 ? 0.17 : 1); // prettier-ignore
      const width = Math.max(0.14, (0.42 * winds * Math.max(wide, tall * 0.8)) / radius);
      if (off > (cols > 7 ? 0.2 : 0.45) && beside < width) {
        const bright = !lit || (((wind * 4.5 + run) % 1) + 1) % 1 < 0.55;
        glyph = bright ? '*' : cols > 14 ? '=' : 'o';
        color = bright ? GOLD : cols > 14 ? dimmed(GOLD, 0.4) : RED;
        if (rise >= 0 && Math.abs(wind / winds - rise) < 0.3) color = 0xffffff;
        else if (rise >= 0 && wind / winds > rise) color = mix(GOLD, 0xffffff, 0.4);
        if (yields(Math.floor(wind * 5) + own, 141, 0.4 * gale)) color = dimmed(color, 0.7);
      } else if (cols > 7 && grain > (radius > 2 ? 0.78 : 0.6)) {
        const bulb = Math.floor(grain * 977) % BULBS.length;
        const turn = stage.dice(Math.floor(grain * 4096), Math.floor(time * 0.8 + grain * 50));
        glyph = turn < 0.4 ? 'o' : '*';
        color = lit && turn < 0.3 ? dimmed(BULBS[bulb]!, 0.5) : BULBS[bulb]!;
      }
      stage.set(col, row, glyph, out ? dimmed(color, 0.5) : color, on);
    }
  star(stage, tree, lit);
  if (since !== undefined && since < SHOWS) burst(stage, tree, since - RISES);
}

/** The star on its tip, in rays once there is room. */
function star(stage: Stage, { x, y, radius, since = 0 }: Tree, lit: boolean) {
  const [col, row] = [Math.floor(x / stage.wide), Math.floor(y / stage.tall)];
  const cols = (2 * radius) / stage.wide;
  const on = lit ? On.lit : 0;
  const shines = lit && (since > RISES || Math.sin(stage.time * 2.1) > -0.2);
  const color = shines ? 0xffffff : 0xffe88a;
  if (cols > 12)
    for (const [dc, dr, glyph] of [
      [-1, -1, '\\'],
      [0, -1, '|'],
      [1, -1, '/'],
      [-2, 0, '-'],
      [-1, 0, '='],
      [1, 0, '='],
      [2, 0, '-'],
      [-1, 1, '/'],
      [0, 1, '|'],
      [1, 1, '\\'],
    ] as const)
      // prettier-ignore
      stage.set(col + dc, row + dr, glyph, 0xffe88a, on);
  else if (cols > 5) {
    stage.set(col - 1, row, '-', 0xffe88a, on);
    stage.set(col + 1, row, '-', 0xffe88a, on);
  }
  stage.set(col, row, cols > 5 ? '@' : '*', color, on);
  if (lit) stage.glow(x, y, Math.max(1.6, radius * 0.5), 0xfff0b0, 0.5);
}

/** Bulbs on strings from its top out to poles all round, and on from pole to pole. */
function strings(stage: Stage, { x, y, radius, since, dances, own, sky }: Tree, lit: boolean) {
  const { wide, tall, time } = stage;
  const reach = radius * POLES;
  const on = lit ? On.lit : 0;
  // From afar every other string, or they would run together.
  const every = wide > 1.5 ? 2 : 1;
  // Quicker outward while it answers a click.
  const run = time * 5 + (since === undefined ? 0 : 12 * ease(RISES, RISES + 1.5, since));
  const step = Math.max(wide, tall * 0.62) * 1.02;
  // The ground under them is left dark, or paving and grass would drown them.
  if (lit) dark(stage, x, y, reach + 0.8);
  for (let i = 0; i < STRINGS; i += every) {
    const turn = ((i + 0.5) / STRINGS) * TURN;
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    const ink = (i / every) % 2 ? GOLD : RED;
    const { gale, cover } = sky.weather;
    // A storm puts some of them out, and tears one or two from their poles.
    const fails = yields(own + i, 139, FAILS * gale),
      torn = yields(own + i, 139, 0.2 * gale);
    const [dx, dy] = cover ? swung(sky, time, own + i, 1.8) : [0, 0];
    for (
      let far = (dances ? dances + 1.6 : radius) + 1.6 * step, k = 0;
      far < reach - step;
      far += step, k++
    ) {
      const pulse = lit && (((far - run) % 9) + 9) % 9 < 3;
      const color = fails ? 0x7a7f88 : pulse ? mix(ink, 0xffffff, 0.55) : dimmed(ink, k % 2 ? 0.35 : 0.05); // prettier-ignore
      const share = (far - radius) / (reach - radius);
      // One that is loose streams out behind the tree.
      const slack = torn ? 3.2 * share ** 2 : 4 * share * (1 - share);
      const [px, py] = [x + cos * far + dx * slack, y + sin * far + dy * slack];
      stage.mark(px, py, fails ? '.' : k % 2 ? '*' : 'o', color, fails ? 0 : on);
      if (lit && !fails && k % 5 === 2) shine(stage, px, py, 3.5, ink, GLIMMERS.string);
    }
    if (lit && !fails) shine(stage, x + cos * reach, y + sin * reach, 4, WARM, GLIMMERS.string);
  }
  // From pole to pole all round it, two bulbs lit and two that rest.
  const bulbs = 4 * Math.floor((TURN * reach) / (step * 4.4));
  for (let i = 0; i < bulbs; i++) {
    const turn = (i / bulbs) * TURN;
    const bright = (i + Math.floor(time * 2.5)) % 4 < 2;
    // From some poles to the next it is dark.
    if (yields(own + Math.floor(i / 8), 140, FAILS * sky.weather.gale)) continue;
    // They sag between the poles.
    const sag = 1 - 0.05 * Math.abs(Math.cos((turn * STRINGS) / 2));
    stage.mark(x + Math.cos(turn) * reach * sag, y + Math.sin(turn) * reach * sag, bright ? 'o' : '*', bright ? WHITE : dimmed(WARM, 0.25), on); // prettier-ignore
  }
}

function dark(stage: Stage, x: number, y: number, reach: number) {
  const { wide, tall } = stage;
  for (let row = Math.floor((y - reach) / tall); row <= (y + reach) / tall; row++)
    for (let col = Math.floor((x - reach) / wide); col <= (x + reach) / wide; col++) {
      const off = Math.hypot((col + 0.5) * wide - x, (row + 0.5) * tall - y) / reach;
      if (off > 1 || !stage.isFree(col, row)) continue;
      // Only a dust of light on it, the more the nearer to the tree.
      const grain = stage.grain(col, row, 33);
      if (grain < 1.15 - 2 * off)
        stage.set(col, row, grain < 0.4 ? ':' : '.', LIT[Math.floor(grain * 512) & 3]![Math.min(3, Math.floor(off * 6))]!, On.lit | On.land); // prettier-ignore
      else stage.clear(col, row, On.land);
    }
}

/** Presents in their paper round its foot, tied with ribbon, and a low fence of lights. */
function presents(stage: Stage, { x, y, radius, own }: Tree) {
  const { wide, tall } = stage;
  const reach = radius + 0.55 * tall + 0.4;
  const count = Math.floor((TURN * reach) / (2.6 * Math.max(wide, 0.5)));
  const boxed = wide < 0.6;
  for (let i = 0; i < count; i++) {
    const dice = stage.dice(own * 64 + i, 3);
    if (dice < 0.2) continue;
    const turn = ((i + 0.3 * dice) / count) * TURN;
    const [col, row] = [Math.floor((x + Math.cos(turn) * (reach + 0.4 * dice)) / wide), Math.floor((y + Math.sin(turn) * (reach + 0.4 * dice)) / tall)]; // prettier-ignore
    const paper = PRESENTS[Math.floor(dice * 97) % PRESENTS.length]!;
    if (boxed) {
      stage.set(col - 1, row, '[', paper);
      stage.set(col + 1, row, ']', paper);
    }
    stage.set(col, row, boxed ? '+' : '#', boxed ? WHITE : paper);
  }
}

/** The light that has come up it goes over into the star, and out of that sparks fly. */
function burst(stage: Stage, { x, y, radius }: Tree, since: number) {
  if (since < 0) return;
  const share = since / (SHOWS - RISES);
  const reach = radius + SPARKS;
  stage.glow(x, y, reach * 1.5, 0xffe0a0, 0.9 * (1 - share) ** 2);
  for (let i = 0; i < 110; i++) {
    const turn = i * 2.399963 + stage.dice(i, 71) * 0.4;
    const fast = 0.35 + 0.65 * stage.dice(i, 72);
    const gone = fast * reach * (1 - (1 - share) ** 2.6);
    if (stage.dice(i, 73) < share ** 1.5) continue;
    const ink = mix(BULBS[i % 4]!, 0xffffff, clamp(0.7 - 1.4 * share));
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    stage.mark(x + cos * gone, y + sin * gone, share < 0.35 ? '*' : share < 0.7 ? '+' : "'", ink, On.lit); // prettier-ignore
    if (share < 0.5) stage.mark(x + cos * gone * 0.86, y + sin * gone * 0.86, '.', dimmed(ink, 0.3), On.lit); // prettier-ignore
  }
}

/** Families round it who look up, children who run, and now and then somebody takes a picture; `off` m farther out. How many have an umbrella. */
export function admirers(stage: Stage, { x, y, radius, own, night, sky }: Tree, off = 0): number {
  if (stage.wide > 1.3 || !stage.sees(x, y, radius * 4)) return 0;
  // From afar each is as large as a bulb, and many of them would hide the tree.
  const count = Math.round((isMark(stage) ? 3 : 5) + (isMark(stage) ? 1.6 : 4) * radius);
  const { time } = stage;
  const { cover, gale } = sky.weather;
  let covered = 0;
  const [roomX, roomY] = roomOf(stage);
  const there: (readonly [number, number])[] = [];
  for (let i = 0; i < count; i++) {
    const id = own * 256 + i;
    // Most go home from the rain, and nearly all of the others from a storm.
    if (yields(id, 142, 0.35 * cover + 0.6 * gale)) continue;
    const dice = stage.dice(id, 5);
    // Nobody runs through those who dance.
    const runs = !off && i % 5 === 4;
    // Children go round it; the others stand in twos and threes.
    const turn = runs
      ? time * (0.28 + 0.1 * dice) * (i % 2 ? 1 : -1) + dice * TURN
      : ((Math.floor(i / 2.5) + 0.32 * (i % 2.5)) / Math.ceil(count / 2.5)) * TURN + 0.4 * dice;
    const far = radius + off + (runs ? 2.2 : 3.2 + 2 * stage.dice(id, 6)) + 0.9 * stage.tall;
    const [px, py] = [x + Math.cos(turn) * far, y + Math.sin(turn) * far];
    // Nobody stands in front of another, who would lose an arm by it.
    if (!runs && there.some(([ox, oy]) => Math.abs(ox - px) < roomX && Math.abs(oy - py) < roomY))
      continue;
    if (!runs) there.push([px, py]);
    const child = runs || dice < 0.3;
    const angle = runs ? turn + (i % 2 ? 1 : -1) * (Math.PI / 2) : turn + Math.PI;
    const doing = runs ? { walks: stage.beat(5, dice) & 3 } : dice > 0.7 ? { stands: 9 } : {};
    // Children run about in the rain as they are.
    if (goer(stage, child ? 'child' : 'townsfolk', id, px, py, angle, doing, sky, runs ? 0 : 0.8)) {
      covered++;
      continue;
    }
    if (runs || child || night < 0.4 || dice < 0.55) continue;
    // A flash of a phone, each of them every ten seconds or so.
    const at = time / 9 + dice * 7,
      flash = (at % 1) * 9;
    if (flash > 0.22 || stage.dice(id, Math.floor(at)) < 0.3) continue;
    const [fx, fy] = [
      px - Math.cos(turn) * 0.9,
      py - Math.sin(turn) * 0.9 * (isMark(stage) ? 2 : 1),
    ];
    stage.mark(fx, fy, '*', 0xffffff, On.lit);
    stage.glow(fx, fy, 3, 0xe8f0ff, 0.8);
  }
  return covered;
}
