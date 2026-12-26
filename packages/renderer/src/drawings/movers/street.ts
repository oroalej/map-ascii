/**
 * What the city does in the street: road works, building sites with their crane, fallen branches, the
 * crew at the wires, and the tarps over stalls.
 */
import { CONE_LAMP, JIB, JOINT, MUDDY, SIZES, WET_SLAB, WORKS } from '../../characters';
import type { FallenBranch } from '../../life/branches';
import { CellBit } from '../../life/config';
import { BOOM } from '../../life/line-repair';
import type { VisibleAgent } from '../../life/simulate';
import type { WorksThing } from '../../life/street-works';
import { TARP_SIDES, type TarpLook } from '../../life/tarps';
import { Flag } from '../../shaders/drawings/agents';
import { arcMarks, armMarks, BASKETS, BOOM_COLORS, CONES, DIGGER, EARTH } from '../boom';
import { branchColors, branchStamp, witheredIn } from '../branch';
import { buildingColors } from '../construction';
import { GLIDES } from '../glide';
import { ringsOn, RIPPLES, shapeOf, splashAt } from '../potholes';
import { isSlab } from '../slabs';
import { artStamp } from '../stamps';
import { tarpDraw } from '../tarps';
import { CREW, WORKS_TALL, worksStamp } from '../works';
import { SHARDS } from '../wreck';
import { held, middleOf, pxOf, wayOf } from './facing';
import { LAMPED, SPRAY, STALL_ROOM, TALL } from './figures';
import { courseOf, idOf, ownOf, whim } from './known';
import { add, cast, count, drawn, list, OVER_CARS } from './list';
import { CREAM, mixed } from './looks';
import { CONELIGHT, FLOODLIGHT, lamplight } from './lights';
import type { Pen } from './pen';
import { STRIDE } from './sheet';
import { mark } from './stamp';

/** What is over a stall in the rain, and its vendor under it. */
export function tarp(
  pen: Pen,
  agent: VisibleAgent,
  look: TarpLook,
  x: number,
  y: number,
  over: boolean,
) {
  const { box, frame, size, time, wide } = pen;
  const { strength = 0 } = frame.weather.wind ?? {};
  const id = idOf(agent);
  const side = Math.sign(agent.people?.[0]?.lateral ?? 0) || 1;
  const sheet = tarpDraw(
    look,
    size,
    [pen.rx * side, pen.ry * side],
    STALL_ROOM[size]!,
    box[1] / box[0],
    time
      ? {
          ripple: time * (0.35 + 0.8 * Math.min(1, strength)) + ownOf(id, 31),
          wind: strength,
          // Now and then what has gathered on it is pushed off from below.
          gush: whim(pen, agent, 1.4) < 0.07,
          night: frame.daylight < 0.4,
        }
      : { night: frame.daylight < 0.4 },
  );
  const { blue, orange, blueUp } = TARP_SIDES;
  const [top, under] = ownOf(id, 32) < blueUp ? [blue, orange] : [orange, blue];
  pen.body = true;
  pen.riding = over;
  const { off, length, depth } = sheet;
  pen.casting = { height: TALL.thin, up: TALL.tarp, length: length * wide, width: depth * wide };
  add(
    pen,
    sheet.key,
    sheet.draw,
    x + off[0] * box[0],
    y + off[1] * box[0],
    top,
    under,
    SPRAY.color,
  );
  pen.body = pen.riding = false;
}

