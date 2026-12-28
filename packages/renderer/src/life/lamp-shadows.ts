/**
 * How much light of each lamp comes to a place by night, from where, and who throws a shadow in it
 * (drawings/light-field.ts, drawings/lamp-shadows.ts). One rule for every light and for all that stands
 * in it, as it is in real life:
 *
 * - a lamp `high` m up gives `groundLight` (light-sources.ts) `far` m from its foot;
 * - what is `tall` m, so far from that lamp, has a shadow that ends far × tall ÷ (high − tall) behind it,
 *   `thrown`; one that is as tall as the lamp hangs has none that ends, but where the light does;
 * - a shadow has lost the light of one lamp and keeps that of all the others, so it is as dark as the
 *   share that is gone, `darkOf`.
 *
 * All of it is in m from the canvas's corner, and in lux. `comesGlsl` (shaders/drawings/light-field.ts)
 * says the same to the shaders.
 */
import { TOP } from '../drawings/board-top';
import { AROUND, LEAST, SOURCES, stageLux, WALL_LIGHT } from './light-sources';
import { smoothstep } from './sky';

/** How a light shines. */
export const Form = {
  /** All round, from one point. */
  round: 0,
  /** From a flat face, a screen or a row of windows, before it: the less, the more from the side. */
  panel: 1,
  /** In a beam that widens. */
  beam: 2,
  /** A line of flames, to both sides. */
  line: 3,
  /** Out of the walls of a house, all round. */
  house: 4,
  /** What comes from everywhere, as a whole installation's light does, so nobody has a shadow of it. */
  soft: 5,
  /** The moon: so far away that all shadows lie the same way. Only for shadows. */
  moon: 6,
  /** One on the season's stage, whose light is drawn already: `candela` is how bright it looks, 0-1. Only for shadows. */
  stage: 7,
  /** The floodlights along an edge of a billboard, each a beam that is aimed down and back at its tarp, which they stand `before`. */
  flood: 8,
} as const;
export type Form = (typeof Form)[keyof typeof Form];

export const LAMP_SHADE = {
  /** Each throws at most so many: more than there ever are that anybody could see. */
  each: 8,
  /** Of the light at somebody's feet a lamp has to give so much, or their shadow is too faint to be seen. */
  share: 0.025,
  /** A light fades over the last part of how far it is followed, as a share of that. */
  fades: 0.8,
} as const;

/** A lamp that is aimed still gives so much of its strength to all that is before it, so wide, m a m: by the least that car makers are held to. */
export const SPILL = { share: 0.05, widens: 1.2 } as const;

/**
 * Floodlights along the upper edge of a billboard (billboards/lamps.ts). `beam`: they are the fainter the farther
 * from their middle, by the cosine of that angle to so high a power: half at 37°, a tenth at 62°, as floods with a
 * wide beam are. So far over the edge they hang, m, and so thick is the steel box of a board, which counts as
 * solid. `closed`: of `packHeads`, that another board begins right over this one.
 */
export const FLOODS = { beam: 3, over: SOURCES.board.high, thick: 2 * TOP.deep, closed: 2 ** 23 } as const; // prettier-ignore
/** Where along an edge each lamp is, 0-1, in one number: how many, and 32 places for each; and if no light gets out over it. */
export const packHeads = (places: readonly number[], closed = false) =>
  places.reduce(
    (all, at, i) => all + Math.round(at * 31) * 2 ** (3 + 5 * i),
    places.length + (closed ? FLOODS.closed : 0),
  );
const headAt = (heads: number, i: number) => ((heads >> (3 + 5 * i)) & 31) / 31;

/** How dark a shadow is where `own` of the light is kept off and `all` of it, with that, would be there, lux. */
export const darkOf = (own: number, all: number): number =>
  (own / (Math.max(own, all) + AROUND)) * smoothstep(...LEAST, own);

/** From how dark on a shadow is seen: studies of the eye have it at about a tenth of the light. */
export const VISIBLE = 0.1;

