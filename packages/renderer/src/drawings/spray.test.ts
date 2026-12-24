import { beforeEach, describe, expect, it, vi } from 'vitest';
import { puddleAt } from '../life/puddles';
import type { VisibleAgent } from '../life/simulate';
import type { CraftType } from '../life/vehicles';
import type { DrawingFrame } from './frame';
import {
  dry,
  FAN,
  layTrails,
  tailLength,
  takeSplashes,
  tellSplashes,
  TRAIL,
  waterOn,
  type Lie,
} from './spray';

/** A street seen at half a meter to a character, with the middle of the view at 0, 0; places in m. */
const DEGREE = 110_600;
const BOX = [8, 13] as const;
const SLOTS = [160, 60] as const;
const PX = 0.5 / BOX[0];
/** Where no puddle is near, and right in the middle of one, on the ground the puddles are laid out on, m. */
const [DRY, POOL] = (() => {
  const all = Array.from({ length: 90_000 }, (_, i) => [(i % 300) + 20, Math.floor(i / 300) + 20]);
  const driest = all.find(([x, y]) =>
    Array.from({ length: 41 }, (_, i) => i - 20).every((off) =>
      [-1, 0, 1].every((side) => puddleAt([x! + off, y! + side], 1, 1) < 0),
    ),
  )!;
  const deepest = all.reduce((best, at) =>
    puddleAt([at[0]!, at[1]!], 1, 1) > puddleAt([best[0]!, best[1]!], 1, 1) ? at : best,
  );
  return [driest, deepest] as [[number, number], [number, number]];
})();

type Mark = { glyph: string; x: number; y: number; paint: number };
type Over = {
  /** Which place of the ground is in the middle of the view, and how large a character is there, m. */
  ground?: readonly [number, number];
  meters?: number;
  weather?: Partial<DrawingFrame['weather']>;
};
const vehicle = (
  x: number,
  y: number,
  speed: number | undefined,
  { turn = 0, ...more }: Partial<VisibleAgent> & { turn?: number } = {},
): VisibleAgent => {
  const at = (dx: number, dy: number): [number, number] => [(x + dx) / DEGREE, -(y + dy) / DEGREE];
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  const [lng, lat] = at(0, 0);
  return {
    kind: 'vehicle',
    vehicle: 'car',
    inspectionId: 7,
    lng,
    lat,
    ahead: at(cos, sin),
    side: at(-sin, cos),
    flap: 0,
    ...(speed !== undefined && { speed }),
    ...more,
  };
};
/** What lies on the street at a moment, m. */
const lay = (time: number, agents: VisibleAgent[], over: Over = {}): Mark[] => {
  const { ground = DRY, meters = 0.5, weather } = over;
  const metersPerPx = (PX * meters) / 0.5;
  const [width, height] = [BOX[0] * SLOTS[0], BOX[1] * SLOTS[1]];
  const perDegree = DEGREE / metersPerPx;
  const lie: Lie = {
    lng: 0,
    lat: 0,
    x: width / 2,
    y: height / 2,
    east: perDegree,
    south: -perDegree,
  };
  const marks: Mark[] = [];
  const frame = {
    time,
    box: BOX,
    offset: [0, 0],
    slots: SLOTS,
    metersPerPx,
    agents,
    view: { width, height, cellDev: { w: BOX[0], h: BOX[1] } },
    grid: { shiftX: 0, shiftY: 0 },
    lighting: {
      u_meterOrigin: [ground[0] - (width / 2) * metersPerPx, ground[1] - (height / 2) * metersPerPx], // prettier-ignore
      u_meterStep: [BOX[0] * metersPerPx, BOX[1] * metersPerPx],
    },
    weather: { rain: 1, wet: 1, wind: null, ...weather },
  } as unknown as DrawingFrame;
  layTrails(frame, lie, (glyph, x, y, paint) =>
    marks.push({
      glyph,
      paint,
      x: (x - width / 2) * metersPerPx,
      y: (y - height / 2) * metersPerPx,
    }),
  );
  return marks;
};
/** Drives one east up to the middle of the view for some seconds, and returns what lies there then. */
const FPS = 20;
const drive = (
  speed: number,
  craft: CraftType = 'car',
  over: Over = {},
  seconds = 2,
  fps = FPS,
) => {
  dry();
  let marks: Mark[] = [];
  for (let i = -seconds * fps; i <= 0; i++)
    marks = lay(100 + i / fps, [vehicle((i / fps) * speed, 0, speed, { vehicle: craft })], over);
  return marks;
};
const longest = (marks: Mark[]) => -Math.min(0, ...marks.map(({ x }) => x));
const widest = (marks: Mark[]) => Math.max(0, ...marks.map(({ y }) => Math.abs(y)));

