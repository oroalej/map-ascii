import { describe, expect, it } from 'vitest';
import type { VehicleType } from '@atlas/shared';
import { MUD, MUD_STRIDE } from '../life/mud';
import { LifeLine } from '../life/geometry';
import type { LifeTile, VisibleAgent } from '../life/simulate';
import { VEHICLES } from '../life/vehicles';
import { placeAt, sceneOn, tileOn } from './frog-testing';
import { mouthsOf, Plane, wayOut } from './mud-mouths';
import { wheelsOf } from './mud-tires';
import { MUD_TRACKS, MudTracks } from './mud-tracks';
import type { Wild, WildScene } from './scene';

const [DIRT, PAVED] = [7, 8];
/** A paved street from west to east, and a dirt road that comes to its middle from the south. */
const town = (): LifeTile => {
  const one = tileOn({
    lines: [
      { kind: LifeLine.roadMinor, points: [[0, 0], [0, 80]] }, // prettier-ignore
      { kind: LifeLine.roadMinor, points: [[-120, 0], [0, 0], [120, 0]] }, // prettier-ignore
    ],
  });
  Object.assign(one.life, {
    widths: Float32Array.from([6, 6]),
    lineIds: Uint32Array.from([DIRT, PAVED]),
    dirtLineIds: [DIRT],
  });
  return one;
};
const ground = town();
const paved = town();
delete paved.life.dirtLineIds;
const muddy = { level: 1, shower: 5 };
const base = sceneOn(() => 'terrain', { tiles: [ground], mud: muddy, size: [220, 120] });
const scene = (over: Partial<WildScene> = {}): WildScene => ({ ...base, ...over });
const FRAME = 1 / 30;

type Place = { east: number; south: number; way: number };
/** North on the dirt road, and round the corner to the right: so many m on from 30 m before the street. */
function outOf(far: number): Place {
  const [round, turn] = [6, (Math.PI / 2) * 6];
  if (far < 30 - 7.5) return { east: 1.5, south: 30 - far, way: -Math.PI / 2 };
  const by = far - 22.5;
  if (by < turn) {
    const angle = by / round;
    return { east: 1.5 + round * (1 - Math.cos(angle)), south: 7.5 - round * Math.sin(angle), way: angle - Math.PI / 2 }; // prettier-ignore
  }
  return { east: 7.5 + by - turn, south: 1.5, way: 0 };
}
const vehicleAt = ({ east, south, way }: Place, vehicle: VehicleType, id: number) => {
  const [lng, lat] = placeAt(east, south);
  const ahead = placeAt(east + Math.cos(way), south + Math.sin(way));
  return { kind: 'vehicle', vehicle, lng, lat, ahead, flap: 0, inspectionId: id } as VisibleAgent;
};
/** What it draws, by the piece. */
const pieces = (tracks: MudTracks) => {
  const { records, count } = tracks.pack();
  return Array.from({ length: count }, (_, i) => {
    const [x0, y0, x1, y1, , , gauge, , a, b, c, d, dry, , come, mouth] = records.subarray(
      i * MUD_STRIDE,
      (i + 1) * MUD_STRIDE,
    ) as unknown as number[];
    return { from: [x0!, y0!], to: [x1!, y1!], gauge: gauge!, much: [a!, b!, c!, d!], dry: dry!, come: come!, mouth: mouth! > 0, along: -mouth! }; // prettier-ignore
  });
};
const trail = (tracks: MudTracks) => pieces(tracks).filter((piece) => !piece.mouth);
/** Whoever has already been seen here saw the rain begin: there is nothing yet but what they lay. */
function begun() {
  const tracks = new MudTracks();
  tracks.update(scene({ clock: -FRAME, mud: { level: 0, shower: 5 } }));
  return tracks;
}
/** One vehicle after the other out of the dirt road, or whoever `who` says is there. */
function run(
  tracks: MudTracks,
  { from = 0, seconds, over = {}, who, each }: { from?: number; seconds: number; over?: Partial<WildScene>; who?: (clock: number) => VisibleAgent[]; each?: (clock: number) => void }, // prettier-ignore
) {
  let clock = from;
  for (let i = 0; i <= seconds / FRAME; i++) {
    clock = from + i * FRAME;
    tracks.update(scene({ clock, agents: who?.(clock) ?? [], ...over }));
    each?.(clock);
  }
  return clock + FRAME;
}
const PACE = 7;
const leaving =
  (vehicle: VehicleType = 'car', since = 0) =>
  (clock: number) => [vehicleAt(outOf(PACE * (clock - since)), vehicle, 1)];

