import type { SceneActOf } from '@atlas/shared';
import type { Act } from '../act';
import { churn, noise } from '../noise';
import { person } from '../people';
import { smoke } from '../smoke';
import { clamp, dimmed, ease, leanOf, mix, On, type Ink, type Stage } from '../stage';

/** What the heat looks like, from the last red tip to the white at the bottom. */
const HEATS: readonly Ink[] = [
  0x6e1208, 0xb3200c, 0xe9430f, 0xff7a18, 0xffb030, 0xffdc6a, 0xfff6cf,
];
const HUES = 48;
const HEAT = Array.from({ length: HUES }, (_, i) => {
  const at = (i / (HUES - 1)) * (HEATS.length - 1);
  const low = Math.min(HEATS.length - 2, Math.floor(at));
  return mix(HEATS[low]!, HEATS[low + 1]!, at - low);
});
const heatOf = (heat: number) => HEAT[Math.round(clamp(heat) * (HUES - 1))]!;

/** The body of a flame from its tip down. */
const FLAME = "'^*$%8&W#@";
/** What glows on the ground and on roofs, from dull to bright. */
const COALS = ':=%#';
/** What is left of it when it has burned down. */
const CINDERS = '#%&:=8';

/** How many pictures a second a flame has: enough to lick, and few enough to see its shape. */
const RATE = 12;
/** How fast the flames flicker, characters a second. */
const CLIMB = 9;
/** How far ahead or behind the rest of it the front is in places, as a share of the way. */
const RAGGED = 0.4;
/** Sparks in the air at a time over a small fire and over a large one, and how long one lasts, s. */
const SPARKS = [46, 110] as const;
const SPARK = 2.6;
/** Sparks that a roof throws up as it caves in, and for how long it flares, s. */
const BURST = 34;
const FLARES = 2.4;

/** Seconds in which a fire that comes to an end dies down. */
const DIES = 3;

/** A fire at a moment: where its bed's first character is on the screen, and how it burns. */
type Burning = {
  stage: Stage;
  act: SceneActOf<'fire'>;
  bed: Bed;
  left: number;
  top: number;
  time: number;
  /** 1, and down to 0 as it comes to its end. */
  alive: number;
  seed: number;
};

export const fire: Act<'fire'> = (stage, act, time, seed) => {
  const bed = bedOf(stage, act);
  const [x, y] = stage.spot(act.at);
  const lasts = (act.to ?? Infinity) - (act.from ?? 0);
  const burning: Burning = {
    stage,
    act,
    bed,
    left: Math.floor(x / stage.wide) - bed.col,
    top: Math.floor(y / stage.tall) - bed.row,
    time,
    alive: lasts === Infinity ? 1 : 1 - ease(lasts - DIES, lasts, time),
    seed,
  };
  light(burning, x, y);
  if (act.embers) {
    wisps(burning);
    coals(burning);
    return;
  }
  billows(burning);
  const heat = heated(burning);
  coals(burning, heat);
  if (heat) flames(burning, heat);
  sparks(burning);
  passers(burning);
};

/** How hot it is round a fire, from its column `first` and its row `high` on, `span` in a row. */
type Heat = { of: Float32Array; first: number; span: number; high: number; low: number };
/** Worked out anew for each picture. */
let heats = new Float32Array(0);
/** From this hot on there is a flame. */
const LICKS = 0.12;

