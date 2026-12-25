/**
 * A click on a building knocks on it: a window opens in its wall near the click, and whoever looks
 * out likes it less each time. A church with a bell rings it instead (bell.ts), and a gas station has
 * no wall: whoever works at its pumps comes out from under its roof.
 */
import { EMOJI_EVENING, localMetricProjection, type EmojiMood } from '@atlas/shared';
import { DAYTIME_KINDS } from '../classes';
import { sample } from '../life/exhaust';
import { hashString } from '../life/random';
import type { FeatureInfo } from '../raster/geometry';
import { FUEL } from '../raster/roof-looks';
import { print } from './art';
import { ringBell } from './bell';
import type { TouchedGround } from './ground';
import { characterMeters } from './ink';
import type { Pen, React, Touch, TouchScene } from './touches';

/** Where nobody is by night, besides `DAYTIME_KINDS`: shops, schools, churches. */
const DAYTIME = {
  classes: ['building_religious', 'building_school', 'building_market', 'building_station'],
  kinds:
    /^(amenity|shop|leisure|historic|railway)=|=(warehouse|church|chapel|cathedral|mosque|temple|civic|government|kindergarten|supermarket|kiosk)$/,
};
const worksByDay = ({ class: cls, kind = '' }: FeatureInfo) =>
  cls !== 'building_hospital' &&
  (DAYTIME.classes.includes(cls) || DAYTIME_KINDS.has(kind) || DAYTIME.kinds.test(kind));
/** When there is somebody at a gas station's pumps, minutes of the day. */
const PUMPS = { from: 5 * 60, to: 23 * 60 } as const;
/** What has no window anyone could look out of. */
const SHED =
  /=(shed|garages?|roof|carport|parking|shelter|toilets|sty|stable|greenhouse|silo|ruins|construction|storage_tank|\w+_tower)$/;
/** In how many houses nobody is home, by night and by day; each keeps to it for an hour. */
const OUT = { night: 1 / 6, day: 1 / 3 } as const;

/** How they look out of the window: a look after another, `beat` seconds each. */
type Manner = { beat: number; looks: readonly string[] };
const LOOKS: Partial<Record<EmojiMood, Manner>> = {
  sleepy: { beat: 0.5, looks: [' o ', ' o ', 'o  ', 'o  ', ' o ', '  o', '  o'] },
  yawn: { beat: 0.5, looks: [' o ', ' O ', ' O ', ' o ', 'o  ', ' o ', '  o'] },
  gossip: { beat: 0.4, looks: ['o  ', 'o  ', ' o ', '  o', '  o', ' o '] },
  wave: { beat: 0.25, looks: [' o/', ' o-'] },
  happy: { beat: 0.35, looks: ['\\o/', ' o '] },
  sideeye: { beat: 0.6, looks: [' o ', '  o', '  o', ' o '] },
  impatient: { beat: 0.3, looks: [' o ', ' o!'] },
  angry: { beat: 0.2, looks: [' o/', ' o!'] },
  furious: { beat: 0.15, looks: ['\\o/', '!o!', '\\o/', '-o-'] },
};
/**
 * How it goes, s after the click: the light goes on, it opens, someone comes, they go, it shuts, the
 * light goes out, and nothing is left of it. Faster each time, and in the end nobody comes. After
 * the first it is open at once, as whoever is still at it would not shut it to open it again.
 */
const VISITS = [
  { light: 0.7, opens: 0.95, comes: 1.15, goes: 4.9, shuts: 5.2, dark: 5.6, over: 5.9 },
  { light: 0, opens: 0, comes: 0.45, goes: 3.7, shuts: 3.9, dark: 4.2, over: 4.4 },
  { light: 0, opens: 0, comes: 0.25, goes: 3.4, shuts: 3.5, dark: 3.7, over: 3.9 },
  { light: 0, opens: 0, comes: 0, goes: 0, shuts: 0.45, dark: 0.75, over: 1.1 },
] as const;
type Visit = (typeof VISITS)[number];
const isOpen = ({ opens, shuts }: Visit, age: number) => age >= opens && age < shuts;
const BUBBLE_SECONDS = 3.5;

