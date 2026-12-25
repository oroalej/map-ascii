import { describe, expect, it, vi } from 'vitest';
import type { FireReceipt } from '../life/fire-call';
import { RAINS } from '../life/showers';
import type { House } from './blaze';
import { FIRES, Fires, type FireGrid, type FireScene } from './fires';

const M = 1 / 111_000;
/** A house of 10 m by 8 m, so many m east of the middle of the view. */
const houseAt = (east: number, id = `osm:way/${east}`): House => ({
  id,
  at: [123 + east * M, 13],
  ring: [[-5, -4], [5, -4], [5, 4], [-5, 4]], // prettier-ignore
  area: 80,
  high: 4,
});
const CAMERA = { lng: 123, lat: 13, zoom: 18 };
/** 200 m by 200 m. */
const boundsOf = ({ lng, lat }: typeof CAMERA) =>
  [lng - 100 * M, lat - 100 * M, lng + 100 * M, lat + 100 * M] as const;

type Say = (call: NonNullable<Fires['call']>) => Partial<FireReceipt> | undefined;
/** The city as it is unless told otherwise, and a simulation that answers with `say`. */
function city(all: readonly House[] = [houseAt(30), houseAt(-20), houseAt(8)], seed = 3) {
  const grid = {
    seed,
    houses: vi.fn(([west, , east]: readonly number[]) => all.filter(({ at }) => at[0] > west! && at[0] < east!)), // prettier-ignore
    report: vi.fn<FireGrid['report']>(),
    stir: vi.fn<FireGrid['stir']>(),
    broke: vi.fn<FireGrid['broke']>(),
  };
  const fires = new Fires(grid);
  let time = 1000;
  const now: Partial<FireScene> = {};
  let say: Say = () => ({ state: 'able' });
  /** So many s, or until something holds; how long it took. */
  const run = (seconds: number, until: () => boolean = () => false, step = 0.1) => {
    const from = time;
    while (time - from < seconds && !until()) {
      time += step;
      const said = fires.call && say(fires.call);
      const receipt = said && { id: fires.call!.id, state: 'called' as const, water: [0], ...said };
      const camera = now.camera ?? CAMERA;
      fires.step({ time, camera, bounds: [...boundsOf(camera)], lively: true, open: true, quiet: true, rain: 0, ...now, receipt }); // prettier-ignore
    }
    return time - from;
  };
  const began = () => !!fires.blaze;
  /** One on the visitor's word, until it has burned so long. */
  const burn = (seconds = 0) => {
    expect(fires.start({ camera: CAMERA, lively: true })).toBe(true);
    run(5, began);
    run(seconds);
    return fires.blaze!;
  };
  const answer = (next: Say) => void (say = next);
  return { fires, grid, now, run, began, burn, answer, all };
}
/** Trucks that stand there, and so much water. */
const fought =
  (...water: number[]): Say =>
  () => ({ state: 'there', water });

