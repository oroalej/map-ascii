/**
 * Trees seen from above that bend in the wind: palms, whose fronds stream away from it like hair,
 * and broad crowns that heave. A storm blows some of them down, and they stay where they fall.
 */
import type { Act } from '../act';
import { blowing, frontsOf, windAt } from '../gusts';
import { noise } from '../noise';
import { clamp, dimmed, leanOf, mix, On, type Ink, type Stage } from '../stage';

/** How far a crown reaches from its middle, m. */
const CROWN = { palms: 4.2, broad: 4.8, flowering: 5.6 } as const;
/** How long a trunk is that lies on the ground, times that. */
const TRUNK = 2.1;
const FRONDS = 11;
/** So many characters a crown reaches before its nuts are drawn. */
const NUTS = 5;
/** Seconds for a tree to come down. */
const FALLS = 1.2;
/** A light air, for when nothing is said. */
const AIR = [{ from: 0, toward: 250, strength: 0.12 }] as const;

const BARK: Ink = 0xd8a468,
  EARTH: Ink = 0xa8703e;
/** Leaves from the shade to the light, and their pale undersides that a gust turns up. */
const GREENS: readonly (readonly [Ink, Ink])[] = [
  [0x2f6a34, 0x9fe06a],
  [0x3a7232, 0xb8e070],
  [0x2a6a48, 0x86dc8a],
];
const PALE: Ink = 0xd8f0b8;

type Dot = readonly [x: number, y: number, glyph: string, ink: Ink];
type Tree = {
  x: number;
  y: number;
  /** How far its crown reaches, m. */
  reach: number;
  own: number;
  /** The way the wind takes it, as long as it is strong, and what is upright of it still, 0-1. */
  wind: readonly [number, number];
  stands: number;
};

/** A line of characters a cell apart that `at` gives, 0-1 along it. */
function along(stage: Stage, long: number, at: (share: number) => Dot | undefined, into: Dot[]) {
  const steps = Math.max(2, Math.ceil((long / stage.wide) * 1.6));
  for (let i = 0; i <= steps; i++) {
    const dot = at(i / steps);
    if (dot) into.push(dot);
  }
}

/** Fronds all round a heart of coconuts; the wind sweeps them to one side, and they thrash. */
function palm(stage: Stage, { reach, own, wind, stands }: Tree, x: number, y: number, dots: Dot[]) {
  const [windX, windY] = wind;
  const hard = Math.hypot(windX, windY);
  const [shade, light] = GREENS[own % GREENS.length]!;
  for (let n = 0; n < FRONDS; n++) {
    const turn = ((n + 0.5 * stage.dice(own, 11)) / FRONDS) * 2 * Math.PI;
    const thrash = Math.sin(stage.time * (5 + 3 * hard) + n * 2.4 + own) * 0.2 * hard;
    const [cos, sin] = [Math.cos(turn + thrash), Math.sin(turn + thrash)];
    // One that lies on the ground has none under its trunk.
    if (stands < 0.4 && cos * windX + sin * windY < -0.35 * hard) continue;
    const long = reach * (0.85 + 0.3 * stage.dice(own * 16 + n, 12));
    const swept = hard * (0.75 + 0.35 * stage.dice(own * 16 + n, 13));
    const bright = clamp(0.55 - 0.35 * cos - 0.4 * sin);
    const placeOf = (s: number): readonly [number, number] => {
      const out = s * (1 - 0.6 * swept * s);
      return [x + (cos * out + windX * swept * s * s * 1.15) * long, y + (sin * out + windY * swept * s * s * 1.15) * long]; // prettier-ignore
    };
    along(
      stage,
      long,
      (s) => {
        const [px, py] = placeOf(s);
        const [qx, qy] = placeOf(s + 0.1);
        const glyph = s < 0.3 ? '%' : s < 0.62 ? '#' : leanOf(qx - px, qy - py);
        return [px, py, glyph, mix(shade, light, clamp(bright + 0.35 * s))];
      },
      dots,
    );
  }
  // Its coconuts, where there is room for more than its heart.
  if (reach > stage.wide * NUTS)
    dots.push([x - stage.wide, y, 'o', BARK], [x + stage.wide, y, 'o', BARK]);
  dots.push([x, y, '@', 0xd8a860]);
}

/** A crown in clumps, which the wind heaves over to its lee and tears at. */
function broad(stage: Stage, { reach, own, wind }: Tree, x: number, y: number, dots: Dot[]) {
  const [windX, windY] = wind;
  const hard = Math.hypot(windX, windY);
  const { wide, tall, time } = stage;
  const [shade, light] = GREENS[own % GREENS.length]!;
  const wider = reach * (1 + 0.4 * hard);
  const [cols, rows] = [Math.ceil(wider / wide), Math.ceil(wider / tall)];
  for (let row = -rows; row <= rows; row++)
    for (let col = -cols; col <= cols; col++) {
      const [dx, dy] = [(col * wide) / reach, (row * tall) / reach];
      // Its lee side is drawn out, the other pressed in.
      const lee = dx * windX + dy * windY;
      const far = Math.hypot(dx, dy) * (1 - 0.32 * lee);
      const flow = time * (0.4 + 3.2 * hard);
      const clump = noise(dx * 2.3 - windX * flow + own * 7, dy * 2.3 - windY * flow, 71);
      if (far > 0.66 + 0.5 * clump) continue;
      const lit = clamp(0.5 - 0.42 * dx - 0.5 * dy + 0.9 * (clump - 0.5));
      const turned = hard * clamp((noise(dx * 1.4 - windX * flow * 1.6, dy * 1.4 - windY * flow * 1.6 + own, 72) - 0.55) * 4); // prettier-ignore
      const glyph = far > 0.85 ? '*' : '%&8@#'[Math.min(4, Math.floor(lit * 5))]!;
      dots.push([x + col * wide, y + row * tall, glyph, mix(mix(shade, light, lit), PALE, turned * 0.7)]); // prettier-ignore
    }
}

