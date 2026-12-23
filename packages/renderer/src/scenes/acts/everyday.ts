/**
 * Somebody at an everyday thing, with what it takes: a rod, a mortar, a kite. What they use is drawn
 * as large as they are, in characters, like the people themselves (people.ts).
 */
import type { SceneActOf } from '@atlas/shared';
import type { Act } from '../act';
import { person, roomOf } from '../people';
import { dimmed, ease, leanOf, mix, On, type Ink, type Stage } from '../stage';

type Doer = {
  who: SceneActOf<'everyday'>['who'];
  own: number;
  x: number;
  y: number;
  /** The way they face, as a step of one character: a row counts as one as well. */
  toward: readonly [number, number];
  angle: number;
  /** How large they are drawn, 1 from close up: what they use shrinks with them. */
  scale: number;
};

const BAMBOO: Ink = 0xe0c070,
  THREAD: Ink = 0x9fb0bc,
  WOOD: Ink = 0xc98a4c,
  RIPPLE: Ink = 0x9fd8ff;

/** Puts a character so many columns and rows from a place. */
const by = (stage: Stage, { x, y }: Doer, col: number, row: number, glyph: string, ink: Ink, on = 0) =>
  stage.set(Math.floor(x / stage.wide) + Math.round(col), Math.floor(y / stage.tall) + Math.round(row), glyph, ink, on); // prettier-ignore

/** How often something bites, how long it takes to land it, s. */
const BITES = 19,
  LANDS = 2.4;
/** With a rod on the bank: the float bobs, and now and then there is a fish on the line. */
function fishes(stage: Stage, one: Doer) {
  const { who, own, x, y, angle, toward, scale } = one;
  const [dx, dy] = toward;
  person(stage, who, own, x, y, angle, { stands: 0 });
  const at = (stage.time + stage.dice(own, 1) * BITES) % BITES;
  const lands = stage.still ? 0 : ease(BITES - LANDS, BITES, at);
  const rod = Math.max(2, Math.round(6 * scale)),
    cast = Math.max(2, Math.round(5 * scale));
  const lean = leanOf(dx * stage.wide, dy * stage.tall * 0.8);
  const out = Math.abs(dx) > Math.abs(dy) ? 1 : 0.7;
  for (let i = 1; i <= rod; i++)
    by(stage, one, dx * (1 + i) * out, dy * (1 + i) * out, lean, BAMBOO);
  const end = (rod + cast) * out + 1;
  for (let i = 1; i < cast; i++)
    by(stage, one, dx * (1 + rod + i) * out, dy * (1 + rod + i) * out, '.', THREAD);
  if (lands > 0) {
    // It comes in along the line, out of a splash.
    const near = end * (1 - lands);
    const [col, row] = [dx * near, dy * near];
    for (const side of [-1, 1]) by(stage, one, dx * end + side * 2, dy * end, lands < 0.5 ? '*' : '~', RIPPLE, On.water); // prettier-ignore
    const flips = stage.beat(8) & 1;
    [...(flips ? '<%>' : '>%<')].forEach((glyph, i) => by(stage, one, col + i - 1, row, glyph, 0xe8f4ff)); // prettier-ignore
    return;
  }
  const bob = stage.beat(1.3, stage.dice(own, 2)) & 1;
  const wide = scale < 0.6 ? 1 : 1 + bob;
  by(stage, one, dx * end - wide, dy * end, '(', RIPPLE, On.water);
  by(stage, one, dx * end + wide, dy * end, ')', RIPPLE, On.water);
  by(stage, one, dx * end, dy * end, bob ? 'o' : 'O', 0xff6a4a);
}

/** Two at a mortar of wood: their pestles go up and down in turn, and the husks fly. */
function pounds(stage: Stage, one: Doer) {
  const { who, own, x, y, scale } = one;
  const apart = Math.max(2, Math.round(4 * scale));
  const beat = (stage.time * 0.9 + stage.dice(own, 1)) % 1;
  for (const side of [-1, 1]) {
    const lifts = Math.sin((beat + (side > 0 ? 0.5 : 0)) * 2 * Math.PI);
    person(
      stage,
      who,
      own + (side > 0 ? 1 : 0),
      x + side * apart * stage.wide,
      y,
      side > 0 ? Math.PI : 0,
      {
        stands: lifts > 0.2 ? 6 : 0,
      },
    );
    const up = scale < 0.6 ? 0 : Math.round(1 + lifts * 1.2);
    const long = scale < 0.6 ? 1 : 3;
    for (let i = 0; i < long; i++) by(stage, one, side, -1 - up - i, '|', i ? BAMBOO : 0xf0dca0);
  }
  const bowl = scale < 0.6 ? ['U'] : ['\\%%%/', ' \\#/ '];
  bowl.forEach((row, down) =>
    [...row].forEach((glyph, i) => {
      if (glyph === ' ') return;
      const rice = glyph === '%';
      by(stage, one, i - (row.length >> 1), down, glyph, rice ? 0xf5ecd0 : WOOD);
    }),
  );
  if (scale < 0.6) return;
  for (let n = 0; n < 3; n++) {
    const flies = (beat * 2 + n * 0.21) % 1;
    const side = stage.dice(n + stage.beat(1.8), 3) - 0.5;
    by(stage, one, side * 9 * flies, -Math.sin(flies * Math.PI) * 2, n ? '.' : "'", dimmed(0xf0dca0, flies * 0.6)); // prettier-ignore
  }
}

