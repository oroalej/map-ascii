import { expect, it } from 'vitest';
import { PLACE_CODES } from '../life/geometry';
import type { VisibleAgent } from '../life/simulate';
import { FISHERS, Fishers } from './fishers';
import { THROW } from './fisher-boat';
import { riverOn } from './fishing-testing';
import { metersTo, placeAt, sceneOn } from './frog-testing';
import { marksAt } from '../touch/testing';
import type { Wild, WildCue, WildScene } from './scene';
import { WallowSites } from './wallow-sites';

const river = riverOn({ degrees: 20 });
const base = sceneOn(river.land, { size: [300, 200], tiles: [river.tile], wide: 0.5 });
const NIGHT = { sunAltitude: -30, minutes: 20 * 60 } as const;
const place = (east: number, south: number) => {
  const [lng, lat] = placeAt(east, south);
  return { lng, lat };
};

/** Someone who watches: `play` takes the scene on by so many seconds, and hands out each frame. */
function watch(over: Partial<WildScene> = {}, fishers = new Fishers()) {
  let scene: WildScene = { ...base, clock: 100, time: 100, ...over };
  const play = (
    seconds: number,
    more: Partial<WildScene> = {},
    each: (wild: Wild, clock: number) => boolean | void = () => {},
  ): Wild => {
    scene = { ...scene, ...more };
    let wild: Wild = {};
    for (let i = 0; i < Math.max(1, Math.round(seconds * 30)); i++) {
      const [clock, time] = [scene.clock + 1 / 30, scene.time + 1 / 30];
      scene = { ...scene, clock, time };
      wild = fishers.update(scene);
      if (each(wild, clock)) break;
    }
    return wild;
  };
  fishers.update(scene);
  return { fishers, play };
}
const boatsOf = ({ added = [] }: Wild) => added.filter(({ kind }) => kind === 'boat');
const crewOf = ({ added = [] }: Wild) => added.filter(({ kind }) => kind === 'person');
const apart = (a: Pick<VisibleAgent, 'lng' | 'lat'>, b: Pick<VisibleAgent, 'lng' | 'lat'>) => {
  const [[ax, ay], [bx, by]] = [metersTo([a.lng, a.lat]), metersTo([b.lng, b.lat])];
  return Math.hypot(ax - bx, ay - by);
};

it('has the same few boats on the river whoever comes by, each with someone in it', () => {
  const wild = watch().play(0.5);
  const boats = boatsOf(wild);
  expect(boats.length).toBeGreaterThan(0);
  expect(boats.length).toBeLessThanOrEqual(FISHERS.most);
  expect(boatsOf(watch().play(0.5))).toEqual(boats);
  wild.added!.forEach((agent, i) => {
    expect(agent.fieldLabel).toBe('Net fishing (simulated)');
    expect(agent.known).toBe('net-fishing');
    expect(agent.drawSeed).toBeLessThan(0);
    expect(agent.inspectionId).toBeUndefined();
    expect(agent.kind).toBe(i % 2 ? 'person' : 'boat');
    if (i % 2) {
      expect(agent.aboard).toBe(true);
      expect(apart(agent, wild.added![i - 1]!)).toBeLessThan(2);
    }
    const [east, south] = metersTo([agent.lng, agent.lat]);
    expect(river.land(east, south)).toBe('water_river');
  });
});

it('is there from the first and gone where nobody could tell what it is', () => {
  const { play } = watch();
  // Everything is under way: they are not all at the start of a round.
  expect(boatsOf(play(0.3)).length).toBeGreaterThan(0);
  expect(play(0.1, { wide: 2.5 })).toEqual({});
  expect(boatsOf(watch({ tiles: [] }).play(1))).toHaveLength(0);
});

