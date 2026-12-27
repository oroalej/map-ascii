/** The rides of a carnival from straight above, each as large as it is and going round by itself. */
import { crew, hasShoulders } from '../../scenes/crafts';
import { dimmed, ease, leanOf, mix, On, type Ink, type Stage } from '../../scenes/stage';
import { disc, fill, lineOf, outOf, put, type Mark, type Place } from './place';

export const RIDES = {
  red: 0xff4b3e,
  gold: 0xffc43a,
  cream: 0xfff0cf,
  teal: 0x2fd8c0,
  pink: 0xff74b8,
  blue: 0x4b9bff,
  green: 0x6fdc5a,
  steel: 0x9fb0c4,
  violet: 0xb070ff,
} as const satisfies Record<string, Ink>;
const { red, gold, cream, teal, pink, blue, green, steel, violet } = RIDES;
const { PI, cos, sin, hypot, floor, max } = Math;
const TURN = 2 * PI;

/** How a ride goes just now. */
export type Going = {
  /** Its own seconds, which a click makes run faster for a while. */
  time: number;
  /** How much faster, 0-1. */
  rush: number;
  /** How dark it is, 0-1. */
  night: number;
  /** Nobody sits in it: the carnival is shut. */
  empty: boolean;
};
type Draws = (
  stage: Stage,
  place: Place,
  half: readonly [number, number],
  going: Going,
  seed: number,
) => void;

/** What shines, and is as bright as its light by night. */
const lit = (night: number) => (night > 0.3 ? On.lit : 0);
/** So many parts of a circle, or half as many once they would be too thin to tell apart. */
const parts = (stage: Stage, radius: number, most: number) => {
  let n = most;
  while (n > 4 && (TURN * radius) / n < 2.6 * stage.wide) n -= n > 8 ? 4 : 2;
  return n;
};
/** The way a canopy's ribs run at a place under it: out from its middle. */
const ribOf = ({ cos: c, sin: s }: Place, u: number, v: number) =>
  leanOf(u * c - v * s, u * s + v * c);
/** Bulbs along a circle: every third shines, and the next one next. */
function bulbs(
  stage: Stage,
  place: Place,
  radius: number,
  each: number,
  { time, night, rush }: Going,
  inks: readonly Ink[],
) {
  const count = max(6, Math.round((TURN * radius) / max(each, 2 * stage.wide)));
  const step = floor(time * 2.5);
  for (let i = 0; i < count; i++) {
    const at = (i / count) * TURN;
    const on = (((i - step) % 3) + 3) % 3 === 0;
    const ink = inks[i % inks.length]!;
    const [x, y] = outOf(place, cos(at) * radius, sin(at) * radius);
    stage.mark(x, y, '*', on ? mix(ink, 0xffffff, 0.5 + 0.4 * rush) : dimmed(ink, 0.35), lit(night)); // prettier-ignore
  }
}
const SHIRTS: readonly Ink[] = [0xffd9b0, 0xffffff, 0xffc0d8, 0xbfe0ff],
  HAIR: Ink = 0xd09060;
/** The `n`th of those on a ride; from further off no more than a head, in `ink` as `pale` as that. */
function rider(
  stage: Stage,
  place: Place,
  u: number,
  v: number,
  n: number,
  ink: Ink,
  pale: number,
  night: number,
) {
  if (!hasShoulders(stage)) return put(stage, place, u, v, ['@', mix(ink, 0xffffff, pale), lit(night)]); // prettier-ignore
  const [x, y] = outOf(place, u, v);
  crew(stage, { x, y, angle: 0 }, 0, 0, SHIRTS[n & 3]!, HAIR, lit(night));
}
/** What a ride's lamps throw on the ground round it. */
const shine = (stage: Stage, { x, y }: Place, reach: number, ink: Ink, { night, rush }: Going) => {
  if (night > 0.05) stage.glow(x, y, reach, ink, night * (1.1 + 0.5 * rush));
};

