/**
 * What the trees are drawn from (shaders/drawings/trees.ts), painted once into one texture:
 *
 * - forms: the shapes of crowns from above, some of each sort. A leafy one holds how far its rim is
 *   (0.5 on it, a radius to 1), the way its leaves face, and how high they are; one of fronds how far
 *   off the nearest rib is, the way across it, and how far out along it.
 * - stamps: what grows low, and the smallest crowns and palms, a few characters each.
 * - leaves: the characters of each sort of leaf, in its shade, between, and in the sun.
 */
import { letter } from '../shaders/drawings';

export const FORMS = {
  /** A form's side, texels, how many are beside each other, and how many crown radii it reaches. */
  size: 64,
  columns: 8,
  reach: 1.2,
  /** The most a leafy crown rises, radii. */
  high: 1.4,
} as const;

/** The sorts of crown, each some forms after the last one's. An umbrella's limbs match its crowns. */
export const SORTS = {
  leafy: 8,
  umbrella: 3,
  limbs: 3,
  palm: 6,
  banana: 3,
  pine: 2,
  bamboo: 4,
  /** What is left of a crown that has lost its leaves. */
  bare: 3,
  /** The crowns of the old giants, whose form has more to it. */
  grand: 2,
  dense: 2,
  lofty: 2,
} as const;
export type Sort = keyof typeof SORTS;
const NAMES = Object.keys(SORTS) as Sort[];
/** Which form is a sort's first. */
export const firstForm = (sort: Sort) =>
  NAMES.slice(0, NAMES.indexOf(sort)).reduce((sum, name) => sum + SORTS[name], 0);
const COUNT = NAMES.reduce((sum, name) => sum + SORTS[name], 0);

type Dice = () => number;
const TAU = 2 * Math.PI;

/** A small repeatable dice. */
function rolls(seed: number): Dice {
  let state = (seed * 48271 + 11) % 2147483647;
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
}
const byte = (share: number) => Math.round(255 * Math.min(1, Math.max(0, share)));
const { size: SIZE, reach: REACH } = FORMS;
const TEXEL = (2 * REACH) / SIZE;
/** Where a texel's middle is, radii from the trunk, and back. */
const placeOf = (i: number) => (i + 0.5) * TEXEL - REACH;
const texelOf = (at: number) => (at + REACH) / TEXEL - 0.5;
/** Every texel within `reach` of a place: its number, and how far it is from there. */
function around(
  x: number,
  y: number,
  reach: number,
  each: (i: number, dx: number, dy: number) => void,
) {
  const [i0, i1, j0, j1] = [x - reach, x + reach, y - reach, y + reach].map(texelOf);
  for (let j = Math.max(0, Math.ceil(j0!)); j <= Math.min(SIZE - 1, j1!); j++)
    for (let i = Math.max(0, Math.ceil(i0!)); i <= Math.min(SIZE - 1, i1!); i++)
      each(j * SIZE + i, placeOf(i) - x, placeOf(j) - y);
}

/**
 * How the clumps of a crown lie: how many round it and over its middle, and how wide they are, radii;
 * how far out those over the middle go; how much higher it stands there; how high each
 * is for its width; and how many sprays it has.
 */
type Clumps = {
  rim: number;
  inner: number;
  wide: readonly [rim: number, inner: number];
  spread: number;
  high: number;
  dome: number;
  sprays: number;
};
/** Those of each sort with leaves. An umbrella's are spread in one layer. */
const CLUMPS = {
  leafy: (seed) => {
    const rim = 5 + (seed % 4);
    return { rim, inner: 2 + Math.round(rim / 2), wide: [0.14 + 1.6 / rim, 0.36], spread: 0.5, high: 0.8, dome: 0.8, sprays: 90 }; // prettier-ignore
  },
  umbrella: (seed) => ({ rim: 8 + (seed % 3), inner: 5, wide: [0.34, 0.36], spread: 0.5, high: 0.2, dome: 0.8, sprays: 90 }), // prettier-ignore
  // An old rain tree: a wide, low roof of many small clouds of leaves.
  grand: (seed) => ({ rim: 12 + (seed % 3), inner: 15, wide: [0.24, 0.195], spread: 0.7, high: 0.25, dome: 3.4, sprays: 170 }), // prettier-ignore
  // A balete: crowded domes, highest in the middle.
  dense: (seed) => ({ rim: 10 + (seed % 3), inner: 12, wide: [0.27, 0.27], spread: 0.6, high: 0.6, dome: 2, sprays: 150 }), // prettier-ignore
  // A kapok: clumps at the ends of limbs that stand out like spokes, with the sky between them.
  lofty: (seed) => ({ rim: 8 + (seed % 2), inner: 7, wide: [0.23, 0.2], spread: 0.55, high: 0.4, dome: 2.2, sprays: 120 }), // prettier-ignore
} satisfies Partial<Record<Sort, (seed: number) => Clumps>>;
export type Leafy = keyof typeof CLUMPS;
const isLeafy = (sort: Sort): sort is Leafy => sort in CLUMPS;

