/**
 * How a small boat that fishes looks (wildlife/fishers.ts): the boat and whoever is in it, the net and
 * its line, and the lamp with the fish round its light.
 */
import { drawSeedOf, sample } from '../life/exhaust';
import { headwear } from '../life/headwear';
import { SHIRT_PAINTS } from '../life/people';
import type { VisibleAgent } from '../life/simulate';
import { VEHICLES } from '../life/vehicles';
import type { LiveTouch } from '../touch/touches';
import { DIPS, PADDLE, ROUND, walks, WAVES, type FishBoat } from './fisher-boat';
import {
  dipAt,
  hands,
  hauledIn,
  lampAt,
  netAt,
  PLACES,
  pose,
  pull,
  standing,
  type Place,
} from './fisher-pose';
import { drawDip } from './lamp-fish';
import { drawGlow, drawLamp } from './lamp-light';
import {
  drawCatch,
  drawLine,
  drawNet,
  drawSplash,
  enlarged,
  flown,
  flying,
  hauled,
  NET,
  sinking,
} from './net';
import { apart, bearing, off } from './plane';

const LABELS = {
  'net-fishing': 'Net fishing (simulated)',
  'lamp-fishing': 'Lamp fishing (simulated)',
} as const;

/** What never changes about a boat and whoever is in it. */
type Crew = { boat: number; who: number; paint: number; shirt: number };
export function crewOf(seed: number): Crew {
  const { paints } = VEHICLES.baroto;
  const pick = <T>(all: readonly T[], tag: number) =>
    all[Math.floor(all.length * sample(seed, tag, 701))]!;
  // Most of them wear a wide straw hat.
  const hatted = sample(seed, 0, 701) < 0.7;
  let who = drawSeedOf(seed, 1);
  for (let i = 2; hatted && i < 90 && headwear('adult', undefined, who * 8) !== 'straw'; i++)
    who = drawSeedOf(seed, i);
  return { boat: drawSeedOf(seed, 0), who, paint: pick(paints, 1), shirt: pick(SHIRT_PAINTS, 2) };
}

export type Boat = FishBoat & { crew: Crew };

/**
 * The boat, and whoever fishes from it right after it (drawings/agents.ts). `shines`: how much of its
 * light the lamp has at this zoom, 0-1.
 */
export function aboard(
  boat: Boat,
  clock: number,
  dark: boolean,
  shines: number,
): [VisibleAgent, VisibleAgent] {
  const { crew, does, speed, from, faces, since, minded, spot } = boat;
  const glow = boat.glow * shines;
  const at = pose(boat, clock);
  const [cos, sin] = [Math.cos(at.way), Math.sin(at.way)];
  const known = does === 'sits' && (dark || glow > 0) ? 'lamp-fishing' : 'net-fishing';
  const all = { known, fieldLabel: LABELS[known] } as const;
  const [lng, lat] = from(at);
  const stands = standing(boat, clock);
  const [x, y] = from(stands);
  const paddles = does === 'paddles' && !walks(boat);
  const goes = speed > 0.03 || Math.abs(boat.turning) > 0.03;
  const steps = walks(boat) ? Math.floor(clock * 2.6) & 1 : 0;
  const figure = paddles ? 'rower' : does === 'sits' && !walks(boat) ? 'seated' : 'adult';
  const fishes = walks(boat) ? undefined : doing(boat, clock);
  const minds = clock >= minded && clock < minded + WAVES.shows;
  return [
    {
      ...{ kind: 'boat', vehicle: 'baroto', lng, lat, flap: 0, ...all },
      ahead: from({ x: at.x + cos, y: at.y + sin }),
      side: from({ x: at.x + sin, y: at.y - cos }),
      ...{ paint: crew.paint, drawSeed: crew.boat },
      ...(speed > 0.05 && { wake: Math.min(1, speed / 2.5) }),
      ...(glow > 0 && { lantern: { ahead: PLACES.lamp, glow } }),
      // Whoever is aboard has no bubble of their own (life/emoji-view.ts), so the boat has it.
      ...(minds && {
        emoji: {
          id: `fisher/${spot.key}/${Math.round(minded)}`,
          subject: 'person',
          mood: 'sideeye',
        },
      }),
    },
    {
      ...{ kind: 'person', aboard: true, lng: x, lat: y, flap: steps, ...all },
      ahead: from({ x: stands.x + Math.cos(faces), y: stands.y + Math.sin(faces) }),
      drawSeed: crew.who,
      people: [{ figure, paint: crew.shirt, lateral: 0, back: 0, flap: steps }],
      ...(fishes !== undefined && { fishes }),
      ...(paddles && {
        stroke: goes ? ((Math.floor((clock - since) * 2 * PADDLE.strokes) & 1) as 0 | 1) : 0,
      }),
    },
  ];
}
/** Which step of the figure `fisher` they are at (`VisibleAgent.fishes`), if at one. */
function doing(boat: FishBoat, clock: number): number | undefined {
  const { does, since, until, dipped } = boat;
  const age = clock - since;
  switch (does) {
    case 'waits':
      return 0;
    case 'twists':
      return 1;
    case 'flies':
      return 2;
    case 'sinks':
      // The line runs out through their hands, and they hold it.
      return age < 0.5 ? 2 : 3;
    case 'hauls':
      return 3 + pull(boat, clock);
    case 'sorts':
      // Bent down to it, but for a look up now and then.
      return age < ROUND.bends * (until - since) && age % 3.4 < 2.7 ? 5 : 0;
    case 'sits': {
      const dips = clock - dipped - DIPS.turns;
      return dips >= 0 && dips < DIPS.takes - DIPS.turns - 0.3 ? 6 : undefined;
    }
    default:
      return undefined;
  }
}