const HORSES: readonly Ink[] = [cream, 0xd98f5a, pink, 0xf4f7ff, gold];
/** Its striped canopy turns, and the horses look out from under its rim. */
export const carousel: Draws = (stage, place, [radius], going) => {
  const { time, night } = going;
  const turn = -time * 0.45;
  shine(stage, place, radius * 1.9, 0xffb050, going);
  const canopy = radius * 0.74;
  const stripes = parts(stage, canopy, 12);
  fill(stage, place, [radius, radius], (u, v) => {
    const r = hypot(u, v);
    if (r > radius) return undefined;
    if (r > canopy) return [stage.wide < 1.2 ? '.' : ':', 0x7a5a40];
    if (r < canopy * 0.16) return ['@', gold, lit(night)];
    const part = floor((((Math.atan2(v, u) - turn) / TURN) % 1 + 1) * stripes); // prettier-ignore
    return part & 1 ? ['#', red, lit(night)] : [ribOf(place, u, v), cream, lit(night)];
  });
  const herd = parts(stage, radius * 0.88, 10);
  for (let i = 0; i < herd; i++) {
    const at = turn + (i / herd) * TURN;
    const r = radius * 0.89;
    const ink = HORSES[i % HORSES.length]!;
    const nose = 0.95 / r;
    const step = (a: number) => [cos(a) * r, sin(a) * r] as const;
    if (stage.wide < 1.2) lineOf(stage, place, step(at + nose), step(at), ink, { glyph: '#' });
    put(stage, place, ...step(at - nose), ['o', mix(ink, 0xffffff, 0.35)]);
  }
  bulbs(stage, place, radius, 1.6, going, [gold, red]);
};

const CABINS: readonly Ink[] = [red, gold, teal, pink];
/** How far a wheel's shadow lies from it, for each meter of its height. */
const LEANS = 0.6;
/**
 * A wheel on its edge: from above a narrow frame with the cabins that go along it, those on top one
 * way and those below the other. The sun lays all of it out on the ground beside it, and by night
 * its own lamps do.
 */
export const wheel: Draws = (stage, place, [half, long], going) => {
  const { time, night, rush } = going;
  const turn = time * 0.3;
  const radius = long - 1.2;
  shine(stage, place, long * 1.35, 0x8fd8ff, going);
  const on = lit(night);
  const lies = (a: number, r = 1) =>
    [half + (1 + sin(a) * r) * radius * LEANS, cos(a) * r * radius] as const;
  const shade = night > 0.3 ? 0x58b4e0 : 0x9cb4dc;
  const cabins = stage.wide < 1.7 ? 12 : 8;
  const spokes = stage.wide < 2.6 ? 6 : 4;
  for (let i = 0; i < spokes; i++)
    lineOf(stage, place, lies(0, 0), lies(turn + (i / spokes) * TURN), dimmed(shade, 0.25), { on });
  const rim = 28;
  const step = floor(time * 2.5);
  for (let i = 0; i < rim; i++) {
    const runs = night > 0.3 && (((i - step) % 4) + 4) % 4 === 0;
    lineOf(stage, place, lies((i / rim) * TURN), lies(((i + 1) / rim) * TURN), runs ? mix(shade, 0xffffff, 0.5) : shade, { on }); // prettier-ignore
  }
  for (let i = 0; i < cabins; i++)
    put(stage, place, ...lies(turn + (i / cabins) * TURN), ['o', mix(CABINS[i % 4]!, shade, night > 0.3 ? 0.1 : 0.45), on]); // prettier-ignore
  put(stage, place, ...lies(0, 0), ['@', shade, on]);
  const wide = max(1.3, stage.wide);
  for (const side of [-1, 1])
    lineOf(stage, place, [side * wide, -radius], [side * wide, radius], night > 0.3 ? mix(steel, 0xffffff, 0.3 + 0.4 * rush) : steel, { on }); // prettier-ignore
  // Those that are below first: the others hide them.
  for (const above of [false, true])
    for (let i = 0; i < cabins; i++) {
      const a = turn + (i / cabins) * TURN;
      if (sin(a) > 0 !== above) continue;
      const ink = CABINS[i % CABINS.length]!;
      const v = cos(a) * radius;
      const mark: Mark = [above ? '#' : '=', above ? ink : dimmed(ink, 0.55), on];
      if (stage.wide < 1.2)
        lineOf(stage, place, [-0.9, v], [0.9, v], mark[1], { glyph: mark[0], on }); // prettier-ignore
      else put(stage, place, 0, v, mark);
    }
  put(stage, place, 0, 0, ['@', cream, on]);
};

