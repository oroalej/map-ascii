/** Somebody at an everyday thing, with what it takes: a rod, a mortar, a kite, all from above. */
import type { SceneActOf } from '@atlas/shared';
import type { Act } from '../act';
import { strip } from '../crafts';
import { isGone, isMark, person, roomOf } from '../people';
import { handsOf } from '../ranks';
import { dimmed, ease, leanOf, mix, On, type Ink, type Stage } from '../stage';

type Doer = {
  who: SceneActOf<'everyday'>['who'];
  own: number;
  x: number;
  y: number;
  /** The way they face. */
  angle: number;
};

const BAMBOO: Ink = 0xe0c070,
  THREAD: Ink = 0x9fb0bc,
  WOOD: Ink = 0xc98a4c,
  RIPPLE: Ink = 0x9fd8ff;

/** How often something bites, how long it takes to land it, s. */
const BITES = 19,
  LANDS = 2.4;
/** How long a rod is, m, and how far beyond it the float lies. */
const ROD = 3.2,
  CAST = 2;
/** With a rod on the bank: the float bobs, and now and then there is a fish on the line. */
function fishes(stage: Stage, { who, own, x, y, angle }: Doer) {
  person(stage, who, own, x, y, angle, { stands: 0 });
  const at = (stage.time + stage.dice(own, 1) * BITES) % BITES;
  const lands = stage.still ? 0 : ease(BITES - LANDS, BITES, at);
  const [hx, hy] = handsOf(stage, x, y, angle);
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const out = (far: number): [number, number] => [hx + cos * far, hy + sin * far];
  stage.line(out(ROD), out(ROD + CAST), THREAD, { glyph: '.' });
  stage.line(out(0), out(ROD), BAMBOO);
  const [fx, fy] = out(ROD + CAST);
  const bob = stage.beat(1.3, stage.dice(own, 2)) & 1;
  if (!isMark(stage))
    for (const side of [-1, 1])
      stage.mark(fx + side * stage.wide * (1 + bob), fy, lands ? '~' : side < 0 ? '(' : ')', RIPPLE, On.water); // prettier-ignore
  if (!lands) return stage.mark(fx, fy, bob ? 'o' : 'O', 0xff6a4a);
  // It comes in along the line.
  stage.mark(...out((ROD + CAST) * (1 - lands)), stage.beat(8) & 1 ? '<' : '>', 0xe8f4ff);
}

/** Two at a mortar of wood: their pestles go up and down in turn, and the husks fly. */
function pounds(stage: Stage, { who, own, x, y }: Doer) {
  const beat = (stage.time * 0.9 + stage.dice(own, 1)) % 1;
  const [room] = roomOf(stage);
  for (const side of [-1, 1]) {
    const lifts = Math.sin((beat + (side > 0 ? 0.5 : 0)) * 2 * Math.PI) > 0.2;
    person(stage, who, own + (side > 0 ? 1 : 0), x + side * room, y, side > 0 ? Math.PI : 0, {
      stands: lifts ? 6 : 0,
    });
    // One sees its upper end: over the rice, or drawn back.
    if (!isMark(stage)) stage.mark(x + side * (lifts ? 2 : 1) * stage.wide, y, 'o', lifts ? BAMBOO : 0xf0dca0); // prettier-ignore
  }
  stage.mark(x, y, isMark(stage) ? 'O' : '%', isMark(stage) ? WOOD : 0xf5ecd0);
  for (let n = 0; n < 3; n++) {
    const flies = (beat * 2 + n * 0.21) % 1;
    const turn = stage.dice(n + stage.beat(1.8), 3) * 2 * Math.PI;
    stage.mark(x + Math.cos(turn) * flies * 1.4, y + Math.sin(turn) * flies * 1.4, n ? '.' : "'", dimmed(0xf0dca0, flies * 0.6)); // prettier-ignore
  }
}