/** By night they have the lamp on, or without power a candle: the light, and what it falls on. */
const LAMPLIGHT = { light: 0xffc75c, frame: 0xc98f45, skin: 0xffe9d2 } as const,
  CANDLELIGHT = { light: 0xe07a2c, frame: 0x7d4a22, skin: 0xffb27a } as const;
type Light = typeof LAMPLIGHT | typeof CANDLELIGHT;
const FRAME = 0xd8c4a0,
  SKIN = 0xffc79a,
  KNOCK = 0xfff2cf;
/** From how many m a character its shutters and its lintel are left out, and all but one character. */
const SMALL = 0.8,
  FAR = 1.3;
/** How far from the click the window may be, m, and how closely the wall is looked for. */
const REACH = 12;
const STEP = 0.2;
/** How much ground in front of a wall must be clear to see it, m. */
const CLEAR = 1.2;

/** Of the walls the map shows, those to the south, the place nearest to the click, m from it. */
function wallNear(ground: TouchedGround, half: number, reach: number = REACH) {
  let nearest = Infinity;
  let wall: readonly [number, number] | undefined;
  // The concrete round a gas station is a part of it too.
  const stands = (east: number, south: number) =>
    ground.sameAt(east, south) && ground.kindAt(east, south) === 'building';
  // From the click outward, to the left and to the right of it by turns.
  for (let turn = 0; ; turn++) {
    const east = Math.ceil(turn / 2) * (turn % 2 ? -0.5 : 0.5);
    if (Math.abs(east) > Math.min(reach, nearest)) break;
    let house = false;
    for (let south = -reach; south <= reach + STEP; south += STEP) {
      const inside = house;
      house = stands(east, south);
      if (!inside || house) continue;
      const edge = south - STEP;
      const far = Math.hypot(east, edge);
      if (far >= nearest || far > reach) continue;
      const before = ground.kindAt(east, edge + CLEAR);
      if (before === 'building' || before === 'crown' || !ground.readAt(east, edge + CLEAR))
        continue;
      // Rather a little further off than out over a corner.
      const fits = [-half, half].every((aside) => stands(east + aside, edge - half));
      if (!fits && far + half >= nearest) continue;
      nearest = fits ? far : far + half;
      wall = [east, edge + STEP / 2];
    }
  }
  return wall;
}
/**
 * Where the window is: in the wall, on the edge of the roof where walls are too small to see, or
 * where no wall is near, in the roof under the click.
 */
function windowPlace(ground: TouchedGround, zoom: number) {
  const [wide, tall] = characterMeters(ground, { zoom });
  const wall = wallNear(ground, wide * (wide < SMALL ? 3.5 : wide < FAR ? 2.5 : 0.5));
  // How far over it the bubble goes: clear of its lintel, where it has one.
  const up = wide < SMALL ? 2 : 1;
  if (!wall) return { at: ground.at, up };
  // From close by a wall is some rows high, and the lintel is in the first of them.
  const down = wide < 0.42 ? 1.5 : wide < FAR ? 0.5 : -0.5;
  return {
    at: localMetricProjection(ground.at).from([wall[0], -(wall[1] + down * tall)]),
    up,
  };
}

function drawWindow(pen: Pen, visit: Visit, light?: Light, manner?: Manner) {
  const { age, wide } = pen;
  if (age < visit.light) return;
  const by = age < visit.dark ? light : undefined;
  const lit = !!by;
  const open = isOpen(visit, age);
  const who =
    manner && age >= visit.comes && age < visit.goes
      ? manner.looks[Math.floor((age - visit.comes) / manner.beat) % manner.looks.length]
      : undefined;
  const { frame, skin } = by ?? { frame: FRAME, skin: SKIN };
  if (wide >= FAR) {
    // One character: the window, or the head of whoever is in it, with a shout in between if furious.
    if (who) print(pen, [/!|o/i.exec(who)![0]], skin, { glows: lit });
    else print(pen, [lit ? '"' : '#'], by?.light ?? frame, { glows: lit });
    return;
  }
  const close = wide < SMALL;
  if (close) {
    print(pen, ['·.___.·'], frame, { down: -1, glows: lit });
    print(pen, ["·'---'·"], frame, { down: 1, glows: lit });
  }
  print(pen, [close && open ? '·/[···]\\·' : '·[···]·'], frame, { glows: lit });
  if (!open) print(pen, ['=|='], frame, { glows: lit });
  // Whoever stands before the lamp takes some of its light, and shows against the rest.
  else if (by) print(pen, [':::'], who ? by.frame : by.light, { glows: true });
  if (who) print(pen, [who], skin, { glows: lit });
}
/** What falls out of the lit window: on the ground, so whoever walks by there walks over it. */
function drawLight(pen: Pen, visit: Visit) {
  if (pen.wide >= FAR || !isOpen(visit, pen.age)) return;
  const close = pen.wide < SMALL;
  print(pen, [close ? '.:":.' : '.:.'], LAMPLIGHT.frame, { down: close ? 2 : 1, glows: true });
}