describe('when one begins by itself', () => {
  it('is minutes after the visitor came to look, and not for every seed at the same time', () => {
    const waits = [1, 2, 3, 4, 5].map((seed) => {
      const { run, began, grid } = city(undefined, seed);
      const wait = run(400, began);
      expect(grid.report.mock.calls).toEqual([[true]]);
      return wait;
    });
    expect(Math.min(...waits)).toBeGreaterThanOrEqual(FIRES.first[0]);
    expect(Math.max(...waits)).toBeLessThan(FIRES.first[1] + 2);
    expect(Math.max(...waits) - Math.min(...waits)).toBeGreaterThan(10);
  });

  it.each<[string, Partial<FireScene>]>([
    ['steady rain', { rain: 0.45 }],
    ['a storm or a procession', { quiet: false }],
    ['a flight, or while nobody watches', { open: false }],
    ['a year of the past, or with Life off', { lively: false }],
    ['too far out', { camera: { ...CAMERA, zoom: FIRES.zoom - 0.1 } }],
  ])('is never in %s', (_, scene) => {
    const { run, began, now, grid, fires } = city();
    Object.assign(now, scene);
    run(900, began, 0.5);
    expect([fires.blaze, fires.call]).toEqual([undefined, undefined]);
    expect(grid.houses).not.toHaveBeenCalled();
    // Nor right after it: the visitor has only now come to look.
    for (const key of Object.keys(scene)) delete now[key as keyof FireScene];
    expect(run(400, began)).toBeGreaterThanOrEqual(FIRES.first[0]);
  });

  it('may be in a drizzle, or while the sun shines on in the rain', () => {
    const { run, began, now } = city();
    now.rain = RAINS.sunshower.rain[1];
    expect(run(400, began)).toBeLessThan(FIRES.first[1] + 2);
  });

  it('is not while the map moves, nor soon after it went elsewhere', () => {
    const { run, began, now } = city([houseAt(0), houseAt(150)]);
    const { run: other, began: there, now: where } = city();
    for (let i = 0; i < 800; i++) {
      where.camera = { ...CAMERA, lng: CAMERA.lng + (i % 2) * M };
      other(0.5, there);
    }
    expect(there()).toBe(false);
    // It has been looked at for long by now.
    expect(other(20, there)).toBeCloseTo(FIRES.still, 0);
    run(140);
    now.camera = { ...CAMERA, lng: CAMERA.lng + 150 * M };
    run(140);
    expect(began()).toBe(false);
  });

  it('looks again later where there is no house, or none that a truck gets to', () => {
    const { run, grid, answer, began, all } = city();
    answer(() => ({ state: 'refused' }));
    run(320);
    expect(began()).toBe(false);
    const looked = grid.houses.mock.calls.length;
    expect(looked).toBeGreaterThan(1);
    expect(looked).toBeLessThan(10);
    expect(all).toHaveLength(3);
  });

  it('waits longer for the next', () => {
    const { run, began, fires, grid } = city();
    run(400, began);
    run(400, () => !fires.burning, 0.25);
    run(600, () => !began(), 0.5);
    expect(grid.report.mock.calls).toEqual([[true], [false]]);
    const wait = run(1200, began, 0.5);
    expect(wait).toBeGreaterThanOrEqual(FIRES.next[0]);
    expect(wait).toBeLessThan(FIRES.next[1] + FIRES.first[1]);
  });
});

describe('the visitor asks for one', () => {
  it('and the nearest house where they look burns at once, in the rain too', () => {
    const { fires, burn, now, grid } = city();
    Object.assign(now, { rain: 0.2, quiet: false });
    expect(burn().house.id).toBe('osm:way/8');
    expect(fires.burning).toBe(true);
    expect(grid.report.mock.calls).toEqual([[true]]);
    // One is enough.
    expect(fires.start({ camera: CAMERA, lively: true })).toBe(false);
  });

  it('but not from too far out, nor where Life is off', () => {
    const { fires, run } = city();
    expect(fires.start({ camera: { ...CAMERA, zoom: 15 }, lively: true })).toBe(false);
    expect(fires.start({ camera: CAMERA, lively: false })).toBe(false);
    run(20);
    expect(fires.blaze).toBeUndefined();
  });

  it('and is heard while it still looks for one by itself', () => {
    const { fires, run, answer } = city();
    answer(() => undefined);
    run(400, () => !!fires.call);
    const { id } = fires.call!;
    expect(fires.start({ camera: CAMERA, lively: true })).toBe(true);
    run(0.2);
    expect(fires.call!.id).toBeLessThan(id);
    run(FIRES.asks + 1);
    expect(fires.blaze!.house.id).toBe('osm:way/8');
  });

  it('gets the next house where a truck can’t come near the first', () => {
    const { fires, burn, answer } = city();
    const asked: number[] = [];
    answer(({ id, at, scout, ring }) => {
      expect([scout, ring.length]).toEqual([true, 4]);
      if (!asked.includes(id)) asked.push(id);
      return { state: Math.abs(at[0] - 123) < 10 * M ? 'refused' : 'able' };
    });
    expect(burn().house.id).toBe('osm:way/-20');
    expect(asked).toEqual([-1, -2]);
    expect(fires.call).toBeUndefined();
  });

  it('gets the nearest all the same where none can, and none where no house is', () => {
    const { burn, answer } = city();
    answer(() => ({ state: 'refused' }));
    expect(burn().house.id).toBe('osm:way/8');
    const { fires, run, grid } = city([]);
    expect(fires.start({ camera: CAMERA, lively: true })).toBe(true);
    run(1);
    // Whoever asked hears of it at once, and once.
    expect(grid.report.mock.calls).toEqual([[false]]);
    run(FIRES.first[0] - 10);
    expect([fires.blaze, fires.call]).toEqual([undefined, undefined]);
    expect(grid.report).toHaveBeenCalledTimes(1);
  });

  it('gets one that is not at the edge, under a menu', () => {
    const { fires, run } = city([houseAt(90)]);
    fires.start({ camera: CAMERA, lively: true });
    run(5);
    expect(fires.blaze).toBeUndefined();
  });
});