describe('the tracks of muddy tires', () => {
  it('lie behind the rear wheels, round the corner, and never ahead of them', () => {
    const tracks = begun();
    const { back } = wheelsOf('car');
    let last = 0;
    run(tracks, {
      seconds: 11,
      who: leaving(),
      each: (clock) => {
        const all = trail(tracks);
        if (!all.length) return;
        const at = outOf(PACE * clock);
        const plane = tracks.plane as Plane;
        const middle = plane.at(placeAt(at.east, at.south));
        const [x, y] = all.at(-1)!.to as [number, number];
        const ahead = (x - middle.x) * Math.cos(at.way) + (y - middle.y) * Math.sin(at.way);
        // Until it runs out.
        if (at.east > 45) return;
        expect(ahead).toBeLessThan(0.01);
        expect(ahead).toBeGreaterThan(-back - 0.01);
        last = clock;
      },
    });
    expect(last).toBeGreaterThan(5);
    // The way it drove: every corner is where its rear wheels have been.
    const plane = tracks.plane as Plane;
    const way = Array.from({ length: 1200 }, (_, i) => outOf(i * 0.06)).map(
      ({ east, south, way }) =>
        plane.at(placeAt(east - back * Math.cos(way), south - back * Math.sin(way))),
    );
    const all = trail(tracks);
    for (const { to } of all)
      expect(Math.min(...way.map(({ x, y }) => Math.hypot(x - to[0]!, y - to[1]!)))).toBeLessThan(
        0.12,
      );
    // Heavy at the mouth, and less with every meter.
    const much = all.map((piece) => piece.much[1]!);
    expect(much[0]).toBeGreaterThan(0.9);
    much.slice(1).forEach((now, i) => expect(now).toBeLessThanOrEqual(much[i]! + 1e-6));
    expect(much.at(-1)).toBeLessThan(0.05);
    const far = all.at(-1)!.to[0]! - all[0]!.from[0]!;
    expect(far).toBeGreaterThan(38);
    expect(far).toBeLessThan(60);
  });

  it('are one line for a motorcycle and two for the rest, and the farthest for a truck', () => {
    const lines = (vehicle: VehicleType) => {
      const tracks = begun();
      run(tracks, { seconds: 16, who: leaving(vehicle) });
      const all = trail(tracks);
      return { gauge: all[0]!.gauge, far: all.at(-1)!.to[0]! };
    };
    const [motorcycle, car, truck] = [lines('motorcycle'), lines('car'), lines('truck')];
    expect(motorcycle.gauge).toBe(0);
    expect(car.gauge).toBeGreaterThan(1.2);
    expect(car.gauge).toBeLessThan(VEHICLES.car.width);
    expect(truck.gauge).toBeGreaterThan(car.gauge);
    expect(motorcycle.far).toBeLessThan(car.far);
    expect(car.far).toBeLessThan(truck.far);
  });

  it('grow without a jump, and what is laid keeps still', () => {
    const tracks = begun();
    let was: ReturnType<typeof trail> = [];
    run(tracks, {
      seconds: 8,
      who: leaving(),
      each: () => {
        const now = trail(tracks);
        if (was.length && now.length) {
          const [a, b] = [was.at(-1)!.to, now.at(-1)!.to];
          expect(Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!)).toBeLessThan(PACE * FRAME + 0.75);
        }
        for (const piece of was.slice(0, -1)) {
          const same = now.find((one) => one.to[0] === piece.to[0] && one.to[1] === piece.to[1]);
          if (same) expect(Math.abs(same.much[1]! - piece.much[1]!)).toBeLessThan(0.01);
        }
        was = now;
      },
    });
    expect(was.length).toBeGreaterThan(8);
  });

  it('wear off under the wheels of five or six others, behind them', () => {
    const tracks = begun();
    let clock = run(tracks, { seconds: 9, who: leaving() });
    const near = () => trail(tracks).find((piece) => piece.to[0]! > 14)?.much ?? [0, 0, 0, 0];
    const whole = near()[1]!;
    expect(whole).toBeGreaterThan(0.4);
    const left = [whole];
    for (let i = 0; i < 7; i++) {
      const since = clock;
      const by = (now: number) => [vehicleAt({ east: -30 + 10 * (now - since), south: 1.5, way: 0 }, 'car', 50 + i)]; // prettier-ignore
      clock = run(tracks, { from: clock, seconds: 7, who: by });
      left.push(near()[1]!);
    }
    left.slice(1).forEach((now, i) => expect(now).toBeLessThan(Math.max(1e-6, left[i]!)));
    expect(left[3]).toBeGreaterThan(0.2 * whole);
    expect(left[7]).toBeLessThan(0.05 * whole);
  });

  it('know how far along each piece begins, so their print stays where it is as they grow', () => {
    const tracks = begun();
    run(tracks, { seconds: 8, who: leaving() });
    const all = trail(tracks);
    expect(all.length).toBeGreaterThan(8);
    for (const [i, { from, to, along }] of all.slice(0, -1).entries())
      expect(all[i + 1]!.along - along).toBeCloseTo(Math.hypot(to[0]! - from[0]!, to[1]! - from[1]!), 1); // prettier-ignore
  });

  it('hardly notice a motorcycle between the two lines, or whoever drives on the other side', () => {
    for (const [vehicle, south, most] of [
      ['motorcycle', 1.5, 0.06],
      ['car', -1.5, 0.04],
    ] as const) {
      // prettier-ignore
      const [one, two] = [begun(), begun()];
      const clock = run(one, { seconds: 9, who: leaving() });
      run(two, { seconds: 9, who: leaving() });
      const by = (now: number) => [vehicleAt({ east: -30 + 10 * (now - clock), south, way: 0 }, vehicle, 9)]; // prettier-ignore
      run(one, { from: clock, seconds: 7, who: by });
      run(two, { from: clock, seconds: 7 });
      const [a, b] = [trail(one), trail(two)];
      a.forEach((piece, i) => piece.much.forEach((now, k) => expect(b[i]!.much[k]! - now).toBeLessThan(most))); // prettier-ignore
    }
  });

  it('dry and go by themselves, and much sooner in the rain', () => {
    const [dries, washes] = [begun(), begun()];
    let clock = run(dries, { seconds: 9, who: leaving() });
    run(washes, { seconds: 9, who: leaving() });
    expect(trail(dries)[0]!.dry).toBeLessThan(0.12);
    run(washes, { from: clock, seconds: MUD.washes / 2, over: { rain: 1, wet: 1 } });
    expect(trail(washes)[0]!.much[0]).toBeGreaterThan(0.3);
    run(washes, { from: clock + MUD.washes / 2, seconds: MUD.washes / 2, over: { rain: 1, wet: 1 } }); // prettier-ignore
    expect(trail(washes)).toEqual([]);
    clock = run(dries, { from: clock, seconds: MUD.sets });
    expect(trail(dries)[0]!.dry).toBe(1);
    expect(trail(dries)[0]!.much[0]).toBeGreaterThan(0.5);
    // It turns dark again before the rain has it.
    const wet = structuredClone(trail(dries)[0]!.dry);
    clock = run(dries, { from: clock, seconds: 3, over: { rain: 0.2, wet: 0.6 } });
    expect(trail(dries)[0]!.dry).toBeLessThan(wet - 0.4);
    run(dries, { from: clock, seconds: MUD.lies });
    expect(trail(dries)).toEqual([]);
  });

  it('come from dirt roads only, while those are soft', () => {
    const past = (over: Partial<WildScene>, who = leaving()) => {
      const tracks = begun();
      run(tracks, { seconds: 6, who, over });
      return trail(tracks).length;
    };
    expect(past({})).toBeGreaterThan(5);
    expect(past({ mud: { level: MUD.sticks[0], shower: 5 } })).toBe(0);
    // Whoever is never seen to leave the dirt road.
    const stays = begun();
    const next = run(stays, { seconds: 2.5, who: leaving() });
    expect(trail(stays).length).toBeGreaterThan(0);
    run(stays, { from: next, seconds: 0.1 });
    expect(trail(stays)).toEqual([]);
    // Along the paved street, over the mouth.
    const by = (clock: number) => [vehicleAt({ east: -20 + PACE * clock, south: 1.5, way: 0 }, 'car', 1)]; // prettier-ignore
    expect(past({}, by)).toBe(0);
  });

  it('make room for new ones by fading, the faintest first', () => {
    // Many mouths beside each other, and more vehicles out of them than there is room for.
    const many = 60;
    const mouths = Array.from({ length: many }, (_, i) => 4 * (i - many / 2));
    const wide = tileOn({
      lines: [
        ...mouths.map((east) => ({ kind: LifeLine.roadMinor, points: [[east, 0], [east, 80]] as [number, number][] })), // prettier-ignore
        { kind: LifeLine.roadMinor, points: mouths.map((east) => [east, 0] as [number, number]) },
      ],
    });
    Object.assign(wide.life, {
      widths: new Float32Array(many + 1).fill(6),
      lineIds: Uint32Array.from([...mouths.map((_, i) => i + 10), PAVED]),
      dirtLineIds: mouths.map((_, i) => i + 10),
    });
    const tracks = new MudTracks();
    const over = { tiles: [wide], bounds: sceneOn(() => 'terrain', { size: [400, 200] }).bounds };
    tracks.update(scene({ clock: 0, ...over }));
    const first = trail(tracks).length;
    expect(first).toBeGreaterThan(0.6 * MUD_TRACKS.first);
    expect(first).toBeLessThan(MUD_TRACKS.most);
    let [was, most] = [new Map<number, number>(), 0];
    const who = (clock: number) =>
      mouths.map((east, i) => {
        const at = outOf(PACE * clock);
        return vehicleAt({ ...at, east: at.east + east }, 'car', i + 1);
      });
    run(tracks, {
      ...{ from: FRAME, seconds: 9, over, who },
      each: () => {
        // How much there is at each place on the pavement, to a tenth of a meter.
        const { records, count } = tracks.pack();
        const now = new Map<number, number>();
        let on = 0;
        for (let at = 0; at < count * MUD_STRIDE; at += MUD_STRIDE) {
          if (records[at + 15]! > 0) continue;
          on++;
          const [x, y] = [records[at + 2]!, records[at + 3]!];
          if (y > 3) continue;
          const much = Math.max(records[at + 9]!, records[at + 11]!);
          const key = Math.round(x * 10) * 1e4 + Math.round(y * 10);
          now.set(key, Math.max(now.get(key) ?? 0, much));
        }
        most = Math.max(most, on);
        // None is gone from one frame to the next, but for the front ends, which have only moved on.
        let gone = 0;
        for (const [key, before] of was) if (before - (now.get(key) ?? 0) > 0.08) gone++;
        expect(gone).toBeLessThanOrEqual(mouths.length);
        was = now;
      },
    });
    expect(most).toBeGreaterThan(first);
    expect(most).toBeLessThan(1.6 * MUD_TRACKS.most);
  });
});
describe('what is there before anybody looks', () => {
  const open = (over: Partial<WildScene> = {}) => {
    const tracks = new MudTracks();
    tracks.update(scene({ clock: 0, ...over }));
    return tracks;
  };
  it('is the same for a mouth in a shower, whoever comes when', () => {
    const [one, two] = [open(), open({ clock: 77, time: 1234 })];
    expect(trail(one).length).toBeGreaterThan(8);
    expect(trail(two)).toEqual(trail(one));
    expect(trail(open({ mud: { level: 1, shower: 6 } }))).not.toEqual(trail(one));
  });
  it('goes both ways along the street, each on its own side of it', () => {
    const ways = new Set<number>();
    for (let shower = 0; shower < 12; shower++)
      for (const { from, to } of trail(open({ mud: { level: 1, shower } }))) {
        if (Math.abs(to[0]!) < 14) continue;
        const east = Math.sign(to[0]! - from[0]!);
        ways.add(east);
        // Whoever goes east drives on the south side.
        expect(Math.sign(to[1]!)).toBe(east);
        expect(Math.abs(to[1]!)).toBeLessThan(2.4);
      }
    expect(ways).toEqual(new Set([1, -1]));
  });
  it('comes bit by bit in a view at rest, at once where the map moves, and not when the rain begins', () => {
    const tracks = open();
    // The page has only just opened.
    expect(trail(tracks).every(({ come }) => come === 1)).toBe(true);
    const later = new MudTracks();
    later.update(scene({ clock: 0, tiles: [] }));
    later.update(scene({ clock: FRAME }));
    expect(trail(later).every(({ come }) => come < 0.1)).toBe(true);
    run(later, { from: 2 * FRAME, seconds: MUD_TRACKS.comes });
    expect(trail(later).every(({ come }) => come === 1)).toBe(true);

    const watched = begun();
    run(watched, { seconds: 20, over: { mud: { level: 0.5, shower: 5 } } });
    expect(trail(watched)).toEqual([]);
    // The mud at the mouth itself comes with the rain.
    expect(pieces(watched).filter(({ mouth }) => mouth).length).toBe(1);
  });
  it('is not laid twice for whoever looks away for a moment', () => {
    const tracks = open();
    const many = trail(tracks).length;
    const [west, south, east, north] = base.bounds;
    const away = { bounds: [west + 1, south, east + 1, north] } as Partial<WildScene>;
    const clock = run(tracks, { from: FRAME, seconds: 5, over: away });
    expect(trail(tracks)).toEqual([]);
    run(tracks, { from: clock, seconds: 1 });
    expect(trail(tracks).length).toBe(many);
  });
});

