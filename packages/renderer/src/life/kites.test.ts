import {
  lngLatToTile,
  TILE_EXTENT,
  tileToLngLat,
  type CropStage,
  type TileAddress,
} from '@atlas/shared';
import { describe, expect, it, vi } from 'vitest';
import { BareLand } from '../fields/bare';
import { CROPS } from '../fields/testing';
import { activityLevels, LIFE_ZOOM } from './config';
import { LifeBuilder, LifeLine, type LifeGeometry } from './geometry';
import { kiteDay, kiteShare } from './kite-day';
import { KITE_LABELS, KITES, Kites, type KiteInput } from './kites';
import { LifeWorld, type VisibleAgent } from './simulate';
import { StreetWorks } from './street-works';

const TILE: TileAddress = { z: 16, x: 55_800, y: 30_200 };
const EAST = [1, 0] as const;
const box = (y0: number, y1: number) => {
  const [x0, x1] = [-200, TILE_EXTENT + 200];
  return [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }, { x: x0, y: y0 }]; // prettier-ignore
};
const farm = () => {
  const b = new LifeBuilder();
  b.field('f', 'farmland', [box(-200, TILE_EXTENT + 200)]);
  return b.finish();
};
const FIELD = farm();
/** So many tiles of fields a side. */
const fields = (side: number, geo: () => LifeGeometry = () => FIELD) =>
  Array.from({ length: side * side }, (_, i) => ({
    tile: { ...TILE, x: TILE.x + (i % side), y: TILE.y + Math.floor(i / side) },
    geo: geo(),
  }));
const FOUR = fields(4, farm);

const DAY = { windy: true, free: true, crop: 'fallow' as CropStage };
/** A moment at 16:00, and so many seconds later: any will do. */
const START = 1_800_000_000;
const at = (time: number, more: Partial<KiteInput> = {}): KiteInput => ({
  tiles: FOUR,
  time,
  minutes: 960 + (time - START) / 60,
  wind: EAST,
  day: DAY,
  crowd: 1,
  room: 500,
  ...more,
});
const look = (kites: Kites, input: KiteInput, fair = true) => {
  kites.watch(input.time, input.minutes, fair);
  return kites.show(input).map(({ agent }) => agent);
};
/** One in the air, and not in someone's hand. */
const isKite = (a: VisibleAgent) => a.kite !== undefined && !a.kite.held;
const isChild = (a: VisibleAgent) => a.kind === 'person';
const meters = (a: { lng: number; lat: number }, b: { lng: number; lat: number }) =>
  Math.hypot((a.lng - b.lng) * Math.cos((a.lat * Math.PI) / 180), a.lat - b.lat) * 111_320;
/** One tile alone, and a time from when on for ten minutes someone flies a kite there. */
const { one, flying } = (() => {
  for (let time = START; ; time += 60)
    for (const entry of FOUR) {
      const some = (after: number) =>
        look(new Kites(), at(time + after, { tiles: [entry] })).filter(isChild).length === 3 &&
        look(new Kites(), at(time + after, { tiles: [entry] })).some(isKite);
      if (some(-60) && some(0) && some(600)) return { one: { tiles: [entry] }, flying: time };
    }
})();

