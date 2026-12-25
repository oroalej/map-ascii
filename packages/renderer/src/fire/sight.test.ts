import { localMetricProjection } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { ASCII, characterMeters } from '../characters';
import type { Hose } from '../life/fire-call';
import { skyAnchor, type Meters } from '../life/sky';
import { Calm } from '../rise/calm';
import type { SightScene } from '../storm/sights';
import { raisedOf, type Tilt } from '../tilt';
import type { LiveTouch, Pen } from '../touch/touches';
import type { Blaze } from './blaze';
import { Cells, type Mark, Over } from './cells';
import { FireSight, SEEN } from './sight';
import type { View } from './view';
import { curved, drawJets, layWater, WATER } from './water';

const HOUSE = [123, 13] as const;
const { to, from } = localMetricProjection(HOUSE);
const place = ([east, south]: Meters) => [...from([east, -south])] as [number, number];
const blazeOf = (more: Partial<Blaze> = {}): Blaze => ({
  id: 1,
  house: { id: 'osm:way/1', at: HOUSE, ring: [[-5, -4], [5, -4], [5, 4], [-5, 4]], area: 80, high: 4 }, // prettier-ignore
  ...{ seed: 7, seat: [1, 1], age: 40, heat: 0.9, wet: 0, burnt: 0.3, faded: 0 },
  ...more,
});
/** Two of them, whose trucks stand to the south; `runs`: there is water. */
const hoses = (runs: boolean): Hose[] => [
  { way: ([[12, 22], [11, 15], [12, 9], [9, 6]] as Meters[]).map(place), ...(runs && { to: place([1, 0]) }) }, // prettier-ignore
  { way: ([[-14, 20], [-12, 13], [-10, 5]] as Meters[]).map(place), ...(runs && { to: place([-1, 1]) }) }, // prettier-ignore
];
type Now = { time?: number; zoom?: number; night?: number; middle?: Meters; hoses?: Hose[] };
const sceneOf = ({ time = 100, zoom = 19.5, night = 0, middle = [0, 0], hoses = [] }: Now) => {
  const [west, north] = place([middle[0] - 24, middle[1] - 24]);
  const [east, south] = place([middle[0] + 24, middle[1] + 24]);
  return {
    ...{ now: time * 1000, time, dt: 0, night },
    camera: { lng: (west + east) / 2, lat: (south + north) / 2, zoom },
    bounds: [west, south, east, north],
    wind: { from: 0, dir: [0.8, -0.6], strength: 0.5 },
    gustOffset: [6 * time, -4 * time],
    anchor: skyAnchor([122.9, 12.9, 123.1, 13.1]),
    agents: hoses.map((hose) => ({ kind: 'person', hose })),
  } as unknown as SightScene;
};
type Shown = { glyph: string; color: number; glows: boolean };
/** What it draws, by its place in characters. */
function shown(touches: readonly LiveTouch[], { zoom = 19.5, night = 0 }: Now) {
  const wide = characterMeters({ lng: HOUSE[0], lat: HOUSE[1], zoom });
  const out = new Map<string, Shown>();
  for (const { draw, age } of touches)
    draw!({
      ...{ age, wide, tall: wide * ASCII.tall, night },
      mark: (glyph: string, col: number, row: number, color: number, glows = false) =>
        out.set(`${col} ${row}`, { glyph, color, glows }),
    } as unknown as Pen);
  return out;
}

/** How bright a color is to the eye, 0-1. */
const luminance = (color: number) =>
  [0.2126, 0.7152, 0.0722].reduce((sum, share, i) => {
    const part = ((color >> (16 - 8 * i)) & 255) / 255;
    return sum + share * (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4);
  }, 0);