/** Heat climbs out of what burns, and is torn into tongues on its way. */
function heated({ stage, act, bed, left, top, time, alive }: Burning): Heat | undefined {
  const leap = leapOf(stage, act.radius);
  const tick = stage.still ? time : Math.floor(time * RATE) / RATE;
  // Characters of the bed that are on the screen, or whose flames reach it.
  const first = Math.max(-3, -left);
  const span = Math.min(bed.cols + 3, stage.cols - left) - first;
  const high = Math.max(-Math.ceil(leap * 1.2), -top);
  const low = Math.min(bed.rows, stage.rows + Math.ceil(leap) - top);
  if (span <= 0 || low <= high) return undefined;
  if (heats.length < span * (low - high)) heats = new Float32Array(span * (low - high));
  const heat = heats;
  // A large fire leaves burned ground behind; a small one keeps at what it has.
  const spent = 0.4 + 0.5 * clamp(bed.rows / 60);
  const caves = cavesAt(bed, time);

  for (let row = low - 1; row >= high; row--) {
    const line = (row - high) * span;
    const below = line + span;
    for (let i = 0; i < span; i++) {
      const col = first + i;
      let hot = 0;
      const next = i < span - 1 ? i + 1 : i;
      if (row < low - 1 && (heat[below + i] || heat[below + next] || (i && heat[below + i - 1]))) {
        // What rises from below, from a little to the side, and cooler by an uneven share.
        const from = i - (noise(col * 0.13, (row + tick * CLIMB) * 0.16, 13) - 0.5) * 1.9;
        const at = Math.floor(from);
        const a = at >= 0 && at < span ? heat[below + at]! : 0;
        const b = at + 1 >= 0 && at + 1 < span ? heat[below + at + 1]! : 0;
        const cools = noise(col * 0.52, (row + tick * CLIMB) * 0.24, 14);
        hot = a + (b - a) * (from - at) - (0.3 + 1.9 * cools * cools) / leap;
      }
      const at = row * bed.cols + col;
      const fuel = col >= 0 && row >= 0 && col < bed.cols ? bed.fuel[at]! : 0;
      const age = fuel > 0 ? time - bed.from[at]! : -1;
      if (age >= 0) {
        // It is fiercest where it has just come to; behind that it dies down, and flares up.
        const flares = ease(0.3, 0.56, churn(col * 0.07, row * 0.12, time * 0.16, 16));
        const fierce = 1 - spent * ease(4, 11, age) * (1 - flares);
        const pulse = 0.8 + 0.4 * churn(col * 0.4, row * 0.5, tick * 2.6, 17);
        const burns = clamp(fuel * pulse) * fierce * ease(-0.3, 0.8, age) * alive;
        // Where a roof caves in it flares up, then burns low.
        const cave = caves[bed.cave[at]! - 1];
        if (cave && cave.flares > 0)
          hot = Math.max(hot, (1.75 - 0.6 * bed.off[at]!) * cave.flares * pulse * alive);
        const still = cave ? burns * (1 - 0.5 * cave.sinks * ease(1, 0.75, bed.off[at]!)) : burns;
        if (still > 0.3) hot = Math.max(hot, still);
      }
      heat[line + i] = Math.max(0, hot);
    }
  }
  return { of: heat, first, span, high, low };
}

/** The flames of so much heat. */
function flames({ stage, left, top }: Burning, { of: heat, first, span, high, low }: Heat) {
  for (let row = Math.min(stage.rows - top, low) - 1; row >= high; row--)
    for (let i = 0; i < span; i++) {
      const at = (row - high) * span + i;
      const hot = heat[at]!;
      if (hot < LICKS) continue;
      const lean = (i < span - 1 ? heat[at + 1]! : 0) - (i ? heat[at - 1]! : 0);
      // Its sides lean in toward its heart.
      const side = hot < 0.62 && Math.abs(lean) > 0.16;
      const glyph = side
        ? (hot > 0.3 ? '()' : '/\\')[lean > 0 ? 0 : 1]!
        : FLAME[Math.min(FLAME.length - 1, Math.floor(hot * FLAME.length))]!;
      stage.set(left + first + i, top + row, glyph, heatOf(hot * 1.05), On.lit);
    }
}

/** How hard each roof that caves in flares by now, 0-1, and how far it has sunk into its hole. */
const cavesAt = ({ caves }: Bed, time: number) =>
  caves.map(({ at }) => ({
    flares: ease(0, 0.15, time - at) * (1 - ease(0.5, FLARES, time - at)),
    sinks: ease(FLARES * 0.5, FLARES, time - at),
  }));

/** How far flames lick out of a fire of this size, m; and in characters, of which it takes a few. */
const LICK = { share: 0.12, least: 1.2, most: 6 };
const leapOf = ({ tall }: Stage, radius: number) =>
  Math.max(1.6, clamp(radius * LICK.share, LICK.least, LICK.most) / tall);

