import type { Act } from '../act';
import { clamp, dimmed, ease, leanOf, mix, On, type Ink, type Plan, type Stage } from '../stage';
import { mirrored, streak } from '../water';

/**
 * The great boat from its side: roofs over an open storey where the statue stands, garlands, lamps
 * and the heads of whoever is on board. `1`-`5` are flowers, `l` and `L` lamps, `g` gilding, `p`
 * posts, `n` heads, `t` shirts, `d` and `b` the hull; `c` to `w` the statue's crown, hair, rays,
 * face, mantle, its hem, and the gown.
 */
const LARGE = {
  glyphs: [
    '                     +                     ',
    '                    /^\\                    ',
    '                  i/***\\i                  ',
    '                 /%*&*&*%\\                 ',
    '             i_/===========\\_i             ',
    '               |i|%&*%&*%|i|               ',
    '           /&*%&*%&*%*%&*%&*%&*\\           ',
    '        i_/=====================\\_i        ',
    '             || i  \\ | /  i ||             ',
    '             ||   .WMWMW.   ||             ',
    '             || -(%"@@@"%)- ||             ',
    '             ||   %#\\@/#%   ||             ',
    '             ||  /##%=%##\\  ||             ',
    '          i || /###%===%###\\ || i          ',
    '      |_{&*%&*%&*%&*%*%&*%&*%&*%&*}_|      ',
    '    i @ o @ o @ o @ o @ o @ o @ o @ o i    ',
    '   {%#&#*#%#&#*#%#&#*#%#&#*#%#&#*#%#&#%}   ',
    '  \\=*=%=*=%=*=%=*=%=*=%=*=%=*=%=*=%=*=%=/  ',
    '  \\#####################################/  ',
  ],
  parts: [
    '                     c                     ',
    '                    gcg                    ',
    '                  lg314gL                  ',
    '                 g2111453g                 ',
    '             lgggggggggggggggl             ',
    '               pLp3213213pLp               ',
    '           g2233315345222431531g           ',
    '        LgggggggggggggggggggggggggL        ',
    '             pp_l__r_r_r__L_pp             ',
    '             pp___hccccch___pp             ',
    '             pp_rhhssssshhr_pp             ',
    '             pp___hmesemh___pp             ',
    '             pp__mmmewemmm__pp             ',
    '          L pp_mmmmewwwemmmm_pp L          ',
    '      pgg4422331114355432214243234ggp      ',
    '    L n n n n n n n n n n n n n n n n l    ',
    '   g3t1t1t2t3t5t5t2t1t3t2t3t4t1t1t3t1t3g   ',
    '  bdLd1dLd3dLd2dLd5dld3dld4dLd2dLd4dld3db  ',
    '  bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb  ',
  ],
};
const SMALL = {
  glyphs: [
    '         +         ',
    '        /*\\        ',
    '     i/=====\\i     ',
    '      |.WMW.|      ',
    '      |(%@%)|      ',
    '     i|/%=%\\|i     ',
    '  {&*%*&*%*&*%*&}  ',
    ' \\=*=%=*=%=*=%=*=/ ',
    ' \\###############/ ',
  ],
  parts: [
    '         c         ',
    '        g5g        ',
    '     lgggggggL     ',
    '      phccchp      ',
    '      phhshhp      ',
    '     lpmewempL     ',
    '  g2333514242111g  ',
    ' bdld2dld5dld5dLdb ',
    ' bbbbbbbbbbbbbbbbb ',
  ],
};
/** From how many m a character on it is drawn small. */
const FAR = 1.6;
const INKS: Readonly<Record<string, Ink>> = {
  1: 0xff7fae,
  2: 0xffffff,
  3: 0xffd23f,
  4: 0xff5a66,
  5: 0x8fdc7a,
  g: 0xe8b23c,
  p: 0xe8d8b0,
  n: 0xf0b088,
  t: 0xf2c23a,
  d: 0xf4ead0,
  b: 0x4f86d8,
  c: 0xfff0a0,
  h: 0xffd24a,
  r: 0xffc860,
  s: 0xffd8b8,
  m: 0xe8a838,
  e: 0xfff0b8,
  w: 0xfff8e8,
};
const LAMP: Ink = 0xffe9a0,
  GLOW: Ink = 0xffa648,
  ROPE: Ink = 0xd8c08a;