/** What lies where the city works: on the ground's own characters, under all who move. */
export function works(
  pen: Pen,
  agent: VisibleAgent,
  thing: WorksThing,
  x: number,
  y: number,
  id?: number,
) {
  const { size, tall, time, wide } = pen;
  const { kind, amount = 1, stage, high = 0, gate } = thing;
  const { lng, lat } = agent;
  const site = kind === 'lot' || kind === 'building';
  const lies = !['cone', 'sack', 'mixer', 'floodlight'].includes(kind);
  // From afar only what fills some of the street; from z17.5 on, all of it.
  const slab = isSlab(kind);
  if (wide > 2.85 && kind !== 'pit' && !slab && kind !== 'crane' && !site) return;
  const lamp = thing.lamp && pen.frame.daylight < 0.4;
  if (lamp && kind === 'floodlight') lamplight(pen, x, y, 1, FLOODLIGHT);
  else if (lamp && wide < SIZES[3]) lamplight(pen, x, y, 1, CONELIGHT);
  pen.flags |= CellBit.vehicle | CellBit.person | Flag.bare;
  const hole = kind === 'pothole';
  const left = kind === 'skid' || kind === 'shards';
  if (kind === 'lot' || kind === 'pit' || hole || left || slab) pen.flags |= Flag.lies;
  if (kind === 'lot' || stage === 'pit') pen.flags |= Flag.beside;
  // A bag between two people who take it from each other isn't lost under them.
  if (kind === 'sack') {
    pen.flags |= Flag.whole;
    pen.nearer = 9;
  }
  if (kind === 'crane') {
    crane(pen, thing, x, y, !pen.frame.unpowered?.([lng, lat]));
    return;
  }
  // A heap grows all the time, and isn't drawn anew for each grain.
  const [length, width, much] = [thing.length, thing.width, amount].map(
    (of) => Math.ceil(of * 4) / 4,
  ) as [number, number, number];
  if (kind === 'building' && pen.stand && pen.frame.shown && pen.frame.raised?.raises(agent)) {
    // It stands there floor by floor (raised/sites.ts), and only its shadow is on the ground.
    const { box, offset } = pen;
    cast(
      pen,
      { height: high, length: thing.length, width: thing.width, dims: true },
      (x + offset[0]!) / box[0],
      (y + offset[1]!) / box[1],
      0,
      0,
    );
    return;
  }
  const before = count;
  // How full one is, and how far a building is, come in steps already.
  const step = site || hole ? amount : much;
  const [paint, accent, crown] =
    kind === 'building'
      ? buildingColors(thing)
      : kind === 'slab'
        ? [mixed(WET_SLAB, WORKS.slab, much), JOINT]
        : kind === 'mesh'
          ? [WORKS.mesh, WORKS.bars]
          : lamp
            ? [WORKS[kind], kind === 'cone' ? CONE_LAMP : 0xffffff, CREAM]
            : [
                WORKS[kind],
                ...(left
                  ? [SHARDS.red, SHARDS.amber]
                  : [kind === 'barrier' ? CREAM : WORKS.hut, hole ? MUDDY : CREAM]),
              ];
  // Another of the bits catches the light now and then.
  const look = kind === 'shards' ? Math.floor(time * 0.7) & 3 : thing.look;
  // What is large has more ways to lie, and a long strip most of all, or its ends would leave the
  // lane. All but a site look the same from both ends.
  const ways = site ? 128 : length > 12 ? 256 : 32;
  const way = lies ? wayOf(pen, ways) % (site ? ways : ways / 2) : 0;
  pen.below = lies;
  const height = kind === 'building' ? high : (WORKS_TALL[kind] ?? 0) * amount;
  // A building's is as those of the mapped ones are.
  if (height > 0.1)
    pen.casting = { height, length: thing.length, width: thing.width, dims: kind === 'building' };
  const key = lies
    ? `${kind}${way}/${length}/${width}/${step}/${stage}${high}${gate}${hole ? shapeOf(thing) : left || slab ? look : ''}`
    : `${kind}${lamp ? 'lit' : ''}${size}`;
  // On the way to another month it gets on with each frame, however much else is drawn anew.
  if (kind === 'building' && !pen.sheet.slots.has(key)) pen.fresh = Math.max(pen.fresh, 1);
  add(
    pen,
    key,
    () =>
      worksStamp(
        { ...thing, length, width, amount: step, ...(left && { look }), ...(lamp && { lamp }) },
        size,
        (way / ways) * 2 * Math.PI,
        [wide, tall],
      ),
    x,
    y,
    paint!,
    accent!,
    crown!,
    lies ? wide + tall : 0,
    lies && id !== undefined ? `${kind}${id}` : '',
  );
  if (hole && time && count > before) stir(pen, thing, x, y);
  pen.below = false;
  pen.nearer = 0;
}

