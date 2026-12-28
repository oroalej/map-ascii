import { describe, expect, it } from 'vitest';
import {
  DARK,
  darkOf,
  Form,
  LAMP_SHADE,
  rayTo,
  shadesOf,
  thrown,
  VISIBLE,
  type Light,
  type Ray,
} from './lamp-shadows';
import {
  AROUND,
  ENDS,
  groundLight,
  luxOf,
  POOLS,
  reachOf,
  SEEN,
  seenOf,
  SOURCES,
  stageLux,
  type SourceName,
} from './light-sources';

const lamp = (by: SourceName, over: Partial<Light> = {}): Light => {
  const { high, candela, size } = SOURCES[by];
  const light = { ...DARK, high, candela, size, ...over };
  return { ...light, reach: over.reach ?? reachOf(light, ENDS) };
};
const ray = (light: Light, x: number, y: number) =>
  rayTo(light, x, y, { light: 0, fromX: 0, fromY: 0, far: 0 } satisfies Ray);
/** Which lights somebody has a shadow of, the darkest first. */
function shades(x: number, y: number, lights: Light[], low = 0) {
  const all: Light[] = [];
  shadesOf(x, y, low, lights, lights.length, (which) => all.push(lights[which]!));
  return all;
}

describe('the light on the ground', () => {
  it('is what the worked examples come to', () => {
    // A streetlight, 2,700 candela 8 m up: 42 lux under it, 15 at 8 m, and 2 at 20 m.
    const street = (far: number) => groundLight(SOURCES.streetlight, far);
    expect(street(0)).toBeCloseTo(42, 0);
    expect(street(8)).toBeCloseTo(15, 0);
    expect(street(20)).toBeCloseTo(2, 0);
    // At 8 m a lantern gives about a twentieth of what a streetlight gives at its foot.
    expect(groundLight(SOURCES.lantern, 8) / street(0)).toBeCloseTo(0.06, 2);
  });

  it('is a quarter at twice the distance, right under a lamp', () => {
    expect(groundLight({ high: 4, candela: 100 }, 0)).toBeCloseTo(
      4 * groundLight({ high: 8, candela: 100 }, 0),
    );
  });

  it('is seen as far as there are 2 lux, each doubling one step brighter', () => {
    expect(groundLight(SOURCES.streetlight, POOLS.streetlight.reach)).toBeCloseTo(SEEN.from);
    expect(reachOf({ high: 1, candela: 1 }, SEEN.from)).toBe(0);
    expect([seenOf(1), seenOf(SEEN.from), seenOf(SEEN.full), seenOf(500)]).toEqual([0, 0, 1, 1]);
    expect(seenOf(16) - seenOf(8)).toBeCloseTo(seenOf(8) - seenOf(4));
    for (const seen of [0.2, 0.7, 1]) expect(seenOf(luxOf(seen))).toBeCloseTo(seen);
    expect([stageLux(0), stageLux(1)].map(Math.round)).toEqual([0, 40]);
  });
});

describe('how far a shadow falls', () => {
  it('is what the worked examples come to', () => {
    // Somebody of 1.6 m, 8 m from under a streetlight; the same 4 m from a lantern's.
    expect(thrown(8, 8, 1.6)).toBeCloseTo(2);
    expect(thrown(4, 3.6, 1.6)).toBeCloseTo(3.2);
    // A cat 5 m before a car's lamps, which hang at 0.7 m.
    expect(thrown(5, 0.7, 0.35)).toBeCloseTo(5);
  });

  it('has no end where the lamp hangs no higher', () => {
    expect(thrown(5, 0.7, 1.6)).toBe(Infinity);
    expect(thrown(0, 8, 1.6)).toBe(0);
  });
});

describe('how dark a shadow is', () => {
  it('is the share of all the light that it keeps off', () => {
    // 15 lux from one lamp and 11 from another: 57% and 43% dark, give or take the sky's glow.
    expect(darkOf(15, 26)).toBeCloseTo(0.575, 2);
    expect(darkOf(11, 26)).toBeCloseTo(0.42, 2);
    expect(darkOf(15, 15)).toBeCloseTo(15 / (15 + AROUND));
    expect(darkOf(10, 200)).toBeLessThan(VISIBLE);
    expect(darkOf(0.04, 0.04)).toBe(0);
  });
});