/** What glows where no flame is: roofs all over, and the ground where most has burned. */
function coals({ stage, act, bed, left, top, time, alive }: Burning, over?: Heat) {
  const caves = cavesAt(bed, time);
  const [first, last] = [Math.max(0, -left), Math.min(bed.cols, stage.cols - left)];
  for (let row = Math.max(0, -top); row < Math.min(bed.rows, stage.rows - top); row++)
    for (let col = first; col < last; col++) {
      const at = row * bed.cols + col;
      const age = time - bed.from[at]!;
      if (!(age >= 0)) continue;
      if (over && over.of[(row - over.high) * over.span + col - over.first]! >= LICKS) continue;
      const glows = churn(col * 0.34, row * 0.5, time * 0.9, 21);
      if (act.embers) {
        // Charred rubble, and cracks in it where it still glows underneath.
        const crack = 1 - Math.abs(noise(col * 0.16, row * 0.3, 19) - 0.5) * 11;
        const breath = crack * (0.45 + 0.75 * glows) * alive;
        const lies = bed.heap[at]!;
        const cinder = CINDERS[Math.floor(stage.grain(left + col, top + row, 20) * CINDERS.length)]!; // prettier-ignore
        if (breath > 0.2) stage.set(left + col, top + row, breath > 0.55 ? '%' : '=', heatOf(0.12 + 0.55 * breath), On.lit); // prettier-ignore
        else if (lies > 0.3) stage.set(left + col, top + row, cinder, mix(0x3a3533, 0xa09890, clamp(lies * 1.7 - 0.5))); // prettier-ignore
        continue;
      }
      // Charred beams lie across a hole in a roof, and glow along their edges.
      const cave = caves[bed.cave[at]! - 1];
      if (cave && cave.sinks * ease(1, 0.75, bed.off[at]!) > 0.5) {
        const beam = (((col + row * 2) % 9) + 9) % 9;
        const other = (((col - row * 2) % 13) + 13) % 13;
        if (beam < 2 || other < 2) {
          stage.set(left + col, top + row, beam < 2 ? '/' : '\\', heatOf((0.2 + 0.4 * glows) * (0.4 + 0.6 * alive)), On.lit); // prettier-ignore
          continue;
        }
        const ash = stage.grain(left + col, top + row, 22);
        if (glows < 0.62) {
          stage.set(left + col, top + row, ash > 0.7 ? '%' : ash > 0.4 ? ':' : ' ', 0x4a3a34, On.lit); // prettier-ignore
          continue;
        }
      }
      const dull = (1 - 0.45 * ease(6, 14, age)) * ease(-0.5, 1, age) * (0.3 + 0.7 * alive);
      const heat = clamp((0.1 + 0.62 * glows) * dull);
      const glyph = COALS[Math.min(3, Math.floor(clamp(glows * 1.6 - 0.3) * 4))]!;
      const heap = bed.heap[at]!;
      if (act.roofs || heap < 0.52)
        stage.set(left + col, top + row, glyph, heatOf(heat), On.roofs | On.lit);
      else stage.set(left + col, top + row, glyph, heatOf(heat * clamp((heap - 0.4) * 5)), On.lit);
    }
}