/** How hard it rains on a place, with the visitor's own little clouds. */
const rainAt = (pen: Pen, x: number, y: number) =>
  (pen.frame.weather.bursts ?? []).reduce((most, { at, radiusM, rain }) => {
    const [bx, by] = pxOf(pen, ...at);
    const under = Math.hypot(x - bx, y - by) * pen.metersPerPx < radiusM;
    return under ? Math.max(most, rain) : most;
  }, pen.frame.weather.rain);

/** What moves in and out of the pothole just laid out: rings on its water, and what a wheel throws up. */
function stir(pen: Pen, thing: WorksThing, x: number, y: number) {
  const { frame, fx, fy, wide } = pen;
  const { look = 0, hit } = thing;
  const at = (count - 1) * STRIDE;
  const [stamp, col, row] = [drawn[count - 1]!, list[at]!, list[at + 1]!];
  const age = hit && (frame.clock.drawn ?? frame.clock.at) - hit.at;
  const since = age !== undefined && age >= 0 ? age : undefined;
  if (wide < SIZES[2])
    ringsOn(stamp, look, pen.time, rainAt(pen, x, y), since, (glyph, dx, dy, fades) =>
      mark(
        pen,
        glyph,
        ...middleOf(pen, col + dx, row + dy, 1, 1),
        mixed(RIPPLES.color, MUDDY, fades),
      ),
    );
  if (!hit || since === undefined) return;
  pen.below = false;
  pen.flags &= ~Flag.lies;
  pen.glides = pen.gliding && GLIDES.vehicles;
  // It goes with the wheel, whichever way that went.
  const { way } = hit;
  const angle = Math.atan2(fy * way, fx * way);
  for (const [glyph, ahead, right, paint, up] of splashAt(thing, since, look, angle, wide)) {
    const drop = [
      glyph,
      x + (fx * ahead + pen.rx * right) * way,
      y + (fy * ahead + pen.ry * right) * way,
      mixed(...paint),
    ] as const;
    pen.anchor = undefined;
    if (up) pen.flung.push([pen.flags, drop]);
    else mark(pen, ...drop);
  }
  pen.glides = false;
}