/** A small canopy on a mast turns, and the seats fly out from it on their chains. */
export const swings: Draws = (stage, place, [radius], going) => {
  const { time, night, rush, empty } = going;
  const turn = time * 0.8;
  shine(stage, place, radius * 1.8, 0x7fa8ff, going);
  const canopy = radius * 0.36;
  const seats = parts(stage, radius * 0.8, 14);
  for (let i = 0; i < seats; i++) {
    const a = turn + (i / seats) * TURN;
    // Two rings of them, and faster is farther out.
    const out = radius * (0.74 + 0.1 * (i & 1) + 0.16 * rush + 0.02 * sin(time * 1.7 + i));
    const at = (r: number, late = 0) => [cos(a - late) * r, sin(a - late) * r] as const;
    lineOf(stage, place, at(canopy), at(out - 0.5, 0.05), 0x707f96);
    const ink = [red, gold, teal, pink][i % 4]!;
    if (stage.wide < 1.2) put(stage, place, ...at(out, 1 / out), ['#', ink]);
    if (empty) put(stage, place, ...at(out), ['-', mix(ink, 0xffffff, 0.25), lit(night)]);
    else rider(stage, place, ...at(out), i, ink, 0.25, night);
  }
  const stripes = parts(stage, canopy, 8);
  fill(stage, place, [canopy, canopy], (u, v) => {
    const r = hypot(u, v);
    if (r > canopy) return undefined;
    if (r < stage.wide * 0.8) return ['@', cream, lit(night)];
    const part = floor((((Math.atan2(v, u) - turn) / TURN) % 1 + 1) * stripes); // prettier-ignore
    return part & 1 ? ['#', blue, lit(night)] : [ribOf(place, u, v), gold, lit(night)];
  });
};

/** Thick arms turn about a hub, go up and down, and at the end of each a round car spins. */
export const octopus: Draws = (stage, place, [radius], going) => {
  const { time, night, empty } = going;
  const turn = -time * 0.5;
  shine(stage, place, radius * 1.8, 0xd070ff, going);
  const arms = 6;
  for (let i = 0; i < arms; i++) {
    const a = turn + (i / arms) * TURN;
    // An arm that goes up looks shorter from above, and nearer.
    const up = 0.5 + 0.5 * sin(time * 1.3 + i * 2.1);
    const out = radius * (0.82 - 0.12 * up);
    const [u, v] = [cos(a) * out, sin(a) * out];
    const ink = mix(violet, 0xffffff, 0.4 * up);
    for (const side of stage.wide < 1.2 ? [-0.35, 0.35] : [0])
      lineOf(stage, place, [-sin(a) * side, cos(a) * side], [u, v], ink, { glyph: '#' });
    const car = TUBS[i % TUBS.length]!;
    disc(stage, place, u, v, radius * 0.19, ['0', car, lit(night)]);
    // Those in it sit on one side, so one sees it spin.
    const spin = time * 3 + i;
    if (!empty) rider(stage, place, u + cos(spin) * 0.7, v + sin(spin) * 0.7, i, car, 0.75, night);
  }
  disc(stage, place, 0, 0, radius * 0.2, ['#', violet, lit(night)]);
  put(stage, place, 0, 0, ['@', cream, lit(night)]);
};
const TUBS: readonly Ink[] = [gold, pink, green];

const HULL: Ink = 0xe08a3c;
/** A boat hung from its middle swings to one end and back, and is shortest where it is highest. */
export const ship: Draws = (stage, place, [long, half], going) => {
  const { time, night, rush, empty } = going;
  shine(stage, place, long * 1.4, 0xffa050, going);
  const on = lit(night);
  const swing = (0.75 + 0.3 * rush) * sin(time * 1.25);
  const [x, y] = outOf(place, long * 0.5 * sin(swing), 0);
  const reach = long * 0.86 * (0.66 + 0.34 * cos(swing));
  // Three rows of characters at least, or it has no sides.
  const broad = max(half * 0.8, stage.tall * 1.5);
  // The axle it hangs from, and the frame that stands on both sides of it.
  for (const end of [-1, 1]) {
    const v = end * (broad + stage.tall * 0.6);
    lineOf(stage, place, [-long * 0.24, v], [long * 0.24, v], steel, { glyph: '=', on });
    lineOf(stage, place, [0, 0], [0, v], steel, { glyph: '|', on });
    put(stage, place, 0, v, ['*', gold, on]);
  }
  const busts = hasShoulders(stage);
  const line = max(1.5, (busts ? 4 : 2) * stage.wide);
  fill(stage, { ...place, x, y }, [reach, broad], (u, v) => {
    const far = Math.abs(u) / reach;
    const side = broad * (1 - far ** 3.2);
    const off = Math.abs(v);
    if (off > side) return undefined;
    if (far > 0.84) return [u < 0 ? '<' : '>', gold, on];
    if (off > side - stage.tall)
      return [far > 0.62 ? leanOf(1, u * v < 0 ? 1 : -1) : '=', HULL, on];
    if (Math.abs(u) < stage.wide) return ['@', cream, on];
    // Their benches, across it.
    const bench = floor((u + reach) / line);
    const seat = floor((u + reach - bench * line) / stage.wide);
    const shirt = SHIRTS[(bench * 5 + (v > 0 ? 2 : 0)) & 3]!;
    if (empty || seat > (busts ? 2 : 0)) return ['|', dimmed(HULL, 0.4)];
    return busts && seat !== 1 ? ['8', dimmed(shirt, seat ? 0.3 : 0.1), on] : [busts ? '@' : 'o', busts ? HAIR : shirt, on]; // prettier-ignore
  });
};