/** Which way the light of a fire is told apart: so many slices all the way round. */
const SLICES = 48;
const LIGHT: Ink = 0xff7a2a;
/** How far it reaches beyond the fire, m. */
const SHINES = 14;
/** The light it casts on what is round it: it flickers, and not all the way round at once. */
function light({ stage, act, bed, time, alive }: Burning, x: number, y: number) {
  const { radius, spread = 0, embers } = act;
  const { wide, tall, cols, rows } = stage;
  const grown = radius * clamp(0.25 + time / (spread || 1e-6));
  // A roof that caves in lights up the whole street.
  const flash = bed.caves.reduce((all, { at }) => Math.max(all, time < at ? 0 : ease(FLARES, 0.2, time - at)), 0); // prettier-ignore
  const reach = (grown * 1.5 + SHINES) * (1 + 0.25 * flash);
  const strength = (embers ? 0.2 : 0.75) * alive * (1 + 0.3 * flash);
  if (strength <= 0 || !stage.sees(x, y, reach)) return;
  // The slices are counted along a square on its tip, which takes no arc tangent for each character.
  const slices = Float32Array.from({ length: SLICES + 2 }, (_, i) => {
    const turn = ((i % SLICES) * 4) / SLICES;
    const [across, down] = [Math.abs(turn - 2) - 1, turn > 3 ? turn - 4 : 1 - Math.abs(turn - 1)];
    const far = 1.6 / Math.hypot(across, down);
    const now = noise(3 + across * far, 9 + down * far + time * 3.4, 31);
    return strength * (0.55 + 0.9 * now);
  });
  const [r, g, b] = [LIGHT >> 16, (LIGHT >> 8) & 255, LIGHT & 255];
  const [left, right] = [Math.max(0, Math.floor((x - reach) / wide)), Math.min(cols, Math.ceil((x + reach) / wide))]; // prettier-ignore
  const [top, bottom] = [Math.max(0, Math.floor((y - reach) / tall)), Math.min(rows, Math.ceil((y + reach) / tall))]; // prettier-ignore
  const to = stage.light;
  for (let row = top; row < bottom; row++) {
    const dy = (row + 0.5) * tall - y;
    for (let col = left; col < right; col++) {
      const dx = (col + 0.5) * wide - x;
      const far = Math.sqrt(dx * dx + dy * dy);
      if (far >= reach) continue;
      const lean = dy / (Math.abs(dx) + Math.abs(dy) + 1e-6);
      const turn = ((dx < 0 ? 2 - lean : dy < 0 ? 4 + lean : lean) * SLICES) / 4;
      const slice = turn | 0;
      const near = 1 - far / reach;
      const share = near * near * (slices[slice]! + (slices[slice + 1]! - slices[slice]!) * (turn - slice)); // prettier-ignore
      const i = (row * cols + col) * 4;
      to[i] = to[i]! + r * share;
      to[i + 1] = to[i + 1]! + g * share;
      to[i + 2] = to[i + 2]! + b * share;
      to[i + 3] = to[i + 3]! + (255 - to[i + 3]!) * share * 0.8;
    }
  }
}

/** How far a shadow reaches from whoever runs by a fire, and how broad it is here and there, m. */
const SHADOW = { long: 14, from: 0.5, to: 1.6 };
/** How far off the fire they keep, m, and how fast they run, m/s. */
const KEEPS = 5,
  RUNS = 4;
/** People who run past on the near side of it, dark against the flames; their shadows run along. */
function passers({ stage, act, bed, left, top, time, alive, seed }: Burning) {
  const { passers = 0, who = 'townsfolk' } = act;
  const { wide, tall } = stage;
  // In a bow round its near side, from one end to the other.
  const [middle, center] = [(left + bed.cols / 2) * wide, (top + bed.rows / 2) * tall];
  const [across, down] = [(bed.cols / 2) * wide + KEEPS, (bed.rows / 2) * tall + KEEPS];
  const way = Math.PI * 0.95;
  const lap = ((across + down) / 2) * way;
  for (let n = 0; n < passers; n++) {
    const own = seed * 512 + 200 + n;
    const pace = RUNS * (0.85 + 0.35 * stage.dice(own, 41));
    // Each comes by, is gone for a while, and comes back.
    const turn = (time * pace) / (lap * 1.5) + n / passers + 0.1 * stage.dice(own, 42);
    const share = (turn % 1) * 1.5 - 0.1;
    if (share < 0 || share > 1) continue;
    const back = (Math.floor(turn) + n) & 1;
    const round = (back ? share : 1 - share) * way + 0.06 * Math.PI;
    const out = 1 + 0.12 * stage.dice(own, 43);
    const [ox, oy] = [Math.cos(round) * across * out, Math.sin(round) * down * out];
    const [x, y] = [middle + ox, center + oy];
    if (!stage.sees(x, y, SHADOW.long)) continue;
    const far = Math.hypot(ox, oy) || 1;
    const [sx, sy] = [ox / far, oy / far];
    // It gets broader and fainter the further it falls.
    for (let on = wide; on < SHADOW.long; on += wide / 2) {
      const share = on / SHADOW.long;
      const broad = (SHADOW.from + (SHADOW.to - SHADOW.from) * share) / 2;
      const kept = 1 - 0.85 * alive * (1 - share);
      for (let side = -broad; side <= broad; side += wide * 0.8) {
        const col = Math.floor((x + sx * on - sy * side) / wide),
          row = Math.floor((y + sy * on + sx * side) / tall);
        if (col < 0 || row < 0 || col >= stage.cols || row >= stage.rows) continue;
        const i = (row * stage.cols + col) * 4;
        for (let k = 0; k < 3; k++) stage.light[i + k] = stage.light[i + k]! * kept;
      }
    }
    const heads = Math.atan2(-Math.cos(round) * down, Math.sin(round) * across) + (back ? Math.PI : 0); // prettier-ignore
    person(stage, who, own, x, y, heads, {
      walks: stage.beat(7, stage.dice(own, 44)) & 3,
      ...(stage.dice(own, 45) < 0.5 && { with: 'bucket' }),
    });
  }
}