describe('how safe it is', () => {
  it.each([
    [17, 0, false],
    [19.5, 0, false],
    [19.5, 1, false],
    [19.5, 0, true],
    [19.5, 1, true],
  ])(
    'gets no place brighter more than twice a second at z%s, night %s, leaning: %s',
    (zoom, night, leans) => {
      const blaze = blazeOf();
      const sight = new FireSight({ blazes: [blaze] });
      const places = new Map<string, { up: boolean; edge: number; ups: number[] }>();
      let worst = 0;
      for (let frame = 0; frame < 110; frame++) {
        const time = 100 + frame / 25;
        // It dies down meanwhile.
        Object.assign(blaze, { heat: 0.9 - frame / 180, wet: Math.min(1, frame / 60), age: time });
        const now = { time, zoom, night, hoses: hoses(frame > 20) };
        const scene = sceneOf({ ...now, ...(leans && { middle: [-4, -17] }) });
        const tilt = leans ? ({ middle: [400, 400], each: 0.008 } as const) : undefined;
        const marks = shown(sight.step({ ...scene, tilt }), now);
        for (const at of marks.keys())
          if (!places.has(at)) places.set(at, { up: false, edge: 0, ups: [] });
        for (const [at, was] of places) {
          const mark = marks.get(at);
          const bright = mark ? luminance(mark.color) * (night && !mark.glows ? 0.5 : 1) : 0.05;
          if (was.up ? bright < was.edge - 0.1 : bright <= was.edge + 0.1) {
            was.edge = was.up ? bright : Math.min(was.edge, bright);
            was.up = false;
          } else if (was.up) was.edge = Math.max(was.edge, bright);
          else {
            const ups = [...was.ups.filter((up) => time - up < 1), time];
            places.set(at, { up: true, edge: bright, ups });
            worst = Math.max(worst, ups.length);
          }
        }
      }
      expect(places.size).toBeGreaterThan(20);
      expect(worst).toBe(2);
    },
  );

  it('holds a place where it is until a second is over, and lets it get darker at any time', () => {
    const calm = new Calm<Mark>();
    const seen: (number | undefined)[] = [];
    for (let frame = 0; frame < 24; frame++) {
      const cells = new Cells(1, 2);
      cells.set(0, 0, '#', frame % 2 ? 0xffffff : 0x111111, Over.flame, true);
      seen.push(undefined);
      cells.draw({ night: 0, mark: (_, __, ___, color) => (seen[frame] = color) }, calm, frame / 10); // prettier-ignore
    }
    const lit = seen.flatMap((color, frame) => (color === 0xffffff ? [frame] : []));
    expect(lit).toEqual([1, 3, 13, 15]);
    expect(seen.filter((color) => color === undefined)).toEqual([]);
  });
});

describe('what goes over what', () => {
  it('is one character to a place, whatever is put there last', () => {
    const cells = new Cells(1, 2, (col) => col < 5);
    cells.set(0, 0, '~', 1, Over.water);
    cells.set(0, 0, '8', 2, Over.steam);
    cells.set(1, 0, '8', 2, Over.steam);
    cells.set(1, 0, '~', 1, Over.water);
    cells.set(9, 0, '~', 1, Over.water);
    expect([cells.size, cells.at(0, 0)!.glyph, cells.at(1, 0)!.glyph]).toEqual([2, '~', '~']);
    expect(cells.at(9, 0)).toBeUndefined();
  });
});

const view = (more: Partial<View> = {}): View => ({ time: 50, zoom: 19.5, night: 0, lean: [0.5, 0], ...more }); // prettier-ignore

describe('the jets', () => {
  const jet = { from: [12, 0] as Meters, to: [0, 0] as Meters };
  const drawn = (more: Partial<View> = {}, wide = 0.5) => {
    const cells = new Cells(wide, wide * ASCII.tall);
    drawJets(cells, [jet], view(more));
    return cells;
  };

  it('go from the nozzle to where the water comes down, thin at first and broad in the end', () => {
    const cells = drawn();
    const broad = (east: number) =>
      Array.from({ length: 21 }, (_, i) => cells.at(Math.round(east / 0.5), i - 10)).filter(Boolean)
        .length;
    expect(broad(13)).toBe(0);
    expect(broad(11.5)).toBeGreaterThan(0);
    expect(broad(11.5)).toBeLessThan(3);
    for (let east = 0; east < 12; east += 0.5) expect(broad(east), `${east} m`).toBeGreaterThan(0);
    expect(broad(0.5)).toBeGreaterThan(broad(11.5));
    expect(broad(-WATER.splash - 1)).toBe(0);
  });

  it('run away from the nozzle', () => {
    // Where along it the brightest water is, a moment later.
    const crest = (time: number) =>
      Array.from({ length: 9 }, (_, i) => i).reduce((best, i) => {
        const at = (n: number) => luminance(cells.at(23 - n, 0)?.color ?? 0);
        const cells = drawn({ time });
        return at(i) > at(best) ? i : best;
      }, 0);
    const [first, later] = [crest(50.05), crest(50.25)];
    const wave = WATER.wave / 0.5;
    const on = (((later - first) % wave) + wave) % wave;
    expect(on * 0.5).toBeGreaterThan(0.5);
    expect(on * 0.5).toBeLessThan(2.5);
  });

  it('are not to be seen from far up', () => {
    expect(drawn({ zoom: WATER.jets - 0.1 }, 4).size).toBe(0);
    expect(drawn({ zoom: 17 }, 3.5).size).toBeGreaterThan(2);
  });
});