describe('how it burns', () => {
  it('only smokes at first, and then grows to its worst', () => {
    const { burn, run, fires } = city();
    const blaze = burn(FIRES.smokes - 0.5);
    expect([blaze.heat, blaze.burnt, fires.light]).toEqual([0, 0, undefined]);
    run(FIRES.grows / 2);
    expect(blaze.heat).toBeGreaterThan(0.4);
    expect(blaze.heat).toBeLessThan(0.55);
    const { reach, strength, at } = fires.light!;
    run(FIRES.grows / 2 + 1);
    expect(blaze.heat).toBe(1);
    expect(at).toBe(blaze.house.at);
    expect(fires.light!.reach).toBeGreaterThan(reach);
    expect(fires.light!.strength).toBeGreaterThan(strength);
  });

  it('is told to the simulation once the neighbors see it, with a new number', () => {
    const { burn, run, fires } = city();
    const blaze = burn(FIRES.noticed - 0.5);
    expect(fires.call).toBeUndefined();
    run(1);
    expect(fires.call).toMatchObject({ id: blaze.id, at: blaze.house.at, age: blaze.age, heat: 0 });
    expect(blaze.id).toBeGreaterThan(0);
    expect([fires.call!.scout, fires.call!.out]).toEqual([undefined, undefined]);
    // Its outline, as the map has it.
    const [first] = fires.call!.ring;
    expect((first![0] - blaze.house.at[0]) / M).toBeCloseTo(-5.1, 0);
    expect((first![1] - blaze.house.at[1]) / M).toBeCloseTo(4, 0);
  });

  it('dies down under the water, and is out; and the crew hears of it until they are home', () => {
    const { burn, run, fires, grid, answer } = city();
    const blaze = burn(40);
    const { burnt } = blaze;
    answer(fought(1));
    const took = run(60, () => blaze.out !== undefined);
    expect(took).toBeGreaterThan(FIRES.dies - 1);
    expect(took).toBeLessThan(FIRES.dies + 2);
    expect(blaze.wet).toBeGreaterThan(0.9);
    expect(blaze.burnt).toBeGreaterThan(burnt);
    expect(blaze.burnt).toBeLessThan(0.7);
    expect([fires.burning, fires.light]).toEqual([false, undefined]);
    expect(grid.report.mock.calls).toEqual([[true], [false]]);
    run(1);
    expect(fires.call).toMatchObject({ id: blaze.id, out: true });
    answer(() => ({ state: 'gone' }));
    run(0.3);
    expect(fires.call).toBeUndefined();
    run(3 * FIRES.dries);
    expect(blaze.wet).toBeLessThan(0.06);
  });

  it('doesn’t wait forever for them to go home', () => {
    const { burn, run, fires, answer } = city();
    const blaze = burn(30);
    answer(fought(1));
    run(60, () => blaze.out !== undefined);
    run(FIRES.leaves - 1);
    expect(fires.call).toBeDefined();
    run(2);
    expect(fires.call).toBeUndefined();
  });

  it('is held back by a little water, and gives way to a hose', () => {
    const { burn, run, answer } = city();
    const blaze = burn(FIRES.smokes + 6);
    const { heat } = blaze;
    answer(fought(FIRES.holds));
    run(20);
    expect(blaze.heat).toBeCloseTo(heat, 1);
    answer(fought(0.5));
    run(20);
    expect(blaze.heat).toBeLessThan(heat);
  });

  it('grows faster in a wind, and slower in the rain', () => {
    const after = (scene: Partial<FireScene>) => {
      const { burn, now } = city([houseAt(8)]);
      Object.assign(now, scene);
      return burn(FIRES.smokes + 12).heat;
    };
    const wind = (strength: number) => ({ wind: { dir: [1, 0] as const, strength } });
    expect(after(wind(0.25))).toBe(after({}));
    expect(after(wind(0.7))).toBeGreaterThan(1.2 * after({}));
    expect(after(wind(1))).toBeGreaterThan(after(wind(0.7)));
    expect(after({ rain: 1 })).toBeLessThan(0.7 * after({}));
  });

  it('goes out in a downpour once that gets in through the roof, and sooner under a hose', () => {
    const lasts = (rain: number, ...water: number[]) => {
      const { burn, run, answer, now } = city([houseAt(8)]);
      now.rain = rain;
      const blaze = burn(FIRES.smokes + 25);
      // Till then it burns under its roof, so there is something left for the trucks.
      expect(blaze.heat).toBeGreaterThan(0.4);
      answer(fought(...water));
      return run(400, () => blaze.out !== undefined);
    };
    const [dry, wet] = [lasts(0, 0.5), lasts(1, 0.5)];
    expect(wet).toBeLessThan(0.7 * dry);
    const alone = lasts(1);
    expect(alone).toBeGreaterThan(60);
    expect(alone).toBeLessThan(200);
  });

  it('eats up the roof and goes out by itself where nobody comes', () => {
    const { burn, run } = city();
    const blaze = burn(30);
    let last = 0;
    const took = run(400, () => {
      expect(blaze.burnt).toBeGreaterThanOrEqual(last);
      last = blaze.burnt;
      return blaze.out !== undefined;
    });
    expect(blaze.burnt).toBe(1);
    expect(took).toBeGreaterThan(0.9 * FIRES.eats);
    expect(took).toBeLessThan(FIRES.eats + FIRES.starves + 10);
  });

  it('leaves its burnt roof there for minutes, which then fades', () => {
    const { burn, run, fires } = city();
    const blaze = burn(30);
    run(300, () => blaze.out !== undefined);
    run(FIRES.stays - 2, undefined, 0.5);
    expect([fires.blaze, blaze.faded]).toEqual([blaze, 0]);
    run(FIRES.fades / 2 + 2);
    expect(blaze.faded).toBeCloseTo(0.5, 1);
    run(FIRES.fades / 2 + 1);
    expect(fires.blaze).toBeUndefined();
  });

  it('is the same for the same seed, and another for another', () => {
    const tell = (seed: number) => {
      const { burn, grid } = city(undefined, seed);
      const { seat, seed: own } = burn(90);
      return { seat, own, broke: grid.broke.mock.calls };
    };
    expect(tell(5)).toEqual(tell(5));
    expect(tell(5)).not.toEqual(tell(6));
  });
});