/** A tower crane: its mast, the jib that swings over everything, what hangs from it, and its lamps if they are `powered`. */
function crane(
  pen: Pen,
  { amount = 1, high = JIB.up, load }: WorksThing,
  x: number,
  y: number,
  powered: boolean,
) {
  const { box, fx, fy, offset } = pen;
  const { crane: paint, blocks } = WORKS;
  const [cols, rows] = [Math.abs(fx) / box[0], Math.abs(fy) / box[1]];
  const step = 1 / Math.max(cols, rows),
    level = cols >= rows;
  const hook = amount * JIB.out,
    [tall, off, from, by] = level ? [box[1], offset[1]!, y, fy] : [box[0], offset[0]!, x, fx];
  // Its shadow goes round over the ground with it, and that of its load comes nearer as it is let
  // down.
  const casts = (far: number, length: number, width: number, up: number) =>
    cast(
      pen,
      { height: width, length, width, up },
      (x + fx * far + offset[0]!) / box[0],
      (y + fy * far + offset[1]!) / box[1],
      0,
      0,
    );
  casts((JIB.out - JIB.back) / 2, JIB.back + JIB.out, JIB.thick, JIB.up);
  if (load) casts(hook, 1.5, 1.5, high);
  /** Which row it is in there, or column. So it leans over bit by bit as it swings, not at once. */
  const lane = (i: number) => Math.round((from + by * i * step + off) / tall - 0.5);
  const rail = (i: number) =>
    lane(i) !== lane(i + 1) ? (fx * fy < 0 ? '/' : '\\') : level ? '=' : '|';
  /** `far` m along the jib from its mast, and characters beside it. */
  const put = (
    glyph: string,
    far: number,
    color: number,
    beside = 0,
    glows = false,
    rows = level,
  ) => {
    pen.flags = (pen.flags & (Flag.held | Flag.still)) | CellBit.bird;
    const [dx, dy] = rows ? [0, beside * box[1]] : [beside * box[0], 0];
    mark(pen, glyph, x + fx * far + dx, y + fy * far + dy, color, glows);
  };
  const [back, out] = [Math.round(JIB.back / step), Math.round(JIB.out / step)];
  // Close up its two chords show, and the braces between them.
  const near = pen.wide < 0.75,
    sides = near ? [-1, 0, 1] : [0];
  // On a map that leans it is as high up as it is, and its hook comes down from there on a rope.
  const lift = (to: number) => {
    if (pen.stand) pen.base = to;
  };
  lift(JIB.up);
  for (let i = -back; i <= out; i++)
    for (const beside of sides) {
      const brace = near ? (i & 1 ? '\\' : '/') : i & 1 ? 'X' : rail(i);
      // Its counterweights are at its short end.
      if (i < -back * 0.55) put('#', i * step, blocks, beside);
      else if (Math.abs(i) < sides.length / 2) put('#', i * step, paint, beside);
      else if (beside) put(rail(i), i * step, paint, beside);
      else put(brace, i * step, near ? mixed(paint, 0, 0.35) : paint);
    }
  // Its hook runs along it, with what hangs there sticking out on both sides, smaller on its way down.
  if (pen.stand)
    for (let up = JIB.up - 3; up > high + 1; up -= 3) {
      lift(up);
      put('|', hook, CREW.steel);
    }
  lift(high);
  const glyph = high > JIB.up * 0.6 ? '#' : high > JIB.up * 0.25 ? '%' : ':';
  for (const beside of !load ? [] : near ? [-2, -1, 1, 2] : [-1, 1])
    put(glyph, hook, WORKS[load as keyof typeof WORKS], beside, false, false);
  put('0', hook, CREW.steel);
  if (powered && pen.frame.daylight < 0.5) {
    lift(JIB.up);
    put('*', out * step, CREW.stop, 0, true);
    // The yard is lit from its mast.
    put('*', 0, 0xffe0a0, 0, true);
  }
  lift(0);
}

/** What a storm broke off a tree, drier by and by; its crown hides what hasn't come out from under it. */
export function limb(pen: Pen, agent: VisibleAgent, branch: FallenBranch, x: number, y: number) {
  const { tall, wide } = pen;
  const { seed, withered } = branch;
  const dried = witheredIn(withered);
  pen.course = courseOf(agent);
  const way = wayOf(pen, 32);
  pen.course = undefined;
  // Everybody else goes over it.
  pen.below = true;
  add(
    pen,
    `branch${seed}/${way}/${dried}`,
    () => branchStamp(branch, (way / 32) * 2 * Math.PI, [wide, tall], dried),
    x,
    y,
    ...branchColors(withered),
    wide + tall,
  );
  pen.below = false;
}

/** The light on a line truck's roof, which turns (storm/crew.ts), and the cones that are out round it. */
export function atWork(pen: Pen, { lng, lat, cones }: VisibleAgent) {
  const { fx, fy } = pen;
  const [x, y] = pxOf(pen, lng, lat);
  const { lamp } = BOOM_COLORS;
  pen.flags = CellBit.vehicle | held(pen, 'traffic') | Flag.high;
  pen.nearer = 2000;
  pen.base = BOOM.high[0];
  mark(pen, '*', x + fx * BOOM.lamp, y + fy * BOOM.lamp, lamp, true);
  pen.base = 0;
  pen.nearer = 0;
  if (pen.size > LAMPED) return;
  pen.flags = CellBit.vehicle | CellBit.person | held(pen, 'traffic');
  CONES.forEach(([along, across], i) => {
    if (cones![i]) mark(pen, 'o', x + fx * along + pen.rx * across, y + fy * along + pen.ry * across, BOOM_COLORS.cone); // prettier-ignore
  });
}