/** A rowing boat from its side: how many row it, and how long that makes it, characters. */
const CREW = 5,
  LONG = CREW * 3 + 2;
/** Strokes a second, and the oars through one: ahead, down, back, and out of the water. */
const STROKES = 0.55;
const OARS = ['\\', '|', '/', '-'];
const SHIRTS: readonly Ink[] = [0xf2c23a, 0xf6f0e2, 0xe8604a, 0xf5d870];
const WOOD: Ink = 0xb87840;
/** How many of them are side by side, how far apart, rows, and from one to the next, lengths. */
const LANES = 2,
  LANE = 6,
  NEXT = 1.25;
/** How long the lamps take to come on, and all of them to gather way, s. */
const LIGHTS = 1.6,
  GATHERS = 3;

/** The statue on its boat by night, that rowing boats pull up the river on ropes. */
export const pagoda: Act<'pagoda'> = (stage, act, time, seed) => {
  const { path, boats, speed = 2, start = 0, holds = 0 } = act;
  const route = stage.route(path);
  const { wide, tall } = stage;
  const plan = wide < FAR ? LARGE : SMALL;
  const [cols, rows] = [plan.glyphs[0]!.length, plan.glyphs.length];
  const under = Math.max(0, time - holds);
  const way = under < GATHERS ? under ** 2 / (2 * GATHERS) : under - GATHERS / 2;
  const gone = start + speed * way;
  const lit = stage.still ? 1 : ease(0, LIGHTS, time);
  const here = route.after(gone);
  const [col, row] = [Math.floor(here.x / wide), Math.floor(here.y / tall)];

  if (stage.sees(here.x, here.y, cols * wide * 1.5)) {
    stage.glow(here.x, here.y - tall * 3, cols * wide * 0.95, GLOW, 0.8 * lit);
    glitter(stage, col, row, cols, lit, seed);
  }
  // Whoever is further away first, so the nearer ones are before them.
  const ahead = Array.from({ length: boats }, (_, n) => {
    const lane = (n % LANES) - (LANES - 1) / 2;
    const { angle } = route.after(gone);
    const level = Math.max(0.5, Math.abs(Math.cos(angle)));
    const at = gone + ((cols / 2 + LONG * (0.95 + Math.floor(n / LANES) * NEXT)) * wide) / level + lane * wide * 5; // prettier-ignore
    const { x, y } = route.after(at);
    return { x, y: y + lane * LANE * tall, n, lane, inside: at < route.length };
  });
  const bow = [here.x + (cols / 2 - 1) * wide, here.y - tall] as const;
  for (const { x, y, n, lane, inside } of ahead.sort((a, b) => a.y - b.y || a.n - b.n)) {
    if (!inside) continue;
    // Its rope goes back to whoever comes behind it, the first ones' to the great boat.
    const next = ahead.find((other) => other.lane === lane && other.n === n - LANES);
    const end = next ? ([next.x + (LONG / 2) * wide, next.y] as const) : bow;
    rope(stage, [x - (LONG / 2) * wide, y], end, under);
    rower(stage, x, y, seed * 64 + n, under > 0, lit);
  }
  if (!stage.sees(here.x, here.y, cols * wide)) return;
  /** Lamps flicker in two lots, never all of them at once. */
  const lamp = (tag: number) => dimmed(LAMP, (1 - lit) * 0.8 + 0.25 * stage.dice(stage.beat(6, tag / 7) & 1023, tag)); // prettier-ignore
  const shown = Object.entries(INKS).map(([part, ink]) => [part, dimmed(ink, 0.8 * (1 - lit))]);
  const inks = { ...Object.fromEntries(shown), l: lamp(121), L: lamp(122) } as Plan['inks'];
  const left = col - (cols >> 1),
    top = row - rows + 1;
  mirrored(stage, { ...plan, inks }, left, row + 1, Math.round(rows * 0.7), 0.25 + 0.75 * lit);
  plan.glyphs.forEach((line, i) => {
    for (let k = 0; k < line.length; k++) {
      const part = plan.parts[i]![k]!;
      if (part === '_') stage.clear(left + k, top + i);
      else if (part !== ' ') stage.set(left + k, top + i, line[k]!, inks[part]!, On.lit);
    }
  });
};