/** Clumps of leaves round a crown and over its middle, each a dome of its own, and sprays all over them. */
export function leafyForm(seed: number, sort: Leafy): Uint8Array {
  const dice = rolls(seed);
  const turn = dice() * TAU;
  const { rim, inner, wide, spread, high: rises, dome, sprays }: Clumps = CLUMPS[sort](seed);
  const [edge, high, near] = [9, 0, 1].map((from) => new Float32Array(SIZE * SIZE).fill(from));
  const [clump, spray, out] = [2, 2, 2].map((size) => new Float32Array(SIZE * SIZE * size));
  for (let k = 0; k < rim + inner; k++) {
    const outer = k < rim;
    const r = wide[outer ? 0 : 1] * (0.78 + 0.44 * dice());
    const far = outer ? 1 - r * (0.92 + 0.2 * dice()) : spread * Math.sqrt((k - rim + 0.3) / inner);
    const at = turn + (outer ? ((k + 0.6 * (dice() - 0.5)) / rim) * TAU : k * GOLDEN);
    const lift = rises * (1 - far * far) + 0.16 * dice();
    around(Math.cos(at) * far, Math.sin(at) * far, 9, (i, dx, dy) => {
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d - r < edge![i]!) {
        edge![i] = d - r;
        out!.set([dx / (d || 1), dy / (d || 1)], 2 * i);
      }
      const up = d < r ? lift + dome * Math.sqrt(r * r - d * d) : 0;
      if (up <= high![i]!) return;
      high![i] = up;
      clump!.set([dx / r, dy / r], 2 * i);
    });
  }
  // The more there are, the smaller each is.
  const small = Math.sqrt(90 / sprays);
  for (let k = 0; k < sprays; k++) {
    const [at, far] = [k * GOLDEN, Math.sqrt((k + 0.5) / sprays) * 1.05];
    const r = (0.13 + 0.05 * dice()) * small;
    around(Math.cos(at) * far, Math.sin(at) * far, r, (i, dx, dy) => {
      const d = (dx * dx + dy * dy) / (r * r);
      if (d >= near![i]!) return;
      near![i] = d;
      spray!.set([dx / r, dy / r], 2 * i);
    });
  }
  const texels = new Uint8Array(SIZE * SIZE * 4);
  around(0, 0, 9, (i, x, y) => {
    // Along the rim they face away from it, so that a line can be drawn there.
    const rim = Math.min(1, Math.max(0, 1.6 - Math.abs(edge![i]!) / 0.16));
    const lean = (axis: 0 | 1, from: number) => {
      const leaf = 0.7 * clump![2 * i + axis]! + 0.4 * spray![2 * i + axis]! + 0.2 * from;
      return byte(0.5 + 0.5 * (leaf + rim * (out![2 * i + axis]! - leaf)));
    };
    texels.set(
      [
        byte(0.5 + edge![i]!),
        lean(0, x),
        lean(1, y),
        byte((high![i]! + 0.07 * (1 - near![i]!)) / FORMS.high),
      ],
      4 * i,
    );
  });
  return texels;
}
/** Turned by this from each to the next, they never line up. */
const GOLDEN = 2.39996;

