/**
 * A parol from straight above: a star of paper by day, and in the dark one whose colors bloom from its
 * middle, turn round its points and swirl, as in the lanterns of capiz shell. It is as large as it
 * really is, so from afar it is a single light.
 */
import { clamp, dimmed, mix, On, type Ink, type Stage } from '../../scenes/stage';
import { GOLD, GREEN, RED, shine, WARM, WHITE } from './light';

/** What each is made in: colors close to each other that its light runs through. */
const MAKES: readonly (readonly [Ink, Ink, Ink])[] = [
  [GOLD, WHITE, WARM],
  [RED, GOLD, WARM],
  [GOLD, WARM, RED],
  [GREEN, GOLD, WARM],
];
/** Most are of gold and of red. */
const CHOICE = [0, 1, 2, 0, 1, 2, 3];
/** Each make's colors, one going over into the next, so that no lamp ever flashes. */
const TURN = 48;
const TURNS = MAKES.map((make) =>
  Array.from({ length: TURN }, (_, i) => {
    const at = (i / TURN) * 3;
    const into = clamp((at % 1) * 2.2 - 1.2);
    return mix(make[Math.floor(at)]!, make[(Math.floor(at) + 1) % 3]!, into);
  }),
);
/** The same in the shade, and on the ground. */
const DIM = TURNS.map((turns) => turns.map((color) => dimmed(color, 0.38)));
const HEARTS = TURNS.map((turns) => turns.map((color) => mix(color, 0xffffff, 0.5)));
const PAPER = MAKES.map((make) => make.map((color) => mix(color, 0xffffff, 0.12)));

/** From so many characters across on: the star, drawn by hand. A space is what lies under it. */
const STARS: readonly (readonly [from: number, rows: readonly string[]])[] = [
  [1.05, ['>@<']],
  // prettier-ignore
  [2.7, [
    ' \\^/ ',
    '<=@=>',
    ' /v\\ ',
  ]],
  // prettier-ignore
  [5.2, [
    ' \\  ^  / ',
    '  \\%#%/  ',
    '<=%#@#%=>',
    '  /%#%\\  ',
    ' /  v  \\ ',
  ]],
  // prettier-ignore
  [8.4, [
    '      ^      ',
    '  \\   #   /  ',
    '   \\%%#%%/   ',
    '<==%##@##%==>',
    '   /%%#%%\\   ',
    '  /   #   \\  ',
    '      v      ',
  ]],
  // prettier-ignore
  [12, [
    '        ^        ',
    '   \\   /#\\   /   ',
    '    \\%%%#%%%/    ',
    '    %#%%#%%#%    ',
    '<===##%%@%%##===>',
    '    %#%%#%%#%    ',
    '    /%%%#%%%\\    ',
    '   /   \\#/   \\   ',
    '        v        ',
  ]],
];
/** Of each character of those: how far from the middle, 0-1, and where round it, 1-2. */
const SPOTS = STARS.map(([, rows]) => {
  const [halfWide, halfTall] = [rows[0]!.length / 2, rows.length / 2];
  return rows.map((row, down) =>
    Array.from(row, (_, along) => {
      const [u, v] = [(along + 0.5 - halfWide) / halfWide, (down + 0.5 - halfTall) / halfTall];
      return [Math.hypot(u, v), Math.atan2(u, -v) / (2 * Math.PI) + 1] as const;
    }),
  );
});
const FAINT = dimmed(GOLD, 0.4);
/** A single light, as it turns in the wind. */
const TWINKLES = '*.**';

export type Glow = {
  /** 0 by day, 1 in the dark. */
  night: number;
  /** Without power. */
  out?: boolean;
  /** 0-1: it runs through all it can, since somebody clicked. */
  shows?: number;
  /** Farther along its street, so its light comes later. */
  late?: number;
  on?: number;
  /** How far it lights the ground, m; as far as its size makes it if not told. */
  reach?: number;
};

