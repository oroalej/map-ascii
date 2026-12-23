import { SCENE_WARES, type SceneWare } from '@atlas/shared';
import { ARTS } from '../../drawings/stamps';
import type { Act } from '../act';
import { isGone, person, roomOf } from '../people';
import { mix, On, scaleOf, type Ink, type Paints, type Plan, type Stage } from '../stage';

/** The stripes of their awnings. */
const AWNINGS: readonly Paints[] = [
  { paint: 0xe8604a, accent: 0xfff0d8, crown: 0x8fc860 },
  { paint: 0x4f9ad8, accent: 0xfff0d8, crown: 0xe8a050 },
  { paint: 0xe8b040, accent: 0xb8543a, crown: 0x9fd070 },
  { paint: 0x5fb878, accent: 0xfff0d8, crown: 0xe87858 },
];
/** What lies in heaps on the table under the awning, by what is sold there. */
const WARES: Readonly<Record<SceneWare, Plan>> = {
  // Oranges, bananas and melons.
  fruit: {
    glyphs: ['oOo%%@@', 'OoO%%@@'],
    parts: ['ooryygg', 'oroyygg'],
    inks: { o: 0xff9a2e, r: 0xf0503c, y: 0xffe04a, g: 0x6fd05a },
  },
  greens: {
    glyphs: ['%&%00oo', '&%&00oo'],
    parts: ['gGgpprr', 'GgGpprr'],
    inks: { g: 0x7fe05a, G: 0x4fae4a, p: 0xa878e0, r: 0xff5a44 },
  },
  // On ice, or leaves.
  fish: {
    glyphs: ['><>=><>', '<><=<><'],
    parts: ['sssisss', 'bbbippp'],
    inks: { s: 0xd8ecf8, b: 0x7fb8e8, p: 0xf0a0a0, i: 0x8fc0d8 },
  },
  // Bolts and folded pieces.
  cloth: {
    glyphs: ['##=##=#', '##=##=#'],
    parts: ['mMmtTtw', 'mMmtTtw'],
    inks: { m: 0xf0509a, M: 0xff9ac8, t: 0x3fc8c0, T: 0x9ff0e0, w: 0xffd24a },
  },
  flowers: {
    glyphs: ['@*@*@*@', '*@%@*%@'],
    parts: ['pwypwyr', 'wpgrygw'],
    inks: { p: 0xff86c0, w: 0xffffff, y: 0xffe04a, r: 0xff4a5a, g: 0x5fb050 },
  },
};
/** The table in the drawings of each scale: its first line, how many it has, and how long they are. */
const TABLES = [
  { top: 3, high: 2, long: 7 },
  { top: 2, high: 1, long: 5 },
  { top: 1, high: 1, long: 3 },
] as const;
/** How many lanterns hang along an awning at most, and how far they shine, m. */
const LANTERNS = 5,
  SHINES = 4;
/** How long a buyer takes to come or go, and how long until the next one takes the place, s. */
const COMES = 2.6,
  TURN = 13;

/** Puts the goods on the table of a stall whose top left character is given. */
function lay(stage: Stage, ware: SceneWare, scale: number, left: number, top: number, own: number) {
  const table = TABLES[scale];
  if (!table) return;
  const { glyphs, parts, inks } = WARES[ware];
  for (let down = 0; down < table.high; down++)
    for (let i = 0; i < table.long; i++) {
      // The wares are drawn for the widest table; a shorter one shows some of them.
      const from = Math.floor((i * parts[down]!.length) / table.long);
      const ink: Ink = inks[parts[down]![from]!]!;
      // Scales glint, petals nod, and somebody turns the fruit over.
      const glints = stage.dice(own * 16 + down * 8 + i, stage.beat(1.4, stage.dice(own + i, 12))) < 0.12; // prettier-ignore
      stage.set(left + 1 + i, top + table.top + down, glyphs[down]![from]!, glints ? mix(ink, 0xffffff, 0.6) : ink); // prettier-ignore
    }
}