/** A frond, a culm or a limb: where it starts, the way it goes, and how that and its leaves change. */
type Frond = {
  x: number;
  y: number;
  way: number;
  long: number;
  /** How far it has turned, and how far its leaves reach either side, this share of the way out. */
  bend: (t: number) => number;
  leaf: (t: number) => number;
};

/** How far beside a rib it still says where the rib is: a small tree's character is as wide. */
const BESIDE = 0.35;

export function frondForm(fronds: readonly Frond[]): Uint8Array {
  const texels = new Uint8Array(SIZE * SIZE * 4);
  const nearest = new Float32Array(SIZE * SIZE).fill(9);
  for (const { way, long, bend, leaf, ...from } of fronds) {
    const steps = Math.ceil(long / TEXEL);
    let { x, y } = from;
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const [cos, sin, wide] = [Math.cos(way + bend(t)), Math.sin(way + bend(t)), leaf(t)];
      around(x, y, Math.max(wide, BESIDE), (i, dx, dy) => {
        const away = Math.sqrt(dx * dx + dy * dy);
        // Its own leaves come before the line of the next one.
        const far = away > wide ? away + 1 : away;
        if (away > BESIDE || far >= nearest[i]!) return;
        nearest[i] = far;
        const texel = 4 * i;
        texels[texel] = byte(0.5 + (dy * cos - dx * sin));
        texels[texel + 1] = byte(0.5 - sin / 2);
        texels[texel + 2] = byte(0.5 + cos / 2);
        texels[texel + 3] = 1 + Math.round(126 * t) + (far > 1 ? 128 : 0);
      });
      x += (cos * long) / steps;
      y += (sin * long) / steps;
    }
  }
  return texels;
}

/** Where one ends. */
function tipOf({ x, y, way, long, bend }: Frond): [number, number] {
  const steps = 16;
  for (let k = 0; k < steps; k++) {
    x += (Math.cos(way + bend(k / steps)) * long) / steps;
    y += (Math.sin(way + bend(k / steps)) * long) / steps;
  }
  return [x, y];
}

/** What grows out of a crown's middle, or in clumps of its own. */
export function frondsOf(sort: Sort, seed: number): Frond[] {
  const dice = rolls(seed * 7 + 3);
  const turn = dice() * TAU;
  const star = (
    count: number,
    long: () => number,
    curl: () => number,
    leaf: Frond['leaf'],
    loose = 0.35,
  ): Frond[] =>
    Array.from({ length: count }, (_, i) => {
      const bend = curl();
      const way = turn + ((i + loose * (dice() - 0.5)) / count) * TAU;
      return { x: 0, y: 0, way, long: long(), bend: (t) => bend * t * t, leaf };
    });
  const blade = (wide: number) => (t: number) =>
    wide * Math.sin(Math.PI * Math.min(1, 0.14 + 0.84 * t)) ** 0.7;
  if (sort === 'palm') {
    // They all curl over the same way, some more than others.
    const [count, over] = [6 + (seed % 4), dice() < 0.5 ? -1 : 1];
    return star(count, () => 0.9 + 0.2 * dice(), () => over * (0.5 + 0.7 * dice()), blade(1.15 / count)); // prettier-ignore
  }
  if (sort === 'banana')
    return star(5 + (seed % 2), () => 0.8 + 0.3 * dice(), () => dice() - 0.5, blade(0.21), 0.6); // prettier-ignore
  if (sort === 'pine')
    return [
      ...star(
        9,
        () => 1 + 0.1 * dice(),
        () => 0,
        blade(0.07),
        0.1,
      ),
      ...star(
        7,
        () => 0.55,
        () => 0,
        blade(0.09),
        0.1,
      ),
    ];
  if (sort === 'limbs')
    return star(5 + (seed % 3), () => 0.6 + 0.2 * dice(), () => 1.4 * (dice() - 0.5), () => 0, 0.6); // prettier-ignore
  if (sort === 'bare')
    // Limbs that fork, and fork again toward the rim.
    return star(5 + (seed % 2), () => 0.5 + 0.12 * dice(), () => 0.7 * (dice() - 0.5), () => 0, 0.7).flatMap((limb) => {
      const grow = (from: Frond, side: number, long: number): Frond => {
        const [x, y] = tipOf(from);
        const bend = 0.5 * (dice() - 0.5);
        return { ...from, x, y, way: from.way + from.bend(1) + side, long, bend: (t) => bend * t * t };
      };
      const forks = [-1, 1].map((side) => grow(limb, side * (0.35 + 0.25 * dice()), 0.24 + 0.1 * dice()));
      return [limb, ...forks, ...forks.flatMap((fork) => [-1, 1].map((side) => grow(fork, side * (0.3 + 0.3 * dice()), 0.16 + 0.12 * dice())))];
    }); // prettier-ignore
  // Bamboo: culms close together at the foot, that lean out to all sides and arch over under the
  // leaves of their upper halves. Seen from above it is a fountain, longer on one side.
  const culms = 11 + (seed % 3);
  return Array.from({ length: culms }, (_, i): Frond => {
    const way = turn + ((i + 0.7 * (dice() - 0.5)) / culms) * TAU;
    const [foot, over] = [0.1 + 0.12 * dice(), (dice() - 0.5) * 1.1];
    const [across, far] = [Math.cos(way) * foot * 1.5, i % 3 === 1 ? 0.62 : 0.9];
    return {
      x: across,
      y: Math.sin(way) * foot,
      way,
      long: (far + 0.18 * dice()) * (1 + 0.12 * Math.cos(way - turn)) - foot,
      bend: (t) => over * t * t,
      leaf: (t) => (t < 0.25 ? 0 : 0.15 * Math.sin(Math.PI * Math.min(1, 0.1 + 0.78 * t))),
    };
  });
}

