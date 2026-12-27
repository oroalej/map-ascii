/**
 * Vehicles, boats and trains, and the boat that comes to the rescue.
 */
import { ASCII, WORKS } from '../../characters';
import { BirdPose } from '../../life/birds';
import { CellBit } from '../../life/config';
import { headlightLook, OUT_HEADS, PLAIN_HEADS } from '../../life/headlight-looks';
import { flashLit } from '../../life/lamps';
import type { RescueLook } from '../../life/rescue-boat';
import type { VisibleAgent } from '../../life/simulate';
import { hasTurnSignals } from '../../life/turn-signals';
import { lookOf } from '../../life/vehicle-plans';
import { type CraftType, Paint, PAINT_COUNT, VEHICLES } from '../../life/vehicles';
import { Flag } from '../../shaders/drawings/agents';
import {
  aboardMarks,
  hullStamp,
  isSmall,
  isThere,
  RESCUE_COLORS,
  smallMarks,
} from '../rescue-boat';
import {
  craftStamp,
  FACINGS,
  type FigureName,
  lamped,
  type Lamps,
  type Made,
  trailed,
} from '../stamps';
import { CREW, FIRE_CREW } from '../works';
import { crushed, flashing, TOW_FRAME } from '../wreck';
import { birdLook } from './animals';
import { TURNS, wayOf } from './facing';
import { BUMP, LAMPED, TAILED } from './figures';
import { beat, HALT, idOf, ownOf, restOf, whim } from './known';
import { add, centerOf, count } from './list';
import { HAIR, isPut, secondOf, strong } from './looks';
import type { Pen } from './pen';
import { burning, figure, mark } from './stamp';

/** What is drawn by hand: two wheels, animals and stalls. */
const BY_HAND: Partial<Record<CraftType, FigureName>> = {
  tricycle: 'tricycle',
  motorcycle: 'motorcycle',
  bicycle: 'bicycle',
  pedicab: 'pedicab',
  cart: 'cart',
  carabao: 'carabao',
  'hand-tractor': 'hand-tractor',
};

/** How many of their drawings a second those go through that move by themselves. */
export const RATES: Partial<Record<FigureName, number>> = {
  andas: 2,
  flag: 3,
  drum: 3.5,
  bugle: 0.6,
  ball: 4,
  parasol: 0.5,
  cart: 1.2,
};

/** The third color of a stall by what it sells: greens, fish, bread, or skewers off the grill. */
const STOCKS = [0x7fbf4d, 0xb9cbd6, 0xc98a4b, 0xd0553a];

/**
 * A carabao that lies in the water or the mud (figures/animals.ts `carabao-bath`): its wet coat, browner
 * than that of one that walks, so it is not the light on the water, and its horns. And the steps in which
 * it looks to its left and to its right: in a mirror each is the other.
 */
const BATH = {
  coat: 0x6e665f,
  horns: 0xcfc4a8,
} as const;

const LOOKS = [3, 4];

const RIDER = { species: 'egret', pose: BirdPose.perched } as const;

/** Second colors that mean something; any other goes with the first. */
const ACCENTS: Partial<Record<CraftType, number>> = {
  ambulance: Paint.red,
  police: Paint.white,
  firetruck: Paint.yellow,
  garbagetruck: Paint.orange,
  roller: Paint.graphite,
  linetruck: Paint.orange,
  towtruck: Paint.orange,
  tractor: Paint.white,
  harvester: Paint.white,
  bulldozer: Paint.graphite,
  excavator: Paint.graphite,
  mixertruck: Paint.orange,
  dumptruck: Paint.graphite,
  grader: Paint.graphite,
  container: Paint.white,
  forklift: Paint.graphite,
  // Its hooves, nose and tail.
  carabao: Paint.graphite,
};

/** How many thirds of a turn a second the drum of a mixer truck makes. */
const DRUM = 1.2;

/**
 * What trucks carry, by their looks (life/vehicle-plans.ts): wood, a tarp, nothing, sacks, fruit. One
 * that brings something (`agent.loading`) has sacks.
 */
const LOADS = [0xb98a58, 0, 0xb98a58, 0xd9c9a3, 0xb9c84a, 0xc9b163];

