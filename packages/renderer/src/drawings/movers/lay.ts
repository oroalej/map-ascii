/**
 * Lays out one agent, whatever it is.
 */
import { SERVED, SIZES } from '../../characters';
import { lifeFocusOf } from '../../focus';
import { BirdPose } from '../../life/birds';
import { CellBit } from '../../life/config';
import { whoIs } from '../../life/headwear';
import { flashLit } from '../../life/lamps';
import { WAND } from '../../life/lights';
import { FIGURE_HEIGHT_M, FLAP_PASSING } from '../../life/people';
import { isAfloat, isAloft } from '../../life/pointed';
import { ProcessionGlyph } from '../../life/procession-glyphs';
import type { VisibleAgent } from '../../life/simulate';
import { isPeddlerCart, peddlerCartOffset, VEHICLES } from '../../life/vehicles';
import { Flag } from '../../shaders/drawings/agents';
import { isEnforcer, SIGNS } from '../enforcers';
import { shadowOf } from '../flashlight';
import { gliderOf, GLIDES } from '../glide';
import { artStamp, type Drawn, type FigureName, type Stamp } from '../stamps';
import { wades } from '../wading';
import { birdLook, fowlLook, pet } from './animals';
import { leaveOut } from './broken';
import { diggerArm } from './digger';
import { face, held, lowAt, pxOf } from './facing';
import { BUMP, LAMPED, SWING, TALL, WOBBLE } from './figures';
import { gaitOf, limbs } from './gait';
import { beat, courseOf, idOf, ownOf } from './known';
import { glare, lamplight, WANDLIGHT } from './lights';
import { abreast, add, count, drawn, folk, list, vehicles } from './list';
import { CREAM, isPut } from './looks';
import type { Pen } from './pen';
import { people } from './people';
import { STRIDE } from './sheet';
import { steam } from './smoke';
import { figure, mark } from './stamp';
import { cover, pressable } from './covers';
import { atWork, boom, limb, tarp, works } from './street';
import { kite, kiteString, line } from './strings';
import { bumped, towing } from './towing';
import { craft, RATES } from './vehicles';
import { depthOf, spray, wade } from './water';

/**
 * How far ahead of its vendor the middle of a cart is, in columns or rows, for each of `SIZES`, or it
 * would cover them.
 */
const CART_ROOM = [
  [5.5, 3],
  [3.5, 2],
  [2, 1],
  [1, 1],
  [1, 1],
] as const;

/** Under the noon sun it is a warm yellow (theme.ts `noon`). */
const MANGO = 0xff9c2e;

/**
 * A cart's parasol: how far ahead of the vendor its middle is, as `CART_ROOM` has it, so that it covers
 * neither them nor all of the cart; and the pairs of colors it comes in.
 */
const PARASOL = {
  room: [[8.5, 5.5], [5.5, 4.5], [4, 2.5], [1, 1]], // prettier-ignore
  colors: [[0xff2a36, MANGO], [0x1f8cff, MANGO], [0xff3f9a, 0x3fd08c]], // prettier-ignore
} as const;

/** How high over the water the floor of a boat is, m, and how far its top goes for each a wave moves it. */
const DECK = 0.3,
  TIPS = 3;

/** How high up what a procession carries is, m. */
const CARRIED: Partial<Record<FigureName, number>> = { andas: 1.7, flag: 1.9, drum: 1, bugle: 1.5 };

/** What a procession carries (life/procession-glyphs.ts). */
const PROPS: Readonly<Record<string, FigureName>> = {
  [ProcessionGlyph.andas]: 'andas',
  [ProcessionGlyph.flag]: 'flag',
  [ProcessionGlyph.drum]: 'drum',
  [ProcessionGlyph.bugle]: 'bugle',
};

/** The flowers of a shrine. */
const FLOWERS = 0xf08fb0;

/** Whether a drawing is of more than one of them, side by side. */
const isRank = ({ figure: { sizes } }: Drawn) => {
  const drawing = sizes[0]![0]!;
  return drawing.length > 5 || drawing[0]![0].length > 7;
};