beforeEach(() => {
  dry();
  takeSplashes();
});

describe('a tail', () => {
  it('grows with the speed and with how large the vehicle is', () => {
    const cars = [3, 5, 8, 11].map((speed) => longest(drive(speed)));
    expect(cars).toEqual([...cars].sort((a, b) => a - b));
    // Several meters behind a fast one, hardly past the bumper of a slow one.
    expect(cars[0]).toBeLessThan(4);
    expect(cars[2]).toBeGreaterThan(7);
    expect(tailLength('car', 2.5)).toBe(0);
    expect(tailLength('bus', 9)).toBeGreaterThan(1.3 * tailLength('jeepney', 9));
    expect(tailLength('motorcycle', 9)).toBeLessThan(tailLength('car', 9));
    const [bus, car, bike] = (['bus', 'car', 'motorcycle'] as const).map((craft) =>
      drive(9, craft),
    );
    expect(widest(bus!)).toBeGreaterThan(widest(car!));
    expect(widest(car!)).toBeGreaterThan(widest(bike!));
    expect(bus!.length).toBeGreaterThan(car!.length);
  });

  it('is longer the harder it rains, short once it has stopped, and none on a dry street', () => {
    const [heavy, light, after, none] = [
      { rain: 1, wet: 1 },
      { rain: 0.5, wet: 1 },
      { rain: 0, wet: 1 },
      { rain: 0, wet: 0.1 },
    ].map((weather) => drive(8, 'car', { weather }));
    expect(heavy!.length).toBeGreaterThan(light!.length);
    expect(light!.length).toBeGreaterThan(after!.length);
    expect(after!.length).toBeGreaterThan(0);
    expect(none).toEqual([]);
    expect([waterOn(1, 1), waterOn(0, 1), waterOn(1, 0)]).toEqual([1, 0, TRAIL.wet]);
  });

  it('is thickest and brightest at the wheels, and wider further back', () => {
    const marks = drive(9);
    const part = (from: number, to: number) => marks.filter(({ x }) => -x >= from && -x < to);
    const near = part(2, 4.5),
      far = part(7.5, 12);
    const thick = (all: Mark[]) => all.filter(({ glyph }) => '*":'.includes(glyph)).length / all.length; // prettier-ignore
    const bright = (all: Mark[]) => all.reduce((sum, { paint }) => sum + (paint >> 16), 0) / all.length; // prettier-ignore
    expect(thick(near)).toBeGreaterThan(2 * thick(far));
    expect(bright(near)).toBeGreaterThan(bright(far));
    expect(widest(far)).toBeGreaterThan(1.2);
  });

  it('stays on the ground while the vehicle drives on, and fades', () => {
    drive(9);
    // The vehicle is gone: no drop is new, and none of what is left moves far.
    const left = [0.05, 0.3, 0.6, 1.5].map((later) => lay(100 + later, []));
    expect(left[0]!.length).toBeGreaterThan(20);
    for (const [i, marks] of left.slice(1).entries())
      expect(marks.length).toBeLessThan(left[i]!.length);
    expect(left.at(-1)).toEqual([]);
    const middle = (all: Mark[]) => all.reduce((sum, { x }) => sum + x, 0) / all.length;
    // As it is nearest to the wheel that is newest, what lasts is there, and not drawn along with it.
    expect(middle(left[1]!)).toBeGreaterThan(-5);
    expect(Math.max(...left[1]!.map(({ x }) => x))).toBeLessThan(0);
  });

  it('bends where the vehicle has turned', () => {
    // East up to the middle, and then south.
    let marks: Mark[] = [];
    for (let i = -30; i <= 9; i++) {
      const far = (i / FPS) * 11;
      const at = i < 0 ? vehicle(far, 0, 11) : vehicle(0, far, 11, { turn: Math.PI / 2 });
      marks = lay(100 + i / FPS, [at]);
    }
    const [before, after] = [
      marks.filter(({ x, y }) => x < -2.5 && Math.abs(y) < 2),
      marks.filter(({ x, y }) => y > 0.5 && Math.abs(x) < 2),
    ];
    expect(before.length).toBeGreaterThan(3);
    expect(after.length).toBeGreaterThan(5);
    // Nothing cuts the corner.
    expect(marks.filter(({ x, y }) => x < -2.5 && y > 2.5)).toEqual([]);
  });

  it('looks alike at any frame rate, whole at 10 frames a second', () => {
    const [slow, fast] = [10, 60].map((fps) => drive(9, 'car', {}, 2, fps));
    expect(slow!.length / fast!.length).toBeGreaterThan(0.8);
    expect(slow!.length / fast!.length).toBeLessThan(1.25);
    // No gaps from one frame to the next.
    const taken = new Set(slow!.map(({ x }) => Math.floor(-x)));
    for (let far = 3; far < 8; far++) expect(taken).toContain(far);
  });

  it('never has one place brighten more than twice in a second', () => {
    const levels = '.\':"*';
    const was = new Map<string, number>(),
      rises = new Map<string, number[]>();
    for (let i = -40; i <= 40; i++) {
      const time = 100 + i / FPS;
      const seen = new Map(
        lay(time, [vehicle((i / FPS) * 8, 0, 8)]).map(({ glyph, x, y }) => [
          `${x.toFixed(2)} ${y.toFixed(2)}`,
          levels.indexOf(glyph) + 1,
        ]),
      );
      for (const place of new Set([...seen.keys(), ...was.keys()])) {
        const [from, to] = [was.get(place) ?? 0, seen.get(place) ?? 0];
        // From nothing, or by more than a step: what an eye takes for a flash.
        if (to > from + 1) rises.set(place, [...(rises.get(place) ?? []), time]);
        was.set(place, to);
      }
    }
    expect(rises.size).toBeGreaterThan(20);
    for (const times of rises.values())
      for (const [i, at] of times.entries())
        if (i > 1) expect(at - times[i - 2]!).toBeGreaterThan(1);
  });

  it('keeps to a number of drops, however many drive', () => {
    let most = 0;
    for (let i = 0; i < 40; i++) {
      const street = Array.from({ length: 60 }, (_, k) =>
        vehicle((i / FPS) * 11 - 30 + (k % 12) * 5, Math.floor(k / 12) * 5 - 10, 11, {
          vehicle: 'bus',
          inspectionId: k,
        }),
      );
      most = Math.max(most, lay(100 + i / FPS, street).length);
    }
    expect(most).toBeGreaterThan(TRAIL.most / 4);
    expect(most).toBeLessThanOrEqual(TRAIL.most);
  });

  it('has drops drift with the wind', () => {
    const middle = (dir: [number, number]) => {
      const weather = { wind: { from: 0, dir, strength: 1.5 } };
      const marks = drive(9, 'car', { weather });
      return marks.reduce((sum, { y }) => sum + y, 0) / marks.length;
    };
    expect(middle([0, 1])).toBeGreaterThan(middle([0, -1]) + 0.2);
  });
});

