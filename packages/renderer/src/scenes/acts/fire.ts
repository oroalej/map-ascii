import type { SceneActOf } from '@atlas/shared';
import type { Act } from '../act';
import { churn, noise } from '../noise';
import { smoke } from '../smoke';
import { clamp, dimmed, ease, mix, On, type Ink, type Stage } from '../stage';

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
/** How fast the flames climb, characters a second. */
const CLIMB = 9;
/** How far ahead or behind the rest of it the front is in places, as a share of the way. */
const RAGGED = 0.4;
/** Sparks in the air at a time, and how long one lasts, s. */
const SPARKS = 46;
const SPARK = 2.2;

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
  if (act.embers) wisps(burning);
  else billows(burning);
  coals(burning);
  if (act.embers) return;
  flames(burning);
  sparks(burning);
};

/** The heat of the characters round a fire, worked out anew for each picture. */
let heats = new Float32Array(0);

/** Flames climb out of what burns, and are torn into tongues on their way. */
function flames({ stage, act, bed, left, top, time, alive }: Burning) {
  const leap = leapOf(stage, act.radius);
  const tick = stage.still ? time : Math.floor(time * RATE) / RATE;
  // Characters of the bed that are on the screen, or whose flames reach it.
  const first = Math.max(-3, -left);
  const span = Math.min(bed.cols + 3, stage.cols - left) - first;
  const high = Math.max(-Math.ceil(leap * 1.2), -top);
  const low = Math.min(bed.rows, stage.rows + Math.ceil(leap) - top);
  if (span <= 0 || low <= high) return;
  if (heats.length < span * (low - high)) heats = new Float32Array(span * (low - high));
  const heat = heats;
  // A large fire leaves burned ground behind; a small one keeps at what it has.
  const spent = 0.4 + 0.5 * clamp(bed.rows / 60);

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
        if (burns > 0.3) hot = Math.max(hot, burns);
      }
      heat[line + i] = Math.max(0, hot);
    }
  }

  for (let row = Math.min(stage.rows - top, low) - 1; row >= high; row--)
    for (let i = 0; i < span; i++) {
      const at = (row - high) * span + i;
      const hot = heat[at]!;
      if (hot < 0.12) continue;
      const lean = (i < span - 1 ? heat[at + 1]! : 0) - (i ? heat[at - 1]! : 0);
      // Its sides lean in toward its heart.
      const side = hot < 0.62 && Math.abs(lean) > 0.16;
      const glyph = side
        ? (hot > 0.3 ? '()' : '/\\')[lean > 0 ? 0 : 1]!
        : FLAME[Math.min(FLAME.length - 1, Math.floor(hot * FLAME.length))]!;
      stage.set(left + first + i, top + row, glyph, heatOf(hot * 1.05), On.lit);
    }
}

/** How high flames leap out of a fire of this size, characters. */
const leapOf = ({ tall }: Stage, radius: number) => clamp((radius / tall) * 0.08 + 7, 7, 10);

/** What glows under the flames: roofs all over, and the ground where most has burned. */
function coals({ stage, act, bed, left, top, time, alive }: Burning) {
  const [first, last] = [Math.max(0, -left), Math.min(bed.cols, stage.cols - left)];
  for (let row = Math.max(0, -top); row < Math.min(bed.rows, stage.rows - top); row++)
    for (let col = first; col < last; col++) {
      const at = row * bed.cols + col;
      const age = time - bed.from[at]!;
      if (!(age >= 0)) continue;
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
      const dull = (1 - 0.45 * ease(6, 14, age)) * ease(-0.5, 1, age) * (0.3 + 0.7 * alive);
      const heat = clamp((0.1 + 0.62 * glows) * dull);
      const glyph = COALS[Math.min(3, Math.floor(clamp(glows * 1.6 - 0.3) * 4))]!;
      const heap = bed.heap[at]!;
      if (act.roofs || heap < 0.52)
        stage.set(left + col, top + row, glyph, heatOf(heat), On.roofs | On.lit);
      else stage.set(left + col, top + row, glyph, heatOf(heat * clamp((heap - 0.4) * 5)), On.lit);
    }
}

