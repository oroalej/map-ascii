/**
 * Dogs and cats, birds and chickens.
 */
import { SIZES } from '../../characters';
import { BIRD_SPECIES, BIRD_SPECIES_ORDER, BirdPose, type BirdSpecies } from '../../life/birds';
import { CellBit } from '../../life/config';
import type { VisibleAgent } from '../../life/simulate';
import { Flag } from '../../shaders/drawings/agents';
import { coatOf, type Fowl } from '../../touch/brood';
import { artStamp, type FigureName, FLOCKING } from '../stamps';
import { SPRAY, TALL } from './figures';
import { beat, HALT, idOf, ownOf, restOf, whim } from './known';
import { add, count } from './list';
import { CREAM, vivid } from './looks';
import type { Pen } from './pen';
import { figure, mark } from './stamp';
import { drip, ripple } from './water';
import { damp } from './wear';

/** What a dog or a cat may have patches of; one in four is all one color. */
const COATS = [0x6b5140, 0xece4d4, 0xb98a5a];

/** The drawing of a dog for each `flap`: a foot ahead, the other one, and in between. */
const GAIT = [0, 2, 1, 1];

/** How many of their drawings a second a cat that grooms goes through, and one that purrs. */
const PET_RATES: Partial<Record<NonNullable<VisibleAgent['rest']>, number>> = {
  groom: 1.6,
  purr: 3,
};

/** The color their eyes shine in. */
const EYES = { cat: 0xd2ff6e, dog: 0xffdf8c };

/** Wings down, half way, up and half way again. */
export const WINGS = [0, 1, 2, 1];

/**
 * Bodies and heads of a flock that is fed (wildlife/flock.ts): blues and grays with a green or violet
 * sheen on their necks, and a white or a brown one among them.
 */
const PLUMES = [
  [0x6a8fe0, 0x48dca0],
  [0x5877cc, 0xbd96ff],
  [0x8aa6e4, 0x48dca0],
  [0x6086d4, 0x5fd8d0],
  [0x7c98d8, 0xbd96ff],
  [0x6a8fe0, 0x5fd8d0],
  [0xf4f4ec, 0xffe9d0],
  [0xc07848, 0xf0c49c],
] as const;

/** Those that have a way of their own of standing around. */
const SITS: Partial<Record<BirdSpecies, FigureName>> = {
  pigeon: 'pigeon-sits',
  egret: 'egret-sits',
  duck: 'duck-sits',
};

/** A rooster's golden hackles, and every chicken's comb. */
const FOWL = { hackles: 0xf0b040, comb: 0xff4436 } as const;

/** Steps a second of an egret that walks, and drawings of a bat, or a bird that beats its wings hard. */
const STALK = 2.4,
  FLUTTER = 10;

/** The way from a place to the middle of the visitor's flashlight, canvas px, if that lights it. */
function litFrom(pen: Pen, x: number, y: number): [number, number] | undefined {
  const { light } = pen.frame;
  if (!light || light.strength < 0.5) return;
  const [dx, dy] = [light.at[0] - x, light.at[1] - y];
  return Math.hypot(dx, dy) < light.reach ? [dx, dy] : undefined;
}

