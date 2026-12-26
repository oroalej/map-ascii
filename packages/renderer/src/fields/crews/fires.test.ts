import { describe, expect, it } from 'vitest';
import type { LiveTouch, Pen } from '../../touch/touches';
import type { LngLat } from '../../wildlife/scene';
import type { FieldScene } from '../scene';
import type { Farm } from '../farms';
import { farmsOn, farmWith, fieldOn as viewOf, ground, placeIn } from '../testing';
import type { Spot } from '../land';
import { heap } from '../figures/fires';
import { Fires } from './fires';
import { SPARKS } from './smoke';

const farms = farmsOn();
/** A view of a farm in the afternoon, when straw burns. */
const fieldOn = (farm: Farm, more: Partial<FieldScene> = {}) =>
  viewOf(farm, { minutes: 16 * 60, ...more });
/** The `nth` farm with so many heaps on it. */
function burning(heaps: number, nth = 0) {
  for (let i = 0, left = nth; i < 40; i++) {
    const farm = farmWith('burn', i, farms);
    if (heapsIn(new Fires().update(fieldOn(farm))).length === heaps && !left--) return farm;
  }
  throw new Error(`No farm with ${heaps}`);
}
type Shown = ReturnType<Fires['update']>;
const heapsIn = ({ added = [] }: Shown) => added.filter(({ prop }) => prop === 'ball');
const farmerIn = ({ added = [] }: Shown) => added.find(({ people }) => people);
/** Meters east and south. */
const metersOf = ({ lng, lat }: { lng: number; lat: number }): Spot => ground.meters([lng, lat]);
const puffsIn = ({ fumes }: Fires) =>
  fumes.flatMap(({ puffs }) => puffs.map(({ x, y, age, steam }) => ({ at: [x, y], age, steam }) as const)); // prettier-ignore
/** The smoke is one body over each fire, and there for as long as that. */
const bodies = ({ touches = [] }: Shown) => touches.filter(({ calm }) => calm);
/** Of the plume over a lone heap, how far each puff is downwind (to the east here) and across. */
const plume = (fires: Fires) => {
  const [{ x, y }] = fires.fumes as [Fires['fumes'][number]];
  return puffsIn(fires).map(({ at, age }) => ({ down: at[0] - x, across: at[1] - y, age }));
};
const wind = (strength: number) => ({ from: 270, dir: [1, 0] as [number, number], strength });
const still = () => 0;
/** Goes on for so many seconds. */
function on(fires: Fires, scene: FieldScene, seconds: number, dt = 0.1): [Shown, FieldScene] {
  let shown: Shown = {};
  for (let i = 0; i < seconds / dt; i++) {
    scene = { ...scene, clock: scene.clock + dt, time: scene.time + dt };
    shown = fires.update(scene);
  }
  return [shown, scene];
}