/** A track that leads back to where it begins, and a train with a face on it: a caterpillar. */
export const coaster: Draws = (stage, place, [half, long], going) => {
  const { time, night } = going;
  shine(stage, place, long * 1.4, 0x90ff70, going);
  const [a, b] = [half - 0.8, long - 1];
  // Drawn in at its waist, so it is no wheel.
  const track = (t: number) => [a * cos(t) * (0.62 + 0.38 * sin(t) ** 2), b * sin(t)] as const;
  const steps = Math.ceil((9 * long) / stage.wide);
  for (let i = 0; i < steps; i++) {
    const t = (i / steps) * TURN;
    const [x0, y0] = outOf(place, ...track(t)),
      [x1, y1] = outOf(place, ...track(t + 0.05));
    const lean = leanOf(x1 - x0, y1 - y0);
    const ink = floor(t * 7) & 1 ? 0xd4e0f0 : 0x8296b4;
    // Two rails, and the ties between them.
    stage.mark(x0, y0, lean === '-' ? '=' : lean === '|' ? 'H' : lean, ink, lit(night));
    if (stage.wide < 2.2 && lean !== '-' && lean !== '|') stage.mark(x0 + stage.wide, y0, lean, ink, lit(night)); // prettier-ignore
  }
  // Slower where it climbs, and faster where it falls.
  const at = time * 0.55;
  const lead = at + 0.35 * sin(at);
  const cars = 8;
  for (let i = cars - 1; i >= 0; i--) {
    const [u, v] = track(lead - i * (1.7 / long));
    disc(stage, place, u, v, i ? 0.95 : 1.25, [i ? '0' : '@', i ? (i & 1 ? green : gold) : red, lit(night)]); // prettier-ignore
  }
};

/** How a car goes to and fro between two walls: 0-1 and back. */
const between = (way: number) => 1 - Math.abs((((way % 2) + 2) % 2) - 1);
const CARS: readonly Ink[] = [red, gold, blue, green, pink, teal, cream];
/** A floor with a rail round it, and cars that go straight on until they hit something. */
export const bumpers: Draws = (stage, place, [half, long], going, seed) => {
  const { time, night, rush, empty } = going;
  shine(stage, place, hypot(half, long) * 1.2, 0x60d8ff, going);
  const each = 2.6;
  fill(stage, place, [half, long], (u, v) => {
    const edge = Math.min(half - Math.abs(u), long - Math.abs(v));
    if (edge < stage.wide * 0.9) {
      const at = floor((Math.abs(u) > half - stage.wide ? v : u) / max(1.2, stage.wide));
      const on = ((at + floor(time * 2.5)) % 3 + 3) % 3 === 0; // prettier-ignore
      return ['#', on ? mix(pink, 0xffffff, 0.5 + 0.4 * rush) : dimmed(pink, 0.3), lit(night)];
    }
    const checks = (floor((u + half) / each) + floor((v + long) / each)) & 1;
    return [checks ? ':' : '.', checks ? 0x66829e : 0x34465a];
  });
  const count = stage.wide < 2.5 ? 9 : 4;
  const [a, b] = [half - 1.9, long - 1.9];
  const all = Array.from({ length: count }, (_, i) => {
    const [fast, slow] = [0.9 + 0.7 * stage.dice(i, seed), 0.8 + 0.7 * stage.dice(i, seed + 1)];
    return {
      u: a * (2 * between((time * fast * 1.6) / a + stage.dice(i, seed + 2) * 2) - 1),
      v: b * (2 * between((time * slow * 1.6) / b + stage.dice(i, seed + 3) * 2) - 1),
    };
  });
  all.forEach(({ u, v }, i) => {
    const ink = CARS[i % CARS.length]!;
    disc(stage, place, u, v, 1.15, ['#', ink, lit(night)]);
    if (!empty) rider(stage, place, u, v, i, ink, 0.6, night);
  });
  // Where two of them meet it sparks.
  for (let i = 0; i < count; i++)
    for (let k = i + 1; k < count; k++) {
      const [one, other] = [all[i]!, all[k]!];
      if (hypot(one.u - other.u, one.v - other.v) > 2.3) continue;
      const [u, v] = [(one.u + other.u) / 2, (one.v + other.v) / 2];
      put(stage, place, u, v, ['*', 0xffffff, On.lit]);
      stage.glow(...outOf(place, u, v), 4, 0xa0e0ff, 0.4 * ease(2.3, 1, hypot(one.u - other.u, one.v - other.v))); // prettier-ignore
    }
};