describe('what is to be seen and heard of it', () => {
  it('bursts and cracks, one thing after the other, somewhere in the house', () => {
    const { burn, run, grid } = city();
    const blaze = burn();
    const at: number[] = [];
    run(200, () => {
      if (blaze.broke && blaze.broke.at !== at.at(-1)) {
        at.push(blaze.broke.at);
        const [x, y] = blaze.broke.place;
        expect(Math.abs(x) < 5 && Math.abs(y) < 4).toBe(true);
      }
      return blaze.out !== undefined;
    });
    expect(grid.broke.mock.calls.map(([did]) => did)).toEqual(FIRES.breaks.map(([did]) => did));
    expect(at).toHaveLength(FIRES.breaks.length);
    at.slice(1).forEach((next, i) => expect(next - at[i]!).toBeGreaterThanOrEqual(FIRES.apart));
    for (const [, [lng, lat]] of grid.broke.mock.calls) {
      expect(Math.abs(lng - blaze.house.at[0]) / M).toBeLessThan(6);
      expect(Math.abs(lat - blaze.house.at[1]) / M).toBeLessThan(5);
    }
  });

  it('has its sign over it now and then, while it burns', () => {
    const { burn, run, grid, answer } = city();
    const blaze = burn(FIRES.smokes);
    expect(grid.stir).not.toHaveBeenCalled();
    run(60);
    const signs = grid.stir.mock.calls.length;
    expect(signs).toBeGreaterThanOrEqual(3);
    expect(signs).toBeLessThanOrEqual(5);
    expect(grid.stir.mock.calls[0]![0]).toMatchObject({ at: blaze.house.at, key: 'fire', bubble: { mood: 'fire', sign: true } }); // prettier-ignore
    answer(fought(1));
    run(60, () => blaze.out !== undefined);
    const last = grid.stir.mock.calls.length;
    run(60);
    expect(grid.stir).toHaveBeenCalledTimes(last);
  });
});