describe('straw smoke', () => {
  const farm = burning(1);

  it('stands over the field at first sight, and thins out with the wind', () => {
    const fires = new Fires();
    const shown = fires.update(fieldOn(farm, { wind: wind(0.7), gust: still }));
    expect(bodies(shown)).toHaveLength(1);
    const all = plume(fires);
    expect(all.length).toBeGreaterThan(30);
    expect(all.length).toBeLessThanOrEqual(50);
    const far = Math.max(...all.map(({ down }) => down));
    expect(far).toBeGreaterThan(14);
    expect(far).toBeLessThan(40);
    for (const { down, age } of all) {
      expect(down).toBeGreaterThan(-1.5);
      expect(age).toBeGreaterThanOrEqual(0);
      expect(age).toBeLessThan(1);
    }
    const [near, last] = [(a: number) => a < 0.25, (a: number) => a > 0.75].map((are) => {
      const some = all.filter(({ age }) => are(age));
      return {
        down: some.reduce((sum, { down }) => sum + down, 0) / some.length,
        wide: Math.max(...some.map(({ across }) => across)) - Math.min(...some.map(({ across }) => across)), // prettier-ignore
      };
    });
    expect(last!.down).toBeGreaterThan(near!.down + 8);
    expect(last!.wide).toBeGreaterThan(near!.wide);
    expect(puffsIn(fires).some(({ steam }) => steam)).toBe(false);
  });

  it('stays over its heap in a calm, and spreads', () => {
    const fires = new Fires();
    fires.update(fieldOn(farm, { wind: wind(0.15), gust: still }));
    const all = plume(fires);
    const middle = all.reduce((sum, { down }) => sum + down, 0) / all.length;
    expect(middle).toBeLessThan(3);
    expect(Math.min(...all.map(({ down }) => down))).toBeLessThan(0);
    const across = all.map(({ across }) => across);
    expect(Math.min(...across)).toBeLessThan(-1);
    expect(Math.max(...across)).toBeGreaterThan(1);
  });

  it('is pushed along while a gust goes over it', () => {
    const fires = [new Fires(), new Fires()];
    const start = fieldOn(farm, { wind: wind(0.7), gust: still });
    fires.forEach((some) => some.update(start));
    const [calm, blown] = [still, () => 0.7].map((gust, i) => {
      on(fires[i]!, { ...start, gust }, 2);
      const fresh = plume(fires[i]!).filter(({ age }) => age < 0.35);
      return Math.max(...fresh.map(({ down }) => down));
    });
    expect(blown).toBeGreaterThan(calm! + 1.5);
  });

  it('bends as the wind turns, and drifts without a jump', () => {
    const fires = new Fires();
    let scene = fieldOn(farm, { wind: wind(0.7), gust: still });
    fires.update(scene);
    const before = plume(fires).filter(({ age }) => age > 0.6);
    expect(before.every(({ across }) => Math.abs(across) < 8)).toBe(true);
    scene = { ...scene, wind: { from: 0, dir: [0, 1], strength: 0.7 } };
    fires.update(scene);
    let last = puffsIn(fires);
    for (let i = 0; i < 100; i++) {
      scene = { ...scene, clock: scene.clock + 0.05, time: scene.time + 0.05 };
      fires.update(scene);
      const now = puffsIn(fires);
      for (const { at, age } of now) {
        if (age < 0.02) continue;
        const near = Math.min(...last.map((puff) => Math.hypot(puff.at[0] - at[0], puff.at[1] - at[1]))); // prettier-ignore
        expect(near).toBeLessThan(0.3);
      }
      last = now;
    }
    const [[x, y]] = [metersOf(heapsIn(fires.update(scene))[0]!)];
    // The old end of it still lies to the east while the new one heads south.
    expect(last.some(({ at }) => at[0] - x > 8 && at[1] - y > 2)).toBe(true);
    expect(last.some(({ at }) => at[0] - x < 3 && at[1] - y > 3)).toBe(true);
  });

  it('is never many more puffs than one fire has, however many fields burn', () => {
    const many = [burning(2), burning(2, 1), burning(1, 1), burning(1, 2)];
    const world = fieldOn(farm, { bounds: [-180, -80, 180, 80], farms: many, wind: wind(0.25) });
    const fires = new Fires();
    fires.update(world);
    const [shown, scene] = on(fires, world, 40, 0.5);
    expect(puffsIn(fires).length).toBeGreaterThan(35);
    expect(puffsIn(fires).length).toBeLessThan(80);
    fires.poke([heapsIn(shown)[0]!.lng, heapsIn(shown)[0]!.lat]);
    fires.update(scene);
    expect(puffsIn(fires).length).toBeLessThan(80 + SPARKS.puffs);
  });
});

