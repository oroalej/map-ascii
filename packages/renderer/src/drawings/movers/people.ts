/**
 * People on foot, alone or in company, and with what they wear and hold.
 */
import type { PeddlerServing } from '@atlas/shared';
import { ENFORCER, SERVED, SERVED_COLORS } from '../../characters';
import { CellBit } from '../../life/config';
import { sample } from '../../life/exhaust';
import { headwear, whoIs } from '../../life/headwear';
import {
  FIGURE_HEIGHT_M,
  FIGURE_SIZE_M,
  FLAP_PASSING,
  PAINT_NONE,
  type PersonLook,
} from '../../life/people';
import type { VisibleAgent } from '../../life/simulate';
import { Flag } from '../../shaders/drawings/agents';
import { directingFigure, isDirecting, LIT_WAND, SIGNS } from '../enforcers';
import { FACINGS, type Figure, type FigureName, type Worn } from '../stamps';
import { CREW, FIRE_CREW, isTool, WORK } from '../works';
import { HELD, OFFICER } from '../wreck';
import { TURNS, wayOf } from './facing';
import { STALL_ROOM, SWING } from './figures';
import { gaitOf, limbs } from './gait';
import { beat, ownOf, restOf, signingFor } from './known';
import { type Held, labor } from './labor';
import { count, OVER_CARS } from './list';
import { CREAM, HAIR } from './looks';
import type { Pen } from './pen';
import { figure, mark } from './stamp';
import { drip, ripple } from './water';
import {
  actOf,
  CAPS,
  CHILD_WAVES,
  damp,
  GRAY,
  HAIRS,
  handOf,
  HAT,
  HAUL_RATE,
  HAULS,
  HOLDS_ON,
  IDLE,
  LEGS,
  STRAW,
  TELLING,
  WAITS,
  WAVES,
  WORN,
} from './wear';

/**
 * One person; `who` picks what never changes about them, `rest` is how long they have stood there,
 * s, and `hand` what they hold for all to see.
 */