/** How fast the wind takes the smoke, m/s: to the upper left. */
const WIND = [-4.5, -6] as const;
const SMOKE = 0xc4c6d0;

/** Smoke from what burns. It comes out where the wind leaves the flames, so it hides none. */
function billows({ stage, act, bed, left, top, time, alive, seed }: Burning) {
  const { wide, tall } = stage;
  const thick = (act.smoke ?? 1) * alive;
  if (thick <= 0) return;
  const size = clamp(act.radius * 0.22, 1.6, 13);
  smoke(
    stage,
    {
      source: (n, born) => {
        let [col, row] = [stage.dice(n, 25) * bed.cols, stage.dice(n, 26) * bed.rows];
        const burns = () => born > (bed.from[Math.floor(row) * bed.cols + Math.floor(col)] ?? Infinity); // prettier-ignore
        if (!burns()) return undefined;
        // The rest rises where it is, and shows between the flames.
        if (stage.dice(n, 23) < 0.75)
          while (burns() && row > 0 && col > 0) {
            col += WIND[0] / 4 / wide;
            row += WIND[1] / 4 / tall;
          }
        return [(left + col) * wide, (top + row) * tall];
      },
      heads: 90,
      lasts: 12,
      grows: [size * 0.45, size * 1.5],
      drift: WIND,
      thick,
      color: SMOKE,
      under: { color: 0xff7a2a, reach: 0.45 },
      tag: seed,
    },
    time,
  );
}

/** Threads of smoke at most, and how far the wind takes one, m. */
const THREADS = 24;
const TRAILS = 22;
/** From where a thread comes out to where it is gone. */
const THREAD = '8%&o*:.';
/** Where nothing burns any more, thin smoke still comes out in threads that fray on the wind. */
function wisps({ stage, act, bed, left, top, time, alive, seed }: Burning) {
  const { wide, tall } = stage;
  const long = Math.hypot(...WIND);
  const [cos, sin] = [WIND[0] / long, WIND[1] / long];
  const step = Math.min(wide / Math.abs(cos), tall / Math.abs(sin)) * 0.9;
  for (let n = 0; n < THREADS * (act.smoke ?? 1) * alive; n++) {
    const own = seed * 64 + n;
    const col = Math.floor(stage.dice(own, 32) * bed.cols);
    const row = Math.floor(stage.dice(own, 33) * bed.rows);
    if (bed.from[row * bed.cols + col] === Infinity) continue;
    for (let out = 0; out < TRAILS; out += step) {
      const old = out / TRAILS;
      // It snakes the more the further it is.
      const aside = Math.sin(out * 0.4 - time * 1.1 + own) * (0.1 + old * 2.4);
      const frays = noise(out * 0.3 - time * 1.5, own * 7.3, 34);
      if (frays < 0.06 + old * 0.42) continue;
      const glyph = THREAD[Math.min(6, Math.floor((old * 0.85 + (1 - frays) * 0.35) * 7))]!;
      const broad = 0.3 + old * 2.4 * frays;
      const [x, y] = [(left + col + 0.5) * wide + cos * out - sin * aside, (top + row + 0.5) * tall + sin * out + cos * aside]; // prettier-ignore
      for (let side = 0; side <= broad; side += wide)
        stage.mark(x + side, y, glyph, dimmed(SMOKE, 0.1 + 0.6 * old));
    }
  }
}