describe('the hoses', () => {
  const way: Meters[] = [[12, 22], [11, 15], [12, 9], [9, 6]]; // prettier-ignore
  const laid = (runs: boolean, more: Partial<View> = {}, share = 0) => {
    const cells = new Cells(0.72, 1.19);
    layWater(cells, { hoses: [{ way, runs }], pool: { at: [9, 6], share } }, view(more));
    const marks: (Shown & { col: number; row: number })[] = [];
    cells.draw({ night: 0, mark: (glyph, col, row, color, glows = false) => marks.push({ glyph, col, row, color, glows }) }); // prettier-ignore
    return marks;
  };

  it('are one line without a gap, from the truck to the nozzle, that leans as they lie', () => {
    const line = laid(false);
    expect(line[0]).toMatchObject({ col: Math.round(12 / 0.72), row: Math.round(22 / 1.19) });
    expect(line.at(-1)).toMatchObject({ col: Math.round(9 / 0.72), row: Math.round(6 / 1.19) });
    line.slice(1).forEach(({ col, row }, i) => {
      const last = line[i]!;
      expect(Math.max(Math.abs(col - last.col), Math.abs(row - last.row))).toBe(1);
    });
    expect(line.every(({ glyph }) => '-|/\\'.includes(glyph))).toBe(true);
  });

  it('go through where they were laid, in curves', () => {
    const line = curved(way);
    for (const [x, y] of way)
      expect(Math.min(...line.map(([ex, ey]) => Math.hypot(ex - x, ey - y)))).toBeLessThan(
        WATER.slack + 0.1,
      );
    expect(line[0]).toEqual(way[0]);
    expect(line.at(-1)).toEqual(way.at(-1));
    // Where it was laid it stays while they go on with it.
    const on = curved([...way, [4, 8]]);
    for (let i = 0; i < 40; i++) expect(Math.hypot(on[i]![0] - line[i]![0], on[i]![1] - line[i]![1])).toBeLessThan(0.02); // prettier-ignore
    const turns = line.slice(2).map(([x, y], i) => {
      const [[ax, ay], [bx, by]] = [line[i]!, line[i + 1]!];
      const turn = Math.atan2(y - by, x - bx) - Math.atan2(by - ay, bx - ax);
      return Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)));
    });
    expect(Math.max(...turns)).toBeLessThan(0.5);
  });

  it('are dull until there is water in them, and gone from far up', () => {
    const bright = (runs: boolean) => Math.min(...laid(runs).map(({ color }) => luminance(color)));
    expect(bright(true)).toBeGreaterThan(1.5 * bright(false));
    expect(laid(true, { zoom: WATER.hoses - 0.1 }, 1)).toEqual([]);
  });

  it('leave a puddle before the house, that grows', () => {
    const size = (share: number) => laid(true, {}, share).length - laid(true).length;
    expect(size(0.2)).toBeGreaterThan(3);
    expect(size(1)).toBeGreaterThan(2 * size(0.2));
  });
});