/** The light it casts, unsteadily, on what is round it. */
function light({ stage, act, time, alive }: Burning, x: number, y: number) {
  const { radius, spread = 0, embers } = act;
  const grown = radius * clamp(0.25 + time / (spread || 1e-6));
  const flicker = 0.85 + 0.3 * noise(time * 5, 3, 31);
  const strength = (embers ? 0.2 : 0.75) * alive;
  stage.glow(x, y, grown * 1.5 + 14 * stage.wide, 0xff7a2a, strength * flicker);
}

/** How fast the wind takes the smoke, characters a second: up, and to the left. */
const WEST = -4;
const NORTH = -3.4;
const SMOKE = 0xc4c6d0;

/** Smoke from what burns. It comes out where the wind leaves the flames, so it hides none. */
function billows({ stage, act, bed, left, top, time, alive, seed }: Burning) {
  const { wide, tall } = stage;
  const thick = (act.smoke ?? 1) * alive;
  if (thick <= 0) return;
  const size = clamp(act.radius * 0.22, 3.5 * wide, 10 * wide);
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
            col += WEST / 4;
            row += NORTH / 4;
          }
        return [(left + col) * wide, (top + row) * tall];
      },
      heads: 90,
      lasts: 12,
      grows: [size * 0.45, size * 1.5],
      drift: [WEST * wide, NORTH * tall],
      thick,
      color: SMOKE,
      under: { color: 0xff7a2a, reach: 0.45 },
      tag: seed,
    },
    time,
  );
}

/** Threads of smoke at most, and how high they go, characters. */
const THREADS = 24;
const HIGH = 26;
/** From where a thread comes out to where it is gone. */
const THREAD = '8%&o*:.';
/** Where nothing burns any more, thin smoke still goes up in threads, and frays. */
function wisps({ stage, act, bed, left, top, time, alive, seed }: Burning) {
  for (let n = 0; n < THREADS * (act.smoke ?? 1) * alive; n++) {
    const own = seed * 64 + n;
    const col = Math.floor(stage.dice(own, 32) * bed.cols);
    const row = Math.floor(stage.dice(own, 33) * bed.rows);
    if (bed.from[row * bed.cols + col] === Infinity) continue;
    for (let up = 0; up < HIGH; up++) {
      const old = up / HIGH;
      // It curls as it goes up, and the wind bends it over.
      const aside = Math.sin(up * 0.34 - time * 1.1 + own) * (0.3 + old * 3.4) - up * old * 0.75;
      const frays = noise(up * 0.27 - time * 1.5, own * 7.3, 34);
      if (frays < 0.06 + old * 0.42) continue;
      const glyph = THREAD[Math.min(6, Math.floor((old * 0.85 + (1 - frays) * 0.35) * 7))]!;
      const broad = 1 + Math.floor(old * 3.2 + frays);
      for (let i = 0; i < broad; i++)
        stage.set(left + col + Math.round(aside) + i, top + row - up, glyph, dimmed(SMOKE, 0.1 + 0.6 * old)); // prettier-ignore
    }
  }
}

/** Sparks fly up out of it on the hot air, and die. */
function sparks({ stage, bed, left, top, time, alive, seed }: Burning) {
  for (let n = 0; n < SPARKS * alive; n++) {
    const own = seed * 128 + n;
    const at = time / SPARK + stage.dice(own, 27);
    const age = at % 1;
    // Each time out of another place.
    const place = own + Math.floor(at) * 131;
    const col = Math.floor(stage.dice(place, 28) * bed.cols);
    const row = Math.floor(stage.dice(place, 29) * bed.rows);
    if (!(time - age * SPARK > bed.from[row * bed.cols + col]!)) continue;
    const high = age * (9 + 9 * stage.dice(own, 30));
    const aside = Math.sin(age * 7 + own) * 1.6 - age * 5;
    stage.set(
      left + col + Math.round(aside),
      top + row - 3 - Math.round(high),
      age < 0.35 ? '*' : age < 0.7 ? "'" : '.',
      heatOf(0.95 - age * 0.7),
      On.lit,
    );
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
};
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
  const bed = { key, cols, rows, col, row, from, fuel, heap };
  beds.set(act, bed);
  return bed;
}

function inside(outline: readonly (readonly [number, number])[], x: number, y: number) {
  let is = false;
  outline.forEach(([ax, ay], i) => {
    const [bx, by] = outline[(i + 1) % outline.length]!;
    if (ay > y !== by > y && x < ax + ((bx - ax) * (y - ay)) / (by - ay)) is = !is;
  });
  return is;
}