/** One of them, `size` m across, with its middle at a place. */
export function parol(
  stage: Stage,
  own: number,
  x: number,
  y: number,
  size: number,
  { night, out, shows = 0, late = 0, on = 0, reach = 2.2 + 1.5 * size }: Glow,
) {
  if (!stage.sees(x, y, reach + size)) return;
  const make = CHOICE[own % CHOICE.length]!;
  const lit = !out && night > 0.3;
  const time = stage.time * (1 + 0.9 * shows);
  // Which of its colors it is at, and how bright: slowly, and each in its own time.
  const phase = time * 0.22 + late + (own % 97) / 97;
  const first = (Math.floor(phase * TURN) % TURN + TURN) % TURN; // prettier-ignore
  const breath = 0.82 + 0.18 * Math.sin(time * 1.7 + own * 2.4);
  if (lit) {
    // Even a small one tints whatever is beside it.
    const far = Math.max(reach, 1.9 * stage.wide) * (1 + 0.5 * shows);
    shine(stage, x, y, far, TURNS[make]![first]!, night * (0.75 * breath + 0.6 * shows));
  }
  const col = Math.floor(x / stage.wide),
    row = Math.floor(y / stage.tall);
  const by = lit ? on | On.lit : on;
  const across = size / stage.wide + (shows > 0.25 ? 0.8 : 0);
  let which = -1;
  while (which + 1 < STARS.length && across >= STARS[which + 1]![0]) which++;
  const rows = STARS[which]?.[1];
  if (!rows) {
    if (lit) {
      // All of them in gold: many colors would only be confetti.
      const glyph = shows > 0.25 ? '@' : TWINKLES[(Math.floor(time * 0.9) + own) & 3]!;
      stage.set(col, row, glyph, breath < 0.7 ? FAINT : own % 9 ? GOLD : RED, by);
    } else stage.set(col, row, out ? '+' : '*', out ? 0x6a6f7a : PAPER[make]![own % 3]!, by);
    return;
  }
  const [wide, tall] = [rows[0]!.length, rows.length];
  const [left, top] = [col - (wide >> 1), row - (tall >> 1)];
  const [halfWide, halfTall] = [wide / 2, tall / 2];
  for (let down = 0; down < tall; down++)
    for (const along of [-1, wide])
      if (stage.isFree(left + along, top + down)) stage.clear(left + along, top + down, on);
  const dance = Math.floor(time / 5 + own) & 3;
  for (let down = 0; down < tall; down++)
    for (let along = 0; along < wide; along++) {
      const glyph = rows[down]![along]!;
      if (glyph === ' ') {
        // Dark round it, or it would be lost among the roofs.
        if (stage.isFree(left + along, top + down)) stage.clear(left + along, top + down, on);
        continue;
      }
      const [far, round] = SPOTS[which]![down]![along]!;
      if (!lit) {
        // Paper: its points in one color, its middle in another.
        const color = PAPER[make]![(own + Number(far < 0.45)) % 3]!;
        stage.set(left + along, top + down, glyph, out ? 0x6a6f7a : color, by);
        continue;
      }
      const at =
        dance === 0
          ? far * 0.8 - time * 0.4
          : dance === 1
            ? round * 5 * 0.34 + time * 0.3
            : dance === 2
              ? (Math.floor(round * 10 + 0.5) & 1) * 0.34 + far * 0.3 - time * 0.3
              : round * 0.67 + far * 0.7 - time * 0.4;
      const turn = Math.floor((((at + late) % 1) + 1) * TURN) % TURN;
      const heart = far < 0.25 && (glyph === '@' || glyph === '*');
      const color = (heart ? HEARTS : TURNS)[make]![turn]!;
      stage.set(left + along, top + down, glyph, color, by);
    }
  // Its flecks on the ground only where they leave the street to be seen, or for whoever clicked.
  if (lit && (wide > 5 || shows > 0.25))
    pool(stage, col, row, reach * (shows > 0.25 ? 1.1 : 0.75), make, first);
  if (wide < 7 || !lit) return;
  // The hoop round it, whose bulbs run after each other.
  const bulbs = Math.round(wide * 1.7);
  const run = Math.floor(time * 2.4);
  for (let i = 0; i < bulbs; i++) {
    const turn = (i / bulbs) * 2 * Math.PI;
    const [c, r] = [Math.round(col + Math.sin(turn) * (halfWide + 0.6)), Math.round(row - Math.cos(turn) * (halfTall + 0.3))]; // prettier-ignore
    if (!stage.isFree(c, r)) continue;
    const bright = (i + run) % 3 === 0;
    stage.set(c, r, bright ? 'o' : '.', bright ? WHITE : DIM[make]![(first + i * 5) % TURN]!, by);
  }
}

/** The flecks that a star of one size throws, once worked out: columns and rows from it, and how far off, 0-1. */
const pools = new Map<number, Float32Array>();
let scale = 0;
function flecksOf({ wide, tall }: Stage, reach: number): Float32Array {
  if (scale !== wide) pools.clear();
  scale = wide;
  const key = Math.round(reach * 4);
  let flecks = pools.get(key);
  if (!flecks) {
    const out: number[] = [];
    const count = Math.min(90, Math.floor((1.5 * reach * reach) / (wide * tall)));
    for (let i = 0; i < count; i++) {
      // Fewer farther out.
      const off = ((i + 0.5) / count) ** 0.75;
      const turn = i * 2.399963;
      out.push(Math.round((Math.cos(turn) * off * reach) / wide), Math.round((Math.sin(turn) * off * reach) / tall), off); // prettier-ignore
    }
    pools.set(key, (flecks = Float32Array.from(out)));
  }
  return flecks;
}
/** What a large one throws on the ground: flecks of its colors, fewer and dimmer farther out. */
function pool(stage: Stage, col: number, row: number, reach: number, make: number, first: number) {
  const flecks = flecksOf(stage, reach);
  for (let k = 0; k < flecks.length; k += 3) {
    const [c, r, off] = [col + flecks[k]!, row + flecks[k + 1]!, flecks[k + 2]!];
    if (!stage.isFree(c, r)) continue;
    // Its rings of color go outward with those of the star.
    const color = (off > 0.45 ? DIM : TURNS)[make]![(first + Math.floor(off * 14)) % TURN]!;
    stage.set(c, r, off < 0.6 ? ':' : '.', color, On.lit | On.land);
  }
}