describe('the fire', () => {
  const farm = burning(1);

  it('glows in its hours only, and is gone from afar', () => {
    const at = (more: Partial<FieldScene>) => new Fires().update(fieldOn(farm, more));
    expect(heapsIn(at({}))[0]!.drawn!.length).toBeGreaterThan(1);
    const early = at({ minutes: 7 * 60 });
    expect(heapsIn(early)[0]!.drawn).toHaveLength(1);
    expect(farmerIn(early)).toBeUndefined();
    expect(at({ wide: 5.5 })).toEqual({});
    const harvest = { ...fieldOn(farm).harvest!, burningHours: undefined };
    expect(at({ harvest })).toEqual({});
  });

  it('dies in the rain, steams, and takes its time to burn again', () => {
    const fires = new Fires();
    const dry = fieldOn(farm, { wind: wind(0.7), gust: still });
    fires.update(dry);
    let [shown, scene] = on(fires, { ...dry, rain: 0.7 }, 40);
    expect(heapsIn(shown)[0]!.drawn).toHaveLength(1);
    const steam = puffsIn(fires);
    expect(steam.length).toBeGreaterThan(0);
    expect(steam.length).toBeLessThan(8);
    expect(steam.every(({ steam }) => steam)).toBe(true);
    [shown, scene] = on(fires, { ...scene, rain: 0 }, 3);
    expect(heapsIn(shown)[0]!.drawn).toHaveLength(1);
    [shown] = on(fires, scene, 90);
    expect(heapsIn(shown)[0]!.drawn!.length).toBeGreaterThan(1);
    expect(puffsIn(fires).filter(({ steam }) => !steam).length).toBeGreaterThan(12);
    // Whoever comes by in the rain finds it out.
    expect(heapsIn(new Fires().update({ ...dry, rain: 0.7 }))[0]!.drawn).toHaveLength(1);
  });

  it('has a farmer who waves at whoever clicks them', () => {
    const fires = new Fires();
    const scene = fieldOn(farm);
    const { lng, lat } = farmerIn(fires.update(scene))!;
    const poseAfter = (seconds: number, at: LngLat) => {
      fires.poke(at);
      return farmerIn(on(fires, scene, seconds)[0])!.people![0]!.pose;
    };
    expect(poseAfter(0.1, [lng, lat + 1e-4])).toBeUndefined();
    expect(poseAfter(0.1, [lng, lat])).toBe('hail');
  });

  it('bursts into sparks where the visitor clicks it', () => {
    const fires = new Fires();
    const scene = fieldOn(farm);
    const { lng, lat } = heapsIn(fires.update(scene))[0]!;
    fires.poke([lng, lat + 0.001]);
    expect(fires.update(scene).touches).toHaveLength(1);
    const before = puffsIn(fires).length;
    fires.poke([lng, lat]);
    const [shown] = on(fires, scene, 0.4);
    expect(puffsIn(fires).length).toBeGreaterThan(before);
    const burst = shown.touches!.find(({ calm, seconds }) => !calm && seconds > 1)!;
    const seen = marks(burst);
    expect(seen.length).toBeGreaterThan(8);
    expect(seen.every(({ glows }) => glows)).toBe(true);
    // Every way there is, and further out later on.
    for (const [x, y] of [
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ] as const)
      // prettier-ignore
      expect(seen.some(({ across, down }) => across * x > 0 && down * y > 0)).toBe(true);
    const reach = (all: typeof seen) => Math.max(...all.map(({ across }) => Math.abs(across)));
    expect(reach(marks({ ...burst, age: 0.5 }))).toBeGreaterThan(reach(marks({ ...burst, age: 0.05 }))); // prettier-ignore
    const [later] = on(fires, { ...scene, clock: 0.4, time: 0.4 }, 1.2);
    expect(later.touches!.some(({ calm, seconds }) => !calm && seconds > 1)).toBe(false);
  });

  const marks = ({ draw, age }: LiveTouch) => {
    const seen: { across: number; down: number; glows: boolean | undefined }[] = [];
    const mark: Pen['mark'] = (_, across, down, _color, glows) =>
      seen.push({ across, down, glows });
    draw!({ age, wide: 0.3, tall: 0.5, night: 0, mark, bird() {}, art() {} });
    return seen;
  };

  it('is a ring of ash all round what glows, and straw round that, whichever way it lies', () => {
    for (const [size, arts] of heap.sizes.slice(0, 2).entries())
      for (const art of arts) {
        const [rows, cols] = [art.length, art[0]![0].length];
        const from = [(cols - 1) / 2, (rows - 1) / 2] as const;
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as const) {
          // prettier-ignore
          let seen = '';
          for (let i = 1; i <= from[dx ? 0 : 1]; i++)
            seen += art[from[1] + dy * i]?.[1][from[0] + dx * i] ?? '';
          expect(seen, `${size} ${dx} ${dy}`).toMatch(dx ? /^ ?[auc]+[pf]/ : /^[auc]+[pf]?/);
        }
      }
  });
});

