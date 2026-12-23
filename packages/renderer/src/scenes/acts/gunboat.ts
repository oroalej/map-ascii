import type { Act } from '../act';
import { haltAt } from '../crafts';
import { smoke } from '../smoke';
import { sprite } from '../sprite';
import { mix, On, type Plan } from '../stage';

/**
 * Seen from its side as it heads to the right: a gun on its bow, a tall funnel between two masts, a
 * white hull with a row of round windows.
 */
const SHIP: Plan = {
  glyphs: [
    '      |      __       |      ',
    '      |      ##       |      ',
    '   ,--+--.   ##    ,--+--.   ',
    '      |      ##       |      ',
    '  @   |  @ [####] @   |  @=# ',
    ' \\##########################/',
    '  \\=o==o==o==o==o==o==o===#/ ',
    '   \\######################/  ',
  ],
  parts: [
    '      m      kk       m      ',
    '      m      ff       m      ',
    '   mmmmmmm   ff    mmmmmmm   ',
    '      m      ff       m      ',
    '  s   m  s hhhhhh s   m  sgg ',
    ' wwwwwwwwwwwwwwwwwwwwwwwwwwww',
    '  wbobbobbobbobbobbobbobbbbw ',
    '   rrrrrrrrrrrrrrrrrrrrrrrr  ',
  ],
  inks: { m: 0xd8b070, k: 0x8a8f9c, f: 0xf0c070, s: 0xf4f8ff, h: 0xe8ddc4, g: 0xb8c4d8, w: 0xffffff, b: 0xc8d2e4, o: 0x4f9ae8, r: 0xb04a3a }, // prettier-ignore
};
const [LONG, HIGH] = [SHIP.glyphs[0]!.length, SHIP.glyphs.length];
/** Where its funnel ends, in characters from its left. */
const FUNNEL = 14;
/** m a second, and how many characters before its end it slows down. */
const PACE = 9,
  BRAKES = 14;

export const gunboat: Act<'gunboat'> = (stage, { path, speed = PACE }, time) => {
  const route = stage.route(path);
  const { wide, tall } = stage;
  const gone = stage.still ? route.length : haltAt(time * speed, route.length, BRAKES * wide);
  const { x, y, angle } = route.after(gone);
  if (!stage.sees(x, y, LONG * wide)) return;
  const [col, row] = [Math.floor(x / wide), Math.floor(y / tall)];
  const left = col - (LONG >> 1),
    top = row - HIGH + 2;
  const right = Math.cos(angle) >= 0;
  const runs = gone < route.length - wide;

  // Dark water round its hull, and foam along it: more at the bow while it runs.
  for (let i = -2; i < LONG + 2; i++) {
    for (let down = 5; down <= HIGH; down++) stage.clear(left + i, top + down, On.water);
    const ahead = right ? i / LONG : 1 - i / LONG;
    const lap = stage.dice(i + 8, stage.beat(runs ? 5 : 1.5) & 1023);
    if (lap < (runs ? 0.45 + 0.5 * ahead : 0.4)) stage.set(left + i, top + HIGH, ahead > 0.85 && runs ? '%' : '~', mix(0x5fa8e0, 0xf2fbff, runs ? 0.4 + 0.6 * ahead : 0.2), On.water); // prettier-ignore
  }
  if (runs)
    for (let back = 0; back < 26; back++) {
      // What it leaves behind on the water dies away.
      const at = route.after(gone - (LONG / 2 + back) * wide);
      for (const side of [-1, 1])
        if (stage.dice(back * 2 + side + 1, stage.beat(3) & 1023) > back / 26)
          stage.mark(at.x, at.y + side * tall * (0.6 + back * 0.06), back < 8 ? '=' : '-', mix(0xf2fbff, 0x4f9ad8, back / 26), On.water); // prettier-ignore
    }
  sprite(stage, right ? SHIP : mirrored(SHIP), left, top, 0);
  const funnel = (left + (right ? FUNNEL : LONG - FUNNEL)) * wide;
  const drift = runs ? (right ? -1 : 1) * speed * 0.35 : 2;
  smoke(
    stage,
    {
      source: () => [funnel, (top - 0.6) * tall],
      heads: runs ? 11 : 6,
      lasts: 5.5,
      grows: [wide * 1.3, wide * 5],
      drift: [drift, -tall * 1.5],
      thick: runs ? 0.85 : 0.55,
      color: 0xa8aab4,
      tag: 5,
    },
    time + 20,
  );
};

const TURNED: Readonly<Record<string, string>> = { '/': '\\', '\\': '/', '[': ']', ']': '[' };
const mirrored = ({ glyphs, parts, inks }: Plan): Plan => ({
  glyphs: glyphs.map((line) => [...line].reverse().map((glyph) => TURNED[glyph] ?? glyph).join('')), // prettier-ignore
  parts: parts.map((line) => [...line].reverse().join('')),
  inks,
});