it('throws the net again and again on the water, hauls it in, and paddles on', () => {
  const { play } = watch();
  play(0.5);
  const cues: (WildCue & { clock: number })[] = [];
  const did = new Set<number | string>();
  let last: Wild | undefined;
  const counts = new Set<number>();
  const furthest = { boat: 0, person: 0 };
  play(260, {}, (wild, clock) => {
    for (const cue of wild.cues ?? []) cues.push({ ...cue, clock });
    counts.add(wild.added!.length);
    wild.added!.forEach((agent, i) => {
      if (agent.people) did.add(agent.fishes ?? agent.people[0]!.figure);
      if ((agent.wake ?? 0) > 0.25) did.add('wake');
      const kind = agent.people ? 'person' : 'boat';
      if (last) furthest[kind] = Math.max(furthest[kind], apart(agent, last.added![i]!));
    });
    last = wild;
  });
  // Nobody comes or goes, and nobody jumps.
  expect(counts.size).toBe(1);
  expect(furthest.person).toBeLessThan(0.08);
  expect(furthest.boat).toBeLessThan(0.05);
  for (const what of [0, 1, 2, 3, 4, 5, 'rower', 'adult', 'wake']) expect(did).toContain(what);
  const nets = cues.filter(({ kind }) => kind === 'net');
  expect(nets.length).toBeGreaterThan(5);
  for (const { lng, lat, id, clock } of nets) {
    // The round is on the river, all of it.
    const [east, south] = metersTo([lng, lat]);
    for (const [x, y] of [
      [2.2, 0],
      [-2.2, 0],
      [0, 2.2],
      [0, -2.2],
    ] as const)
      expect(river.land(east + x, south + y)).toBe('water_river');
    const haul = cues.find((cue) => cue.kind === 'haul' && cue.id === id && cue.clock > clock);
    if (haul) expect(haul.clock - clock).toBeLessThan(5);
  }
  const rounds = nets.flatMap(({ id, clock }, i) => {
    const next = nets.slice(i + 1).find((cue) => cue.id === id);
    return next ? [next.clock - clock] : [];
  });
  expect(Math.min(...rounds)).toBeGreaterThan(20);
  // Fish come up most of the time.
  const fish = cues.filter(({ kind }) => kind === 'fish');
  expect(fish.length).toBeGreaterThan(nets.length / 2);
  expect(fish.length).toBeLessThan(nets.length + 1);
});

it('has the net in the air for a moment, over everyone, and then under the boats', () => {
  const { play } = watch();
  const layers: string[] = [];
  let fastest = 0;
  play(60, {}, (wild) => {
    fastest = Math.max(fastest, wild.fastest ?? 0);
    const net = wild.touches?.find(({ id }) => id === 0);
    const layer = net ? `${net.layer}${net.under ? ' under' : ''}` : 'none';
    if (net) expect(net.glides).toBe(true);
    if (layers.at(-1) !== layer) layers.push(layer);
  });
  expect(fastest).toBeGreaterThan(5);
  const air = layers.indexOf('over');
  expect(air).toBeGreaterThan(-1);
  expect(layers[air + 1]).toBe('water under');
});

it('leaves whoever throws it free of the net at any zoom, though it is larger from afar', () => {
  for (const wide of [0.4, 1, 1.5]) {
    const { play } = watch({ wide, tall: wide * 1.65 });
    let [last, closest] = [0, Infinity];
    play(70, {}, (wild) => {
      const who = crewOf(wild)[0]!;
      const net = wild.touches?.find(
        ({ id, at: [lng, lat] }) => id === 0 && apart(who, { lng, lat }) < 20,
      );
      // It goes aboard as it is hauled in.
      if (!net || who.fishes === 3 || who.fishes === 4) return void (last = 0);
      const [[x, y], [east, south]] = [metersTo([who.lng, who.lat]), metersTo(net.at)];
      for (const { across, down } of marksAt([net], net.age, { wide, tall: wide * 1.65 })) {
        const [cols, rows] = [across + (east - x) / wide, down + (south - y) / wide / 1.65];
        closest = Math.min(closest, Math.max(Math.abs(cols), Math.abs(rows)));
      }
      const far = Math.hypot(east - x, south - y);
      if (last) expect(Math.abs(far - last)).toBeLessThan(0.5);
      last = far;
    });
    // With its margin, a character next to them would wipe them out.
    expect(closest, `${wide} m a character`).toBeGreaterThan(1.4);
    expect(closest).toBeLessThan(8);
  }
});

/** Plays until the first of them has waited a second with the net over an arm. */
const untilReady = (play: ReturnType<typeof watch>['play']) => {
  let since = Infinity;
  return play(120, {}, (wild, clock) => {
    if (crewOf(wild)[0]?.fishes !== 0) since = clock;
    return clock > since + 1;
  });
};

it('throws where the visitor clicks, right away', () => {
  const { fishers, play } = watch();
  const wild = untilReady(play);
  const who = crewOf(wild)[0]!;
  const [boat] = boatsOf(wild);
  const [[x, y], [bx, by]] = [metersTo([who.lng, who.lat]), metersTo([boat!.lng, boat!.lat])];
  // 5 m off, out over the river from the bow.
  const far = 5 / Math.hypot(x - bx, y - by);
  const click = placeAt(x + far * (x - bx), y + far * (y - by));
  fishers.poke(click);
  expect(crewOf(play(0.1))[0]!.fishes).toBe(1);
  let landed: WildCue | undefined;
  play(2, {}, ({ cues }) => {
    landed ??= cues?.find(({ kind }) => kind === 'net');
  });
  expect(apart(landed!, { lng: click[0], lat: click[1] })).toBeLessThan(1.6);
  expect(landed!.asked).toBe(true);
});