describe('without mud', () => {
  const asks = (over: Partial<WildScene>) => {
    const one = scene(over);
    let asked = false;
    Object.defineProperty(one, 'agents', { get: () => ((asked = true), []) });
    const tracks = new MudTracks();
    const wild = tracks.update(one);
    return { asked, wild, count: tracks.pack().count, met: !!tracks.plane };
  };
  it('does nothing at all where no road is dirt, in dry weather, and from far up', () => {
    const none = { asked: false, wild: {}, count: 0 };
    expect(asks({ tiles: [paved] })).toMatchObject(none);
    expect(asks({ mud: undefined })).toEqual({ ...none, met: false });
    expect(asks({ mud: { level: 0, shower: 5 } })).toEqual({ ...none, met: false });
    expect(asks({ wide: MUD_TRACKS.wide + 0.1 })).toEqual({ ...none, met: false });
  });
});

describe('a mouth', () => {
  const plane = new Plane(placeAt(0, 0));
  it('knows the ground as flat as the map', () => {
    for (const [east, south] of [
      [0, 0],
      [300, -200],
      [-1500, 900],
    ] as const) {
      // prettier-ignore
      const at = plane.at(placeAt(east, south));
      expect(Math.hypot(at.x - east, at.y - south)).toBeLessThan(1);
      const [lng, lat] = plane.lngLat(at);
      expect([lng, lat]).toEqual(placeAt(east, south).map((n) => expect.closeTo(n, 9) as number));
    }
  });
  it('is where a dirt road meets a paved street', () => {
    const [mouth, ...more] = mouthsOf(ground, plane);
    expect(more).toEqual([]);
    expect(mouth!.dirt.length).toBe(1);
    expect(mouth!.paved.length).toBe(2);
    expect(Math.hypot(mouth!.at.x, mouth!.at.y)).toBeLessThan(0.5);
    expect(mouthsOf(paved, plane)).toEqual([]);
  });
  it('lets nobody out against the traffic', () => {
    const { dirt, paved: arms } = mouthsOf(ground, plane)[0]!;
    const east = arms.find(({ way }) => way.at(-1)!.x > 0)!;
    const out = wayOut(dirt[0]!, east, 1.8)!;
    // From the right side of one road to the right side of the other.
    expect(out.way[0]!.x).toBeCloseTo(1.5, 0);
    expect(out.way.at(-1)!.y).toBeCloseTo(1.5, 0);
    expect(wayOut(dirt[0]!, { ...east, oneway: -1 }, 1.8)).toBeUndefined();
    expect(wayOut({ ...dirt[0]!, oneway: 1 }, east, 1.8)).toBeUndefined();
  });
});