const LINEN: readonly Ink[] = [0xf6f8ff, 0xf0a0b0, 0x8fc0f8, 0xf5dc80];
/** On their knees at the water's edge with a cloth, which they wring, and foam that drifts off. */
function washes(stage: Stage, { who, own, x, y, angle }: Doer) {
  person(stage, who, own, x, y, angle, { does: 'kneels' });
  const swing = [0, 1, 0, -1][stage.beat(2.2, stage.dice(own, 1)) & 3]!;
  const [hx, hy] = handsOf(stage, x, y, angle);
  strip(stage, [hx + swing * 0.2, hy], angle + Math.PI / 2, 1, '%#%', LINEN[own % LINEN.length]!);
  for (let n = 0; n < 4; n++) {
    const old = (stage.time * 0.35 + stage.dice(own * 8 + n, 2)) % 1;
    const turn = angle + (stage.dice(own * 8 + n, 3) - 0.5) * 2;
    const out = 0.8 + old * 2.5;
    stage.mark(hx + Math.cos(turn) * out, hy + Math.sin(turn) * out, n & 1 ? 'o' : '~', mix(0xffffff, 0x4f9ad8, old), On.water); // prettier-ignore
  }
}

/** With a broom of ribs from palm leaves, and what it stirs up. */
function sweeps(stage: Stage, { who, own, x, y, angle }: Doer) {
  person(stage, who, own, x, y, angle, { stands: 0 });
  const swing = angle + Math.sin(stage.time * 2.6 + own) * 0.7;
  const [hx, hy] = handsOf(stage, x, y, angle);
  const [cos, sin] = [Math.cos(swing), Math.sin(swing)];
  const [bx, by] = [hx + cos, hy + sin];
  stage.mark(hx, hy, leanOf(cos, sin), BAMBOO);
  strip(stage, [bx, by], swing + Math.PI / 2, 0.8, '#', 0xd8b060);
  for (let n = 0; n < 3; n++) {
    const old = (stage.time * 0.6 + stage.dice(own * 8 + n, 2)) % 1;
    stage.mark(bx + cos * old * 2 - sin * (n - 1) * 0.6, by + sin * old * 2 + cos * (n - 1) * 0.6, n & 1 ? ',' : '*', dimmed(0xc8a050, old)); // prettier-ignore
  }
}

const SILKS: readonly Ink[] = [0xff6a50, 0xffd24a, 0x6fc8f8, 0xf8f4e8];
/** How far off a kite flies as one sees it from above, how large it is and how long its tail, m. */
const STRING = 14,
  KITE = 1.1,
  TAIL = 2.4;
/** Holds a string to a kite that sways over the roofs, its tail behind it. */
function flies(stage: Stage, { who, own, x, y }: Doer) {
  const sway = Math.sin(stage.time * 0.9 + own) + 0.4 * Math.sin(stage.time * 2.3 + own);
  const angle = -0.6 + sway * 0.12;
  person(stage, who, own, x, y, angle, { stands: 6 });
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const [kx, ky] = [x + cos * STRING, y + sin * STRING];
  stage.line(handsOf(stage, x, y, angle), [kx, ky], THREAD, { glyph: '.', on: On.over });
  const paint = SILKS[own % SILKS.length]!;
  const tail = angle + Math.sin(stage.time * 3 + own) * 0.3;
  const long = KITE / 2 + TAIL / 2;
  strip(stage, [kx + Math.cos(tail) * long, ky + Math.sin(tail) * long], tail, TAIL, '~-', mix(paint, 0xffffff, 0.5), On.over); // prettier-ignore
  strip(stage, [kx, ky], angle + Math.PI / 2, KITE, '#', paint, On.over);
}

const DOES = { fishes, pounds, washes, sweeps, flies };

export const everyday: Act<'everyday'> = (stage, { at, who, does, faces }, _time, seed) => {
  const [x, y] = stage.spot(at);
  if (isGone(stage) || !stage.sees(x, y, STRING + TAIL)) return;
  const [fx, fy] = faces ? stage.spot(faces) : [x, y + 1];
  DOES[does](stage, { who, own: seed * 8, x, y, angle: Math.atan2(fy - y, fx - x) });
};