it('throws somewhere when clicked himself, and minds no click on land or far away', () => {
  const { fishers, play } = watch();
  const who = crewOf(untilReady(play))[0]!;
  const [x, y] = metersTo([who.lng, who.lat]);
  for (const far of [THROW.asked[1] + 2, 40, 90]) {
    fishers.poke(placeAt(x, y + far));
    expect(crewOf(play(0.04))[0]!.fishes).toBe(0);
  }
  fishers.poke([who.lng, who.lat]);
  expect(crewOf(play(0.1))[0]!.fishes).toBe(1);
});

it('is there although someone goes by, but not where another boat lies already', () => {
  const boats = boatsOf(watch().play(0.5));
  const besides = (meters: number) => {
    const agents = boats.map((boat): VisibleAgent => {
      const [east, south] = metersTo([boat.lng, boat.lat]);
      return { kind: 'boat', ...place(east + meters, south), flap: 0 };
    });
    return boatsOf(watch({ agents }).play(0.5));
  };
  expect(besides(10)).toHaveLength(boats.length);
  expect(besides(2)).toHaveLength(0);
});

it('never throws at a boat that is close', () => {
  const { play } = watch();
  const wild = play(0.5);
  // There are others all round each of them.
  const agents = boatsOf(wild).flatMap((boat): VisibleAgent[] => {
    const [east, south] = metersTo([boat.lng, boat.lat]);
    return Array.from({ length: 8 }, (_, i) => {
      const [x, y] = [6 * Math.cos((i * Math.PI) / 4), 6 * Math.sin((i * Math.PI) / 4)];
      return { kind: 'boat', ...place(east + x, south + y), flap: 0 };
    });
  });
  const cues: WildCue[] = [];
  play(5, { agents });
  play(60, { agents }, (now) => void cues.push(...(now.cues ?? [])));
  expect(cues.filter(({ kind }) => kind === 'net')).toHaveLength(0);
});

it('sits by a lamp at night, that lights the water, with fish round it', () => {
  const { fishers, play } = watch(NIGHT);
  const wild = play(1);
  const [boat] = boatsOf(wild);
  const [who] = crewOf(wild);
  for (const agent of [boat!, who!]) {
    expect(agent.known).toBe('lamp-fishing');
    expect(agent.fieldLabel).toBe('Lamp fishing (simulated)');
  }
  expect(boat!.lantern).toMatchObject({ glow: 1 });
  expect(who!.people![0]!.figure).toBe('seated');
  // At one end of the boat, and the lamp at the other.
  const [[x, y], [ax, ay]] = [metersTo([boat!.lng, boat!.lat]), metersTo(boat!.ahead!)];
  const lamp = {
    x: x + (ax - x) * boat!.lantern!.ahead,
    y: y + (ay - y) * boat!.lantern!.ahead,
  };
  expect(apart(who!, place(lamp.x, lamp.y))).toBeGreaterThan(2.5);
  const fish = ({ touches = [] }: Wild) =>
    touches.filter(({ glides, layer, at }) => {
      const off = apart(place(lamp.x, lamp.y), { lng: at[0], lat: at[1] });
      return glides && layer === 'water' && off < 6;
    });
  const count = fish(wild).length;
  expect(count).toBeGreaterThanOrEqual(6);
  // A click in the light scares them all off, and they come back.
  fishers.poke(placeAt(lamp.x + 0.5, lamp.y));
  const scared = play(0.03);
  expect(scared.fastest).toBeGreaterThan(0);
  // The water answers the click with a plop already.
  expect(scared.cues).toBeUndefined();
  expect(fish(play(2.4)).length).toBeLessThan(count / 2);
  expect(fish(play(12)).length).toBeGreaterThan(count - 2);
});

it('shines from as far off as the boat is seen, and dwindles before that is gone', () => {
  const glows = [0.5, 1, 1.7, 1.85, 1.95, 1.99].map((wide) => {
    const wild = watch({ ...NIGHT, wide }).play(0.3);
    expect(wild.touches!.length).toBeGreaterThan(0);
    return boatsOf(wild)[0]!.lantern?.glow ?? 0;
  });
  expect(glows.slice(0, 3)).toEqual([1, 1, 1]);
  glows.slice(3).forEach((glow, i) => expect(glow).toBeLessThan(glows[i + 2]!));
  expect(glows.at(-1)).toBeLessThan(0.1);
});

