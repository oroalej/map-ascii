/**
 * A storm as one sees it from right above the town: rain that the wind drives over the ground and
 * the roofs in fronts, rags of low cloud that tear past with their shadows, spray, water that comes
 * to stand, and all that has come loose.
 */
import type { SceneWinds } from '@atlas/shared';
import type { Act } from '../act';
import { strip } from '../crafts';
import { blowing, frontsOf, homeOf, type Blow } from '../gusts';
import { lightning } from '../lightning';
import { ASCII } from '../../characters';
import { LANES, lanes, noise, softly } from '../noise';
import { clamp, dimmed, leanOf, mix, On, type Ink, type Stage } from '../stage';
import { wordOf, wordsOf } from '../words';

/** How much of the light a storm at its hardest takes, and how much a cloud right over a place. */
const GLOOM = 0.24;
const SHADOW = 0.6;
/** How far down and to the right of a cloud its shadow falls, m. */
const FALLS = [12, 15] as const;
/** What rain in the air adds to all that is under it, and how much that pales, where it is thick. */
const HAZE: Ink = 0x56708a;
const PALES = 0.35;

/** How strong a storm has to be for lightning. */
const THUNDERS = 0.8;
/** Under this strength the sky opens, and how the sun colors what it falls on then. */
const EYE = 0.14;
const SUN: Ink = 0xffd890;
const SUNNY = 0.3;

const TONES = 12;
/** A character from dim to bright; the brightest can be a heavier one. */
const tones = (glyph: string, from: Ink, to: Ink, heavy = glyph) =>
  Uint32Array.from({ length: TONES }, (_, i) => wordOf(i < TONES * 0.75 ? glyph : heavy, mix(from, to, i / (TONES - 1)))); // prettier-ignore
const LEANS = ['-', '\\', '|', '/'] as const;
type Lean = (typeof LEANS)[number];
/** Streaks of rain, each a line along the wind: how fast they go, m/s, and how much there is. */
const RAINS = [
  // Close by, and far down over the ground.
  { speed: 74, thick: 0.44, pieces: lanes(3, 9, 35), from: 0x466480, to: 0xf0f8ff },
  { speed: 44, thick: 0.34, pieces: lanes(2, 4, 31), from: 0x2a3c50, to: 0x7fa2c4 },
].map(({ from, to, ...rain }) => ({
  ...rain,
  words: Object.fromEntries(LEANS.map((lean) => [lean, tones(lean, from, to, lean === '-' ? '=' : lean)])) as Record<Lean, Uint32Array>, // prettier-ignore
}));
/** How much it rains between fronts, and how much more where one passes. */
const STEADY = 0.16;
const GUSTY = 1.5;
/** What a front throws up where it is hardest. */
const SPRAY = [':', '*', '%', '~'].map((glyph) => wordOf(glyph, 0xe8f4ff));
const SPRAYS = 0.84;

/** Single characters, each with a number of its own. */
const GRIT = lanes(1, 1, 61);
/** Rain that is torn off roofs, off open water, and lies on the ground, from dim to bright. */
const ROOFS = ["'", '~', '"', '-'].map((glyph) => tones(glyph, 0x7f97ac, 0xffffff));
const CHOP = ['~', '=', '~', '*'].map((glyph) => tones(glyph, 0x4f86b4, 0xf0f8ff));
const POOL = [' ', '.', '-', '~', '~', '='].map((glyph) => tones(glyph, 0x3a5468, 0xb4d4e8));
/** How low the ground lies at each character, 0–255. */
const HOLLOWS = Uint8Array.from({ length: LANES * LANES }, (_, i) => {
  const [col, row] = [i % LANES, Math.floor(i / LANES)];
  const deep = (each: number, tag: number) => noise(col / each, (row * ASCII.tall) / each, tag);
  return 255 * (deep(11, 81) * 0.7 + deep(3, 82) * 0.3);
});
/** How many seconds of the hardest rain it takes until water stands wherever it can. */
const SOAKS = 16;
/** How much of the ground that is, and how much of it leaves and twigs cover by then. */
const POOLS = 0.5;
const LITTER = 0.05;
const LITTERS = [
  ['*', 0x7fae48],
  ['%', 0x5f8a3c],
  ['-', 0x9a7a4c],
  [',', 0xa8b058],
  ['=', 0x8a98a6],
].map(([glyph, ink]) => wordOf(glyph as string, ink as Ink));

