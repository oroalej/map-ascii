import type { Act } from '../act';
import { lighten, sprite } from '../sprite';
import { clamp, dimmed, ease, leanOf, mix, On, type Ink, type Plan } from '../stage';

/** How many beams go round, and how long one takes for a full turn, s. */
const BEAMS = 10;
const TURN = 100;
/** Seconds until the light is all there. */
const DAWN = 2.5;

const CORE: Ink = 0xfff6d8;
const GOLD: Ink = 0xffcf6b;
const EDGE: Ink = 0x9a6420;

/**
 * An arched gate from the front, its foot at the place, that the light shines through: a statue on
 * top between two angels. `g` is the light in it, which flickers.
 */
const GATE: Plan = {
  glyphs: [
    '           @           ',
    '      _   (#)   _      ',
    '     (@\\ /###\\ /@)     ',
    '      #" ##### "#      ',
    '   ,=================, ',
    '   #M#M#M#M#M#M#M#M#M# ',
    '   ######*\'"""\'*###### ',
    '   ####"*  * *  *"#### ',
    '   ###"* *  *  * *"### ',
    '   ### * *  *  * * ### ',
    '   ### *  * * *  * ### ',
    '   ### * *  *  * * ### ',
    '  [###]*  * * *  *[###]',
  ],
  parts: [
    '          _b_          ',
    '     _a_ _bbb_ _a_     ',
    '     aaa_bbbbb_aaa     ',
    '     _aa_bbbbb_aa_     ',
    '   hhhhhhhhhhhhhhhhhhh ',
    '   hshshshshshshshshsh ',
    '   hhsssdgggggggdsssss ',
    '   hhssdg_g_g_g_gdssss ',
    '   hssdg_g_ggg_g_gdsss ',
    '   hss_g_g_ggg_g_g_sss ',
    '   hss_g_ggggggg_g_sss ',
    '   hss_g_g_ggg_g_g_sss ',
    '  dhssdg_ggggggg_gdsssd',
  ],
  inks: { b: 0xffc95c, a: 0xe6b06a, h: 0xf6efdf, s: 0xc9bda6, d: 0x857a68, g: 0xffd98a },
};

export const rays: Act<'rays'> = (stage, { at, radius, gate }, time) => {
  const [x, foot] = stage.spot(at);
  // Through a gate it comes from the height of the opening.
  const y = gate ? foot - stage.tall * 3 : foot;
  if (!stage.sees(x, y, radius)) return;
  const { wide, tall } = stage;
  const now = stage.still ? 1 : ease(0, DAWN, time);
  const breath = 0.9 + 0.1 * Math.sin(time * 0.9);
  stage.glow(x, y, radius * 0.8, GOLD, 0.42 * now * breath);
  const turned = (time / TURN) * 2 * Math.PI;
  const [left, right] = [Math.floor((x - radius) / wide), Math.ceil((x + radius) / wide)];
  const [top, bottom] = [Math.floor((y - radius) / tall), Math.ceil((y + radius) / tall)];
  const heart = Math.max(radius * 0.07, wide * (gate ? 13 : 2));
  for (let row = Math.max(0, top); row < Math.min(stage.rows, bottom); row++)
    for (let col = Math.max(0, left); col < Math.min(stage.cols, right); col++) {
      const dx = (col + 0.5) * wide - x,
        dy = (row + 0.5) * tall - y;
      const away = Math.hypot(dx, dy);
      const out = away / (radius * now || 1);
      if (out >= 1 || away < heart) continue;
      // Which beam it is in, and how near to its middle, 0-1; every other one is shorter.
      const round = ((Math.atan2(dy, dx) + turned) / (2 * Math.PI) + 1) * BEAMS;
      const beam = Math.floor(round) % BEAMS;
      const reach = beam % 2 ? 0.72 : 1;
      const middle = 1 - Math.abs((round % 1) - 0.5) * 2;
      const far = clamp(1 - out / reach);
      const lit = clamp((middle - 0.3) / 0.7) * far;
      if (lit <= 0) continue;
      lighten(stage, col, row, GOLD, 0.6 * lit * breath);
      // Characters only along its middle, and fewer further out: the map shows through.
      const core = clamp((middle - 0.64) / 0.14) * clamp(far * 2.2);
      if (core <= 0.05 || stage.grain(col, row, 11) > core) continue;
      const glyph = far > 0.82 ? '#' : far > 0.66 ? '*' : far > 0.2 ? leanOf(dx, dy) : ':';
      stage.set(col, row, glyph, mix(EDGE, far > 0.6 ? CORE : GOLD, clamp(far * 1.2)), On.lit);
    }
  if (!gate) return;
  const [wideGate, high] = [GATE.glyphs[0]!.length, GATE.glyphs.length];
  const flicker = 0.1 + 0.12 * Math.sin(time * 3.1) * Math.sin(time * 1.7);
  const inks = { ...GATE.inks, g: dimmed(GATE.inks.g!, flicker + 0.5 * (1 - now)) };
  sprite(
    stage,
    { ...GATE, inks },
    Math.round(x / wide - wideGate / 2),
    Math.round(foot / tall - high + 2),
  );
};
