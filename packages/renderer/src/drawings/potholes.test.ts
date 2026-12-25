import { describe, expect, it } from 'vitest';
import type { HoleHit } from '../life/potholes';
import type { WorksThing } from '../life/street-works';
import { POTHOLE, potholeStamp, RIPPLES, ringsOn, shapeOf, SPLASH, splashAt } from './potholes';
import { Role, type Stamp } from './stamps';

/** m a character, across and down, at z19, z20 and z21. */
const AT = { afar: [0.99, 1.63], near: [0.52, 0.86], close: [0.28, 0.46] } as const;
const hole = (over: Partial<WorksThing> = {}): WorksThing => ({
  ...{ kind: 'pothole', length: 1.5, width: 1.1, amount: 0, look: 3 },
  ...over,
});
const all = (stamp: Stamp) =>
  Array.from({ length: stamp.cols * stamp.rows }, (_, i) => ({
    ...{ col: i % stamp.cols, row: Math.floor(i / stamp.cols) },
    ...{ glyph: String.fromCharCode(stamp.cells[i * 2]!), role: stamp.cells[i * 2 + 1]! },
  })).filter(({ role }) => role > Role.clear);
const isWater = ({ role }: { role: Role }) =>
  [Role.cloth, Role.crown, Role.pale].some((water) => water === role);
const waterIn = (stamp: Stamp) => all(stamp).filter(isWater).length;
/** All but the loose stones beside it. */
const sizeOf = (stamp: Stamp, margin: number) => [stamp.cols - 2 - margin, stamp.rows - 2 - margin];

describe('a pothole from above', () => {
  it('is as large as it is, whichever way its street goes, and at least a character', () => {
    expect(sizeOf(potholeStamp(hole(), 0, AT.close), 2)).toEqual([6, 3]);
    expect(sizeOf(potholeStamp(hole(), Math.PI / 2, AT.close), 2)).toEqual([5, 4]);
    expect(sizeOf(potholeStamp(hole(), 0, AT.near), 2)).toEqual([4, 2]);
    for (const [length, width] of [[0.3, 0.3], [2, 1.5]] as const) // prettier-ignore
      for (const at of [[1.44, 2.38], [2.5, 4.1]] as const) // prettier-ignore
        for (const amount of [0, 0.5, 1])
          expect(all(potholeStamp(hole({ length, width, amount }), 0.4, at)).length).toBeGreaterThan(0); // prettier-ignore
  });

  it('has a broken rim all round a dark hole, and no two are quite alike', () => {
    const looks = new Set<string>();
    for (let look = 0; look < POTHOLE.shapes; look++) {
      const stamp = potholeStamp(hole({ look, length: 2 }), 0, AT.close);
      const rim = all(stamp).filter(({ role }) => role === Role.paint || role === Role.roof);
      expect(rim.length, `${look}`).toBeGreaterThan(8);
      expect(all(stamp).some(({ glyph }) => glyph === ' ')).toBe(true);
      expect(waterIn(stamp)).toBe(0);
      looks.add(stamp.cells.join());
    }
    expect(looks.size).toBe(POTHOLE.shapes);
    // Any number of them take no more drawings than that.
    expect(shapeOf(hole({ look: 5 + 7 * POTHOLE.shapes }))).toBe(5);
  });

  it('fills from its middle, bit by bit, and keeps its rim when it is full', () => {
    for (const at of [AT.near, AT.close]) {
      const levels = [0, 0.125, 0.25, 0.5, 0.75, 1].map((amount) =>
        potholeStamp(hole({ amount, length: 1.8, width: 1.3 }), 0, at),
      );
      const water = levels.map(waterIn);
      expect(water[0]).toBe(0);
      expect(water[1]).toBeGreaterThan(0);
      expect([...water].sort((a, b) => a - b)).toEqual(water);
      expect(water.at(-1)).toBeGreaterThan(water[1]!);
      const rims = levels.map((stamp) => all(stamp).filter((cell) => cell.role === Role.paint).length); // prettier-ignore
      expect(new Set(rims).size).toBe(1);
    }
  });

  it('is told dry from full where it is only a character or two', () => {
    for (const at of [AT.afar, [0.77, 1.27], [1.44, 2.38]] as const) {
      const [dry, full] = [0, 1].map((amount) => potholeStamp(hole({ amount }), 0, at));
      expect([waterIn(dry!), waterIn(full!) > 0]).toEqual([0, true]);
      expect(all(dry!).map(({ glyph }) => glyph)).not.toEqual(all(full!).map(({ glyph }) => glyph));
    }
  });

  it('has nothing in it that a manhole, a grate or a bag is drawn with', () => {
    for (let look = 0; look < POTHOLE.shapes; look++)
      for (const at of [AT.afar, AT.near, AT.close])
        for (const amount of [0, 0.5, 1])
          for (const { glyph } of all(potholeStamp(hole({ look, amount }), 0, at)))
            expect('o=#&@'.includes(glyph), glyph).toBe(false);
  });
});