/** Rags of low cloud: how fast they go, m/s, and what they are from thin to thick. */
const RAGS = 34;
const CLOUD = [".'. ", ':.:.', '-:~:', '~-=-', '=~=~', '%=+=', '%=%o', '&%8%'].map((glyphs) =>
  [...glyphs].map((glyph) => tones(glyph, 0x323d48, 0xc2d0dc)),
);
/** How thick a cloud has to be to be seen, at the hardest and in a light rain. */
const SEEN = [0.57, 0.66] as const;

export const storm: Act<'storm'> = (stage, { winds }, time, seed) => {
  const blows = blowing(winds, time).filter(({ strength }) => strength > 0);
  const strength = blows.reduce((sum, blow) => sum + blow.strength, 0);
  weather(stage, blows, strength, fallenBy(winds, time), time);
  if (strength > THUNDERS) lightning(stage, time, seed);
  for (const blow of blows) flying(stage, blow, strength, time, seed);
};

/** How much rain has come down by then, 0–1. */
function fallenBy(winds: SceneWinds, time: number) {
  let sum = 0;
  winds.forEach(({ from, strength }, i) => {
    sum += strength * clamp(time - from, 0, (winds[i + 1]?.from ?? Infinity) - from);
  });
  return clamp(sum / SOAKS);
}

/** A wind, with how its streaks of rain lie on the screen. */
function gale(stage: Stage, { wind, strength }: Blow, time: number) {
  const { wide, tall } = stage;
  const lean = leanOf(wind[0], wind[1]);
  // Streaks follow whole characters, so each is one unbroken line: these are its lanes.
  const level = lean === '-';
  const aside = lean === '/' ? 1 : lean === '\\' ? -1 : 0;
  const step = level ? wide : aside ? Math.hypot(wide, tall) : tall;
  return {
    strength,
    level,
    aside,
    ahead: Math.sign(level ? wind[0] : wind[1]) || 1,
    wind,
    rains: RAINS.map(({ speed, thick, pieces, words }) => ({
      gone: Math.floor((time * speed) / step),
      most: 255 * thick * strength,
      pieces,
      words: words[lean],
    })),
  };
}

/** What changes slowly over the screen is worked out once for so many characters side by side. */
const SIDE_BY_SIDE = 2;
/** How hard it rains and blows, and how thick the clouds are: buffers, filled anew each time. */
let sky = { rain: new Float32Array(0), crest: new Float32Array(0), cloud: new Float32Array(0) };

/** Fronts of rain with veils drawn out along the wind, and the rags of cloud over them. */
function skyOver(stage: Stage, blows: readonly Blow[], strength: number, time: number) {
  const { cols, rows, wide, tall } = stage;
  const across = Math.ceil(cols / SIDE_BY_SIDE);
  const size = across * rows;
  if (sky.rain.length < size)
    sky = { rain: new Float32Array(size), crest: new Float32Array(size), cloud: new Float32Array(size) }; // prettier-ignore
  const { rain, crest, cloud } = sky;
  for (const all of [rain, crest, cloud]) all.fill(0, 0, size);
  if (!blows.length) return across;
  const soft = softly();
  const [homeX, homeY] = homeOf(stage);
  for (const { wind, strength: hard } of blows) {
    const front = frontsOf(stage, wind);
    const [windX, windY] = wind;
    for (let row = 0; row < rows; row += 2) {
      const y = (row - homeY) * tall;
      for (let n = 0, i = row * across; n < across; n++, i++) {
        const x = (n * SIDE_BY_SIDE - homeX) * wide;
        const along = x * windX + y * windY;
        const beside = y * windX - x * windY;
        const gust = front(n * SIDE_BY_SIDE, row);
        const veil = gust && soft((along - time * 58) * 0.022, beside * 0.13);
        rain[i] =
          rain[i]! +
          (STEADY * hard + gust * GUSTY * (0.45 * gust + 1.5 * clamp(veil * 1.6 - 0.35))) * hard;
        crest[i] = Math.max(crest[i]!, gust * (0.6 + 0.6 * veil) * hard);
        const tears = along - time * RAGS;
        cloud[i] = cloud[i]! + hard * (0.46 * soft(tears * 0.011, beside * 0.036) + 0.28 * soft(tears * 0.03, beside * 0.13) + 0.26 * soft(tears * 0.06, beside * 0.42)); // prettier-ignore
      }
    }
  }
  // Every other row is halfway between those above and below it.
  for (let row = 1; row < rows; row += 2) {
    const under = row + 1 < rows ? across : -across;
    for (const all of [rain, crest, cloud])
      for (let i = row * across, end = i + across; i < end; i++)
        all[i] = (all[i - across]! + all[i + under]!) / 2;
  }
  const seen = SEEN[1] + (SEEN[0] - SEEN[1]) * strength;
  for (let i = 0; i < size; i++) cloud[i] = clamp((cloud[i]! / strength - seen) * 5.5);
  return across;
}