/** Two or three short raps, until someone comes: a knuckle on the wood, and then the sound of it. */
function drawKnocks(pen: Pen, again: number, until: number) {
  const apart = again ? 0.17 : 0.26;
  const [rap, since] = [Math.floor(pen.age / apart), pen.age % apart];
  if (rap > (again > 1 ? 2 : 1) || rap * apart >= until || since > 0.2) return;
  if (pen.wide >= FAR || since < 0.07) print(pen, ['*'], KNOCK);
  else print(pen, ["·'·", '-·-', '·.·'], KNOCK);
}

/** How far from the click the edge of such a roof is looked for, m: it is large, and has no wall in it. */
const CANOPY = 22;
/** On the ground before the roof over the pumps, a step or two from its edge. */
function besideRoof(ground: TouchedGround, zoom: number) {
  const [wide, tall] = characterMeters(ground, { zoom });
  const edge = wallNear(ground, wide * 1.5, CANOPY);
  return edge ? localMetricProjection(ground.at).from([edge[0], -(edge[1] + 2.5 * tall)]) : ground.at; // prettier-ignore
}
/** Whoever works at the pumps, in front of whom there is no window: only them, waving. */
function drawAttendant(pen: Pen, visit: Visit, manner: Manner) {
  if (pen.age < visit.comes || pen.age >= visit.goes) return;
  const look =
    manner.looks[Math.floor((pen.age - visit.comes) / manner.beat) % manner.looks.length]!;
  print(pen, [pen.wide < FAR ? look : 'o'], SKIN, { glows: true });
}

const moodOf = (
  { again, chance, minutes }: TouchScene,
  night: boolean,
  place: 'house' | 'pumps' | 'school',
): EmojiMood => {
  const either = (one: EmojiMood, other: EmojiMood) => (chance(1) < 0.5 ? one : other);
  if (again > 1) return 'furious';
  if (again) return either(night ? 'impatient' : 'sideeye', 'angry');
  if (place === 'pumps') return 'refuel';
  if (place === 'school') return 'study';
  if (night) return either('sleepy', 'yawn');
  return minutes >= EMOJI_EVENING.start ? 'happy' : either('gossip', 'wave');
};
const TEMPER: Partial<Record<EmojiMood, number>> = {
  sideeye: 1,
  impatient: 1,
  angry: 2,
  furious: 3,
};

/** Whether anyone is in there to hear it. */
function atHome(house: FeatureInfo, { minutes, empty }: TouchScene, night: boolean) {
  if (empty?.(house)) return false;
  if (SHED.test(house.kind ?? '')) return false;
  if (house.kind === FUEL) return minutes >= PUMPS.from && minutes < PUMPS.to;
  if (worksByDay(house)) return !night;
  const roll = sample(hashString(house.id), Math.floor(minutes / 60), 0);
  return roll >= (night ? OUT.night : OUT.day);
}

/** How far around a school's wing its grounds are looked for, m, and on how many of eight sides they lie. */
const GROUNDS = { reach: 14, step: 2, sides: 5 } as const;
/** Whether it is a school, or one of the plain buildings that stand in a school's grounds. */
function atSchool({ classAt, feature }: TouchedGround) {
  if (feature?.class === 'building_school') return true;
  let sides = 0;
  for (let side = 0; side < 8; side++) {
    const [east, south] = [Math.cos((side * Math.PI) / 4), Math.sin((side * Math.PI) / 4)];
    for (let far: number = GROUNDS.step; far <= GROUNDS.reach; far += GROUNDS.step)
      if (classAt(east * far, south * far) === 'building_school') {
        sides++;
        break;
      }
  }
  return sides >= GROUNDS.sides;
}