/** Sparks ride off on the wind in curls, and die; a roof that caves in throws up many at once. */
function sparks({ stage, bed, left, top, time, alive, seed }: Burning) {
  const { wide, tall } = stage;
  const long = Math.hypot(...WIND);
  /** One that came out at a character of the bed, and goes `far` m until it is dead. */
  const spark = (col: number, row: number, age: number, far: number, own: number) => {
    const curl = Math.sin(age * (6 + 4 * stage.dice(own, 31)) + own) * (0.5 + 1.6 * age);
    const [x, y] = [(left + col + 0.5) * wide + (WIND[0] / long) * age * far + curl, (top + row + 0.5) * tall + (WIND[1] / long) * age * far]; // prettier-ignore
    const heat = heatOf(1 - age * 0.72);
    stage.mark(x, y, age < 0.4 ? '*' : age < 0.75 ? '+' : "'", heat, On.lit);
    // The quickest leave a streak.
    if (age < 0.3 && far > 15) stage.mark(x - WIND[0] * 0.2, y - WIND[1] * 0.2, leanOf(...WIND), dimmed(heat, 0.35), On.lit); // prettier-ignore
  };
  const many = SPARKS[0] + (SPARKS[1] - SPARKS[0]) * clamp(bed.cols / 110);
  for (let n = 0; n < many * alive; n++) {
    const own = seed * 128 + n;
    const at = time / SPARK + stage.dice(own, 27);
    const age = at % 1;
    // Each time out of another place.
    const place = own + Math.floor(at) * 131;
    const col = Math.floor(stage.dice(place, 28) * bed.cols);
    const row = Math.floor(stage.dice(place, 29) * bed.rows);
    if (!(time - age * SPARK > bed.from[row * bed.cols + col]!)) continue;
    spark(col, row, age, 8 + 14 * stage.dice(own, 30) ** 2, own);
  }
  for (const [c, cave] of bed.caves.entries())
    for (let n = 0; n < BURST; n++) {
      const own = seed * 128 + 700 + c * BURST + n;
      const age = (time - cave.at - 0.9 * stage.dice(own, 32)) / (SPARK * (0.8 + 0.6 * stage.dice(own, 33))); // prettier-ignore
      if (age <= 0 || age >= 1) continue;
      const [turn, out] = [stage.dice(own, 34) * 2 * Math.PI, stage.dice(own, 35)];
      // They come out of it to all sides.
      const [dx, dy] = [Math.cos(turn) * out, Math.sin(turn) * out];
      const reach = cave.reach * (0.5 + age * 1.1);
      spark(cave.col + Math.round(dx * reach), cave.row + Math.round((dy * reach * wide) / tall), age, 12 + 16 * stage.dice(own, 36), own); // prettier-ignore
    }
}

/** What there is to burn, by the characters of the ground, from its top left. */
type Bed = {
  key: string;
  cols: number;
  rows: number;
  /** Which of its characters the fire starts at. */
  col: number;
  row: number;
  /** When each catches fire, s; never, if there's nothing. */
  from: Float32Array;
  /** How much flame each has, 0-1; the rest only glows. */
  fuel: Float32Array;
  /** How much of what has burned lies there, 0-1. */
  heap: Float32Array;
  /** Where a roof caves in and when, s, and how far round, in columns. */
  caves: readonly Cave[];
  /** Which of them each lies in, from 1 on, and how far from its middle, 0-1. */
  cave: Uint8Array;
  off: Float32Array;
};
type Cave = { col: number; row: number; at: number; reach: number };
const beds = new WeakMap<SceneActOf<'fire'>, Bed>();