describe('when kites fly', () => {
  it('takes a breeze or a gusty wind, and has most of them in the afternoon and on free days', () => {
    for (const [wind, windy] of [
      ['calm', false],
      ['breeze', true],
      ['gusty', true],
      ['storm', false],
    ] as const)
      // prettier-ignore
      expect(kiteDay(wind, 3, undefined, 'fallow')).toEqual({ windy, free: false, crop: 'fallow' });
    expect([0, 6].every((day) => kiteDay('breeze', day, undefined, undefined).free)).toBe(true);
    const school = { schedules: { school: { weekdays: [0], in: '07:00', out: '12:00' } } };
    expect(kiteDay('breeze', 0, school, undefined).free).toBe(false);
    for (const free of [true, false]) {
      expect(kiteShare(16 * 60, free)).toBeGreaterThan(kiteShare(9 * 60, free));
      expect(kiteShare(9 * 60, free)).toBeGreaterThan(0);
    }
    expect(kiteShare(9 * 60, true)).toBeGreaterThan(kiteShare(9 * 60, false));
    const out = (hour: number) => {
      const start = START + (hour - 16) * 3600;
      const all = { minutes: hour * 60, day: { ...DAY, free: false } };
      return FOUR.flatMap((entry) =>
        Array.from({ length: 12 }, (_, i) =>
          look(new Kites(), at(start + i * 3600, { ...all, tiles: [entry] })),
        ),
      ).filter((agents) => agents.length).length;
    };
    expect(out(16)).toBeGreaterThan(1.5 * out(9));
    expect(look(new Kites(), at(flying, one), false)).toEqual([]);
  });

  it('shows everyone the same, whenever they began to look', () => {
    const kites = new Kites();
    for (let time = flying - 40; time < flying; time += 5) look(kites, at(time));
    const agents = look(kites, at(flying));
    expect(agents.some(isKite)).toBe(true);
    expect(look(new Kites(), at(flying))).toEqual(agents);
  });

  it('has the parties of the year on screen, and none on the ground of another', () => {
    const kites = new Kites();
    const [{ tile, geo }] = one.tiles as [(typeof FOUR)[number]];
    const seen = (time: number, era: number | undefined, ground: LifeGeometry) =>
      look(kites, at(time, { tiles: [{ tile: { ...tile, ...(era && { era }) }, geo: ground }] }));
    const [then, built] = [seen(flying, 1950, geo), new LifeBuilder().finish()];
    expect(then.some(isKite)).toBe(true);
    // One of the two tiles is always there: the next one comes in the frame the last one goes.
    expect(seen(flying + 1, undefined, built)).toEqual([]);
    expect(seen(flying + 2, 1990, built)).toEqual([]);
    expect(seen(flying, 1950, geo)).toEqual(then);
  });

  it('has them apart, few in view, for a quarter of an hour or so, and always some', () => {
    const many = fields(5, farm);
    const stays = new Map<string, number>();
    for (let time = START; time < START + 7200; time += 60) {
      const here = many.flatMap((entry) => {
        const agents = look(new Kites(), at(time, { tiles: [entry] }));
        const flier = agents.find(({ fieldLabel }) => fieldLabel === KITE_LABELS.flies);
        return flier ? [flier] : [];
      });
      expect(here.length).toBeGreaterThan(0);
      here.forEach((a, i) => {
        stays.set(`${a.drawSeed}`, (stays.get(`${a.drawSeed}`) ?? 0) + 1);
        for (const b of here.slice(0, i)) expect(meters(a, b)).toBeGreaterThan(198);
      });
      if (time % 600) continue;
      const seen = look(new Kites(), at(time, { tiles: many }));
      const seeds = new Set(here.map(({ drawSeed }) => drawSeed));
      expect(seen.filter((a) => seeds.has(a.drawSeed)).length).toBeLessThanOrEqual(KITES.most);
    }
    // Those who came and went while anyone counted.
    const minutes = [...stays.values()].sort((a, b) => a - b);
    expect(minutes.at(-1)).toBeLessThanOrEqual(25);
    expect(minutes[minutes.length >> 1]).toBeGreaterThan(11);
  });

  it('keeps to the edge of the rice while it stands', () => {
    const middle = TILE_EXTENT / 2;
    const geo = () => {
      const b = new LifeBuilder();
      b.field('north', 'farmland', [box(-200, middle - 60)]);
      b.field('south', 'farmland', [box(middle + 60, TILE_EXTENT + 200)]);
      const ends = [-100, TILE_EXTENT + 100];
      b.line(ends.map((x) => ({ x, y: middle })), LifeLine.path, 2); // prettier-ignore
      return b.finish();
    };
    const rice = fields(2, geo);
    /** How far from the path in the middle they are, in tile units. */
    const off = (crop: CropStage | undefined) =>
      Array.from({ length: 24 }, (_, i) =>
        rice.flatMap((entry) =>
          look(new Kites(), at(START + i * 300, { tiles: [entry], wind: [0, 1], day: { ...DAY, crop } })) // prettier-ignore
            .filter(isChild)
            .map(({ lng, lat }) => Math.abs(lngLatToTile(entry.tile, lng, lat).y - middle)),
        ),
      ).flat();
    for (const crop of ['flooded', 'transplanted', 'growing', undefined] as const) {
      expect(off(crop).length).toBeGreaterThan(10);
      // A step aside or back is all.
      expect(Math.max(...off(crop))).toBeLessThan(80);
    }
    for (const crop of ['harvested', 'fallow'] as const)
      expect(Math.max(...off(crop))).toBeGreaterThan(500);
  });

  it('goes by the farms of a city that has them, and by the one crop of another', () => {
    const [{ tile }] = one.tiles as [(typeof FOUR)[number]];
    const [lng, lat] = tileToLngLat(tile, { x: 2048, y: 2048 });
    const land = new BareLand(CROPS, [lng - 0.1, lat - 0.1, lng + 0.1, lat + 0.1]);
    const day = { year: 2026, dayOfYear: 150 };
    const { at: grown } = land.on(day);
    let children = 0;
    for (let time = START; time < START + 7200; time += 600)
      for (const entry of FOUR) {
        const input = at(time, { tiles: [entry], day: { ...DAY, crop: day } });
        // Those who are there, and not on their way.
        const there = look(new Kites(land), input).filter(({ people }) => people?.[0]?.pose);
        children += there.length;
        for (const { lng, lat } of there) {
          // To the four or five meters that the ground is looked over by, and a step aside.
          const near = [-7, 0, 7].flatMap((x) =>
            [-7, 0, 7].map((y) => [lng + x / 111_320, lat + y / 111_320] as const),
          );
          expect(near.some((place) => !grown([...place]))).toBe(true);
        }
      }
    expect(children).toBeGreaterThan(20);
    // Whoever knows nothing of them keeps off all of it.
    const blind = at(flying, { ...one, day: { ...DAY, crop: day } });
    expect(look(new Kites(), blind)).toEqual([]);
  });
});