/** How many characters across and down there are from the middle of whoever throws the net to its rim. */
const CLEAR = [2.6, 1.9] as const;

/** The net, in the air and on the water, with its line. */
export function round(boat: Boat, clock: number, wide: number, tall: number): LiveTouch[] {
  const { does, since, target, from, fish, spot } = boat;
  const age = clock - since;
  const { seed } = spot;
  const at = (place: Place, id: number, draw: LiveTouch['draw'], over = false): LiveTouch => ({
    ...{ id, at: from(place), seconds: Infinity, age, glides: true, draw },
    ...(over ? { layer: 'over', floats: true } : { layer: 'water', under: true }),
  });
  /**
   * Where a net so wide is drawn. From afar it is larger than it is, and would lie on whoever throws
   * it: there it is a little further out.
   */
  const clear = (to: Place, radius: number): Place => {
    const stands = standing(boat, clock);
    const way = bearing(stands, to);
    const rim = radius * enlarged(wide);
    const across = Math.cos(way) / (rim + CLEAR[0] * wide),
      down = Math.sin(way) / (rim + CLEAR[1] * tall);
    return off(stands, way, Math.max(apart(stands, to), 1 / Math.hypot(across, down)));
  };
  /** Its line, from the hands to a net so wide, m from its middle, that is there. */
  const line = (to: Place, radius: number, slack: boolean, over = false) => {
    const hand = hands(boat, clock);
    const [dx, dy] = [to.x - hand.x, to.y - hand.y];
    const share = Math.max(0, 1 - (radius * enlarged(wide)) / Math.max(0.01, Math.hypot(dx, dy)));
    return at(hand, 1, (pen) => drawLine(pen, [dx * share, -dy * share], slack), over);
  };
  if (does === 'flies') {
    const look = flying(age);
    const hand = hands(boat, clock);
    const place = clear(
      off(hand, bearing(hand, target), apart(hand, target) * flown(age)),
      look.radius,
    );
    const net = at(place, 0, (pen) => drawNet(pen, look), true);
    return wide < 0.6 ? [line(place, look.radius, true, true), net] : [net];
  }
  if (does === 'sinks') {
    const look = sinking(age);
    const turn = seed + boat.rolls;
    const place = clear(target, NET.radius);
    return [
      line(place, look?.radius ?? 0.4, true),
      ...(look ? [at(place, 0, (pen) => drawNet(pen, look))] : []),
      at(place, 2, (pen) => drawSplash(pen, age, turn)),
    ];
  }
  if (does !== 'hauls') return [];
  const share = hauledIn(boat, clock);
  const look = hauled(share);
  // From where it was drawn as it sank.
  const [lay, is] = [clear(target, NET.radius), netAt(boat, clock)];
  const place = {
    x: is.x + (lay.x - target.x) * (1 - share),
    y: is.y + (lay.y - target.y) * (1 - share),
  };
  return [
    line(place, look.radius * 0.9, false),
    at(place, 0, (pen) => {
      drawNet(pen, look);
      drawCatch(pen, share, age, fish, seed + boat.rolls);
    }),
  ];
}

/** The lamp and whoever comes to it, and the hand net. */
export function light(boat: Boat, clock: number, wide: number, shines: number): LiveTouch[] {
  const { shoal, from, dipped, way } = boat;
  const glow = boat.glow * shines;
  const lamp = lampAt(boat, clock);
  const by = ({ x, y }: Place) => from({ x: lamp.x + x, y: lamp.y + y });
  const all: LiveTouch[] = shoal ? shoal.touches(clock, wide, by) : [];
  const at = (place: Place): Pick<LiveTouch, 'at' | 'seconds' | 'age'> => ({
    ...{ at: from(place), seconds: Infinity, age: 0 },
  });
  const wets = clock - dipped - DIPS.turns;
  if (wets >= 0 && wets < 2.4)
    all.push({
      ...{ ...at(dipAt(boat, clock)), id: 301, layer: 'water', under: true, glides: true },
      draw: (pen) => drawDip(pen, wets),
    });
  if (!glow) return all;
  // The ripples keep to the water, whichever way the boat rocks.
  all.unshift({
    ...{ ...at(off(boat, way, PLACES.lamp)), id: 302, layer: 'water', under: true },
    draw: (pen) => drawGlow(pen, clock, glow),
  });
  all.push({
    ...{ ...at(lamp), id: 303, layer: 'over', floats: true, glides: true },
    draw: (pen) => drawLamp(pen, glow),
  });
  return all;
}