/**
 * What grows low, and the crowns and palms too small for a form: up close, at a middle size, and from
 * farther. In what grows low a `*` is a flower; a crown's `%` are whichever leaves it has. Each
 * stands on the middle of its last row.
 */
export const STAMPS: Record<string, readonly [string, string, string]> = {
  grass: [" ,  .\n\\\\|,/\n'\\|/'", "\\|,\n'|/", ',"'],
  tuft: [' . ,\n,\\|//', ',\\|/', '"'],
  weed: ["\\ , .\n'\\|/\n  ' ,", '`|/,', '\'"'],
  shrub: [' .,%.\n(%&%;)\n `"\'', ',%.\n`%"', '%'],
  bush: ['  ,.\n,%"%.\n%&%%"%\n\'`"\'`', '.%,\n%"%\'', '%"'],
  flowers: [' ,*.\n*%*,*\n\'"\\"`', '*,\n%*"', '*'],
  daisies: ['* ,*\n\\|*/\n `|', '*,*\n\\|/', '*,'],
  fern: ["`\\ | /'\n--\\|/--\n '/|\\`\n  ' `", "\\|/\n-+-\n' `", '+'],
  taro: [' _  _\n(_\\/_)\n(_)|(_)\n  \\|/', '(\\/)\n()|', 'Y'],
  pot: [' ,*.\n(%*)\n \\_/', '*%\n[]', 'u'],
  urn: [' \\|/\n`\\|/`\n [_]', '\\|/\nU', 'u'],
  crown0: [" .-.-.\n(%%%%%)\n(%%%%,'\n `-._)", " .-.\n(%%%)\n `-'", '(%)'],
  crown1: ["  .--.\n.(%%%%)\n(%%%%%'\n `-'`'", ' ,-.\n(%%%.\n `-.)', ' .\n(%)'],
  crown2: [" ,--.\n(%%%%-.\n`.%%%%)\n  `--'", ".-,\n(%%-.\n '%_)", "(%.\n ''"],
  crown3: ["  .-.\n (%%%).\n(%%%%%)\n '-`--'", " .--.\n(%%%)\n`-'`", '.-.\n(%)'],
  palm0: [" \\ | /\n'-\\|/-.\n---*---\n,-/|\\-'\n / | `", "`\\|/'\n--*--\n,/|\\.", '\\*/'],
  palm1: [' `\\ /,\n--.|/--\n --*-__\n,-/|\\`\n /  \\', " \\|/,\n'-*--\n /|`", "`*'"],
  palm2: [" \\\\ |/\n_ \\|/_.\n'--*--\n _/|\\\\\n'/ | `", "`.|/\n--*-'\n /'\\", "\\|/\n'*`"],
  cane0: [
    "  `\\|/'\n`-\\\\|//,\n--.%%.--\n '//|\\\\.\n  ,/|\\`",
    "`\\|/'\n--%--\n,/|\\.",
    '\\|/\n/%\\',
  ],
  cane1: [" `\\ | /\n'-\\\\|/,\n--'%%'-.\n,-/|\\\\'\n  / |`", "'\\|/,\n--%--\n`/|\\'", '\\|/\n-%-'],
};
/** Which stamp that is, of a size. */
export const stampOf = (name: string, size = 0) => Object.keys(STAMPS).indexOf(name) * 3 + size;
const STAMP = [8, 6] as const;
const lineWidth = (lines: readonly string[]) => Math.max(...lines.map((line) => line.length));