describe('whoever comes off the mud', () => {
  const told = (ids: number[], over: Partial<WildScene> = {}, others: VisibleAgent[] = []) =>
    ids.map((id) => {
      const tracks = begun();
      const wilds: Wild[] = [];
      for (let clock = 0; clock < 9; clock += FRAME) {
        const agents = [vehicleAt(outOf(PACE * clock), 'car', id), ...others];
        wilds.push(tracks.update(scene({ clock, agents, ...over })));
      }
      return wilds;
    });

  it('is heard once, as the tires let go of it', () => {
    const [wilds] = told([1]);
    const heard = wilds!.map(({ cues = [] }) => cues.length);
    expect(heard.reduce((sum, many) => sum + many, 0)).toBe(1);
    // On the pavement by then.
    const when = heard.indexOf(1) * FRAME;
    expect(outOf(PACE * when).south).toBeLessThan(4);
    expect(wilds![heard.indexOf(1)]!.cues![0]).toMatchObject({ kind: 'mire', id: 1 });
    const dry = told([1], { mud: { level: 0, shower: 5 } })[0]!;
    expect(dry.some(({ cues }) => cues)).toBe(false);
  });

  it('grumbles about it, or somebody who stands there does', () => {
    const ids = Array.from({ length: 12 }, (_, i) => 20 + i);
    const shown = (all: Wild[][]) =>
      all.map((wilds) => wilds.flatMap(({ changed }) => [...(changed ?? [])]));
    const drivers = shown(told(ids)).filter((one) => one.length);
    expect(drivers.length).toBeGreaterThan(1);
    expect(drivers.length).toBeLessThan(ids.length);
    for (const [i, { emoji }] of drivers.flat())
      expect([i, emoji]).toMatchObject([0, { mood: 'mired', subject: 'driver' }]);
    const [lng, lat] = placeAt(8, -4);
    const people = ids.map((id) => {
      const one = { kind: 'person', lng, lat, flap: 0, inspectionId: id } as VisibleAgent;
      return shown(told([1], {}, [one])).flat();
    });
    const those = people.filter((one) => one.length);
    expect(those.length).toBeGreaterThan(1);
    expect(those.length).toBeLessThan(ids.length);
    for (const [i, { emoji }] of those.flat())
      expect([i, emoji]).toMatchObject([1, { mood: 'mired', subject: 'person' }]);
  });
});