/** It stays as it is while the map pans, and is worked out anew when it zooms. */
function bedOf(stage: Stage, act: SceneActOf<'fire'>): Bed {
  const { wide, tall } = stage;
  const { at, radius, ring, spread = 0 } = act;
  const key = `${wide}/${tall}/${spread}`;
  const known = beds.get(act);
  if (known?.key === key) return known;
  const [x, y] = stage.spot(at);
  const [left, top] = [Math.floor(x / wide), Math.floor(y / tall)];
  const outline = ring?.map((p) => {
    const [px, py] = stage.spot(p);
    return [px / wide - left, py / tall - top] as const;
  });
  const [xs, ys] = [outline?.map((p) => p[0]), outline?.map((p) => p[1])];
  const [across, down] = [radius / wide, radius / tall];
  const col = Math.ceil(xs ? Math.max(0, -Math.min(...xs)) : across * 1.2),
    row = Math.ceil(ys ? Math.max(0, -Math.min(...ys)) : down * 1.2);
  const cols = col + Math.ceil(xs ? Math.max(...xs) : across * 1.2) + 1,
    rows = row + Math.ceil(ys ? Math.max(...ys) : down * 1.2) + 1;
  // Clumps go with the size of the flames that come out of them.
  const fine = 1.7 / leapOf(stage, radius);
  // A small fire is all flames; a large one has dark places in it.
  const bare = 0.22 + 0.24 * clamp(down / 30);
  const from = new Float32Array(cols * rows).fill(Infinity);
  const fuel = new Float32Array(cols * rows);
  const heap = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const [dx, dy] = [c - col + 0.5, r - row + 0.5];
      const far = Math.hypot(dx / across, dy / down);
      if (far > 0.82 + 0.36 * noise(c * 0.16, r * 0.26, 11)) continue;
      if (outline && !inside(outline, dx, dy)) continue;
      const ragged = (noise(c * 0.12, r * 0.2, 12) - 0.5) * RAGGED * ease(0, 0.4, far);
      const i = r * cols + c;
      heap[i] = noise(c * 0.31, r * 0.52, 18);
      from[i] = Math.max(0, far + ragged - 0.1) * spread;
      // It burns in clumps, and wherever it starts.
      fuel[i] = Math.max(
        clamp((noise(c * fine, r * fine * 2.35, 15) - bare) * 4.2),
        1.6 - far * 13,
      );
    }
  const caves = cavesOf(stage, act, cols, rows, from);
  const cave = new Uint8Array(cols * rows);
  const off = new Float32Array(cols * rows).fill(1);
  caves.forEach((one, n) => {
    for (let i = 0; i < off.length; i++) {
      const [c, r] = [i % cols, Math.floor(i / cols)];
      const far = Math.hypot((c - one.col) / one.reach, ((r - one.row) * tall) / wide / one.reach);
      if (far < off[i]!) [off[i], cave[i]] = [far, n + 1];
    }
  });
  const bed = { key, cols, rows, col, row, from, fuel, heap, caves, cave, off };
  beds.set(act, bed);
  return bed;
}

/** Seconds from when the fire reaches a roof until it caves in, at least, and how much later others. */
const HOLDS = [2.6, 7] as const;
/** How far apart holes in roofs are at least, how far round at least, and how much more, m. */
const HOLES = { apart: 16, least: 4, more: 5 };
/** One for so many square meters, and how many there are at most. */
const ONE_FOR = 900,
  MOST = 9;
/** Which places of it cave in, if what burns is a building, or many: it has an outline then. */
function cavesOf(
  stage: Stage,
  { ring, embers }: SceneActOf<'fire'>,
  cols: number,
  rows: number,
  from: Float32Array,
) {
  const caves: Cave[] = [];
  if (!ring || embers) return caves;
  const { wide, tall } = stage;
  const most = Math.round(clamp((cols * rows * wide * tall) / ONE_FOR, 1, MOST));
  for (let n = 0; n < 60 && caves.length < most; n++) {
    const [col, row] = [Math.floor(stage.dice(n, 51) * cols), Math.floor(stage.dice(n, 52) * rows)];
    const begins = from[row * cols + col]!;
    if (begins === Infinity) continue;
    if (caves.some((other) => Math.hypot((other.col - col) * wide, (other.row - row) * tall) < HOLES.apart)) continue; // prettier-ignore
    const holds = HOLDS[0] + (HOLDS[1] - HOLDS[0]) * (caves.length / most);
    caves.push({
      col,
      row,
      at: begins + holds,
      reach: (HOLES.least + HOLES.more * stage.dice(n, 53)) / wide,
    });
  }
  return caves;
}

function inside(outline: readonly (readonly [number, number])[], x: number, y: number) {
  let is = false;
  outline.forEach(([ax, ay], i) => {
    const [bx, by] = outline[(i + 1) % outline.length]!;
    if (ay > y !== by > y && x < ax + ((bx - ax) * (y - ay)) / (by - ay)) is = !is;
  });
  return is;
}