const LINEN: readonly Ink[] = [0xf6f8ff, 0xf0a0b0, 0x8fc0f8, 0xf5dc80];
/** On their knees at the water's edge with a cloth, which they wring, and foam that drifts off. */
function washes(stage: Stage, one: Doer) {
  const { who, own, x, y, angle, toward, scale } = one;
  const [dx, dy] = toward;
  person(stage, who, own, x, y, angle, { does: 'kneels' });
  const swing = stage.beat(2.2, stage.dice(own, 1)) & 3;
  const cloth = LINEN[own % LINEN.length]!;
  const reach = Math.max(2, Math.round(4 * scale));
  const [col, row] = [dx * reach, dy * Math.max(1, reach * 0.6)];
  const off = [0, 1, 0, -1][swing]!;
  [...'%#%'].forEach((glyph, i) => by(stage, one, col + off + i - 1, row, glyph, i === 1 ? cloth : mix(cloth, 0, 0.2))); // prettier-ignore
  for (let n = 0; n < 5 * scale; n++) {
    const old = (stage.time * 0.35 + stage.dice(own * 8 + n, 2)) % 1;
    by(stage, one, col + (stage.dice(own * 8 + n, 3) - 0.3) * 9 * old, row + dy + (n & 1), n & 1 ? 'o' : '~', mix(0xffffff, 0x4f9ad8, old), On.water); // prettier-ignore
  }
}

/** With a broom of ribs from palm leaves, and what it stirs up. */
function sweeps(stage: Stage, one: Doer) {
  const { who, own, x, y, angle, toward, scale } = one;
  person(stage, who, own, x, y, angle, { stands: 0 });
  const [dx, dy] = toward;
  const swing = Math.sin(stage.time * 2.6 + own);
  const reach = Math.max(2, 3.5 * scale);
  const [col, row] = [dx * reach - dy * swing * 2, dy * reach * 0.7 + dx * swing];
  by(stage, one, col * 0.6, row * 0.6, leanOf(col * stage.wide, row * stage.tall), BAMBOO);
  for (let i = -1; i <= 1; i++) by(stage, one, col - dy * i, row + dx * i * 0.7, 'W', 0xd8b060);
  for (let n = 0; n < 4 * scale; n++) {
    const old = (stage.time * 0.6 + stage.dice(own * 8 + n, 2)) % 1;
    by(stage, one, col + dx * old * 5 + (n - 1.5), row + dy * old * 2, n & 1 ? ',' : '*', dimmed(0xc8a050, old)); // prettier-ignore
  }
}

const KITE = ['  A  ', ' /#\\ ', '<###>', ' \\#/ ', '  V  '];
const SILKS: readonly Ink[] = [0xff6a50, 0xffd24a, 0x6fc8f8, 0xf8f4e8];
/** A string goes up from them to a kite that sways, its tail behind it. */
function flies(stage: Stage, one: Doer) {
  const { who, own, x, y, scale } = one;
  const sway = Math.sin(stage.time * 0.9 + own) + 0.4 * Math.sin(stage.time * 2.3 + own);
  const [col, row] = [(17 + sway * 2.5) * scale, (-12 - Math.cos(stage.time * 0.7 + own) * 1.5) * scale]; // prettier-ignore
  person(stage, who, own, x, y, Math.atan2(row * stage.tall, col * stage.wide), { stands: 6 });
  const steps = Math.round(Math.abs(row) * 1.6);
  // It sags a little between the hand and the kite.
  for (let i = 2; i < steps; i++) {
    const share = i / steps;
    by(stage, one, col * share, row * share + Math.sin(share * Math.PI) * 1.5 * scale, '.', THREAD);
  }
  const paint = SILKS[own % SILKS.length]!;
  const shape = scale < 0.8 ? ['/#\\', '\\#/'] : KITE;
  for (let i = 1; i <= 5 * scale; i++)
    by(stage, one, col + Math.sin(stage.time * 4 - i) * 1.2 + i * 0.4, row + shape.length / 2 + i, i % 2 ? '~' : '=', mix(paint, 0xffffff, 0.5)); // prettier-ignore
  shape.forEach((line, down) =>
    [...line].forEach((glyph, i) => {
      if (glyph !== ' ')
        by(stage, one, col + i - (line.length >> 1), row + down - (shape.length >> 1), glyph, glyph === '#' ? paint : mix(paint, 0xffffff, 0.4)); // prettier-ignore
    }),
  );
}

const DOES = { fishes, pounds, washes, sweeps, flies };
/** How many characters one of the people is broad from close up. */
const CLOSE = 7;

export const everyday: Act<'everyday'> = (stage, { at, who, does, faces }, _time, seed) => {
  const [x, y] = stage.spot(at);
  if (!stage.sees(x, y, stage.wide * 24)) return;
  const [fx, fy] = faces ? stage.spot(faces) : [x, y + 1];
  const [across, down] = [(fx - x) / stage.wide, (fy - y) / stage.tall];
  const long = Math.hypot(across, down) || 1;
  DOES[does](stage, {
    who,
    own: seed * 8,
    x,
    y,
    toward: [across / long, down / long],
    angle: Math.atan2(fy - y, fx - x),
    scale: roomOf(stage)[0] / stage.wide / CLOSE,
  });
};