/** What a dump truck has on its bed, by its looks, and what color that is. */
const HAULS: readonly VisibleAgent['hauls'][] = [undefined, 'gravel', 'soil', 'branches'];
const HAULED = { gravel: 0xb4b2ac, soil: 0xa8744a, branches: 0x6fae4a, reel: WORKS.reels, crates: 0xc99a62, nothing: 0xb98a58 } as const; // prettier-ignore
/** The looks of a truck with crates on its bed, and with nothing. */
const BEDS = { crates: 0, nothing: 2 } as const;

/** One far away trails its color while it moves a hand's width in so long, s. */
const TRAILS = 0.25;

/** In characters wider than this, m, both lamps of a vehicle are one. */
const ONE_LAMP = 0.9;

/** What is in the tank of a harvester. */
const GRAIN = 0xe8bc50;
const TARPS = [Paint.blue, Paint.green, Paint.orange];

/** One with nobody in it or on it: a bench is where they would be. */
const emptied = (name: CraftType): Made => {
  const { fine, ...made } = VEHICLES[name];
  return {
    ...made,
    ...(fine && { fine: fine.map((plan) => plan.map((strip) => strip.replaceAll('o', 's'))) }),
  };
};

/** The boat in the flooded streets, and whoever is in it (drawings/rescue-boat.ts). */
function rescueBoat(pen: Pen, agent: VisibleAgent, look: RescueLook, x: number, y: number) {
  const { box, size, tall, wide } = pen;
  const way = wayOf(pen, 32),
    angle = (way / 32) * 2 * Math.PI,
    cell = [wide, tall] as const;
  pen.flags |= CellBit.vehicle;
  // No body that people go under: whoever stands at its side or climbs in is over it.
  pen.open = pen.tying = true;
  const before = pen.flags;
  const { hull, white } = RESCUE_COLORS;
  // It comes and goes by characters, each at a time of its own.
  const shown = Math.round((look.shown ?? 1) * 16);
  if (!isSmall(size) && shown) {
    const { height, length, width } = VEHICLES.rescueboat;
    if (shown === 16) pen.casting = { height, length, width };
    add(pen, `rescueboat/${way}/${shown}`, () => hullStamp(angle, cell, shown / 16), x, y, hull, white, white, wide + tall); // prettier-ignore
  }
  const own = ownOf(idOf(agent), 23);
  const more = {
    angle,
    cell,
    time: pen.time,
    own,
    dark: pen.frame.daylight < 0.5,
    paintOf: pen.paintOf,
  };
  const marks = isSmall(size) ? smallMarks(look, { ...more, size }) : aboardMarks(look, more);
  marks.forEach(({ glyph, col, row, color, glows }, i) => {
    if (isThere(i, 0, shown / 16))
      mark(pen, glyph, x + col * box[0], y + row * box[1], color, glows);
  });
  pen.flags = before;
  pen.open = pen.tying = false;
  pen.tied = undefined;
}