it('lights the edge of the view from a boat that is just outside of it', () => {
  const { play } = watch({ ...NIGHT, wide: 1.6 });
  const [boat] = boatsOf(play(0.5));
  const [east, south] = metersTo([boat!.lng, boat!.lat]);
  for (const [off, lit] of [
    [15, true],
    [30, false],
  ] as const) {
    const [west, north] = placeAt(east + off, south - 20);
    const [right, down] = placeAt(east + off + 60, south + 20);
    const { touches = [] } = play(0.1, { bounds: [west, down, right, north] });
    expect(touches.length > 0).toBe(lit);
  }
});

it('dips a hand net by the lamp now and then', () => {
  const { play } = watch(NIGHT);
  const at: number[] = [];
  let id: number | undefined;
  let dips = false;
  play(160, {}, (wild, clock) => {
    dips ||= crewOf(wild)[0]?.fishes === 6;
    for (const cue of wild.cues ?? []) {
      expect(cue.kind).toBe('fish');
      id ??= cue.id;
      if (cue.id === id) at.push(clock);
    }
  });
  expect(dips).toBe(true);
  expect(at.length).toBeGreaterThan(2);
  at.slice(1).forEach((clock, i) => {
    expect(clock - at[i]!).toBeGreaterThan(24);
    expect(clock - at[i]!).toBeLessThan(50);
  });
});

it('has fewer boats after midnight', () => {
  const rivers = [0, 25, 50, 75, 100, 125, 150, 175].map((degrees) => {
    const { tile, land } = riverOn({ degrees });
    return { ...sceneOn(land, { size: [500, 500], tiles: [tile] }), ...NIGHT, read: undefined };
  });
  const count = (minutes: number) =>
    rivers.reduce((all, scene) => all + boatsOf(watch({ ...scene, minutes }).play(0.6)).length, 0);
  const [evening, late] = [count(20 * 60), count(2 * 60)];
  expect(late).toBeLessThan(evening * 0.8);
  expect(late).toBeGreaterThan(0);
});

it('lights the lamp at dusk and puts it out at dawn, without anyone jumping', () => {
  const { play } = watch({ sunAltitude: 2 });
  play(0.5);
  const seats: number[] = [];
  let last: VisibleAgent | undefined;
  const each = (wild: Wild) => {
    const [boat, who] = [boatsOf(wild)[0]!, crewOf(wild)[0]!];
    if (last) expect(apart(who, last)).toBeLessThan(0.08);
    last = who;
    seats.push(apart(who, boat));
  };
  // The sun goes down in steps that are no jump of the clock.
  for (const sunAltitude of [-1, -3]) play(45, { sunAltitude }, each);
  const dusk = play(0.1, {}, each);
  expect(crewOf(dusk)[0]!.fishes).toBe(0);
  expect(boatsOf(dusk)[0]!.lantern).toBeUndefined();
  let glow = 0;
  const night = play(60, { sunAltitude: -6 }, (wild) => {
    each(wild);
    const now = boatsOf(wild)[0]!.lantern?.glow ?? 0;
    expect(now - glow).toBeLessThan(0.05);
    glow = now;
  });
  expect(glow).toBe(1);
  expect(crewOf(night)[0]!.known).toBe('lamp-fishing');
  expect(night.touches!.length).toBeGreaterThan(8);
  const dawn = play(12, { sunAltitude: -2 }, each);
  expect(boatsOf(dawn)[0]!.lantern).toBeUndefined();
  let thrown = false;
  play(40, { sunAltitude: 2 }, (wild) => {
    each(wild);
    thrown ||= !!wild.cues?.some(({ kind }) => kind === 'net');
  });
  expect(thrown).toBe(true);
});

it('sits out hard rain, also where it rained from the first, and goes on after it', () => {
  const all = [watch(), watch({ rain: 0.9 }), watch({ ...NIGHT, rain: 0.9 })];
  for (const { play } of all) play(0.5);
  all[0]!.play(45, { rain: 0.9 });
  for (const { play } of all) {
    const wild = play(20, { rain: 0.9 }, ({ cues = [], touches }) => {
      expect(cues).toHaveLength(0);
      expect(touches).toHaveLength(0);
    });
    expect(crewOf(wild)[0]!.people![0]!.figure).toBe('seated');
    let busy = false;
    play(45, { rain: 0 }, ({ cues = [], added }) => {
      busy ||= cues.some(({ kind }) => kind === 'net') || !!added![0]!.lantern;
    });
    expect(busy).toBe(true);
  }
});