/** So many steps from no rain to the hardest, and as many from no cloud to the thickest. */
const AIRS = 24;
/** What rain and the shadow of clouds make of the light: what they add, and how much they keep. */
function airsOf(strength: number) {
  return Uint32Array.from({ length: AIRS * AIRS }, (_, i) => {
    const [rain, shade] = [Math.floor(i / AIRS) / (AIRS - 1), (i % AIRS) / (AIRS - 1)];
    const keep = (1 - GLOOM * strength) * (1 - SHADOW * shade) * (1 - PALES * rain);
    const haze = dimmed(HAZE, 1 - rain * (0.7 - 0.4 * shade));
    return ((255 * keep) << 24) | ((haze & 255) << 16) | (haze & 0xff00) | (haze >> 16);
  });
}

/** All that covers the whole screen, a character after the other. */
function weather(
  stage: Stage,
  blows: readonly Blow[],
  strength: number,
  fallen: number,
  time: number,
) {
  const { cols, rows, wide, tall, light, rules } = stage;
  const words = wordsOf(stage);
  const across = skyOver(stage, blows, strength, time);
  const { rain, crest, cloud } = sky;
  const soft = softly();
  const [homeX, homeY] = homeOf(stage);
  const gales = blows.map((blow) => gale(stage, blow, time));
  const [windX, windY] = gales[0]?.wind ?? [1, 0];
  // Asked for at every character, so near at hand.
  const { roofs, land, water, over, lit } = On;
  const last = LANES - 1;
  const [right, down] = [Math.round(FALLS[0] / wide / SIDE_BY_SIDE), Math.round(FALLS[1] / tall)];
  const lights = new Uint32Array(light.buffer);
  const airOver = airsOf(strength);
  // Where no lamp shines there is only the night, the same all over.
  const plain = Math.round(255 * (1 - 0.6 * stage.night)) << 24 >>> 0; // prettier-ignore
  for (let i = 0; i < airOver.length; i++) {
    const word = airOver[i]!;
    airOver[i] = ((((word >>> 24) * (plain >>> 24)) / 255) << 24) | (word & 0xffffff);
  }
  const opens = clamp((EYE - strength) / EYE);
  const [sunR, sunG, sunB] = [SUN >> 16, (SUN >> 8) & 255, SUN & 255];
  const pools = 255 * (1 - POOLS * fallen);
  const litter = 255 * LITTER * fallen;
  const rocks = time * 5;
  const spun = Math.floor(windX * time * 40);
  for (let row = 0, i = 0; row < rows; row++) {
    const south = row - homeY;
    const y = south * tall;
    for (let col = 0; col < cols; col++, i++) {
      const east = col - homeX;
      const n = (col / SIDE_BY_SIDE) | 0;
      const at = row * across + n;
      const [falls, blown, thick] = [rain[at]!, crest[at]!, cloud[at]!];
      const shaded = row >= down && n >= right ? cloud[at - down * across - right]! : thick;

      const airs =
        (((falls < 1 ? falls : 1) * (AIRS - 1)) | 0) * AIRS + ((shaded * (AIRS - 1)) | 0);
      if (lights[i] === plain) lights[i] = airOver[airs]!;
      else {
        // A lamp shines here.
        const k = i * 4;
        const word = airOver[airs]!;
        const keep = (word >>> 24) / (plain >>> 24);
        light[k] = light[k]! * keep + (word & 255);
        light[k + 1] = light[k + 1]! * keep + ((word >> 8) & 255);
        light[k + 2] = light[k + 2]! * keep + ((word >> 16) & 255);
        light[k + 3] = light[k + 3]! * keep;
      }
      if (opens) {
        const k = i * 4;
        const sun = opens * clamp(opens * 2 - 1.2 * soft(east * wide * 0.012, y * 0.012)) * SUNNY;
        light[k] = light[k]! + sunR * sun;
        light[k + 1] = light[k + 1]! + sunG * sun;
        light[k + 2] = light[k + 2]! + sunB * sun;
      }

      const grit = GRIT[((south & 255) << 8) | (east & 255)]!;
      if (thick > 0) {
        // It lies over all else; its edge is ragged, and it is lit from the upper left.
        if (thick * 700 > grit) {
          const before = row > 1 && n > 1 ? cloud[at - 2 * across - 2]! : 0;
          const step = CLOUD[Math.min(CLOUD.length - 1, (thick * CLOUD.length) | 0)]!;
          const bright = clamp(0.2 + 0.34 * thick + (thick - before) * 1.5);
          words[i] = step[(east + 2 * south) & 3]![(bright * (TONES - 0.01)) | 0]!;
          rules[i] = over;
          continue;
        }
      }
      let word = 0;
      for (let g = 0; g < gales.length && !word; g++) {
        const { level, aside, ahead, rains } = gales[g]!;
        const lane = ((level ? south : east + aside * south) & last) * (last + 1);
        const on = (level ? east : south) * ahead;
        for (let r = 0; r < rains.length; r++) {
          const { gone, most, pieces, words: inks } = rains[r]!;
          const roll = pieces[lane + ((on - gone) & last)]!;
          if (roll >= most * falls) continue;
          // Some fall closer to whoever looks.
          const tone = falls * TONES * 0.8 - (roll & 3);
          word = inks[tone < 0 ? 0 : tone < TONES ? tone | 0 : TONES - 1]!;
          break;
        }
      }
      if (!word && blown > SPRAYS && grit < 130) word = SPRAY[grit & 3]!;
      if (word) {
        words[i] = word;
        // Where it is thick it is all there is to see, however dark it is.
        rules[i] = falls > 0.7 ? over | lit : over;
        continue;
      }
      if (words[i]) continue;
      // On the ground, under the trees: what the wind tears off roofs and off the river, and pools.
      if (blown > 0.1) {
        const tone = Math.min(TONES - 1, (blown * TONES) | 0);
        if (grit & 1) {
          const spray = GRIT[(((south + 91) & 255) << 8) | ((east - spun) & 255)]!;
          if (spray < 170 * blown) {
            words[i] = ROOFS[spray & 3]![tone]!;
            rules[i] = roofs;
            continue;
          }
        }
        if (grit & 2 && (grit & 252) < 260 * blown) {
          words[i] = CHOP[(grit >> 2) & 3]![tone]!;
          rules[i] = water;
          continue;
        }
      }
      if (GRIT[((east & 255) << 8) | (south & 255)]! < litter) {
        words[i] = LITTERS[grit % LITTERS.length]!;
        rules[i] = land;
        continue;
      }
      if (fallen && HOLLOWS[((south & 255) << 8) | (east & 255)]! > pools) {
        const x = east * wide;
        const ripple = soft(x * 0.42 - windX * rocks, y * 0.42 - windY * rocks);
        const lift = clamp(ripple * 1.1 - 0.15 + 0.5 * blown);
        words[i] = POOL[(lift * (POOL.length - 0.01)) | 0]![(clamp(0.15 + 0.6 * lift + 0.4 * blown) * (TONES - 0.01)) | 0]!; // prettier-ignore
        rules[i] = land;
      }
    }
  }
}