describe('the farmer', () => {
  it('stands and pokes with the wind in their back, and goes round without a jump', () => {
    for (const farm of [burning(1), burning(2)]) {
      const fires = new Fires();
      let scene = fieldOn(farm, { wind: wind(0.7), gust: still });
      let shown = fires.update(scene);
      const heaps = heapsIn(shown).map(metersOf);
      let last = metersOf(farmerIn(shown)!);
      let [pokes, rests, walks, stood] = [0, 0, 0, 0];
      const at = new Set<number>();
      for (let i = 0; i < 6000; i++) {
        scene = { ...scene, clock: scene.clock + 0.05, time: scene.time + 0.05 };
        shown = fires.update(scene);
        const farmer = farmerIn(shown)!;
        const now = metersOf(farmer);
        const step = Math.hypot(now[0] - last[0], now[1] - last[1]);
        expect(step).toBeLessThan(0.08);
        last = now;
        const offs = heaps.map(([x, y]) => [now[0] - x, now[1] - y] as const);
        const far = offs.map((off) => Math.hypot(...off));
        const which = far.indexOf(Math.min(...far));
        expect(far[which]).toBeGreaterThan(1.5);
        stood = step > 0.01 ? 0 : stood + 1;
        if (!stood) walks++;
        else {
          at.add(which);
          if (far[which]! < 2.5) pokes++;
          else rests++;
          // The smoke goes east, and once they have turned they look at the fire.
          expect(offs[which]![0]).toBeLessThan(0.4);
          const [ex, ey] = metersOf({ lng: farmer.ahead![0], lat: farmer.ahead![1] });
          const looks = -(ex - now[0]) * offs[which]![0] - (ey - now[1]) * offs[which]![1];
          if (stood > 20) expect(looks).toBeGreaterThan(0.98 * far[which]!);
        }
      }
      expect(pokes).toBeGreaterThan(1000);
      expect(rests).toBeGreaterThan(1000);
      expect(walks).toBeGreaterThan(200);
      expect(at.size).toBe(heaps.length);
    }
  });

  it('is drawn clear of the heap, however much ground a character covers', () => {
    const farm = burning(1);
    for (const wide of [0.27, 0.43, 0.67]) {
      const fires = new Fires();
      let scene = fieldOn(farm, { wind: wind(0.7), gust: still, wide, tall: 1.65 * wide });
      let least = Infinity;
      for (let i = 0; i < 600; i++) {
        scene = { ...scene, clock: scene.clock + 0.1, time: scene.time + 0.1 };
        const shown = fires.update(scene);
        const [[x, y], [u, v]] = [metersOf(farmerIn(shown)!), metersOf(heapsIn(shown)[0]!)];
        least = Math.min(least, Math.hypot(x - u, y - v) / wide);
      }
      expect(least).toBeGreaterThan(5);
    }
  });

  it('is the same one at the same moment for whoever comes by, and stays on the farm', () => {
    const farm = burning(2);
    for (const time of [0, 1000, 123_456.7]) {
      const [one, other] = [0, 1].map(() => new Fires().update(fieldOn(farm, { time })));
      // Each draws its own smoke.
      expect(JSON.stringify(one)).toBe(JSON.stringify(other));
      const [along, across] = placeIn(farm, farmerIn(one!)!);
      expect(along).toBeGreaterThan(0);
      expect(along).toBeLessThan(103);
      expect(across).toBeGreaterThan(-1);
      expect(across).toBeLessThan(53);
    }
  });

  it('leaves the fire to itself once the others have gone home, or the visitor stirred it', () => {
    const farm = burning(1);
    expect(farmerIn(new Fires().update(fieldOn(farm, { out: () => false })))).toBeUndefined();
    const fires = new Fires();
    let scene = fieldOn(farm, { wind: wind(0.7), gust: still });
    const place = (shown: Shown) => {
      const [[x, y], [u, v]] = [metersOf(farmerIn(shown)!), metersOf(heapsIn(shown)[0]!)];
      return Math.hypot(x - u, y - v);
    };
    let shown = fires.update(scene);
    for (let i = 0; i < 600 && place(shown) > 1.9; i++) [shown, scene] = on(fires, scene, 0.1);
    fires.poke([heapsIn(shown)[0]!.lng, heapsIn(shown)[0]!.lat]);
    [shown] = on(fires, scene, 3);
    expect(place(shown)).toBeGreaterThan(2.8);
  });
});