it('leaves the street clean behind whoever stands, is parked, is no vehicle, or is too small to see', () => {
  const behind = (over: Partial<VisibleAgent>, speed: number | undefined = 8, meters = 0.5) => {
    dry();
    let marks: Mark[] = [];
    for (let i = -20; i <= 0; i++)
      marks = lay(100 + i / FPS, [vehicle((i / FPS) * 8, 0, speed, over)], { meters });
    return marks.length;
  };
  const still = { inspectionId: 7 };
  expect(behind({})).toBeGreaterThan(0);
  expect(behind({ parked: true })).toBe(0);
  expect(behind({ kind: 'train', vehicle: 'locomotive' })).toBe(0);
  expect(behind({ kind: 'boat', vehicle: 'motorboat' })).toBe(0);
  expect(behind({ ...still, inspectionId: undefined })).toBe(0);
  expect(behind({}, 8, 3)).toBe(0);
  // A car can still have one from where a motorcycle no longer does.
  expect([behind({}, 8, 1.8) > 0, behind({ vehicle: 'motorcycle' }, 8, 1.8)]).toEqual([true, 0]);
  expect(behind({ speed: undefined })).toBe(0);
});

it('starts anew after a long gap, a clock set back, or a jump', () => {
  drive(9);
  expect(lay(100.05, [vehicle(0.45, 0, 9)]).length).toBeGreaterThan(20);
  expect(lay(100 + 60, [vehicle(3, 0, 9)])).toEqual([]);
  drive(9);
  expect(lay(50, [vehicle(0, 0, 9)])).toEqual([]);
  // Whoever is put elsewhere leaves no line of drops across the town.
  drive(9);
  const [before, after] = [lay(100.05, []), lay(100.1, [vehicle(30, 10, 9)])];
  expect(after.length).toBeLessThanOrEqual(before.length);
  expect(after.filter(({ x }) => x > 0)).toEqual([]);
});

it('adds nothing for the same moment laid out twice', () => {
  const once = drive(9);
  expect(lay(100, [vehicle(0, 0, 9)])).toEqual(once);
});

