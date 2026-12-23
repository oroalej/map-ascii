import type { Act } from '../act';
import { sprite } from '../sprite';
import { clamp, dimmed, mix, On, type Ink, type Plan, type Stage } from '../stage';

/** A house with its front wall away: `r` roof, `e` its eaves, `w` wall, `f` floor, `t` a table. */
const HOUSE = {
  glyphs: [
    '      ______________________      ',
    '     /######################\\     ',
    '    /########################\\    ',
    '   /##########################\\   ',
    '  /============================\\  ',
    '   ||                        ||   ',
    '   ||                        ||   ',
    '   ||                        ||   ',
    '   ||                        ||   ',
    '   ||                        ||   ',
    '   ||[=========]             ||   ',
    '   ||#=#=#=#=#=#=#=#=#=#=#=#=||   ',
  ],
  parts: [
    '      eeeeeeeeeeeeeeeeeeeeee      ',
    '     errrrrrrrrrrrrrrrrrrrrre     ',
    '    errrrrrrrrrrrrrrrrrrrrrrre    ',
    '   errrrrrrrrrrrrrrrrrrrrrrrrre   ',
    '  eeeeeeeeeeeeeeeeeeeeeeeeeeeeee  ',
    '  _ww________________________ww_  ',
    '  _ww________________________ww_  ',
    '  _ww________________________ww_  ',
    '  _ww________________________ww_  ',
    '  _ww________________________ww_  ',
    '  _wwttttttttttt_____________ww_  ',
    '  _wwffffffffffffffffffffffffww_  ',
  ],
} as const;
const ROOFS: readonly Ink[] = [0xc0603c, 0x5a8cb8, 0x6f9c58, 0xa8754a];

/** What they look at: a figure in a wide gold robe with a crown, on a screen that shines. */
const SCREEN = {
  glyphs: ['#=======#', '#:: M ::#', '#::(@)::#', '#:/###\\:#', '#=======#'],
  parts: ['ddddddddd', 'dll g lld', 'dllgfglld', 'dlgggggld', 'ddddddddd'],
} as const;

/** Somebody on their knees with their hands together, and one who bows; then a child. */
const KNEELS = {
  glyphs: [' @  ', '<##\\', ' ###'],
  bowed: ['@   ', '<##\\', ' ###'],
  parts: ['hhhh', 'hccc', ' ccc'],
};
const CHILD = { glyphs: ['o ', '<#'], bowed: ['o ', '<#'], parts: ['hh', 'hc'] };
const CLOTHES: readonly Ink[] = [0xf4f0e4, 0xe8788c, 0x7cb4f0, 0xf0c850, 0x8ccc84, 0xc49cf0];
const SKIN: Ink = 0xe8b88c,
  LAMP: Ink = 0xffb45a;
/** Where on the floor they are, in characters from the left, the nearest to the screen first. */
const PLACES = [16, 21, 25] as const;
const FLAMES = ['*', '^', '*', "'"];

/** Seconds from one lamp to the next, and until one shines. */
const LATER = 0.8;
const KINDLES = 0.9;

/** Homes one looks into from the street: in each of them a family that prays before a screen. */
export const homes: Act<'homes'> = (stage, { spots }, time, seed) =>
  spots.forEach((at, n) => {
    const [x, y] = stage.spot(at);
    const wide = HOUSE.glyphs[0].length;
    if (!stage.sees(x, y, wide * stage.wide)) return;
    const own = seed * 16 + n;
    const left = Math.round(x / stage.wide - wide / 2);
    const top = Math.round(y / stage.tall - HOUSE.glyphs.length / 2);
    drawHome(stage, left, top, own, clamp((time - n * LATER) / KINDLES));
  });

function drawHome(stage: Stage, left: number, top: number, own: number, lit: number) {
  const { time, wide, tall } = stage;
  const shine = 0.86 + 0.14 * stage.dice(own, 400 + (stage.beat(4, stage.dice(own, 2)) & 255));
  const inside = (ink: Ink) => dimmed(ink, 1 - (0.22 + 0.78 * lit));
  const roof = ROOFS[own % ROOFS.length]!;
  const inks = { r: dimmed(roof, 0.35), e: roof, w: inside(0xd8c09a), t: inside(0xb07c48), f: inside(0x8a6238) }; // prettier-ignore
  sprite(stage, { ...HOUSE, inks }, left, top);
  stage.glow((left + 11) * wide, (top + 8) * tall, wide * 24, LAMP, 0.55 * lit * shine);
  sprite(
    stage,
    {
      ...SCREEN,
      inks: {
        d: inside(0x6c7890),
        l: dimmed(mix(0x5a9cf0, 0xffffff, 0.35), 1 - lit * shine * 0.8),
        g: dimmed(0xffd24a, 1 - lit * shine),
        f: dimmed(0xffe8c8, 1 - lit * shine),
      },
    },
    left + 6,
    top + 5,
  );
  // A candle on the floor beside it.
  if (lit > 0.5) {
    const flame = FLAMES[stage.beat(5, stage.dice(own, 3)) % FLAMES.length]!;
    stage.set(left + 28, top + 6, flame, 0xfff0b0, On.lit);
    stage.set(left + 28, top + 7, 'i', 0xf4e6c8, On.lit);
  }
  PLACES.forEach((place, i) => {
    const small = i > 0 && stage.dice(own * 8 + i, 4) < 0.45;
    const drawing = small ? CHILD : KNEELS;
    // Now and then somebody bows a little lower.
    const bows = Math.sin(time * 0.7 + stage.dice(own * 8 + i, 5) * 6.3) > 0.5;
    const cloth = CLOTHES[Math.floor(stage.dice(own * 8 + i, 6) * CLOTHES.length)]!;
    const plan: Plan = {
      glyphs: bows ? drawing.bowed : drawing.glyphs,
      parts: drawing.parts,
      inks: { h: inside(SKIN), c: inside(cloth) },
    };
    sprite(stage, plan, left + place, top + 11 - drawing.glyphs.length);
  });
}