it('sits out the brown water that comes down from the mountain as well', () => {
  const { play } = watch();
  play(0.5);
  play(45, { rush: 1 });
  play(20, { rush: 1 }, ({ cues = [] }) => expect(cues).toHaveLength(0));
});

it('keeps clear of an event on the river: nobody comes, and whoever is there paddles away', () => {
  const event = { kind: 'boat', event: true, ...place(0, 0), flap: 0 } as const;
  expect(boatsOf(watch({ agents: [event] }).play(1))).toHaveLength(0);
  const { play } = watch();
  const boat = boatsOf(play(0.5))[0]!;
  const [east, south] = metersTo([boat.lng, boat.lat]);
  // On the side where the tile ends soon: it has all of the river to get away on.
  const [x, y] = river.at(40, 0);
  const near = { ...event, ...place(east + x, south + y) };
  const away = boatsOf(play(120, { agents: [near] }))[0];
  // Gone out of sight by now, or on the way.
  expect(away ? apart(away, near) : Infinity).toBeGreaterThan(apart(boat, near) + 30);
});

it('stops nowhere that animals bathe, whatever the hour', () => {
  let taken = 0;
  for (let degrees = 0; degrees < 180; degrees += 6) {
    const { tile, land } = riverOn({ degrees });
    tile.life.places = Float32Array.of(2000, 2000, PLACE_CODES.indexOf('farm'), 9000, 0);
    const scene = sceneOn(land, { size: [300, 200], tiles: [tile], ...NIGHT });
    const baths = new WallowSites();
    baths.update([tile]);
    const all = [...placeAt(-300, 300), ...placeAt(300, -300)] as const;
    const bathers = baths.within([...all], Infinity)!.flatMap((site) => site.bathers);
    const by = (at: Pick<VisibleAgent, 'lng' | 'lat'>) =>
      Math.min(...bathers.map((one) => apart(one, at)));
    for (const boat of boatsOf(watch(scene).play(0.5)))
      expect(by(boat)).toBeGreaterThan(FISHERS.room - 0.5);
    // There would be one there if nobody bathed on this river.
    tile.life.places = new Float32Array();
    const bare = { ...tile, life: { ...tile.life } };
    const alone = boatsOf(watch({ ...scene, tiles: [bare] }).play(0.5));
    taken += alone.filter((boat) => by(boat) < FISHERS.room - 0.5).length;
  }
  expect(taken).toBeGreaterThan(0);
});

it('is back at its place when the hour is turned, as those who bathe come then', () => {
  const { play } = watch({ minutes: 10 * 60 });
  const [first] = boatsOf(play(0.5));
  const gone = () => apart(boatsOf(play(0.1))[0]!, first!);
  play(200);
  expect(gone()).toBeGreaterThan(8);
  play(0.1, { minutes: 12 * 60 });
  expect(gone()).toBeLessThan(1);
});

it('starts afresh when the clock jumps, and stands still with it', () => {
  const { fishers, play } = watch();
  const wild = play(1);
  const now = { ...base, clock: 101, time: 500 };
  fishers.update({ ...now, clock: 7000 });
  const still = fishers.update({ ...now, clock: 7000 });
  expect(fishers.update({ ...now, clock: 7000, time: 900 })).toEqual(still);
  expect(boatsOf(still).map(({ drawSeed }) => drawSeed)).toEqual(
    boatsOf(wild).map(({ drawSeed }) => drawSeed),
  );
  fishers.clear();
  expect(boatsOf(play(0.5))).toHaveLength(boatsOf(wild).length);
});

it('lets nobody turn up in the view: only with ground that comes into it', () => {
  const wide = riverOn();
  const { play } = watch({ ...sceneOn(wide.land, { size: [90, 60], tiles: [wide.tile] }) });
  play(0.5);
  const known = new Set<number>();
  for (let east = 0; east <= 200; east += 2) {
    const { bounds, read } = sceneOn(wide.land, { size: [90, 60], middle: [east, 0] });
    for (const boat of boatsOf(play(0.2, { bounds, read: read! }))) {
      if (!known.has(boat.drawSeed!) && east)
        expect(metersTo([boat.lng, boat.lat])[0]).toBeGreaterThan(east + 45);
      known.add(boat.drawSeed!);
    }
  }
  expect(known.size).toBeGreaterThan(0);
});