/** A light of the night. */
export type Light = {
  form: Form;
  x: number;
  y: number;
  /** The way it shines, 1 long, or 0 and 0: all round. The way a house stands. */
  wayX: number;
  wayY: number;
  /** Half how wide it is across that way, and along it. */
  half: number;
  deep: number;
  /** How far it is followed, m, and how high up it is. */
  reach: number;
  high: number;
  /** How strong it is, candela; of a line of flames for each m of it, and of soft light 0-1. */
  candela: number;
  /** How large it is, m, which makes the edges of its shadows soft. */
  size: number;
  /**
   * A beam gets so much wider, m a m, and is aimed so far that what is nearer than this, m, gets less. Of a
   * building, 1 if all along its walls it is lit, as a shop, and 0 if one window is, the nearest. Floodlights
   * hang so far over the lower edge of their board, m, or 0 if nothing is in their way, and are aimed at it by
   * `near` m for each m down.
   */
  widens: number;
  near: number;
  /** How cool its color is, from the amber of a streetlight, 0, to white tubes, 1. */
  cool: number;
  /** Its light is colored, and put on the characters after whoever moves (screens/draw.ts): its colors at both ends. */
  wash: boolean;
  left: readonly number[];
  right: readonly number[];
  /** It comes out of a building, whose own walls don't stop it: so far as they may go on, m, or 0. */
  inside: number;
  /** Whoever is nearer to it than this, m, carries it. */
  own: number;
  /** Of floodlights: where along their board they are (`packHeads`), and how far before its front, m. */
  heads: number;
  before: number;
  /** It is a pair of headlights, `half` off the middle each, or the one of a motorcycle. */
  lamps: boolean;
};
const NONE = [0, 0, 0] as const;
export const DARK: Readonly<Light> = {
  ...{ left: NONE, right: NONE },
  ...{ form: Form.round, x: 0, y: 0, wayX: 0, wayY: 0, half: 0, deep: 0, reach: 0, high: 1 },
  ...{
    candela: 0,
    size: 0,
    widens: 0,
    near: 0,
    cool: 0,
    wash: false,
    inside: 0,
    own: 0,
    heads: 0,
    before: 0,
    lamps: false,
  },
};

/** How much of a light comes to a place, lux, from where, and how far that is. */
export type Ray = { light: number; fromX: number; fromY: number; far: number };

/**
 * How much of one floodlight of a row comes to a place `front` m before it and `side` m along from the middle of
 * its board, lux. Behind it that board is in the way, as thick as it is, but for what goes past its ends, over it
 * or under it: of the way there, so many m before it are over the lower edge, under the upper one and between its ends.
 */
function floodOf(
  { high, candela, widens, near, half, before, heads }: Light,
  front: number,
  side: number,
  along: number,
) {
  const place = half * (2 * along - 1);
  if (front < -before) {
    const from = Math.max(before, heads < FLOODS.closed ? (-front * FLOODS.over) / high : 0);
    const under = (-front * widens) / high;
    const beside = (-front * (half - Math.sign(side - place) * place)) / Math.max(Math.abs(side - place), 0.001); // prettier-ignore
    if (from < Math.min(before + FLOODS.thick, under, beside)) return 0;
  }
  const square = (side - place) ** 2 + front * front + high * high;
  const aimed = Math.max(0, high - near * front) / Math.sqrt(square);
  return (candela * high * aimed ** FLOODS.beam) / (square * Math.sqrt(square));
}