/** A dog trots, then stands wagging its tail, sits and lies down; a cat grooms and curls up. */
export function pet(pen: Pen, agent: VisibleAgent, name: 'dog' | 'cat', x: number, y: number) {
  const { box, size, time } = pen;
  const { flap } = agent;
  const id = idOf(agent);
  pen.soaked = agent.soaked ?? 0;
  const paint = damp(pen, pen.paintOf(agent.paint));
  const own = ownOf(id, 21);
  const rest = restOf(agent, time);
  const does = agent.rest;
  const stares = does === 'stare' || does === 'hop';
  const lit = (stares || (name === 'dog' && does !== 'purr')) && litFrom(pen, x, y);
  // One that keeps still looks into the light.
  if (lit && does && Math.hypot(...lit) > 2 * box[0]) [pen.fx, pen.fy] = lit;
  const [dog, left] = [name === 'dog', pen.fx < 0 ? 1 : 0];
  let pose: FigureName = name;
  let step = dog && !size ? GAIT[flap & 3]! : flap;
  const shake = agent.shakes && time ? beat(pen, agent, 7) : undefined;
  if (stares) {
    step = 0;
    if (does === 'hop' && size < SIZES.length) y -= box[1];
  } else if (does && shake !== undefined) step = 3 + (shake & 1);
  else if (does && (does !== 'groom' || !dog))
    [pose, step] =
      does === 'sniff'
        ? [name, dog ? 1 : 0]
        : [
            `${name}-${does}` as FigureName,
            PET_RATES[does] ? beat(pen, agent, PET_RATES[does]) : +(whim(pen, agent, 1.2) < 0.2),
          ];
  else if (rest > HALT) {
    // The simulation says when a dog lies down (2) and a cat grooms (3).
    if (dog ? flap === 2 || rest > 40 : flap !== 3 && rest > 8 + 15 * own)
      [pose, step] = [`${name}-lie`, +(whim(pen, agent, 1.2) < 0.2)];
    else if (!dog)
      [pose, step] =
        flap === 3 ? ['cat-groom', beat(pen, agent, 1.6)] : ['cat-sit', beat(pen, agent, 0.7)];
    else if (rest > 3 + 8 * own) [pose, step] = ['dog-sit', +(whim(pen, agent, 0.8) < 0.35)];
    else step = whim(pen, agent, 0.5) < 0.7 ? 3 + (beat(pen, agent, 5) & 1) : 1;
  }
  // One above the other where the head is at its side, as in most of the drawings.
  if (lit) pen.eyes = pose !== name || Math.abs(pen.fx) > 2 * Math.abs(pen.fy) ? ':' : '"';
  const [accent, crown] = [lit ? EYES[name] : CREAM, damp(pen, COATS[(own * 4) | 0] ?? paint)];
  const first = count;
  pen.casting = { height: TALL[name] };
  figure(pen, pose, step, x, y, paint, accent, pose === name ? 0 : left, crown);
  pen.eyes = undefined;
  pen.soaked = 0;
  ripple(pen, agent, id, first, x, y, flap);
  drip(pen, agent, 0, x, y, first);
  if (shake === undefined) return;
  // The rain flies off to one side and then the other.
  for (let i = 0; i < 4; i++) {
    const aside = (0.4 / pen.wide + 1 + 0.6 * i) * (shake & 1 ? 1 : -1);
    mark(
      pen,
      "'.,:"[(shake + i) & 3]!,
      x + aside * box[0],
      y + ((i & 1) - 0.5) * box[1],
      SPRAY.color,
    );
  }
}