describe('a light', () => {
  it('shines no farther than it is followed, less and less', () => {
    const one = lamp('streetlight');
    const lux = [0, 4, 10, 20, one.reach - 0.1].map((x) => ray(one, x, 0).light);
    expect(lux).toEqual([...lux].sort((a, b) => b - a));
    expect(lux.at(-1)).toBeLessThan(0.05);
    expect(ray(one, one.reach + 0.1, 0).light).toBe(0);
    expect(lux[2]).toBeCloseTo(groundLight(SOURCES.streetlight, 10));
  });

  it('comes from the nearest part of a wide one, and only before a screen', () => {
    const screen = lamp('streetlight', { form: Form.panel, wayY: 1, half: 5 });
    expect(ray(screen, 0, -3).light).toBe(0);
    expect(ray(screen, 4, 3)).toMatchObject({ fromX: 4, fromY: 0, far: 3 });
    // The more from the side one looks at it, the less.
    expect(ray(screen, 0, 6).light).toBeGreaterThan(ray(screen, 9, 4.5).light);
  });

  it('comes out of all the walls of a house', () => {
    const house = lamp('shop', { form: Form.house, wayY: 1, half: 4, deep: 3 });
    expect(ray(house, 2, 5)).toMatchObject({ fromX: 2, fromY: 3, far: 2 });
    expect(ray(house, 7, 0).far).toBeCloseTo(3);
    expect(ray(house, 7, 0).light).toBeCloseTo(groundLight(SOURCES.shop, 3));
  });

  it('is mostly in the beam of a headlight, and a little beside it', () => {
    const { near } = SOURCES.headlight;
    const beam = lamp('headlight', { form: Form.beam, wayX: 1, half: 0.6, widens: 0.2, near });
    const [ahead, beside, behind] = [ray(beam, 15, 0), ray(beam, 15, 8), ray(beam, -5, 0)];
    expect(beside.light).toBeGreaterThan(0);
    expect(beside.light).toBeLessThan(0.1 * ahead.light);
    expect(behind.light).toBe(0);
    // It is aimed out over the ground that is close by.
    const bare = groundLight(SOURCES.headlight, 2);
    expect(ray(beam, 2, 0).light).toBeLessThan(0.3 * bare);
  });

  it('on a stage is as much as it looks', () => {
    const one = lamp('cart', { form: Form.stage, candela: 0.8, reach: 8 });
    expect(ray(one, 0, 0.001).light).toBeCloseTo(stageLux(0.8), 1);
    expect(ray(one, 4, 0).light).toBeCloseTo(stageLux(0.2), 1);
  });
});

describe('whose shadows there are', () => {
  it('has one for every lamp that gives enough of the light, the darkest first', () => {
    const [near, far] = [lamp('streetlight', { x: -6 }), lamp('streetlight', { x: 14 })];
    expect(shades(0, 0, [far, near])).toEqual([near, far]);
    // A vendor's bulb across the street is nothing against it.
    expect(shades(0, 0, [near, lamp('cart', { x: 7 })])).toEqual([near]);
    expect(shades(0, 0, [lamp('cart', { x: 5 })])).toHaveLength(1);
    const ring = Array.from({ length: 12 }, (_, i) => lamp('lone', { x: 4 + i / 50 }));
    expect(shades(0, 0, ring).length).toBeLessThanOrEqual(LAMP_SHADE.each);
  });

  it('has one of a lit shop front even right before it, but none under a lamp', () => {
    const shop = lamp('shop', { form: Form.house, wayY: 1, half: 4, deep: 3, widens: 1 });
    expect(shades(4.01, 0, [shop])).toEqual([shop]);
    // The house it is taken for may go on a little where the real one doesn't.
    expect(shades(3.8, 0, [shop])).toEqual([shop]);
    expect(shades(0, 0, [lamp('lantern')])).toEqual([]);
  });

  it('has one of a beam that shines on no more than a part of somebody, but not of what is behind it', () => {
    const beam = lamp('headlight', { form: Form.beam, wayX: 1, half: 0.6, widens: 0.36, lamps: true }); // prettier-ignore
    const at = (x: number, y: number, wide: number) => {
      let found = 0;
      shadesOf(x, y, 0, [beam], 1, () => found++, wide);
      return found;
    };
    expect(at(6, 9, 0)).toBe(0);
    expect(at(6, 9, 2.3)).toBe(1);
    expect(at(-2.2, 0, 2.3)).toBe(0);
  });

  it('has none of a light that is everywhere, that somebody carries, or that hangs lower', () => {
    const flood = lamp('stand', { form: Form.soft, candela: 1, reach: 30, x: 3 });
    expect(shades(0, 0, [flood])).toEqual([]);
    const bulb = lamp('cart', { own: 0.9 });
    expect(shades(0.5, 0, [bulb])).toEqual([]);
    expect(shades(3, 0, [bulb])).toHaveLength(1);
    // Leaves 5 m up, over a lantern of 3.6 m.
    const lantern = lamp('lantern');
    expect(shades(4, 0, [lantern], 5)).toEqual([]);
    expect(shades(4, 0, [lantern], 1)).toHaveLength(1);
    // What comes from everywhere makes the others' fainter all the same.
    const weak = lamp('window', { x: 2.5 });
    expect(shades(0, 0, [weak])).toHaveLength(1);
    expect(shades(0, 0, [weak, { ...flood, candela: 20 }])).toEqual([]);
  });
});