describe('a party', () => {
  it('is one to three children with a kite or two, each always known by the same seed', () => {
    const [before, after] = [flying, flying + 90].map((time) => look(new Kites(), at(time, one)));
    const seeds = (agents: VisibleAgent[]) => agents.map(({ drawSeed }) => drawSeed);
    expect(seeds(before!)).toEqual(seeds(after!));
    expect(new Set(seeds(before!)).size).toBe(before!.length);
    expect(seeds(before!).every((seed) => seed! < 0)).toBe(true);
    for (const agents of [before!, after!]) {
      for (const child of agents.filter(isChild)) {
        expect(child.people).toHaveLength(1);
        expect(child.people![0]!.figure).toBe('child');
        expect([KITE_LABELS.flies, KITE_LABELS.watches]).toContain(child.fieldLabel);
      }
      const strings = agents.filter(({ line }) => line);
      expect(strings).toHaveLength(agents.filter(isKite).length);
      strings.forEach(({ line }, i) => {
        expect(line!.points).toHaveLength(5);
        expect(line!.layer?.string).toBe(true);
        const kite = agents.filter(isKite)[i]!;
        expect(line!.points.at(-1)).toEqual([kite.lng, kite.lat]);
        const flier = agents.filter(isChild)[i]!;
        const [lng, lat] = line!.points[0]!;
        expect(meters(flier, { lng, lat })).toBeLessThan(0.1);
      });
    }
  });

  it('flies the kite downwind of the child, further and harder in a gust, which it leans against', () => {
    const [flier, kite, pull] = [0, 1]
      .map((gust) => {
        const kites = new Kites();
        kites.blow({ gustAt: () => gust, wind: { dir: EAST, strength: 1 } });
        const agents = look(kites, at(flying, one));
        return [
          agents.find(isChild)!,
          agents.find(isKite)!,
          agents.find(isKite)!.kite!.pull,
        ] as const;
      })
      .reduce<[VisibleAgent[], VisibleAgent[], number[]]>(
        (all, item) => [
          [...all[0], item[0]],
          [...all[1], item[1]],
          [...all[2], item[2]],
        ],
        [[], [], []],
      );
    expect(kite[0]!.lng).toBeGreaterThan(flier[0]!.lng);
    const reach = [0, 1].map((i) => meters(flier[i]!, kite[i]!));
    expect(reach[0]).toBeGreaterThan(20);
    expect(reach[1]).toBeLessThan(61);
    expect(reach[1]).toBeGreaterThan(reach[0]! * 1.05);
    expect(pull[0]).toBeGreaterThan(0);
    expect(pull[1]).toBeGreaterThan(pull[0]!);
    expect(pull[1]).toBeLessThanOrEqual(1);
    expect(flier[1]!.lng).toBeLessThan(flier[0]!.lng);
    // It never hangs still.
    const later = look(new Kites(), at(flying + 3, one)).find(isKite)!;
    expect(meters(look(new Kites(), at(flying, one)).find(isKite)!, later)).toBeGreaterThan(0.5);
  });

  it('comes and launches once the wind is up, reels in when it drops, and walks off', () => {
    const kites = new Kites();
    kites.blow({ gustAt: () => 0.3, wind: { dir: EAST, strength: 0.7 } });
    const step = 0.25;
    let time = flying;
    let last = new Map<number, VisibleAgent>();
    /** Whoever has a kite is never seen without it, nor on top of it, and is named for what they do. */
    const carriesOrFlies = (flier: VisibleAgent, agents: VisibleAgent[]) => {
      const kite = agents.find((a) => a.kite)!;
      const { off, held } = kite.kite!;
      expect(meters(flier, kite)).toBeCloseTo(off!, 1);
      expect(off).toBeGreaterThanOrEqual(KITES.hand);
      const [lng, lat] = kite.ahead!;
      expect(meters(flier, { lng, lat })).toBeCloseTo(off! + 1, 1);
      expect(flier.fieldLabel).toBe(KITE_LABELS[held ? 'carries' : 'flies']);
      expect(agents.filter(({ line }) => line)).toHaveLength(held ? 0 : 1);
      if (!held) return;
      expect(off).toBe(KITES.hand);
      // It is before them, wherever they look and go.
      expect(meters({ lng: flier.ahead![0], lat: flier.ahead![1] }, kite)).toBeLessThan(0.05);
    };
    /** Goes on until something holds, for at most so long, and says how long it took. */
    const until = (fair: boolean, most: number, done: (agents: VisibleAgent[]) => boolean) => {
      for (let took = 0; took <= most; took += step) {
        time += step;
        const agents = look(kites, at(time, one), fair);
        for (const agent of agents) {
          const before = last.get(agent.drawSeed!);
          // Nobody jumps, and no kite either.
          if (before) expect(meters(before, agent) / step).toBeLessThan(agent.kite ? 14 : 4.5);
        }
        const flier = agents.find(isChild);
        if (flier) carriesOrFlies(flier, agents);
        last = new Map(agents.map((agent) => [agent.drawSeed!, agent]));
        if (done(agents)) return took;
      }
      throw new Error('never');
    };
    const reach = (agents: VisibleAgent[]) =>
      meters(
        agents.find(isChild)!,
        agents.find((a) => a.kite)!,
      );
    until(false, 1, (agents) => !agents.length);
    expect(until(true, 20, (agents) => agents.length > 0)).toBeGreaterThan(2);
    expect(look(kites, at(time, one)).some(isKite)).toBe(false);
    until(true, 100, (agents) => agents.some(isKite));
    const from = look(kites, at(time, one)).find(isChild)!;
    // Up in seconds, and further out after that.
    expect(until(true, 9, (agents) => reach(agents) > 20)).toBeGreaterThan(2);
    expect(look(kites, at(time, one)).find(isChild)!.lng).toBeLessThan(from.lng);
    until(true, 15, () => time > 0 && reach(look(kites, at(time, one))) > 24);
    const took = until(false, 14, (agents) => !agents.some(isKite));
    expect(took).toBeGreaterThan(7);
    expect(took).toBeLessThan(12);
    const stood = look(kites, at(time, one), false).filter(isChild);
    expect(stood).toHaveLength(3);
    until(false, 110, (agents) => !agents.length);
    // And again, if there is time.
    until(true, 20, (agents) => agents.length > 0);
  });

  it('goes home from under a cloud, while others fly on', () => {
    const kites = new Kites();
    const spot = look(kites, at(flying, one)).find(isKite)!;
    const showers = [{ id: 1, at: [spot.lng, spot.lat], radiusM: 15, rain: 1, wet: 1 }] as const;
    kites.blow({ showers });
    const aloft = (after: number) => look(kites, at(flying + after, one)).some(isKite);
    expect(aloft(0)).toBe(true);
    aloft(3);
    expect(aloft(14)).toBe(false);
    const elsewhere = new Kites();
    look(elsewhere, at(flying, one));
    elsewhere.blow({ showers: [{ ...showers[0], at: [spot.lng + 0.01, spot.lat] }] });
    look(elsewhere, at(flying + 3, one));
    expect(look(elsewhere, at(flying + 14, one)).some(isKite)).toBe(true);
  });

  it('is there at once at an hour the visitor chooses', () => {
    const kites = new Kites();
    look(kites, { ...at(flying, one), minutes: 5 * 60 }, false);
    expect(look(kites, at(flying + 1, one)).some(isKite)).toBe(true);
  });

  it('is left out as a whole where there is no room, and with less of a crowd', () => {
    const all = look(new Kites(), at(flying, one));
    expect(look(new Kites(), at(flying, { ...one, room: all.length }))).toHaveLength(all.length);
    expect(look(new Kites(), at(flying, { ...one, room: all.length - 1 }))).toEqual([]);
    expect(look(new Kites(), at(flying, { ...one, crowd: 0 }))).toEqual([]);
    expect(look(new Kites(), at(flying, { ...one, bounds: [0, 0, 1, 1] }))).toEqual([]);
  });

  it('is left out where one of them would walk through a fence', () => {
    type Way = Parameters<NonNullable<KiteInput['fenced']>>;
    const kites = new Kites(),
      [{ tile }] = one.tiles as [(typeof FOUR)[number]];
    const ways: Way[] = [];
    const fenced = (yes: boolean) => ({ ...one, fenced: (...way: Way) => (ways.push(way), yes) });
    const perMeter =
      TILE_EXTENT /
      meters(
        ...([0, TILE_EXTENT].map((x) => tileToLngLat(tile, { x, y: 0 })).map(([lng, lat]) => ({ lng, lat })) as [VisibleAgent, VisibleAgent]), // prettier-ignore
      );
    /** How far someone is from a way they asked about, m. */
    const off = ({ lng, lat }: VisibleAgent, [, from, to]: Way) => {
      const p = lngLatToTile(tile, lng, lat);
      const [dx, dy] = [to.x - from.x, to.y - from.y];
      const t = ((p.x - from.x) * dx + (p.y - from.y) * dy) / (dx * dx + dy * dy || 1);
      const by = Math.min(1, Math.max(0, t));
      return Math.hypot(p.x - from.x - dx * by, p.y - from.y - dy * by) / perMeter;
    };
    // From when they come to when they are gone, nobody is off the ways they ask about.
    let many = 0;
    for (let time = flying - 1500; time < flying + 1500; time += 2) {
      ways.length = 0;
      const agents = look(kites, at(time, fenced(false)));
      for (const child of agents.filter(isChild)) {
        expect(Math.min(...ways.map((way) => off(child, way) - way[3]))).toBeLessThan(0);
        many++;
      }
    }
    expect(many).toBeGreaterThan(1000);
    expect(look(kites, at(flying, fenced(true)))).toEqual([]);
  });

  it('waves back at whoever clicks one of them or their kite', () => {
    const kites = new Kites();
    kites.watch(flying, at(flying).minutes, true);
    const { owner } = kites.show(at(flying, one)).find(({ agent }) => isKite(agent))!;
    expect(kites.wave({})).toBeUndefined();
    expect(kites.wave(owner)).toMatchObject({ temper: 0 });
    const waves = (after: number) =>
      look(kites, at(flying + after, one)).filter(({ people }) => people?.[0]?.pose === 'hail');
    expect(waves(1)).toHaveLength(3);
    expect(waves(1).filter(({ emoji }) => emoji?.poke)).toHaveLength(1);
    expect(waves(KITES.wave + 0.1)).toEqual([]);
  });
});