/** What is drawn from figures of its own, from the lowest to the top. */
function parts(pen: Pen, agent: VisibleAgent, drawn: readonly Drawn[], x: number, y: number) {
  const { kind, staged } = agent;
  // Of a whole rank that marches, those under a tree aren't seen, and the others are.
  if (kind === 'person' && !agent.prop && !(staged && isRank(drawn[0]!))) pen.flags |= Flag.whole; // prettier-ignore
  if (staged === 'high') pen.flags |= Flag.high;
  const terrain = pen.flags;
  // The first of them is somebody's body, unless one says how tall it is itself.
  // Whoever is on a stage lies flat there, and shades nothing, as do those around them.
  const own = kind === 'person' && !agent.prop && !staged && !drawn.some(({ tall }) => tall);
  if (own) pen.casting = { height: FIGURE_HEIGHT_M.adult };
  pen.tying = true;
  pen.yields = !!staged;
  const before = pen.base;
  for (const { figure: one, step = 0, colors, at: [ahead, right] = [0, 0], bare, tall } of drawn) {
    if (tall) pen.casting = { height: tall };
    if (pen.stand && !staged && !(terrain & CellBit.bird)) {
      const height = tall ?? (own && one === drawn[0]!.figure ? FIGURE_HEIGHT_M.adult : 0);
      // As tall as somebody is a scarecrow, then come cows, and the tractor in a field.
      if (height > 1.5) pen.form = pen.stand.personForm(pen, undefined, pen.size, step, 0, height);
      else if (height)
        pen.form = pen.stand.bodyForm(pen, height > 1 ? 'carabao' : 'box-cart', height);
      else if (own) pen.base = before + TALL.hand;
    }
    const [paint, accent = paint, crown = paint] = colors;
    pen.flags = terrain | (bare ? Flag.bare : 0);
    const [px, py] = [x + pen.fx * ahead + pen.rx * right, y + pen.fy * ahead + pen.ry * right];
    const { child = false, busy = drawn.length > 1 } = typeof one.walks === 'object' ? one.walks : {}; // prettier-ignore
    const gait = one.walks && pen.glides ? gaitOf(pen, agent, child) : undefined,
      first = count;
    figure(pen, one, gait ? FLAP_PASSING : step, px, py, paint, accent, 0, crown);
    if (gait && count > first) limbs(pen, gait, pen.who!, paint, child, busy, !staged);
    pen.base = before;
  }
  pen.tying = pen.yields = false;
  pen.tied = undefined;
  pen.flags = terrain;
}

/** Lays out an agent in the size that fits it: some are drawn larger than all the others. */
export function layOne(pen: Pen, agent: VisibleAgent) {
  // A street vendor, or a child with a kite, who would be a mark among others is larger, to be told
  // from afar, and the kite itself is large from everywhere.
  const own = (pen.holder = pen.size);
  if (own > 1 && agent.kite) pen.size = 1;
  else if (own > 2 && agent.kiting) pen.size = 2;
  // What an enforcer's hands say has to be read from wherever the jam is.
  else if (own > 2 && pen.wide < SIGNS.far && isEnforcer(agent)) pen.size = 2;
  else if (own > 2 && agent.peddler) pen.size = own - 1;
  try {
    lay(pen, agent);
  } catch (error) {
    leaveOut(error as Error, agent.kind);
    pen.settle();
  }
  pen.size = own;
  // Whatever comes next may be nobody's, and on the ground.
  pen.base = pen.low = 0;
  pen.tips = undefined;
}

/** Has a boat, or whoever is in it, tip as a wave gets to it. */
function tips(pen: Pen, { lng, lat }: VisibleAgent) {
  const heave = pen.frame.heaves?.([lng, lat]);
  if (heave) pen.tips = [heave.east, heave.south].map((by) => (by * TIPS) / pen.metersPerPx) as [number, number]; // prettier-ignore
}