function person(
  pen: Pen,
  look: PersonLook,
  x: number,
  y: number,
  who: number,
  rest: number,
  stroke = 0,
  hand?: Worn,
  at?: VisibleAgent,
) {
  const { paintOf, size, tall, time } = pen;
  const { work, wand = false } = at ?? {};
  const { canopy, flap, pose, kind, wears = [] } = look;
  if (!(pen.flags & CellBit.boat)) pen.casting = { height: FIGURE_HEIGHT_M[look.figure] };
  // An umbrella hardly open yet is still whoever carries it, and half open it is a small one.
  const open = canopy?.open ?? 1;
  const [crew, officer, fights] = [kind === 'crew', kind === 'officer', kind === 'firefighter'];
  const enforcer = kind === 'enforcer';
  // At a checkpoint the police direct the traffic as an enforcer does (life/checkpoint.ts).
  const directs = enforcer || (officer && wand);
  const { figure: name, paint } = canopy && (pen.aloft || open < 0.35) ? canopy : look;
  if (name === 'umbrella' && !pen.aloft) {
    const spun = Math.floor(time / 2.4 + 8 * ownOf(who, 7));
    pen.form = pen.stand?.personForm(pen, name, size, spun, 0, FIGURE_HEIGHT_M.umbrella);
    figure(pen, name, spun, x, y, paintOf(paint), CREAM, 0, HAIR, 0, size + (open < 0.75 ? 1 : 0));
    return;
  }
  // Among cars that stand there they would be lost under one, so they are over all of them.
  if (directs && !pen.aloft) [pen.body, pen.nearer] = [true, OVER_CARS];
  if (directs && !pen.aloft && size < 3 && isDirecting(work)) {
    const way = (wayOf(pen, 8) + pen.spin) & 7;
    const since = time && signingFor(who, work, time);
    const signs = directingFigure(work, since, !!(+TURNS[FACINGS]![way]![1]! & 1), wand);
    pen.flags |= Flag.bare;
    pen.casting = {
      height: FIGURE_HEIGHT_M.adult,
      length: 2 * tall,
      width: SIGNS.spans[size]! * tall,
    };
    pen.form = pen.stand?.personForm(pen, undefined, size, 0, 0, FIGURE_HEIGHT_M.adult);
    if (officer) figure(pen, signs, 0, x, y, OFFICER.shirt, OFFICER.sleeves, 0, OFFICER.cap);
    else figure(pen, signs, 0, x, y, ENFORCER.vest, ENFORCER.sleeves, 0, ENFORCER.cap);
    [pen.body, pen.nearer] = [false, 0];
    return;
  }
  const child = name === 'child',
    seated = name === 'seated',
    aboard = name === 'rower';
  const load = name in WORN && hand !== 'buckets' ? WORN[name as Worn] : 0;
  let worn: number = load | (pen.flags & Flag.candle ? WORN.candle : 0) | (hand ? WORN[hand] : 0);
  let crown = HAIRS[Math.floor(ownOf(who, 1) * HAIRS.length)]!;
  const legs = fights ? FIRE_CREW.band : LEGS[Math.floor(ownOf(who, 5) * LEGS.length)];
  if (pen.aloft) {
    const kicks = Math.floor(pen.aloft.age * SWING + 2 * ownOf(who, 7));
    figure(pen, 'hang', kicks, x, y, paintOf(paint), legs, 0, crown, 0, size + +child);
    return;
  }
  const hat = officer ? undefined : headwear(name, kind, who);
  const pack = ownOf(who, 3);
  // Never the color of the shirt.
  let which = Math.floor(ownOf(who, 1) * CAPS.length);
  if (CAPS[which] === paint) which = (which + 1) % CAPS.length;
  const cap = paintOf(CAPS[which]);
  if (kind === 'elder') {
    crown = GRAY;
    worn |= WORN.cane;
  } else if (hat && pen.hatAt === undefined) {
    crown = hat === 'straw' ? STRAW : cap;
    if (hat === 'straw' && load !== WORN['head-tray']) worn |= WORN.hat;
  }
  if (crew) crown = CREW.hat;
  else if (enforcer) crown = ENFORCER.cap;
  else if (officer) crown = OFFICER.cap;
  else if (fights) [crown, worn] = [FIRE_CREW.helmet, worn | WORN.bands];
  else if (kind === 'worker') worn |= WORN.bag;
  else if (
    !load &&
    !enforcer &&
    hand !== 'buckets' &&
    hand !== 'sack' &&
    !seated &&
    !aboard &&
    pen.fishes === undefined &&
    kind !== 'farmer' &&
    kind !== 'home'
  )
    worn |= pack < (child ? 0.3 : 0.1) ? WORN.backpack : !child && pack < 0.25 ? WORN.bag : 0;

  let drawn: FigureName | Figure = child ? 'child' : seated || aboard ? name : 'adult',
    step = aboard ? stroke : flap;
  const waits = rest > WAITS;
  if (pen.fishes !== undefined) [drawn, step] = ['fisher', pen.fishes];
  else if (seated) step = waits ? actOf(who, time, IDLE.seated) : 0;
  else if (work === 'haul' || work === 'push') drawn = child || aboard ? drawn : 'haul';
  // They may take a step to the side meanwhile.
  else if (isTool(work) && !flap) {
    // Who lets the traffic go beckons with the other arm, and rests it now and then.
    const beckons = work === 'go' && time * 1.3 + ownOf(who, 20) * 97;
    [drawn, step] = ['idle', beckons && beckons % 5 < 3 && beckons % 1 < 0.5 ? 6 : WORK[work].pose]; // prettier-ignore
  } else if (pose === 'wave') {
    // Arms up and out by turns, each in their own time: both or one of them, for a few beats, or
    // they hold them up.
    const beat = time * (2 + ownOf(who, 6)) + 9 * ownOf(who, 7);
    const how = sample(who, Math.floor(beat / WAVES.beats), 14);
    const one = +(how > WAVES.both && how < WAVES.holds);
    drawn = child ? CHILD_WAVES[one]! : one ? 'wave-one' : 'wave';
    step = how < WAVES.holds ? Math.floor(beat) : 0;
  } else if (pen.braced) {
    drawn = child ? 'child-idle' : 'idle';
    step = load ? 0 : HOLDS_ON;
  } else if (pen.hauls !== undefined) [drawn, step] = ['idle', HAULS[pen.hauls]!];
  else if (!aboard && (pose || waits)) {
    drawn = child ? 'child-idle' : 'idle';
    step = actOf(who, time, IDLE[pose ?? 'alone']);
    if (load) step = step > 2 ? 0 : step;
    // A child hops where a grown-up would use their hands.
    else if (child) step = step > 6 && step !== 8 ? 0 : Math.min(step, 3);
    else if (!pose && !enforcer && kind !== 'farmer' && (hand || ownOf(who, 4) < 0.2)) {
      step = 10;
      if (!hand) worn |= WORN.phone;
    }
    // Now and then whoever waits turns a little.
    const turned = sample(who, Math.floor(time / 6 + 97 * ownOf(who, 6)), 13);
    if (waits && !pose) pen.aside = turned < 0.2 ? -1 : turned < 0.4 ? 1 : 0;
  }
  if (size > 1) worn &= TELLING;
  // Whoever glides walks as smoothly; the others take turns at their steps.
  const walks = drawn === 'adult' || drawn === 'child' || drawn === 'haul';
  const gait = walks && at && pen.glides && gaitOf(pen, at, child);
  if (gait) step = FLAP_PASSING;
  const [, ...colors] = SERVED[hand as PeddlerServing] ?? [];
  if (colors.length)
    pen.flags |=
      SERVED_COLORS.indexOf(colors[Math.floor(ownOf(who, 8) * colors.length)]!) << Flag.beacon;
  // Down to a character, a hard hat is all there is to see of one of a crew, and so is a helmet.
  const shirt = crew
    ? size > 2
      ? CREW.hat
      : CREW.vests[+(ownOf(who, 9) > 0.7)]!
    : enforcer
      ? ENFORCER.vest
      : officer
        ? OFFICER.shirt
        : fights
          ? FIRE_CREW[size > 2 ? 'helmet' : 'coat']
          : damp(pen, paintOf(paint));
  // A margin round each of a crew would wipe out the pit they stand in; and none is left out for
  // being close to another, or to the roller.
  // Who pushes or drags something is right up against it, and who pushes leans over a car
  // (life/stalled.ts). A hose runs on into the hands of who holds it.
  const leans = work === 'push';
  if (crew || officer || enforcer || leans || work === 'haul' || work === 'hose')
    pen.flags |= Flag.bare;
  const single = size > 2 && (hand === 'sack' || work === 'lift');
  const tool = isTool(work) ? work : undefined;
  const { carries, worked, throws } = at ?? {};
  const held: Held | undefined = single
    ? { carries: 'carry' }
    : tool || carries
      ? { work: tool, carries, worked, throws, flap: at?.flap }
      : undefined;
  const does = held && labor(pen, held, who, x, y, crew);
  if (leans) [pen.body, pen.nearer] = [true, 1];
  const own = [
    ...(officer ? [HELD.cap] : []),
    ...(work === 'phone' ? [HELD.call] : work === 'hook' ? [HELD.bent] : []),
    ...(directs && wand && size < 3 ? [LIT_WAND] : []),
  ];
  const all = own.length ? [...(wears ?? []), ...own] : wears;
  const busy = !!load || !!hand || drawn === 'haul';
  if (pen.stand) {
    const own = typeof drawn === 'string' && !all.length ? drawn : undefined;
    const swings = !!gait && !!gait.far && !busy;
    pen.form = pen.stand.personForm(pen, own, size, step, worn, FIGURE_HEIGHT_M[look.figure], swings); // prettier-ignore
  }
  const [before, tying] = [count, pen.tying];
  pen.tying ||= !!gait;
  figure(pen, drawn, step, x, y, shirt, officer ? OFFICER.legs : legs, 0, crown, worn, size, undefined, all); // prettier-ignore
  if (gait) {
    if (count > before) limbs(pen, gait, who, shirt, child, busy); // prettier-ignore
    if (!(pen.tying = tying)) pen.tied = undefined;
  }
  if (leans) [pen.body, pen.nearer] = [false, 0];
  does?.();
  if (directs) [pen.body, pen.nearer] = [false, 0];
  pen.aside = 0;
  if (!hat || pen.hatAt === undefined) return;
  // It hops along ahead of them, until they have it again.
  const flags = pen.flags;
  const far = Math.max(HAT.farM, HAT.far * pen.wide) * Math.sin(Math.PI * pen.hatAt);
  const up = HAT.high * Math.abs(Math.sin(HAT.hops * Math.PI * pen.hatAt)) * pen.box[1];
  const theirs = pen.anchor;
  pen.anchor = undefined;
  mark(pen, 'O', x + pen.fx * far, y + pen.fy * far - up, hat === 'straw' ? STRAW : cap);
  pen.anchor = theirs;
  pen.flags = flags;
}