type Flying = {
  share: number;
  /** m. */
  long: number;
  broad: number;
  /** Its characters from one end to the other. */
  glyphs: string;
  inks: readonly Ink[];
};
/** What flies by: iron off the roofs, palm leaves, branches, twigs, and single leaves. */
const LOOSE: readonly Flying[] = [
  { share: 0.12, long: 2.4, broad: 0.9, glyphs: '=#', inks: [0xc4d0dc, 0xe0844c, 0xa8bccc] },
  { share: 0.27, long: 3.2, broad: 0, glyphs: '--#%%', inks: [0x9fd858, 0x7cc050, 0xb8cc58] },
  { share: 0.45, long: 1.6, broad: 0.8, glyphs: '-%&*', inks: [0x8fc04a, 0xa8a84a, 0x7fae58] },
  { share: 0.6, long: 0.7, broad: 0, glyphs: '-*', inks: [0xb08a54, 0xa07c48] },
  { share: 1, long: 0.2, broad: 0, glyphs: '*', inks: [0x9fe05a, 0xc8d048, 0x78c04a, 0xe0a848] },
];
/** Under this strength a storm takes no roofs and no palm leaves along, only twigs and leaves. */
const HEAVY = 0.6;
/** So many of them there are in a hectare at its hardest, and at most. */
const FLYING = 22;
const MOST = 260;
/** What is shorter than this share of a character is too small to be seen. */
const TELLS = 0.12;
/** How fast it goes at least, and how much faster some of it does, m/s. */
const GOES = [16, 26] as const;
/** How far beyond the screen that goes before it comes round again, m. */
const MARGIN = 12;