describe('a puddle', () => {
  /** Drives through the middle of the view, and returns the most that ever lay beside the street. */
  const through = (ground: [number, number], speed = 8, over: Partial<VisibleAgent> = {}) => {
    dry();
    takeSplashes();
    let [aside, bows] = [0, 0];
    for (let i = Math.round((-20 * FPS) / speed); i <= 14; i++) {
      const marks = lay(100 + i / FPS, [vehicle((i / FPS) * speed, 0, speed, over)], { ground });
      // Beside the vehicle, where a tail never is.
      const beside = marks.filter(({ x, y }) => Math.abs(x - (i / FPS) * speed) < 1.5 && Math.abs(y) > 1.1); // prettier-ignore
      aside = Math.max(aside, beside.length);
      bows += marks.filter(({ glyph }) => '()'.includes(glyph)).length;
    }
    return { aside, bows, splashes: takeSplashes() };
  };

  it('is thrown up to both sides, and only where there is one', () => {
    const { aside, splashes } = through(POOL);
    expect(aside).toBeGreaterThan(4);
    expect(splashes.length).toBeGreaterThan(0);
    const [first] = splashes;
    expect(first).toMatchObject({ id: 7 });
    expect(Math.abs(first!.lng * DEGREE)).toBeLessThan(20);
    expect(through(DRY)).toEqual({ aside: 0, bows: 0, splashes: [] });
  });

  it('opens in bows where it flies to the side of the screen', () => {
    // Heading south, both fans go to the side.
    const turn = Math.PI / 2;
    dry();
    let bows = '';
    for (let i = -20; i <= 14; i++)
      bows += lay(100 + i / FPS, [vehicle(0, (i / FPS) * 8, 8, { turn })], { ground: POOL })
        .map(({ glyph }) => glyph)
        .filter((glyph) => '()'.includes(glyph))
        .join('');
    expect(bows).toContain('(');
    expect(bows).toContain(')');
  });

  it('is hit harder the faster, and not again and again', () => {
    const [slow, fast] = [4, 10].map((speed) => through(POOL, speed).splashes);
    expect(fast![0]!.hard).toBeGreaterThan(slow![0]!.hard);
    // On ground that is all puddles, one a rest at most.
    dry();
    takeSplashes();
    const times: number[] = [];
    for (let i = 0; i < 200; i++) {
      const ground = [POOL[0] + (i % 2 ? 0 : 1e4), POOL[1]] as const;
      lay(100 + i / FPS, [vehicle(((i / FPS) * 3) % 0.5, 0, 3)], { ground });
      if (takeSplashes().length) times.push(i / FPS);
    }
    for (const [i, at] of times.entries())
      if (i) expect(at - times[i - 1]!).toBeGreaterThanOrEqual(FAN.rest - 1e-6);
  });

  it('is told of once, and no more than a few wait for somebody to ask', () => {
    through(POOL);
    expect(takeSplashes()).toEqual([]);
    for (let round = 0; round < 40; round++) {
      for (let i = -20; i <= 14; i++)
        lay(1000 * round + i / FPS, [vehicle((i / FPS) * 8, 0, 8)], { ground: POOL });
    }
    expect(takeSplashes().length).toBeLessThanOrEqual(16);
  });

  it('is heard, and minded by one of those beside it, but not each time', () => {
    const cue = vi.fn(),
      feel = vi.fn();
    const walker = (across: number) =>
      ({ kind: 'person', lng: 0, lat: across / DEGREE }) as VisibleAgent;
    const hit = (agents: VisibleAgent[], now: number, speed = 9) => {
      for (let i = Math.round((-20 * FPS) / speed); i <= 14; i++)
        lay(100 + i / FPS, [vehicle((i / FPS) * speed, 0, speed)], { ground: POOL });
      tellSplashes(agents, now, { cue, feel });
      dry();
    };
    // Whoever stands at the very spot is beside it.
    dry();
    hit([], 0);
    expect(cue).toHaveBeenCalledWith(expect.objectContaining({ kind: 'puddle' }));
    expect(feel).not.toHaveBeenCalled();
    const [{ lng, lat }] = cue.mock.calls[0] as [{ lng: number; lat: number }];
    const beside = { ...walker(0), lng, lat };
    hit([walker(400)], 10_000);
    expect(feel).not.toHaveBeenCalled();
    hit([beside], 20_000);
    hit([beside], 21_000);
    expect(feel).toHaveBeenCalledOnce();
    hit([beside], 30_000);
    expect(feel).toHaveBeenCalledTimes(2);
  });
});