function lay(pen: Pen, agent: VisibleAgent) {
  const { box, frame, size, tall, time, wide } = pen;
  const { vehicle, kind, peddler } = agent;
  pen.long = shadowOf(agent);
  pen.owner = agent.inspectionId ?? -1;
  pen.who = idOf(agent);
  pen.flags = held(pen, lifeFocusOf(agent)) | (pen.aloft ? CellBit.bird : 0);
  // One with its beacon on only stands there: its crew is at work, and its lamps are its own.
  if (agent.works || agent.branch || (agent.parked && !agent.beacon)) pen.flags |= Flag.still;
  pen.body = false;
  pen.base = (agent.up ?? 0) + (agent.aboard ? DECK : 0);
  if (pen.stand && (kind === 'boat' || agent.aboard)) tips(pen, agent);
  pen.low = isAfloat(agent) ? lowAt(pen, [agent.lng, agent.lat]) : 0;
  // A stall stays where it is as well, with its vendor, and so does an animal in its mud.
  const stuck = agent.bathes !== undefined && kind !== 'boat';
  pen.standing =
    !pen.aloft &&
    !!(
      isPut(agent) ||
      agent.eventFootprint ||
      (agent.line?.layer && !agent.line.layer.string) ||
      vehicle === 'cart' ||
      stuck
    );
  pen.glides = pen.gliding && !pen.standing && GLIDES[gliderOf(agent)];
  pen.followed =
    agent.inspectionId !== undefined && agent.inspectionId === frame.followed?.inspectionId;
  // A boat's crew is laid out right after it, and keeps to its seats.
  if (!agent.aboard) pen.anchor = undefined;
  const swung = pen.aloft || agent.dizzy ? Math.floor((pen.aloft?.age ?? time) * SWING) : 0;
  // On foot they turn round and round, on wheels it only rocks.
  pen.spin = vehicle ? WOBBLE[swung & 3]! : swung;
  if (agent.line) {
    pen.flags |= agent.line.layer?.bit ?? CellBit.boat;
    if (agent.line.layer?.string) kiteString(pen, agent.line);
    else {
      // Its ends are under the boats it is tied to.
      pen.below = true;
      line(pen, agent.line);
      pen.below = false;
    }
    return;
  }
  let [x, y] = pxOf(pen, agent.lng, agent.lat);
  face(pen, agent);
  if (agent.bump) {
    // The body leans back as its front wheels go up, and then forward.
    const lean = (agent.bump[1] - agent.bump[0]) * BUMP.leans;
    x += pen.fx * lean;
    y += pen.fy * lean;
  }
  if (agent.works) {
    pen.glides = false;
    works(pen, agent, agent.works, x, y, idOf(agent));
    return;
  }
  const paint = pen.paintOf(agent.paint);
  if (isAloft(agent)) {
    const { afoot, swims, pose } = agent.bird ?? {};
    const low = agent.drawn && pose === BirdPose.perched;
    pen.flags |= low && swims ? CellBit.boat : low && afoot ? CellBit.person : CellBit.bird;
    if (agent.kite) kite(pen, agent.kite, x, y, paint);
    else if (agent.drawn) parts(pen, agent, agent.drawn, x, y);
    else birdLook(pen, agent, x, y);
    return;
  }
  if (agent.branch) {
    // On the road or beside it, as people are; a crown hides only what is under it. Not a
    // vehicle's bit: its leaves don't shine like glass.
    pen.flags |= CellBit.person;
    limb(pen, agent, agent.branch, x, y);
    return;
  }
  // Whoever is aboard has the boat right around them.
  pen.flags |= agent.aboard
    ? CellBit.boat | Flag.bare
    : kind === 'boat'
      ? CellBit.boat
      : CellBit.person | (agent.bathing ? CellBit.boat : 0);
  if (agent.candle) pen.flags |= Flag.candle;
  if (agent.drawn) {
    parts(pen, agent, agent.drawn, x, y);
    return;
  }
  if (agent.eventFootprint) {
    const { length, width } = agent.eventFootprint;
    const cols = Math.round((Math.abs(pen.fx) * length + Math.abs(pen.rx) * width) / box[0]) || 1;
    const rows = Math.round((Math.abs(pen.fy) * length + Math.abs(pen.ry) * width) / box[1]) || 1;
    const { glyph } = agent;
    const now = Math.floor(time * 1.5) % 3;
    const height = glyph === ProcessionGlyph.canopy ? TALL.canopy : TALL.stage;
    pen.casting = { height };
    pen.base = height;
    add(
      pen,
      `${cols}x${rows}${glyph}${now}`,
      () => stage(cols, rows, glyph, now),
      x,
      y,
      paint,
      CREAM,
      FLOWERS,
    );
    pen.base = 0;
    return;
  }
  if (vehicle) {
    const terrain = pen.flags,
      before = count;
    pen.course = courseOf(agent);
    const { lamps, parking } = agent;
    pen.squeezes = !agent.parked && (parking === 'turns' || parking === 'backs');
    const stays = isPut(agent) || agent.wreck || agent.tow;
    const alarm =
      lamps?.kind === 'hazard'
        ? stays && size <= LAMPED && lamps.on
        : agent.parked && lamps?.kind === 'reverse';
    // It finds its room as if its lamps were off, or it and its neighbors would move each time they
    // go on, and whoever stands beside it would be gone; and then they shine over all of them.
    // All of a stall is under its tarp, once that is out, unless one can look in below it.
    if (pen.stand || agent.tarp?.open !== 1)
      craft(pen, alarm ? { ...agent, lamps: undefined } : agent, vehicle, x, y);
    if (kind === 'vehicle' && !pen.aloft && count > before && (pen.glides || agent.parked)) {
      const far = Math.hypot(pen.fx, pen.fy) || 1;
      const at = before * STRIDE;
      vehicles.push(before);
      abreast.push({
        stamp: drawn[before]!,
        x: list[at]! * box[0],
        y: list[at + 1]! * box[1],
        way: [pen.fx / far, pen.fy / far],
        reach: (far * VEHICLES[vehicle].length) / 2,
        stands: !pen.glides,
      });
    }
    if (alarm && count > before) {
      pen.flags = terrain | Flag.bare;
      pen.alarmed = true;
      craft(pen, agent, vehicle, x, y);
      pen.alarmed = false;
    }
    pen.flags = terrain;
    pen.body = pen.squeezes = false;
    pen.course = undefined;
    if (agent.wreck) bumped(pen, vehicle, agent.wreck, idOf(agent) ?? 0, x, y);
    if (agent.tow) {
      pen.flags = terrain | CellBit.vehicle;
      pen.body = true;
      towing(pen, agent, agent.tow, before, x, y);
      face(pen, agent);
      pen.flags = terrain;
      pen.body = false;
    }
    if (agent.cones) {
      pen.body = true;
      atWork(pen, agent);
      pen.flags = terrain;
      pen.body = false;
    }
    if (agent.boom) {
      boom(pen, agent, agent.boom);
      pen.flags = terrain;
      pen.body = false;
    }
    if (agent.arm) {
      diggerArm(pen, agent, agent.arm);
      pen.flags = terrain;
      pen.body = false;
    }
    if (count > before && !agent.parked && size <= LAMPED && flashLit(agent.flash))
      glare(pen, vehicle, x, y);
    if (kind === 'vehicle' && time) {
      const deep = depthOf(pen, agent);
      pen.flags = CellBit.vehicle | held(pen, 'traffic') | (pen.flags & Flag.still);
      if (wades(deep)) wade(pen, agent, vehicle, deep, x, y);
      // Drops would be as large as itself behind one that is hardly a character.
      else if (agent.speed && !frame.weather.waterFeatures && VEHICLES[vehicle].length >= 2 * wide)
        spray(pen, agent, vehicle, x, y, agent.speed);
      pen.flags = terrain;
    }
    if (agent.tarp) tarp(pen, agent, agent.tarp, x, y, count > before);
    // In the rain a tarp is pulled out over the sheets, and between the umbrellas.
    if (agent.cover && (agent.cover.form === 'umbrella' || agent.tarp?.open !== 1))
      cover(pen, agent, agent.cover, x, y, count > before);
    if (agent.people) people(pen, agent, x, y, true);
    return;
  }
  pen.flags |= Flag.whole;
  if (peddler?.lamp && !pen.aloft && wide < SIZES[3]) lamplight(pen, x, y, peddler.lamp);
  if (agent.wand && !pen.aloft && wide < SIGNS.far) {
    // Under the wand where they hold it out, and else round their feet, wherever their arms are.
    const ahead = agent.work === 'halt' ? Math.max(WAND.ahead, 1.5 * tall) : 0;
    lamplight(pen, x + pen.fx * ahead, y + pen.fy * ahead, 1, WANDLIGHT);
  }
  if (peddler && isPeddlerCart(peddler.prop)) {
    const far = Math.hypot(pen.fx, pen.fy) || 1;
    const least = peddlerCartOffset(peddler.prop);
    const ahead = ([cols, rows]: readonly [number, number]) => {
      const by = Math.max(
        least,
        Math.min((cols * wide * far) / Math.abs(pen.fx), (rows * tall * far) / Math.abs(pen.fy)),
      );
      return [x + pen.fx * by, y + pen.fy * by] as const;
    };
    pen.body = true;
    pen.casting = { height: VEHICLES[peddler.prop].height };
    figure(pen, peddler.prop, 0, ...ahead(CART_ROOM[size]!), paint, MANGO, 0, SERVED.cone[1]);
    if (peddler.parasol > 0.5) {
      pen.flags |= Flag.bare | Flag.high;
      pen.riding = true;
      const [cloth, between] = PARASOL.colors[Math.floor(ownOf(idOf(agent), 27) * PARASOL.colors.length)]!; // prettier-ignore
      const before = count;
      pen.casting = { height: TALL.thin, up: TALL.parasol };
      figure(pen, 'parasol', beat(pen, agent, RATES.parasol), ...ahead(PARASOL.room[size]!), cloth, between); // prettier-ignore
      pressable(pen, agent, before);
      pen.riding = false;
      pen.flags &= ~(Flag.bare | Flag.high);
    }
    pen.body = false;
  }
  const prop = PROPS[agent.glyph ?? ''] ?? (agent.prop === 'ball' && 'ball');
  if (prop) {
    pen.base = (agent.up ?? 0) + (CARRIED[prop] ?? 0);
    figure(pen, prop, beat(pen, agent, RATES[prop]), x, y, paint, CREAM, 0, FLOWERS);
    pen.base = 0;
  } else if (kind === 'dog' || kind === 'cat') pet(pen, agent, kind, x, y);
  else if (agent.fowl) fowlLook(pen, agent, agent.fowl, x, y);
  else if (agent.kite) kite(pen, agent.kite, x, y, paint);
  else {
    const id = agent.inspectionId ?? agent.drawSeed,
      from = count;
    people(pen, agent, x, y);
    if (agent.stays && !pen.measured && id !== undefined && pen.glides && count > from) folk.push({ id, from, end: count }); // prettier-ignore
  }
  if (agent.dropped) {
    const [scoop, ...colors] = SERVED.cone;
    const of = Math.floor(ownOf(whoIs(agent, agent.people![0]!, 0), 8) * colors.length);
    // It lies on the ground, whoever dropped it walks on.
    pen.standing = true;
    pen.glides = false;
    mark(pen, scoop[0]!, ...pxOf(pen, ...agent.dropped), colors[of]!);
  }
  if (peddler?.steams && time && !pen.aloft && wide < SIZES[2]) steam(pen, agent, x, y);
}

/**
 * A canopy hung with bunting and lights, a table with candles and flowers, or the boards of a stage,
 * from above; `now`, 0-2, is which of the lights are bright.
 */
const stage = (cols: number, rows: number, glyph: string | undefined, now: number): Stamp => {
  // A character and what it is, one after the other.
  const at = (col: number, row: number) => {
    const [end, side] = [!row || row === rows - 1, !col || col === cols - 1];
    if (glyph === ProcessionGlyph.table) return ['*L', '=p', '%c', '=l'][(col + row * 2) & 3]!;
    if (end && side) return '+t';
    if (glyph !== ProcessionGlyph.canopy) return end ? '-p' : side ? '|p' : '=r';
    if (!end && !side && row !== rows >> 1) return '  ';
    return (col + row) % 2
      ? ['vp', 'va', 'vc'][(col >> 1) % 3]!
      : (col + row) % 3 === now
        ? '*b'
        : '.a';
  };
  return artStamp(
    Array.from({ length: rows }, (_, row) => {
      const cells = Array.from({ length: cols }, (_, col) => at(col, row));
      return [cells.map((cell) => cell[0]).join(''), cells.map((cell) => cell[1]).join('')];
    }),
  );
};