export function birdLook(pen: Pen, agent: VisibleAgent, x: number, y: number) {
  const { size, time } = pen;
  const { species, pose } = agent.bird ?? { species: 'maya', pose: agent.flap };
  const at = Math.max(0, BIRD_SPECIES_ORDER.indexOf(species)) * 6;
  const { flap } = BIRD_SPECIES[species];
  // Down to a mark, the margin round an egret would wipe out the animal it goes with, and that
  // round a bat, or a pigeon among others that peck, those it is with. That of an egret that flies
  // off a back is wider, and would sooner.
  const { flees, flutters, afoot, head, mark: flocking } = agent.bird ?? {};
  if (flocking) {
    const { glyph, color } = flocking;
    const looks = size < 2 ? FLOCKING[glyph] : undefined;
    if (!looks) return mark(pen, glyph, x, y, color, true);
    const look = agent.flap % looks.length;
    const draw = () => artStamp(looks[look]!.map((row) => [row, row.replace(/\S/g, 'G')]));
    pen.flags |= Flag.bare;
    add(pen, `flocking${glyph}${look}`, draw, x, y, color, color, color);
    return;
  }
  const leaves = species === 'egret' && (flees || flutters);
  const close =
    species === 'bat' ||
    head !== undefined ||
    leaves ||
    (species === 'egret' && pose === BirdPose.perched);
  if (close && size > (head === undefined ? +!leaves : -1)) pen.flags |= Flag.bare;
  let name: FigureName = species === 'duck' ? 'pigeon' : species;
  let step: number = pose;
  if (pose === BirdPose.perched) {
    name = SITS[species] ?? 'maya-sits';
    // It stands, and at times it turns its head, pecks or preens.
    const does = whim(pen, agent, flap * 0.4);
    step = does > 0.45 ? 0 : does > 0.3 ? 1 : does > 0.1 ? 2 : 3;
    // An egret draws in its neck at each step, but for one that is carried.
    if (species === 'egret' && !pen.riding && time && restOf(agent, time) < HALT)
      step = beat(pen, agent, STALK) & 1;
    // From further away it is a mark, and another one with its head down.
    if (head !== undefined) step = size > 1 ? +(head === 2) : head;
    if (afoot) pen.flags = (pen.flags & ~CellBit.bird) | CellBit.person;
  } else if (time && (species === 'bat' || flutters))
    step = WINGS[beat(pen, agent, size > 2 ? FLUTTER / 3 : FLUTTER) & 3]!;
  else if (time && idOf(agent) !== undefined)
    // Between beats it glides, the longer the slower its wings. Down to a mark, where each beat is
    // another character, it glides more and beats slower, or it would only flicker.
    step =
      whim(pen, agent, 0.5) < (size > 2 ? 0.5 : 0.15) + 0.5 / flap
        ? 0
        : WINGS[beat(pen, agent, Math.min(size > 2 ? 3 : 6, flap * 1.5)) & 3]!;
  const [body, neck] =
    head === undefined
      ? [vivid(pen.feathers, at), vivid(pen.feathers, at + 3)]
      : PLUMES[Math.floor(ownOf(idOf(agent), 30) * PLUMES.length)]!;
  pen.casting = {
    height: TALL.bird,
    up: pose === BirdPose.perched ? 0 : flutters ? TALL.flutters : TALL.flies,
  };
  figure(pen, name, step, x, y, body, neck);
}

/** A chicken beside a house (touch/chickens.ts), turned the way it faces. */
export function fowlLook(pen: Pen, agent: VisibleAgent, { who, does }: Fowl, x: number, y: number) {
  let name: FigureName = who,
    step = 0;
  if (who === 'chick') {
    if (does === 'walks') step = beat(pen, agent, 4);
    else if (does !== 'sleeps') step = +(whim(pen, agent, 1.5) < 0.4);
  }
  // Its head bobs as it walks, and it scratches with one foot and the other: steps of its own.
  else if (does === 'walks') step = 1 + (beat(pen, agent, 4) & 1);
  else if (does === 'scratches')
    step = whim(pen, agent, 0.5) < 0.6 ? 3 + (beat(pen, agent, 6) & 1) : 0;
  // It looks up between pecks, and now and then a rooster lifts its head in the night to listen.
  else if (does === 'pecks' && whim(pen, agent, 2.5) > 0.45) name = `${who}-pecks`;
  else if (does === 'sleeps' && (who === 'hen' || whim(pen, agent, 0.25) > 0.12))
    name = `${who}-sleeps`;
  else if (does === 'crows' && who === 'rooster')
    [name, step] = ['rooster-crows', beat(pen, agent, 6)];
  else if (does === 'bathes')
    [name, step] = beat(pen, agent, 3) & 1 ? ['hen-flaps', 1] : ['hen-sleeps', 0]; // prettier-ignore
  else if (does === 'flaps' && who === 'hen')
    [name, step] = ['hen-flaps', beat(pen, agent, FLUTTER)];
  // A rooster is never under his hens, nor a chick under hers from close by: it clears no ground
  // round itself, so she stays whole. Further apart than so many rows, none of them touch.
  // Up in the air she is over him.
  pen.nearer = who === 'rooster' ? 10 : does === 'flaps' ? 20 : who === 'chick' && pen.size < 2 ? 6 : 0; // prettier-ignore
  if (who === 'chick') pen.flags |= Flag.bare;
  pen.casting = { height: TALL[who], up: does === 'flaps' ? TALL.flutters : 0 };
  figure(pen, name, step, x, y, coatOf(who, idOf(agent)), FOWL.hackles, 0, FOWL.comb);
  pen.nearer = 0;
}