export function rayTo(light: Light, x: number, y: number, ray: Ray): Ray {
  ray.light = 0;
  const { form, wayX, wayY, half, deep, reach, high, candela, near } = light;
  const [dx, dy] = [x - light.x, y - light.y];
  const most = reach + half + deep;
  if (Math.abs(dx) > most || Math.abs(dy) > most) return ray;
  const front = dx * wayX + dy * wayY,
    side = dx * wayY - dy * wayX;
  if ((form === Form.panel || form === Form.beam) && front <= 0) return ray;
  if (form === Form.flood) {
    let [sum, most, along] = [0, 0, 0.5];
    for (let i = 0; i < (light.heads & 7); i++) {
      const at = headAt(light.heads, i);
      const lux = floodOf(light, front, side, at);
      sum += lux;
      if (lux > most) [most, along] = [lux, at];
    }
    const place = half * (2 * along - 1);
    ray.fromX = light.x + wayY * place;
    ray.fromY = light.y - wayX * place;
    ray.far = Math.hypot(x - ray.fromX, y - ray.fromY);
    ray.light = ray.far < reach ? sum * (1 - smoothstep(LAMP_SHADE.fades, 1, ray.far / reach)) : 0;
    return ray;
  }
  // From the nearest part of a wide one.
  const part = Math.max(-half, Math.min(half, side)),
    along = Math.max(-deep, Math.min(deep, front));
  ray.fromX = light.x + wayY * part + wayX * along;
  ray.fromY = light.y - wayX * part + wayY * along;
  const [ox, oy] = [x - ray.fromX, y - ray.fromY];
  const far = (ray.far = Math.sqrt(ox * ox + oy * oy));
  if (far >= reach) return ray;
  const left = 1 - smoothstep(LAMP_SHADE.fades, 1, far / reach);
  if (form === Form.soft) {
    ray.light = WALL_LIGHT * candela * (1 - far / reach);
    return ray;
  }
  if (form === Form.stage) {
    ray.light = stageLux(Math.min(1, candela * (1 - far / reach) ** 2));
    return ray;
  }
  const square = far * far + high * high;
  let lux: number;
  if (form === Form.panel) lux = (candela * front * high) / (square * (square + half * half));
  else if (form === Form.line)
    lux = ((2 * candela * high) / square) * (half / Math.sqrt(square + half * half));
  else lux = (candela * high) / (square * Math.sqrt(square));
  if (form === Form.beam) {
    const across = side / (Math.max(half, 0.3) + light.widens * front);
    const aside = side / (Math.max(half, 0.3) + SPILL.widens * front);
    let main = Math.max(0, 1 - across * across);
    if (near) main *= (far * far) / (far * far + near * near);
    lux *= main + SPILL.share * Math.max(0, 1 - aside * aside);
  }
  ray.light = lux * left;
  return ray;
}

/**
 * How far behind them the shadow of what is so `tall` ends, m, that is `far` from under a lamp so `high`;
 * Infinity: only where its light does. And how far behind it what hangs so high begins to have one.
 */
export const thrown = (far: number, high: number, tall: number): number =>
  tall >= high ? Infinity : (far * tall) / (high - tall);

/** One shadow of somebody: which of the lights it is of, and the how manieth of theirs. */
export type TellShade = (which: number, rank: number) => void;

const ray: Ray = { light: 0, fromX: 0, fromY: 0, far: 0 };
const [strongest, which] = [new Float64Array(LAMP_SHADE.each + 1), new Int32Array(LAMP_SHADE.each + 1)]; // prettier-ignore

/**
 * Tells `each` shadow of somebody at `x`, `y` whose lowest part is `low` m up, the darkest first: one of
 * every light that anybody can see one of. What hangs over a lamp has none of that one. They are `wide` m to
 * either side at most: a beam that shines on a part of them throws the shadow of that. Returns the light
 * there. With `first` it tells only those of the lights from there on, where the others give `known`.
 */
export function shadesOf(
  x: number,
  y: number,
  low: number,
  all: readonly Light[],
  count: number,
  each: TellShade,
  wide = 0,
  first = 0,
  known: number = AROUND,
): number {
  let [sum, found] = [known, 0];
  for (let i = first; i < count; i++) {
    const light = all[i]!;
    let lux = rayTo(light, x, y, ray).light;
    if (light.own && ray.far < light.own) continue;
    sum += lux;
    if (wide && light.form === Form.beam) {
      const { wayX, wayY } = light;
      const side = (x - light.x) * wayY - (y - light.y) * wayX;
      const by = Math.max(-wide, Math.min(wide, side));
      lux = rayTo(light, x - by * wayY, y + by * wayX, ray).light;
    }
    if (lux <= 0) continue;
    if (light.form === Form.soft || light.high <= low || lux < LEAST[0]) continue;
    // Right under a lamp; but before a lit wall a shadow falls, however near.
    if (ray.far < 0.05 && light.form !== Form.house) continue;
    let at = found;
    for (; at && strongest[at - 1]! < lux; at--) {
      strongest[at] = strongest[at - 1]!;
      which[at] = which[at - 1]!;
    }
    strongest[at] = lux;
    which[at] = i;
    if (found < LAMP_SHADE.each) found++;
  }
  for (let i = 0; i < found; i++) if (strongest[i]! > LAMP_SHADE.share * sum) each(which[i]!, i);
  return sum;
}