/** Blossom in the light, and the older of it. */
const BLOOM: readonly [Ink, Ink] = [0xffe04a, 0xf0a020];
/** A broad crown that is in bloom: yellow all over, its green showing between the clusters. */
function flowering(stage: Stage, tree: Tree, x: number, y: number, dots: Dot[]) {
  const leaves: Dot[] = [];
  broad(stage, tree, x, y, leaves);
  for (const [px, py, glyph, ink] of leaves) {
    const [col, row] = [Math.floor(px / stage.wide), Math.floor(py / stage.tall)];
    const cluster = noise((px - x) * 0.9 + tree.own * 9, (py - y) * 0.9, 74);
    const grain = stage.grain(col, row, 75);
    if (cluster + 0.4 * (grain - 0.5) < 0.36) dots.push([px, py, glyph, ink]);
    else {
      const lit = clamp(0.5 - (0.35 * (px - x) + 0.4 * (py - y)) / tree.reach + 0.5 * (grain - 0.5)); // prettier-ignore
      dots.push([px, py, glyph === '*' ? '*' : '%@&8#'[Math.floor(grain * 5)]!, mix(BLOOM[1], BLOOM[0], lit)]); // prettier-ignore
    }
  }
}

const CROWNS = { palms: palm, broad, flowering };

/** Puts it there with a margin that keeps it apart: over all else unless it is down. */
function put(stage: Stage, dots: readonly Dot[], on: number) {
  const cells = dots.map(([x, y, glyph, ink]) => [Math.floor(x / stage.wide), Math.floor(y / stage.tall), glyph, ink] as const); // prettier-ignore
  for (const [col, row] of cells)
    for (let side = -1; side <= 1; side++) stage.clear(col + side, row, on);
  for (const [col, row, glyph, ink] of cells) stage.set(col, row, glyph, ink, on);
}

export const trees: Act<'trees'> = (stage, { spots, of, winds = AIR, falls }, time, seed) => {
  const { wide, tall } = stage;
  const reach = CROWN[of];
  const blows = windAt(winds, time);
  const hard = Math.hypot(...blows);
  // While the wind turns, fronts still come the old way and already the new one.
  const fronts = blowing(winds, time).map(({ wind, strength }) => ({ strength, front: frontsOf(stage, wind) })); // prettier-ignore
  // Those further up the screen first, so the nearer ones stand before them.
  const places = spots.map((at, n) => [n, ...stage.spot(at)] as const).sort((a, b) => a[2] - b[2]);
  for (const [n, x, y] of places) {
    if (!stage.sees(x, y, reach * (TRUNK + 1.6))) continue;
    const own = seed * 64 + n;
    const falling = falls && n < falls.count ? time - falls.from - n * falls.every : -1;
    // The way it falls is the way the wind blew then.
    const [windX, windY] = falling > 0 ? windAt(winds, time - falling) : blows;
    const down = clamp(falling / FALLS) ** 2;
    const gust = Math.max(...fronts.map(({ strength, front }) => front(Math.floor(x / wide), Math.floor(y / tall)) * clamp(strength / (hard || 1)))); // prettier-ignore
    const sway = 0.12 * Math.sin(stage.time * (1.6 + 2 * hard) + own * 1.7);
    // On the ground only its leaves still stir.
    const bent = down < 1 ? clamp(0.55 + 0.45 * gust + sway) : 0.7 + 0.12 * gust + 0.3 * sway;
    const wind = [windX * bent, windY * bent] as const;
    const length = Math.hypot(windX, windY) || 1;
    const lean = down
      ? reach * TRUNK * (0.4 * (1 - down) + down)
      : reach * TRUNK * 0.4 * bent * hard;
    const [toX, toY] = [x + (windX / length) * lean, y + (windY / length) * lean];
    const dots: Dot[] = [];
    if (falling > 0)
      // Its roots come up with a clod of earth.
      for (let i = -1; i <= 1; i++)
        dots.push([x + i * wide, y, i ? '%' : '@', i ? EARTH : dimmed(BARK, 0.2)]);
    const trunk = leanOf(toX - x, toY - y) === '|' ? 'H' : '#';
    along(
      stage,
      lean,
      (s) => [x + (toX - x) * s, y + (toY - y) * s, trunk, mix(BARK, EARTH, 0.6 * (1 - s))],
      dots,
    );
    CROWNS[of](stage, { x, y, reach, own, wind, stands: 1 - down }, toX, toY, dots);
    put(stage, dots, falling > 0 ? 0 : On.over);
    // Twigs and leaves fly up where it strikes the ground.
    const since = falling - FALLS;
    if (since > 0 && since < 0.9)
      for (let i = 0; i < 18; i++) {
        const turn = (i / 18) * 2 * Math.PI + own;
        const out = reach * (0.9 + since * (0.8 + stage.dice(i, 14)));
        stage.mark(toX + Math.cos(turn) * out, toY + Math.sin(turn) * out, "*%'"[i % 3]!, dimmed(0xc8d878, since * 0.8)); // prettier-ignore
      }
  }
};