describe('what a wheel throws out of it', () => {
  const hit = (over: Partial<HoleHit> = {}): WorksThing =>
    hole({ hit: { at: 0, speed: 9, way: 1, full: 1, reach: 2.6, ...over } });
  const at = (age: number, of = hit(), wide: number = AT.close[0]) => splashAt(of, age, 7, 0, wide);
  const farthest = (flecks: ReturnType<typeof at>) =>
    Math.max(...flecks.map(([, ahead, right]) => Math.hypot(ahead, right)));

  it('is there only once the wheel is in it, and gone within a second', () => {
    expect([at(-0.01), at(SPLASH.seconds), at(0.1, hole())]).toEqual([[], [], []]);
    expect(at(0.05).length).toBeGreaterThan(5);
    expect(SPLASH.seconds).toBeLessThan(1);
    // What is left by then is as dark as the street.
    for (const [, , , [, to, share]] of at(SPLASH.seconds - 0.03)) {
      expect(to).toBe(SPLASH.colors[2]);
      expect(share).toBeGreaterThan(0.8);
    }
  });

  it('goes to both sides and mostly a little forward, as far as it reaches and no farther', () => {
    const flecks = at(0.4);
    const sides = [-1, 1].map((side) => flecks.filter(([, , right]) => right * side > 0).length);
    expect(Math.min(...sides)).toBeGreaterThan(flecks.length / 3);
    expect(flecks.filter(([, ahead]) => ahead > 0).length).toBeGreaterThan(flecks.length * 0.6);
    expect(farthest(at(0.12))).toBeLessThan(farthest(flecks));
    expect(farthest(flecks)).toBeLessThanOrEqual(2.6);
    expect(farthest(flecks)).toBeGreaterThan(2.6 * 0.75);
  });

  it('comes out beside the vehicle, which covers the hole, and less far where it has all of it to pass', () => {
    const [left, right] = [1.6, 0.2];
    for (const age of [0.05, 0.2, 0.4, 0.7]) {
      const flecks = at(age, hit({ sides: [left, right] })).map(([, , aside]) => aside);
      for (const aside of flecks)
        expect(aside < 0 ? -aside : aside).toBeGreaterThan(aside < 0 ? left : right);
      expect(-Math.min(...flecks)).toBeLessThanOrEqual(left + (2.6 - 0.5) * 0.75 + 1e-9);
      expect(Math.max(...flecks)).toBeLessThanOrEqual(2.6);
    }
  });

  it('is more of it the faster the wheel went, and less from afar', () => {
    expect(at(0.2).length).toBeGreaterThan(at(0.2, hit({ speed: 4 })).length);
    expect(at(0.2, hit(), AT.afar[0]).length).toBeLessThan(at(0.2).length);
    for (const age of [0, 0.1, 0.2, 0.3, 0.5]) expect(at(age).length).toBeLessThanOrEqual(68);
  });

  it('moves evenly: no drop leaps between two pictures', () => {
    const [was, is] = [at(0.15), at(0.15 + 1 / 60)];
    for (const [, ahead, right] of is)
      expect(Math.min(...was.map(([, a, r]) => Math.hypot(a - ahead, r - right)))).toBeLessThan(0.6); // prettier-ignore
  });

  it('is stones and dust where it is dry, right beside it', () => {
    const dry = at(0.2, hit({ reach: 0, full: 0 }));
    expect(dry.length).toBeGreaterThan(3);
    expect(farthest(dry)).toBeLessThan(2);
    const colors = new Set(dry.map(([, , , [from]]) => from));
    expect([...colors].sort()).toEqual([SPLASH.stone[0], SPLASH.dust[0]].sort());
  });
});

describe('the rings on its water', () => {
  const full = potholeStamp(hole({ amount: 1, length: 2, width: 1.5 }), 0, AT.close);
  const rings = (time: number, rain: number, hit?: number, stamp = full) => {
    const out: [string, number, number][] = [];
    ringsOn(stamp, 9, time, rain, hit, (glyph, col, row) => out.push([glyph, col, row]));
    return out;
  };

  it('spread where a wheel was, and lie on water only', () => {
    const water = new Set(all(full).filter(isWater).map(({ col, row }) => `${col}/${row}`)); // prettier-ignore
    let seen = 0;
    for (let age = 0; age < 1.7; age += 0.05)
      for (const [, col, row] of rings(0, 0, age)) {
        expect(water.has(`${col}/${row}`)).toBe(true);
        seen++;
      }
    expect(seen).toBeGreaterThan(20);
    const over = RIPPLES.wheel[1] + RIPPLES.opens;
    expect(rings(0, 0, over + 0.01)).toEqual([]);
  });

  it('come now and then while it rains, and never else', () => {
    const times = Array.from({ length: 400 }, (_, i) => i / 10);
    const share = times.filter((time) => rings(time, 1).length).length / times.length;
    expect(share).toBeGreaterThan(0.1);
    expect(share).toBeLessThan(0.5);
    expect(times.some((time) => rings(time, 0).length)).toBe(false);
    const dry = potholeStamp(hole({ length: 2, width: 1.5 }), 0, AT.close);
    expect(times.some((time) => rings(time, 1, undefined, dry).length)).toBe(false);
  });
});