/** Leaves, branches and pieces of roof that tumble by on the wind, over the roofs. */
function flying(
  stage: Stage,
  { wind, strength }: Blow,
  /** How hard it blows from all sides together, which decides what it can tear loose. */
  whole: number,
  time: number,
  seed: number,
) {
  const { wide, tall, width, height } = stage;
  const [homeX, homeY] = homeOf(stage);
  const least = whole < HEAVY ? LOOSE[1]!.share : 0;
  // It comes round again beyond the edges of the screen.
  const [across, down] = [width + MARGIN * 2, height + MARGIN * 2];
  const count = Math.min(MOST, (FLYING * across * down) / 1e4) * strength ** 1.5;
  for (let n = 0; n < count; n++) {
    const own = seed * 512 + n;
    const kind = LOOSE.find(({ share }) => least + stage.dice(own, 45) * (1 - least) < share)!;
    const { long, broad, glyphs, inks } = kind;
    if (long < wide * TELLS) continue;
    const gone = time * (GOES[0] + GOES[1] * stage.dice(own, 41));
    const bob = Math.sin(time * (2 + 2 * stage.dice(own, 42)) + own) * 2.5;
    const x = wrap(homeX * wide + stage.dice(own, 43) * across + wind[0] * gone - wind[1] * bob, across) - MARGIN; // prettier-ignore
    const y = wrap(homeY * tall + stage.dice(own, 44) * down + wind[1] * gone + wind[0] * bob, down) - MARGIN; // prettier-ignore
    const ink = inks[Math.floor(stage.dice(own, 47) * inks.length)]!;
    // It turns over and over; on its edge there is less of it to see.
    const turn = Math.floor(time * (4 + 5 * stage.dice(own, 46)) + own) * 0.9;
    const shows = long * (0.7 + 0.3 * Math.cos(turn * 1.7));
    for (let side = 0; side <= broad / tall; side++)
      strip(stage, [x - Math.sin(turn) * side * wide, y + Math.cos(turn) * side * tall], turn, shows, glyphs, dimmed(ink, side * 0.3)); // prettier-ignore
  }
}
const wrap = (at: number, size: number) => ((at % size) + size) % size;
