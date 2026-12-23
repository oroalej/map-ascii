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
import {
  dipAt,
  DIPS,
  hands,
  hauledIn,
  lampAt,
  netAt,
  PADDLE,
  PLACES,
  pose,
  pull,
  ROUND,
  standing,
  walks,
  type FishBoat,
  type Place,
} from './fisher-boat';
import { drawDip, drawGlints, drawLamp, moths } from './lamp-fish';
import { drawCatch, drawLine, drawNet, drawSplash, flown, flying, hauled, sinking } from './net';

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

/** The boat, and whoever fishes from it right after it (drawings/agents.ts). */
export function aboard(boat: Boat, clock: number, dark: boolean): [VisibleAgent, VisibleAgent] {
  const { crew, does, speed, from, faces, glow, since } = boat;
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
  return [
    {
      ...{ kind: 'boat', vehicle: 'baroto', lng, lat, flap: 0, ...all },
      ahead: from({ x: at.x + cos, y: at.y + sin }),
      side: from({ x: at.x + sin, y: at.y - cos }),
      ...{ paint: crew.paint, drawSeed: crew.boat },
      ...(speed > 0.05 && { wake: Math.min(1, speed / 2.5) }),
      ...(glow > 0 && { lantern: { ahead: PLACES.lamp, glow } }),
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

/** The net, in the air and on the water, with its line. */
export function round(boat: Boat, clock: number, wide: number): LiveTouch[] {
  const { does, since, target, from, fish, spot } = boat;
  const age = clock - since;
  const { seed } = spot;
  const at = (place: Place, id: number, draw: LiveTouch['draw'], over = false): LiveTouch => ({
    ...{ id, at: from(place), seconds: Infinity, age, glides: true, draw },
    ...(over ? { layer: 'over' } : { layer: 'water', under: true }),
  });
  /** Its line, from the hands to so far short of the middle of the net, m. */
  const line = (to: Place, short: number, slack: boolean, over = false) => {
    const hand = hands(boat, clock);
    const [dx, dy] = [to.x - hand.x, to.y - hand.y];
    const share = Math.max(0, 1 - short / Math.max(0.01, Math.hypot(dx, dy)));
    return at(hand, 1, (pen) => drawLine(pen, [dx * share, -dy * share], slack), over);
  };
  if (does === 'flies') {
    const hand = hands(boat, clock);
    const share = flown(age);
    const place = {
      x: hand.x + (target.x - hand.x) * share,
      y: hand.y + (target.y - hand.y) * share,
    };
    const look = flying(age);
    const net = at(place, 0, (pen) => drawNet(pen, look), true);
    return wide < 0.6 ? [line(place, look.radius, true, true), net] : [net];
  }
  if (does === 'sinks') {
    const look = sinking(age);
    const [turn, splash] = [seed + boat.rolls, 2] as const;
    return [
      line(target, look?.radius ?? 0.4, true),
      ...(look ? [at(target, 0, (pen) => drawNet(pen, look))] : []),
      at(target, splash, (pen) => drawSplash(pen, age, turn)),
    ];
  }
  if (does !== 'hauls') return [];
  const share = hauledIn(boat, clock);
  const look = hauled(share);
  const place = netAt(boat, clock);
  return [
    line(place, look.radius * 0.9, false),
    at(place, 0, (pen) => {
      drawNet(pen, look);
      drawCatch(pen, share, age, fish, seed + boat.rolls);
    }),
  ];
}

/** The lamp and whoever comes to it, and the hand net. */
export function light(boat: Boat, clock: number, wide: number, dark: boolean): LiveTouch[] {
  const { glow, shoal, from, does, dipped, spot, way } = boat;
  const { seed } = spot;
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
  if (glow > 0) {
    // They keep to the water, whichever way the boat rocks.
    const still = {
      x: boat.x + Math.cos(way) * PLACES.lamp,
      y: boat.y + Math.sin(way) * PLACES.lamp,
    };
    all.unshift({
      ...{ ...at(still), id: 302, layer: 'water', under: true },
      draw: (pen) => drawGlints(pen, clock, glow, seed),
    });
  }
  if (glow > 0 || (does === 'sits' && dark))
    all.push({
      ...{ ...at(lamp), id: 303, layer: 'over', glides: true, draw: (pen) => drawLamp(pen, glow) },
    });
  if (glow > 0.6) all.push(...moths(seed, clock, wide, by));
  return all;
}