/** Someone comes to the window, or nobody without a `mood`. */
function lookOut(
  { at, up }: { at: Touch['at']; up: number },
  key: string,
  visit: Visit,
  light?: Light,
  mood?: EmojiMood,
): Touch[] {
  const { comes: from, goes, over: seconds } = visit;
  return [
    {
      at,
      key,
      seconds,
      layer: 'over',
      draw: (pen) => drawWindow(pen, visit, light, mood && LOOKS[mood]),
      ...(mood && { bubble: { mood, from, to: Math.min(goes, from + BUBBLE_SECONDS), up } }),
    },
    // A candle is too weak to light the street.
    ...(light === LAMPLIGHT
      ? [{ at, key: `${key}/light`, seconds, layer: 'ground' as const, draw: (pen: Pen) => drawLight(pen, visit) }] // prettier-ignore
      : []),
  ];
}
/** A noise at night wakes someone (touch/chickens.ts), who `comes` to a window at a place in its wall. */
export function wake(
  at: Touch['at'],
  { key, mood, dark, zoom }: { key: string; mood: EmojiMood; dark: boolean; zoom: number },
) {
  const up = characterMeters({ at }, { zoom })[0] < SMALL ? 2 : 1;
  const [visit] = VISITS;
  const touches = lookOut({ at, up }, key, visit, dark ? CANDLELIGHT : LAMPLIGHT, mood);
  return { touches, comes: visit.comes };
}

/** A farm hut (fields/): only the fields know of it, and it is knocked on as any house. */
export type Hut = { at: readonly [number, number]; id: string };
export const hutGround = ({ at, id }: Hut): TouchedGround => {
  const sameAt = (east: number, south: number) => Math.hypot(east, south) < 2;
  const kindAt = (east: number, south: number) => (sameAt(east, south) ? 'building' : 'grass');
  const feature = { id, class: 'building' };
  return {
    kind: 'building',
    at,
    feature,
    sameAt,
    kindAt,
    classAt: () => undefined,
    readAt: () => true,
  };
};

export const knock: React = (ground, scene) => {
  const { feature, at } = ground;
  const { again, zoom } = scene;
  if (!feature) return undefined;
  const key = `building/${feature.parentId ?? feature.id}`;
  if (!scene.past && scene.rings(feature))
    return { touches: [ringBell(at, key)], reply: { kind: 'bell', feature } };
  if (scene.factual(feature)) return undefined;

  const night = scene.night > 0.5;
  const light = !night ? undefined : scene.dark ? CANDLELIGHT : LAMPLIGHT;
  const visit = VISITS[again];
  const pumps = feature.kind === FUEL;
  const school = !pumps && atSchool(ground);
  const home = school ? !night : atHome(feature, scene, night);
  const mood =
    home && again < 3
      ? moodOf(scene, night, pumps ? 'pumps' : school ? 'school' : 'house')
      : undefined;
  const until = mood && visit ? visit.comes : Infinity;
  const touches: Touch[] = [
    { at, seconds: 0.55, layer: 'over', draw: (pen) => drawKnocks(pen, again, until) },
  ];
  if (pumps) {
    if (visit && mood)
      touches.push({
        at: besideRoof(ground, zoom),
        key,
        seconds: visit.goes,
        layer: 'over',
        draw: (pen) => drawAttendant(pen, visit, LOOKS[mood] ?? LOOKS.wave!),
        bubble: { mood, from: visit.comes, to: Math.min(visit.goes, visit.comes + BUBBLE_SECONDS), up: 1 }, // prettier-ignore
      });
  } else if (visit && home)
    touches.push(...lookOut(windowPlace(ground, zoom), key, visit, light, mood));
  const visitor = visit && mood && { mood, temper: TEMPER[mood] ?? 0, comes: visit.comes };
  return { touches, reply: { kind: 'knock', feature, ...(visitor && { visitor }) } };
};