export const stalls: Act<'stalls'> = (
  stage,
  { spots, who = 'townsfolk', lanterns, sells = SCENE_WARES },
  _time,
  seed,
) => {
  if (isGone(stage)) return;
  const scale = scaleOf(stage);
  const drawings = ARTS.cart[scale]!;
  const [wide, tall] = roomOf(stage);
  // Those further up the screen first, or their buyers would be drawn over the next awning.
  const places = spots.map((at, i) => [i, ...stage.spot(at)] as const).sort((a, b) => a[2] - b[2]);
  for (const [i, x, y] of places) {
    const own = seed * 512 + i;
    const broad = drawings[0]![0]![0].length * stage.wide,
      deep = drawings[0]!.length * stage.tall;
    if (!stage.sees(x, y, broad + wide * 3)) continue;
    const paints = AWNINGS[Math.floor(stage.dice(own, 1) * AWNINGS.length)]!;
    const ware = sells[(sells === SCENE_WARES ? Math.floor(stage.dice(own, 2) * 97) : i) % sells.length]!; // prettier-ignore
    // The seller stands behind it, and talks to whoever comes.
    const busy = stage.beat(0.4, stage.dice(own, 3));
    person(stage, who, own * 8, x + (stage.dice(own, 4) - 0.5) * broad * 0.4, y - deep / 2 - tall * 0.45, Math.PI / 2, { stands: stage.dice(own + busy * 64, 5) < 0.5 ? 0 : 6 }); // prettier-ignore
    for (let n = 0; n < 3; n++) {
      const buyer = own * 8 + 1 + n;
      if (stage.dice(buyer, 6) < 0.25) continue;
      const at = stage.time / TURN + stage.dice(buyer, 7) * 7;
      const [turn, into] = [Math.floor(at), (at % 1) * TURN];
      const side = stage.dice(buyer + turn * 97, 8) < 0.5 ? -1 : 1;
      const spot = x + (n - 1) * wide * 0.85,
        below = y + deep / 2 + tall * 0.55;
      const come = Math.max(0, 1 - into / COMES),
        go = Math.max(0, 1 - (TURN - into) / COMES);
      const off = side * wide * 3 * (come - go);
      const walks = come || go;
      person(
        stage,
        who,
        buyer + turn * 8191,
        spot + off,
        below + (come + go) * tall * 0.8,
        walks ? (side > 0 ? Math.PI : 0) : -Math.PI / 2,
        {
          // Some have bought a sackful.
          ...(go > 0 && stage.dice(buyer + turn, 13) < 0.4 && { with: 'bundle' }),
          ...(walks
          ? { walks: stage.beat(3.6, stage.dice(buyer, 2)) & 3 }
          : { stands: stage.dice(buyer + stage.beat(0.35, stage.dice(buyer, 9)) * 31, 10) < 0.6 ? 0 : 8 }), // prettier-ignore
        },
      );
    }
    const sway = stage.beat(1.1, stage.dice(own, 11)) & 1;
    const look = sway % drawings.length;
    stage.art(`stall${scale}/${look}`, drawings[look]!, x, y, paints);
    // `art` puts a margin of a character all round it.
    const [cols, rows] = [drawings[look]![0]![0].length, drawings[look]!.length];
    lay(stage, ware, scale, Math.round(x / stage.wide - cols / 2 - 1) + 1, Math.round(y / stage.tall - rows / 2 - 1) + 1, own); // prettier-ignore
    if (!lanterns) continue;
    // Strung along the edge of the awning, two characters apart.
    const row = y - deep / 2 + stage.tall * 0.5;
    const hung = Math.min(LANTERNS, broad / stage.wide / 2) >> 1;
    for (let c = -hung; c <= hung; c++) {
      const warm = mix(0xff9a40, 0xffe08a, stage.dice(stage.beat(3, c * 0.21), i));
      stage.mark(x + c * 2 * stage.wide, row, 'o', warm, On.lit);
    }
    stage.glow(x, row, SHINES, 0xffa040, 0.2 + 0.25 * stage.night);
  }
};