export function craft(pen: Pen, agent: VisibleAgent, name: CraftType, x: number, y: number) {
  const { paintOf, size, tall, time, wide } = pen;
  if (agent.rescue) {
    rescueBoat(pen, agent, agent.rescue, x, y);
    return;
  }
  const { paint = 0, lamps, turnSignal, beacon, wreck, tow } = agent;
  const id = idOf(agent);
  const tows = name === 'towtruck';
  let lit: Lamps | undefined;
  if (!hasTurnSignals(name)) pen.heads = PLAIN_HEADS;
  else if (agent.dim) pen.heads = OUT_HEADS;
  else pen.heads = headlightLook(agent)[wide > ONE_LAMP ? 'toldSmall' : 'told'];
  if (agent.kind === 'vehicle') {
    pen.flags |= CellBit.vehicle;
    if (isPut(agent)) pen.flags |= Flag.off;
    // A parked one's flash only while its alarm goes.
    if (hasTurnSignals(name) && (!agent.parked || lamps)) {
      const [left, right] = (['left', 'right'] as const).map((side) =>
        lamps?.kind === 'hazard' ? lamps.on : !!turnSignal?.on && turnSignal.side === side,
      );
      if (left) pen.flags |= Flag.left;
      if (right) pen.flags |= Flag.right;
      const brake = lamps?.kind === 'brake',
        reverse = lamps?.kind === 'reverse',
        flash = !agent.parked && flashLit(agent.flash);
      // Seen from further away, what burns behind it is all it has room for.
      const near = size <= LAMPED;
      if (brake || reverse || flash || (near && (left || right)))
        lit = {
          left: near && left,
          right: near && right,
          brake,
          reverse,
          ...(flash && { flash }),
          ...(size > TAILED && { ends: 1 }),
        };
    }
    if (agent.backs && size <= LAMPED) lit = { ...lit, brake: false, reverse: true };
    if (beacon && !tows)
      pen.flags |= (beacon.colors[beacon.half] + 1) << (Flag.beacon + 2 * beacon.half);
  } else if (agent.kind === 'train') pen.flags |= CellBit.train | (agent.parked ? Flag.off : 0);
  // A character or two are there or not, never half.
  if (size === 4 && agent.kind !== 'train') pen.flags |= Flag.whole;
  pen.body = agent.kind !== 'boat';
  const { height, length, width, fine } = VEHICLES[name];
  // From afar a fire truck is red all over, but for its ladder: so are its lamps while they are dark.
  const accent = agent.livery
    ? secondOf(agent.livery)
    : paintOf(
        name === 'firetruck' && size > 2 ? paint : (ACCENTS[name] ?? (paint + 3) % PAINT_COUNT),
      );
  const main = agent.livery ? strong(agent.livery[0]) : paintOf(paint);
  const byHand = BY_HAND[name];
  const own = ownOf(id, 22);
  if (byHand && (size < 4 || agent.kind !== 'vehicle')) {
    // Nobody rides a parked one.
    const left = agent.parked && (byHand === 'motorcycle' || byHand === 'bicycle');
    const rider = agent.empty ? 12 : left ? 4 : 0;
    let [step, crown] = [0, HAIR];
    if (name === 'cart') {
      const stock = Math.floor(own * 4);
      step = stock * 2 + (beat(pen, agent, RATES.cart) & 1);
      crown = STOCKS[stock]!;
    }
    const grazes = name === 'carabao' && (!time || restOf(agent, time) > HALT);
    // Some take a passenger or a box along; pedals and tracks turn while they move.
    if (byHand === 'motorcycle') step = +(own > 0.55) + +(own > 0.85);
    if (byHand === 'bicycle' || byHand === 'pedicab' || byHand === 'hand-tractor')
      step = agent.parked || restOf(agent, time) > HALT ? 0 : beat(pen, agent, 5);
    if (agent.kind === 'vehicle') crown = paintOf(Math.floor(own * 97) % PAINT_COUNT);
    // It plods, or stands and swishes its tail.
    if (grazes) step = whim(pen, agent, 1) < 0.4 ? (size ? 1 : 2) : 0;
    else if (name === 'carabao') step = beat(pen, agent, 1.6) & 1;
    if (agent.bathes !== undefined) {
      const mirrored = +TURNS[FACINGS]![wayOf(pen, 8)]![1]! & 1;
      const look = LOOKS.indexOf(agent.bathes);
      step = look >= 0 && mirrored ? LOOKS[1 - look]! : agent.bathes;
    }
    pen.casting = { height, ...(agent.bump && { up: BUMP.lifts * Math.max(...agent.bump) }) };
    // Its drawing has a lamp in front only.
    if (size <= LAMPED && hasTurnSignals(name)) {
      pen.flags &= ~(Flag.left | Flag.right);
      if (size <= TAILED) lit = { ...lit, tails: name === 'tricycle' ? 2 : 1 };
    }
    const first = count;
    // The mud is right round it; the water stands off, but not so far away that one would clear another.
    if (agent.bathes !== undefined && (agent.kind !== 'boat' || size > 1)) pen.flags |= Flag.bare;
    if (agent.bathes !== undefined)
      figure(pen, 'carabao-bath', step, x, y, BATH.coat, BATH.horns, 0, BATH.horns);
    else figure(pen, byHand, step, x, y, main, accent, rider, crown, 0, size, lit);
    // An egret on its back, unless that is a character or two. One that steps is where the animal is
    // drawn, or the two would step at different times; one that glides keeps to its anchor.
    if (agent.rider && size < (agent.bathes === undefined ? 4 : 3) && count > first) {
      const { lng, lat, flap } = agent;
      const { drawSeed, back } = agent.rider;
      const middle = pen.glides ? ([x, y] as const) : centerOf(pen, first);
      pen.flags |= Flag.bare;
      pen.riding = true;
      // It has a way of its own.
      pen.course = undefined;
      pen.base += height;
      birdLook(
        pen,
        { kind: 'bird', lng, lat, flap, drawSeed, bird: RIDER },
        middle[0] - pen.fx * back,
        middle[1] - pen.fy * back,
      );
      pen.riding = false;
      pen.base -= height;
    }
    return;
  }
  // The longer it is, the finer it turns: its ends then move a character or so at a time.
  // One that was hit stands a little askew, and what is on a tow truck reaches far behind that.
  const ways = pen.raised || wreck || tow || length > 24 * wide ? 64 : length > 8 * wide ? 32 : 16;
  const way = wayOf(pen, ways);
  pen.drawnAt = (way / ways) * 2 * Math.PI;
  const look =
    name === 'garbagetruck'
      ? +!!agent.loading
      : name === 'linetruck'
        ? agent.boom || agent.arm
          ? 1
          : agent.hauls
            ? 2
            : 0
        : name === 'roller'
          ? +!!agent.parked
          : name === 'tractor'
            ? (agent.pulls ?? 0)
            : name === 'mixertruck'
              ? Math.floor(agent.parked ? 0 : time * DRUM) % 3
              : name === 'dumptruck'
                ? agent.tips
                  ? HAULS.length
                  : HAULS.indexOf(agent.hauls)
                : name === 'forklift'
                  ? +!!agent.hauls
                  : name === 'truck' && (agent.hauls === 'crates' || agent.hauls === 'nothing')
                    ? BEDS[agent.hauls]
                    : agent.loading
                      ? 3
                      : id === undefined
                        ? 0
                        : lookOf(id) % (fine?.length ?? 1);
  // Down the streets of the whole city it hardly moves from one character to the next.
  const trails = !lit && !!time && wide >= ASCII.far[1] && agent.kind === 'vehicle' && !agent.parked && restOf(agent, time) < TRAILS; // prettier-ignore
  const wake = (agent.wake ?? 0) > 0.25;
  const stroke = name === 'rowboat' && wake ? Math.floor(time * 1.2 + own) & 1 : 0;
  // It is up on the bed of a tow truck, or a wheel of it is up from a pothole.
  const up = pen.raised || (agent.bump && BUMP.lifts * Math.max(...agent.bump));
  pen.casting = { height, length, width, ...(up && { up }) };
  // Its bed is drawn by itself while it is off the frame, and each half of its lamps flashes in turn.
  const [bare, half] = [!!tow?.bed, tows ? beacon?.half : undefined];
  const dent = wreck && Math.floor(ownOf(id, 26) * 16);
  const load =
    name === 'garbagetruck' || name === 'roller'
      ? CREW[agent.loading ? 'bag' : 'hat']
      : name === 'firetruck'
        ? FIRE_CREW.reels
        : agent.hauls
          ? HAULED[agent.hauls]
          : name === 'harvester'
            ? GRAIN
            : LOADS[name === 'truck' ? look : Math.floor(own * LOADS.length)];
  pen.base += up || 0;
  pen.form = pen.stand?.craftForm(pen, name, look, lit);
  add(
    pen,
    `${name}/${(way / ways) * 64}/${look}/${wake}/${stroke}${burning(lit)}${wreck ? wreck.end + dent : ''}${bare || ''}${half ?? ''}${trails ? 't' : ''}${agent.empty ? 'e' : ''}`,
    () => {
      const [angle, cell] = [(way / ways) * 2 * Math.PI, [wide, tall] as const];
      let plain = craftStamp(name, look, angle, cell, wake, stroke, bare ? TOW_FRAME : agent.empty ? emptied(name) : undefined); // prettier-ignore
      if (wreck) plain = crushed(plain, angle, cell, VEHICLES[name], wreck.end, dent!);
      if (half !== undefined) plain = flashing(plain, half, angle, cell);
      if (trails) return trailed(plain, angle, tall / wide);
      return lit ? lamped(plain, angle, tall / wide, lit) : plain;
    },
    x,
    y,
    main,
    accent,
    load || paintOf(TARPS[Math.floor(own * TARPS.length)]),
    wide + tall,
  );
  pen.base -= up || 0;
}