describe('in the world', () => {
  const [entry] = one.tiles;
  const world = () => {
    const w = new LifeWorld();
    w.enableTaps();
    w.sync([{ key: 'f', tile: entry!.tile, life: entry!.geo }]);
    return w;
  };
  const weather = { rain: 0, sunAltitude: 30, field: { time: flying, wind: EAST, minutes: 960, kites: DAY } }; // prettier-ignore
  const seen = (w: LifeWorld, more: object = {}, zoom = 19, cap = 100) =>
    w
      .visible(
        zoom,
        activityLevels(1),
        tileToLngLat(entry!.tile, { x: 0, y: 0 }),
        { ...weather, ...more },
        undefined,
        1,
        cap,
      ) // prettier-ignore
      .filter(({ fieldLabel = '' }) =>
        (Object.values(KITE_LABELS) as string[]).includes(fieldLabel),
      );

  it('has them by day, in the dry and a wind for it, from where people are drawn', () => {
    expect(seen(world()).some(isKite)).toBe(true);
    expect(seen(world(), { rain: 1 })).toEqual([]);
    expect(seen(world(), { sunAltitude: KITES.sun })).toEqual([]);
    const field = { ...weather.field, kites: { ...DAY, windy: false } };
    expect(seen(world(), { field })).toEqual([]);
    expect(seen(world(), { field: undefined })).toEqual([]);
    expect(seen(world(), {}, LIFE_ZOOM.person.min - 0.1)).toEqual([]);
    expect(seen(world(), {}, 19, 3)).toEqual([]);
  });

  it('has none that would go through a construction site', () => {
    const w = world();
    w.setWorks({ construction: { hours: { from: 7, to: 17 }, share: 1 } });
    expect(seen(w).some(isKite)).toBe(true);
    const crossed = vi.spyOn(StreetWorks.prototype, 'crossed').mockReturnValue(true);
    expect(seen(w)).toEqual([]);
    expect(crossed.mock.lastCall![0].geo).toBe(entry!.geo);
    crossed.mockRestore();
  });

  it('blows them with the wind of its step, and answers a click on one', () => {
    const w = world();
    w.step(0, () => 1, 19, undefined, { dir: [0, 1], strength: 1 });
    const agents = seen(w);
    const [child, kite] = [agents.find(isChild)!, agents.find(isKite)!];
    expect(kite.kite!.pull).toBe(KITES.steady + KITES.gust);
    expect(kite.lat).toBeLessThan(child.lat);
    const agent = w.tapSources!.latest().findIndex((target) => target?.agent === kite);
    const tap = { id: 1, generation: 0, frame: w.tapSources!.frame, at: [kite.lng, kite.lat], pointer: 'mouse', cellMeters: 1, agent } as const; // prettier-ignore
    w.step(0.1, () => 1, 19, undefined, undefined, undefined, 1, undefined, 1, undefined, undefined, undefined, [tap]); // prettier-ignore
    expect(w.tapReceipts).toEqual([{ id: 1, action: 'agent', reply: { mood: 'wave', temper: 0 } }]);
  });
});