/** The light it throws on the river: ripples that catch it, fewer the further away. */
function glitter(stage: Stage, col: number, row: number, cols: number, lit: number, seed: number) {
  for (let n = 0; n < cols * 5; n++) {
    const own = seed * 1024 + n;
    const now = stage.beat(2.2, stage.dice(own, 111)) & 255;
    const out = stage.dice(own * 3 + now, 112) ** 0.7;
    const turn = stage.dice(own * 3 + now, 113) * Math.PI * 2;
    const x = col + Math.round(Math.cos(turn) * out * cols * 0.95);
    const y = row + 2 + Math.round(Math.sin(turn) * out * cols * 0.32);
    const ink = mix(0xffc060, 0x3a3428, clamp(out * 0.95));
    if (lit > 0.4) stage.set(x, y, out < 0.4 ? '=' : '~', ink, On.water | On.lit);
  }
}

/** A rope that hangs through until it is pulled tight. */
function rope(
  stage: Stage,
  from: readonly [number, number],
  to: readonly [number, number],
  under: number,
) {
  const slack = 2.2 * (1 - ease(0, 1.5, under)) + 0.5;
  const steps = Math.max(2, Math.round(Math.abs(to[0] - from[0]) / stage.wide));
  const placeOf = (share: number) =>
    [
      from[0] + (to[0] - from[0]) * share,
      from[1] + (to[1] - from[1]) * share + 4 * share * (1 - share) * slack * stage.tall,
    ] as const;
  for (let i = 1; i < steps; i++) {
    const [x, y] = placeOf(i / steps);
    const [nextX, nextY] = placeOf((i + 1) / steps);
    stage.mark(x, y, leanOf(nextX - x, nextY - y), ROPE, On.water);
  }
}

/** One of the boats that pull it, with a candle at its bow. */
function rower(stage: Stage, x: number, y: number, own: number, rows: boolean, lit: number) {
  const { wide, tall } = stage;
  if (!stage.sees(x, y, LONG * wide)) return;
  const [left, row] = [Math.floor(x / wide) - (LONG >> 1), Math.floor(y / tall)];
  // All of them pull together, the boats a little one after the other.
  const phase = rows ? Math.floor((stage.time * STROKES + own * 0.06) * 4) & 3 : 3;
  const leans = phase < 2 ? 1 : 0;
  for (let i = -1; i <= LONG; i++)
    for (let down = -1; down <= 1; down++) stage.clear(left + i, row + down, On.water);
  const shine = (ink: Ink) => dimmed(ink, 0.12 + 0.6 * (1 - lit));
  const on = On.water | On.lit;
  // The hull and the heads over it, upside down in the water.
  for (let i = 1; i < LONG - 1; i++) {
    const torn = stage.dice(own * 32 + i, stage.beat(4, stage.dice(own, 116)) & 1023);
    if (torn > 0.35) stage.set(left + i, row + 1, '~', dimmed(WOOD, 0.62), on);
    if (torn > 0.3 && i % 3 === 2) stage.set(left + i, row + 2, 'o', dimmed(0xf0b088, 0.66), on);
  }
  for (let i = 0; i < LONG; i++)
    stage.set(left + i, row, i === 0 ? '\\' : i === LONG - 1 ? '/' : '=', shine(WOOD), on);
  for (let i = 0; i < CREW; i++) {
    const at = left + 2 + i * 3;
    const shirt = SHIRTS[Math.floor(stage.dice(own * 8 + i, 114) * SHIRTS.length)]!;
    stage.set(at + leans, row - 1, '@', shine(0xf0b088), on);
    stage.set(at, row, '#', shine(shirt), on);
    stage.set(at + 1 - (phase === 2 ? 1 : 0), row + 1, OARS[phase]!, shine(0xe8c890), on);
    if (phase === 1) stage.set(at + 2, row + 1, "'", 0xdff2ff, on);
  }
  const bow = left + LONG;
  const lick = stage.dice(own, 700 + (stage.beat(5, stage.dice(own, 115)) & 255));
  streak(stage, bow, row + 1, 5, 0xffb648, own);
  stage.set(bow, row, 'i', 0xf6ead0, on);
  stage.set(bow, row - 1, lick < 0.6 ? '*' : '^', mix(0xffb648, 0xfff2c0, lick), on);
  stage.glow((bow + 0.5) * wide, (row - 0.5) * tall, wide * 13, GLOW, 0.5 * lit);
}