/** Four of each: in the shade, between, and in the sun. */
export const LEAVES: readonly (readonly [string, string, string])[] = [
  [':;:.', '%"%%', '&%@%'], // mango
  [',:.,', 'o%o&', '8&@8'], // broad, round ones
  [".:'.", '*:"*', '**"*'], // small, in feathers
  ["'.,:", 'v^v"', '%V&^'], // long ones
  ['.,:;', '{%}"', '&{%}'], // crinkled
  [',:.`', '"\'""', '"%""'], // fine
  [':;"\'', '*%"*', '%*&%'], // feathers in a thick old roof
  ['*:%*', '%*&*', '@&%@'], // blossom
];
/** Which of them flowers are drawn with, whatever the leaves of their tree. */
export const BLOSSOM = LEAVES.length - 1;

const { columns: COLUMNS } = FORMS;
const FORM_ROWS = Math.ceil(COUNT / COLUMNS) * SIZE;
/** The texture's sides: the forms, and under them the stamps and a row of leaves. */
export const SHEET = { width: COLUMNS * SIZE, height: FORM_ROWS + STAMP[1] + 1, forms: COUNT };

export type Part = { x: number; y: number; width: number; height: number; texels: Uint8Array };

/** A form of the sheet, by its number: some ms of work, so a frame paints only a few. */
export function formPart(form: number): Part {
  let sort: Sort = 'leafy';
  for (const name of NAMES) if (form >= firstForm(name)) sort = name;
  const seed = form * 13 + 5;
  const texels = isLeafy(sort) ? leafyForm(seed, sort) : frondForm(frondsOf(sort, seed));
  const [x, y] = [(form % COLUMNS) * SIZE, Math.floor(form / COLUMNS) * SIZE];
  return { x, y, width: SIZE, height: SIZE, texels };
}

/** What is written out by hand. */
export function stampPart(): Part {
  const [width, height] = [SHEET.width, STAMP[1] + 1];
  const texels = new Uint8Array(width * height * 4);
  const put = (x: number, y: number, texel: ArrayLike<number>) => texels.set(texel, (y * width + x) * 4); // prettier-ignore
  Object.entries(STAMPS).forEach(([name, sizes], kind) =>
    sizes.forEach((art, size) => {
      const lines = art.split('\n');
      const last = lines.length - 1;
      const x0 = (kind * 3 + size) * STAMP[0] + 4 - Math.floor(lineWidth(lines) / 2);
      lines.forEach((line, row) =>
        [...line].forEach((character, column) => {
          if (character === ' ') return;
          put(x0 + column, height - 2 - last + row, [
            // Lit from above, and darker toward the ground; a crown is lit where it stands.
            byte(last ? 0.95 - (0.75 * row) / last : 0.6),
            character === '*' ? 255 : 0,
            /pot|urn/.test(name) && last && row === last ? 255 : 0,
            letter(character),
          ]);
        }),
      );
    }),
  );
  LEAVES.forEach((tones, set) =>
    [...tones.join('')].forEach((character, i) =>
      put(set * 12 + i, height - 1, [0, 0, 0, letter(character)]),
    ),
  );
  return { x: 0, y: FORM_ROWS, width, height, texels };
}
