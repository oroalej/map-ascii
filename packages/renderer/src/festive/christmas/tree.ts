/**
 * A Christmas tree from straight above: tiers of branches round its tip, a garland that winds down it,
 * bulbs, and a star in the middle; on the ground presents in a ring and a fence of lights, and from a
 * large one strings of bulbs that hang out to poles all round.
 */
import { person, isMark } from '../../scenes/people';
import { clamp, dimmed, ease, mix, On, type Ink, type Stage } from '../../scenes/stage';
import { GOLD, GREEN, RED, shine, WARM, WHITE } from './light';

const NEEDLES: readonly Ink[] = [0x1f7a3a, 0x2fa04c, 0x4fd070];
const BULBS: readonly Ink[] = [RED, GOLD, 0x6ab8ff, WHITE, RED, GOLD];
const PRESENTS: readonly Ink[] = [RED, 0x58a8ff, GOLD, 0xf080c0, GREEN];
/** What its light makes of the ground, dimmer farther out. */
const LIT = [WARM, GREEN, GOLD, RED].map((ink) => [0.35, 0.5, 0.62, 0.72].map((share) => dimmed(ink, share))); // prettier-ignore
const TURN = 2 * Math.PI;

/** How long the light takes up the garland once somebody clicks, s, and all of it. */
export const RISES = 1.5,
  SHOWS = 5;
/** How far the sparks fly out of the star, m. */
const SPARKS = 15;
/** From what radius on a tree has strings out to poles, m, and how many radii off those stand. */
const LARGE = 2.2,
  POLES = 3.7,
  STRINGS = 12;

export type Tree = {
  x: number;
  y: number;
  radius: number;
  own: number;
  night: number;
  out?: boolean;
  /** Seconds since somebody clicked it, while that shows. */
  since?: number | undefined;
};

export function drawTree(stage: Stage, tree: Tree) {
  const { x, y, radius, own, night, out, since } = tree;
  if (!stage.sees(x, y, radius * POLES + SPARKS)) return;
  const lit = !out && night > 0.3;
  const { wide, tall, time } = stage;
  if (lit) {
    const breath = 0.9 + 0.1 * Math.sin(time * 1.3 + own);
    stage.glow(x, y, radius * 3.4 + 2, WARM, 0.5 * night * breath);
    stage.glow(x, y, radius * 1.7, GREEN, 0.25 * night);
  }
  if (radius >= LARGE) strings(stage, tree, lit);
  if (wide < 0.8) presents(stage, tree);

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
      const rim = radius * (0.95 + 0.07 * Math.cos(round * TURN * 9 + own));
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
      const down = off * winds + 0.12;
      const wind = Math.round(down - round) + round;
      const beside = Math.abs(down - wind);
      const width = Math.max(0.14, (0.42 * winds * Math.max(wide, tall * 0.8)) / radius);
      if (off > (cols > 7 ? 0.2 : 0.45) && beside < width) {
        const bright = !lit || (((wind * 4.5 + run) % 1) + 1) % 1 < 0.55;
        glyph = bright ? '*' : '=';
        color = bright ? GOLD : dimmed(GOLD, 0.45);
        if (rise >= 0 && Math.abs(wind / winds - rise) < 0.3) color = 0xffffff;
        else if (rise >= 0 && wind / winds > rise) color = mix(GOLD, 0xffffff, 0.4);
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
function strings(stage: Stage, { x, y, radius, since }: Tree, lit: boolean) {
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
    const ink = i % 3 === 0 ? RED : i % 3 === 1 ? GOLD : GREEN;
    for (let far = radius + 2 * step, k = 0; far < reach; far += step, k++) {
      const pulse = (((far - run) % 9) + 9) % 9 < 3;
      const bulb = k % 2 === 0;
      const color = pulse ? mix(ink, 0xffffff, 0.55) : dimmed(ink, bulb ? 0.05 : 0.5);
      stage.mark(
        x + cos * far,
        y + sin * far,
        bulb ? (pulse ? 'o' : '*') : pulse ? '+' : '.',
        color,
        on,
      );
      if (lit && k % 5 === 2) shine(stage, x + cos * far, y + sin * far, 3.5, ink, 0.4);
    }
    stage.mark(x + cos * reach, y + sin * reach, 'o', WHITE, on);
    if (lit) shine(stage, x + cos * reach, y + sin * reach, 3.5, WARM, 0.4);
  }
  // A ring of bulbs half way out holds them apart.
  const inner = Math.floor((TURN * reach * 0.62) / (step * 2.2));
  for (let i = 0; i < inner; i++) {
    const turn = (i / inner) * TURN;
    const bright = (i + Math.floor(time * 2)) % 3 === 0;
    stage.mark(x + Math.cos(turn) * reach * 0.62, y + Math.sin(turn) * reach * 0.62, bright ? '*' : '.', bright ? WHITE : WARM, on); // prettier-ignore
  }
  const bulbs = Math.floor((TURN * reach) / (step * 1.9));
  for (let i = 0; i < bulbs; i++) {
    const turn = (i / bulbs) * TURN;
    const bright = (i + Math.floor(time * 2.5)) % 4 === 0;
    // They sag between the poles.
    const sag = 1 - 0.045 * Math.abs(Math.sin((turn * STRINGS) / 2 + Math.PI / 2 - (Math.PI / 2) * (STRINGS % 2))); // prettier-ignore
    stage.mark(x + Math.cos(turn) * reach * sag, y + Math.sin(turn) * reach * sag, bright ? '*' : '.', bright ? WHITE : dimmed(WARM, 0.35), on); // prettier-ignore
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
      if (grain < 0.5 * (1 - off))
        stage.set(col, row, grain < 0.1 ? ':' : '.', LIT[Math.floor(grain * 512) & 3]![Math.min(3, Math.floor(off * 4))]!, On.lit | On.land); // prettier-ignore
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

/** Families round it who look up, children who run, and now and then somebody takes a picture. */
export function admirers(stage: Stage, { x, y, radius, own, night }: Tree) {
  if (stage.wide > 1.3 || !stage.sees(x, y, radius * 4)) return;
  // From afar each is as large as a bulb, and many of them would hide the tree.
  const count = Math.round((isMark(stage) ? 3 : 5) + (isMark(stage) ? 1.6 : 4) * radius);
  const { time } = stage;
  for (let i = 0; i < count; i++) {
    const id = own * 256 + i;
    const dice = stage.dice(id, 5);
    const runs = i % 5 === 4;
    // Children go round it; the others stand in twos and threes.
    const turn = runs
      ? time * (0.28 + 0.1 * dice) * (i % 2 ? 1 : -1) + dice * TURN
      : ((Math.floor(i / 2.5) + 0.32 * (i % 2.5)) / Math.ceil(count / 2.5)) * TURN + 0.4 * dice;
    const far = radius + (runs ? 2.2 : 3.2 + 2 * stage.dice(id, 6)) + 0.9 * stage.tall;
    const [px, py] = [x + Math.cos(turn) * far, y + Math.sin(turn) * far];
    const child = runs || dice < 0.3;
    person(
      stage,
      child ? 'child' : 'townsfolk',
      id,
      px,
      py,
      runs ? turn + (i % 2 ? 1 : -1) * (Math.PI / 2) : turn + Math.PI, // prettier-ignore
      runs ? { walks: stage.beat(5, dice) & 3 } : dice > 0.7 ? { stands: 9 } : {},
    );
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
}