export function people(pen: Pen, agent: VisibleAgent, x: number, y: number, beside = false) {
  const { fx, fy, rx, ry, size } = pen;
  pen.flags |= Flag.whole;
  // The margin round whoever leads an animal would wipe it out where it is a single character.
  if (beside && size === 4) pen.flags |= Flag.bare;
  const looks: readonly PersonLook[] = agent.people ?? [
    { figure: 'adult', paint: agent.paint ?? PAINT_NONE, lateral: 0, back: 0, flap: agent.flap },
  ];
  // Side by side with a character between them, if that is further than they really walk.
  let least = 0;
  for (const look of looks) least = Math.max(least, FIGURE_SIZE_M[look.figure]);
  const far = Math.hypot(fx, fy) || 1;
  const apart = (x: number, y: number, [cols, rows]: readonly [number, number]) =>
    Math.max(
      least,
      Math.min((cols * pen.wide * far) / Math.abs(x), (rows * pen.tall * far) / Math.abs(y)),
    );
  const room = size > 2 ? ([2, 1] as const) : size ? ([4, 3] as const) : ([6, 4] as const);
  const [across, along] = [apart(rx, ry, room), apart(fx, fy, room)];
  const rest = restOf(agent, pen.time);
  looks.forEach((look, i) => {
    // A vendor stands clear of the cart's side, unless they are at its end.
    const right =
      beside && !look.back
        ? Math.sign(look.lateral) * apart(rx, ry, STALL_ROOM[size]!)
        : look.lateral * across;
    const back = look.back * along;
    const [px, py] = [x + rx * right - fx * back, y + ry * right - fy * back];
    pen.hatAt = agent.hat?.of === i ? agent.hat.at : undefined;
    pen.braced = agent.brace;
    pen.soaked = agent.soaked ?? 0;
    pen.fishes = agent.fishes;
    if (beside && agent.tarp && agent.tarp.open < 1 && size < 3) {
      pen.hauls = beat(pen, agent, HAUL_RATE) & 1;
      // To the street and its goods.
      pen.aside = -2 * Math.sign(look.lateral);
    }
    const [who, first] = [whoIs(agent, look, i), count];
    person(pen, look, px, py, who, rest, agent.stroke, handOf(agent), agent);
    ripple(pen, agent, who, first, px, py, look.flap);
    drip(pen, agent, i, px, py, first);
  });
  pen.hatAt = pen.braced = pen.fishes = pen.hauls = undefined;
  pen.soaked = 0;
}