describe('when the visitor is gone', () => {
  it('goes on for a while, and is as if nothing had been after that', () => {
    const { burn, run, fires, now, grid } = city();
    const blaze = burn(20);
    now.camera = { ...CAMERA, lat: 13.1 };
    run(FIRES.away - 2);
    expect(fires.blaze).toBe(blaze);
    now.camera = CAMERA;
    run(1);
    now.camera = { ...CAMERA, lat: 13.1 };
    run(FIRES.away - 2);
    expect(fires.blaze).toBe(blaze);
    run(4);
    expect([fires.blaze, fires.call]).toEqual([undefined, undefined]);
    expect(grid.report.mock.calls).toEqual([[true], [false]]);
  });

  it('stops at once in another year, or in another city', () => {
    const { burn, run, fires, now, grid } = city();
    burn(20);
    now.lively = false;
    run(0.1);
    expect([fires.blaze, fires.call, fires.light]).toEqual([undefined, undefined, undefined]);
    expect(grid.report.mock.calls).toEqual([[true], [false]]);
    delete now.lively;
    burn(20);
    fires.clear();
    expect([fires.burning, grid.report.mock.calls.length]).toEqual([false, 4]);
    // There is nothing more to be told.
    fires.clear();
    expect(grid.report).toHaveBeenCalledTimes(4);
  });
});

describe('the next house', () => {
  /** Two houses with 3 m between their walls, and `strength` of wind from the first to the second. */
  const row = (strength: number, scene: Partial<FireScene> = {}) => {
    const all = city([houseAt(8), houseAt(21), houseAt(34), houseAt(47)]);
    Object.assign(all.now, { wind: { dir: [1, 0], strength }, ...scene });
    all.burn();
    return all;
  };
  it('catches it downwind in gusts, before the trucks could have come', () => {
    const { run, fires, grid } = row(1);
    const took = run(200, () => fires.blazes.length > 1);
    expect(took).toBeGreaterThan(30);
    expect(took).toBeLessThan(60);
    const [first, second] = fires.blazes;
    expect([second!.house.id, second!.id, second!.heat]).toEqual(['osm:way/21', first!.id, 0]);
    // It begins on the side toward the fire.
    expect(second!.seat[0]).toBeLessThan(-2);
    run(0.2);
    expect(fires.call!.more).toMatchObject([{ at: second!.house.at, heat: 0 }]);
    expect(fires.call!.more![0]!.ring).toHaveLength(4);
    expect(grid.report.mock.calls).toEqual([[true]]);
    // And never more than three of them.
    run(300);
    expect(fires.blazes.map(({ house }) => house.id)).toEqual(['osm:way/8', 'osm:way/21', 'osm:way/34']); // prettier-ignore
  });

  it('does not in still air, nor upwind, nor in a downpour, nor where the hoses are in time', () => {
    const stays = (scene: Partial<FireScene>, strength = 1, water = 0) => {
      const { run, fires, answer } = row(strength, scene);
      run(35);
      answer(fought(water));
      run(120);
      return fires.blazes.length === 1;
    };
    expect(stays({}, 0.25)).toBe(true);
    expect(stays({ wind: { dir: [-1, 0], strength: 1 } })).toBe(true);
    expect(stays({ rain: 1 }, 1, 0.5)).toBe(true);
    expect(stays({}, 0.7, 1)).toBe(true);
  });

  it('burns on until each has its water, and only then it is over', () => {
    const { run, fires, grid, answer } = row(1);
    run(200, () => (fires.blazes[1]?.heat ?? 0) > 0.5);
    const lit = fires.light!;
    expect(lit.at[0]).toBeGreaterThan(fires.blaze!.house.at[0]);
    expect(lit.at[0]).toBeLessThan(fires.blazes[1]!.house.at[0]);
    answer(fought(1, 0));
    run(60, () => fires.blaze!.out !== undefined);
    expect([fires.burning, fires.call!.out, fires.call!.heat]).toEqual([true, undefined, 0]);
    expect(grid.report.mock.calls).toEqual([[true]]);
    answer(fought(0, 1, 1));
    run(90, () => !fires.burning);
    expect(grid.report.mock.calls).toEqual([[true], [false]]);
    run(0.2);
    expect(fires.call!.out).toBe(true);
  });
});