describe('the whole of it', () => {
  it('is nothing without a fire', () => {
    const sight = new FireSight({ blazes: [] });
    expect(sight.step(sceneOf({ hoses: hoses(true) }))).toEqual([]);
    expect([sight.places, sight.labelAt(HOUSE, 1)]).toEqual([[], undefined]);
  });

  it('has the hoses under who moves, and the rest over everything', () => {
    const now = { hoses: hoses(true) };
    const [ground, roof] = new FireSight({ blazes: [blazeOf()] }).step(sceneOf(now));
    expect(ground).toMatchObject({ layer: 'flood', under: true, at: HOUSE });
    expect(roof).toMatchObject({ layer: 'over', at: HOUSE });
    expect(shown([ground!], now).size).toBeGreaterThan(20);
    expect(shown([roof!], now).size).toBeGreaterThan(80);
  });

  it('goes with the roof of a house that leans, while the water still comes from the street', () => {
    const now = { hoses: hoses(true) };
    // Two that burnt down, seen by their walls, 20 m and 36 m from the middle of the view.
    const blaze = blazeOf({ burnt: 1, heat: 0, out: 100 });
    const other = { ...blaze, house: { ...blaze.house, at: place([16, 0]), high: 8 } };
    const [west, north] = place([-60, -40]);
    const [east, south] = place([60, 40]);
    const [lng, lat] = place([-20, 0]);
    const each = 0.008;
    const seen = (tilt?: Tilt) => {
      const [, roof] = new FireSight({ blazes: [blaze, other] }).step({
        ...{ ...sceneOf(now), bounds: [west, south, east, north] },
        ...{ camera: { lng, lat, zoom: 19.5 }, tilt },
      });
      const wide = characterMeters({ lng: HOUSE[0], lat: HOUSE[1], zoom: 19.5 });
      const marks = [...shown([roof!], now)].map(([at, { glyph }]) => {
        const [col, row] = at.split(' ').map(Number) as [number, number];
        return { glyph, x: col * wide, y: row * wide * ASCII.tall };
      });
      const walls = marks.flatMap(({ glyph, x }) => (glyph === '#' ? [x] : []));
      return {
        ...{ high: roof!.high, near: Math.min(...walls), far: Math.max(...walls) },
        nozzle: Math.max(...marks.map(({ y }) => y)),
      };
    };
    const [flat, leant] = [seen(), seen({ middle: [500, 500], each })];
    // A wall is drawn within a character or so of where it stands.
    expect(Math.abs(flat.near + 5) + Math.abs(flat.far - 21)).toBeLessThan(2);
    /** Where something so far east and so high up is seen. */
    const at = (x: number, high: number) => (x + 20) / (1 - each * raisedOf(high)) - 20;
    // All of it counts from the first one's roof.
    const roof = at(0, 4);
    expect([leant.high, roof > 2]).toEqual([raisedOf(4), true]);
    expect(Math.abs(leant.near - (at(-5, 4) - roof))).toBeLessThan(0.7);
    expect(Math.abs(leant.far - (at(21, 8) - roof))).toBeLessThan(0.7);
    expect(leant.far - flat.far).toBeGreaterThan(4);
    // They lean to the east, and whoever holds the hose stands as far south as ever.
    expect(Math.abs(leant.nozzle - flat.nozzle)).toBeLessThan(0.5);
  });

  it('is heard where each of them is, for as long as it is there', () => {
    const blaze = blazeOf({ wet: 0.6 });
    const sight = new FireSight({ blazes: [blaze] });
    const heard = (hosed: Hose[] = []) => {
      sight.step(sceneOf({ hoses: hosed }));
      return sight.places.map(({ kind, lng, lat, force }) => {
        const [east, north] = to([lng, lat]);
        return [kind, Math.round(east) + 0, Math.round(-north) + 0, force];
      });
    };
    expect(heard(hoses(true))).toEqual([
      ['fire', 0, 0, 0.9],
      ['hose', 9, 6, 1],
      ['pump', 12, 22, 1],
      ['hose', -10, 5, 1],
      ['pump', -14, 20, 1],
      ['steam', 0, 0, 0.6],
    ]);
    // Without water in them they are silent.
    expect(heard(hoses(false)).map(([kind]) => kind)).toEqual(['fire', 'steam']);
    Object.assign(blaze, { heat: 0, wet: 0, out: 50 });
    expect(heard()).toEqual([]);
  });

  it('goes on being heard out of view, where nothing is drawn', () => {
    const sight = new FireSight({ blazes: [blazeOf()] });
    const far = SEEN.beside + 60;
    expect(sight.step(sceneOf({ middle: [far, 0] }))).toEqual([]);
    expect(sight.places.map(({ kind }) => kind)).toEqual(['fire']);
    // Its smoke may still be in view when the house is not.
    expect(sight.step(sceneOf({ middle: [70, 0] }))).toHaveLength(2);
    expect(sight.step(sceneOf({ zoom: SEEN.zoom - 0.5 }))).toEqual([]);
    expect(sight.labelAt(HOUSE, 1)).toBeUndefined();
  });

  it('is called what it is over the roof alone, and never more than simulated', () => {
    const blaze = blazeOf();
    const sight = new FireSight({ blazes: [blaze] });
    sight.step(sceneOf({}));
    expect(sight.labelAt(HOUSE, 0.7)).toBe('House on fire (simulated)');
    expect(sight.labelAt(place([4, 3]), 0.7)).toBe('House on fire (simulated)');
    expect(sight.labelAt(place([14, -9]), 0.7)).toBeUndefined();
    Object.assign(blaze, { out: 3, heat: 0 });
    expect(sight.labelAt(HOUSE, 0.7)).toBe('Burnt roof (simulated)');
    blaze.faded = 0.8;
    expect(sight.labelAt(HOUSE, 0.7)).toBeUndefined();
    sight.clear();
    expect(sight.places).toEqual([]);
  });

  it('has a puddle that dries again, and none at the next house', () => {
    const fires = { blazes: [blazeOf({ out: 1, heat: 0 })] };
    const sight = new FireSight(fires);
    const pool = (time: number, runs: boolean) => {
      const now = { time, hoses: runs ? hoses(true) : [] };
      const [ground] = sight.step(sceneOf(now));
      return shown([ground!], now).size;
    };
    pool(100, true);
    for (let time = 100; time < 130; time++) pool(time, true);
    const wet = pool(131, false);
    expect(wet).toBeGreaterThan(40);
    expect(pool(131 + SEEN.dries / 2, false)).toBeLessThan(wet);
    fires.blazes = [blazeOf({ id: 2 })];
    expect(pool(190, false)).toBe(0);
  });
});