/** Its boom, over whoever is on the street, and who works in its basket. */
export function boom(
  pen: Pen,
  agent: VisibleAgent,
  { to, works }: NonNullable<VisibleAgent['boom']>,
) {
  const { box, size, time } = pen;
  const [x, y] = pxOf(pen, agent.lng, agent.lat);
  const { arm, joint: hinge, basket, hat, vest } = BOOM_COLORS;
  const over = CellBit.vehicle | CellBit.person | held(pen, 'traffic') | Flag.high;
  // It counts as a body, which people go under, and comes after all the others. It keeps to its
  // truck's own characters.
  pen.body = true;
  const put = (glyph: string, px: number, py: number, color: number) => {
    pen.flags = over;
    pen.base =
      BOOM.high[0] + ((BOOM.high[1] - BOOM.high[0]) * Math.hypot(px - left, py - top)) / far;
    mark(pen, glyph, px, py, color);
  };
  pen.nearer = OVER_CARS;
  const [left, top] = [x + pen.fx * BOOM.turns, y + pen.fy * BOOM.turns];
  const [tipX, tipY] = pxOf(pen, ...to);
  const reach = [(tipX - left) / box[0], (tipY - top) / box[1]] as const;
  const far = Math.hypot(tipX - left, tipY - top) || 1;
  for (const { glyph, col, row, joint } of armMarks(reach, size))
    put(glyph, left + col * box[0], top + row * box[1], joint ? hinge : arm);
  // Bare, or its margin would cut the arm off it.
  pen.flags = over | Flag.bare;
  pen.nearer++;
  pen.base = BOOM.high[1];
  add(pen, `basket${size}`, () => artStamp(BASKETS[size]!), tipX, tipY, basket, hat, vest);
  pen.nearer = 0;
  pen.base = 0;
  if (!works || !time) return;
  for (const { glyph, col, row, color } of arcMarks(time, idOf(agent) ?? 0, BASKETS[size]!)) {
    pen.flags = CellBit.bird;
    mark(pen, glyph, tipX + col * box[0], tipY + row * box[1], color, true);
  }
}

/** The arm of an excavator, seen from right above: from its foot to the bucket, which is full of earth or empty. */
export function digger(
  pen: Pen,
  { lng, lat }: VisibleAgent,
  { reach, up, full }: NonNullable<VisibleAgent['arm']>,
) {
  const { box, fx, fy, rx, ry, size, wide } = pen;
  const [x, y] = pxOf(pen, lng, lat);
  const { foot, high, bucket, arm, joint: hinge, steel } = DIGGER;
  const over = CellBit.vehicle | CellBit.person | held(pen, 'traffic') | Flag.high;
  pen.body = true;
  pen.nearer = OVER_CARS;
  const [left, top] = [x + fx * foot, y + fy * foot],
    long = Math.max(0.5, reach - foot);
  const across = [(fx * long) / box[0], (fy * long) / box[1]] as const;
  const put = (glyph: string, px: number, py: number, base: number, color: number) => {
    pen.flags = over;
    pen.base = base;
    mark(pen, glyph, px, py, color);
  };
  // It goes up from its foot to its elbow, and down from there to the bucket.
  for (const { glyph, col, row, joint } of armMarks(across, size)) {
    const [dx, dy] = [col * box[0], row * box[1]];
    const share = Math.min(1, Math.hypot(dx, dy) / (Math.hypot(fx * long, fy * long) || 1));
    const base = share < 0.5 ? 1.6 + (high - 1.6) * share * 2 : high + (up + 0.6 - high) * (share * 2 - 1); // prettier-ignore
    put(glyph, left + dx, top + dy, base, joint ? hinge : arm);
  }
  // Its bucket is as wide as it is on the ground, but at least a character.
  const half = size < 3 ? bucket / 2 : 0,
    step = Math.max(0.3, wide * 0.9);
  for (let off = -half; off <= half + 0.01; off += step)
    put(full ? (Math.abs(off) < half - 0.2 ? '%' : '#') : size < 3 ? 'U' : 'u', x + fx * reach + rx * off, y + fy * reach + ry * off, up, full ? EARTH : steel); // prettier-ignore
  pen.nearer = 0;
  pen.base = 0;
}
