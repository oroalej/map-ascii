import { describe, expect, it } from 'vitest';
import { skyAnchor } from '../life/sky';
import { EXTENT, lngLatToTile, metersPerUnit, tileToLngLat } from '../raster/tile-space';
import type { LiveTouch } from '../touch/touches';
import { beside, placeBy, placeOn, streetsOf } from './kerbs';
import type { SightScene, WideStreets } from './sights';
import { drainsOf, drawWhirl, whirlArt, WHIRLS, Whirls } from './whirls';

const tile = { z: 16, x: 55188, y: 30275 };
const scale = metersPerUnit(tile);
/** Streets in meters of the tile, each so wide. */
const streets = (...lines: { at: [number, number][]; width: number }[]): WideStreets => {
  const starts = [0];
  for (const { at } of lines) starts.push(starts.at(-1)! + at.length);
  return {
    tile,
    life: {
      coords: Float32Array.from(lines.flatMap(({ at }) => at.flat().map((m) => m / scale))),
      starts: Uint32Array.from(starts),
      kinds: Uint8Array.from(lines.map(() => 1)),
      widths: Float32Array.from(lines.map(({ width }) => width)),
    },
  };
};
const side = EXTENT * scale;
const cross = streets(
  { at: [[20, 300], [300, 300], [side - 20, 320]], width: 7 },
  { at: [[300, 20], [300, 300], [310, side - 20]], width: 6 },
); // prettier-ignore

describe('where the drains are', () => {
  const drains = drainsOf(cross);
  const places = drains.map(({ at }) => {
    const { x, y } = lngLatToTile(tile, ...at);
    return { x: x * scale, y: y * scale };
  });
  it('is at the kerb of a street, one every 30 to 60 m, always the same', () => {
    expect(drains.length).toBeGreaterThan(15);
    expect(drainsOf({ ...cross, life: { ...cross.life } })).toEqual(drains);
    for (const place of places) {
      const off = Math.min(
        ...streetsOf(cross).map((street) => Math.abs(placeBy(street, place).off - street.half + WHIRLS.kerb)), // prettier-ignore
      );
      expect(off).toBeLessThan(0.1);
      const next = places
        .filter((other) => other !== place)
        .map((other) => Math.hypot(other.x - place.x, other.y - place.y));
      expect(Math.min(...next)).toBeGreaterThan(29);
      expect(Math.min(...next)).toBeLessThan(65);
    }
    expect(new Set(drains.map(({ seed }) => seed)).size).toBe(drains.length);
  });
  it('is never on a junction, nor in what the tile repeats of the next one', () => {
    for (const { x, y } of places) {
      expect(Math.hypot(x - 300, y - 300)).toBeGreaterThan(7);
      expect(Math.min(x, y, side - x, side - y)).toBeGreaterThan(WHIRLS.edge - 1);
    }
  });
});

const scene = (over: Partial<SightScene> = {}): SightScene => {
  const [lng, lat] = tileToLngLat(tile, { x: 200 / scale, y: 300 / scale });
  return {
    ...{ now: 0, time: 0, dt: 0.1, night: 0, lively: true, storm: true, level: 1 },
    camera: { lng, lat, zoom: 19.5 },
    bounds: [lng - 0.0008, lat - 0.0004, lng + 0.0008, lat + 0.0004],
    depth: () => 0.3,
    wind: null,
    gustOffset: [0, 0],
    anchor: skyAnchor([123, 13, 124, 14]),
    streets: () => [cross],
    agents: [],
    ground: () => undefined,
    fixtures: () => [],
    roofPaints: () => [],
    ...over,
  };
};
/** All that is drawn of one, by its place. */
function drawn({ draw }: LiveTouch) {
  const marks: string[] = [];
  const pen = { age: 0, wide: 0.55, tall: 0.91, night: 0, bird: () => {} };
  let whole = '';
  draw!({
    ...pen,
    mark: (glyph, x, y) => marks.push(`${glyph}${x},${y}`),
    art: ({ key }) => (whole = key),
  });
  return { whole, marks };
}

describe('a whirlpool', () => {
  it('turns wherever a drain in view has deep water over it', () => {
    const whirls = new Whirls();
    const some = whirls.step(scene());
    expect(some.length).toBeGreaterThan(1);
    expect(some.every(({ layer, under }) => layer === 'flood' && under)).toBe(true);
    expect(whirls.step(scene({ depth: () => 0.14 }))).toEqual([]);
    expect(whirls.step(scene({ level: 0 }))).toEqual([]);
    expect(whirls.step(scene({ lively: false }))).toEqual([]);
    const far = scene();
    expect(whirls.step({ ...far, camera: { ...far.camera, zoom: 18 } })).toEqual([]);
  });
  it('is told of to be heard, by how strong it turns, for as long as there is one to be seen', () => {
    const whirls = new Whirls();
    const drawnAt = whirls.step(scene()).map(({ at: [lng, lat] }) => ({ lng, lat }));
    expect(whirls.places).toMatchObject(drawnAt);
    const [{ kind, force }] = whirls.places as [(typeof whirls.places)[number]];
    expect(kind).toBe('whirl');
    whirls.step(scene({ depth: () => 0.17 }));
    expect(whirls.places[0]!.force).toBeLessThan(force!);
    whirls.step(scene({ lively: false }));
    expect(whirls.places).toEqual([]);
    whirls.step(scene());
    whirls.clear();
    expect(whirls.places).toEqual([]);
  });
  it('looks for its drains only now and then', () => {
    const whirls = new Whirls();
    let asked = 0;
    const streetsHere = () => (asked++, [cross]);
    for (let i = 0; i < 9; i++) whirls.step(scene({ now: i * 100, streets: streetsHere }));
    expect(asked).toBe(1);
    whirls.step(scene({ now: 1100, streets: streetsHere }));
    expect(asked).toBe(2);
  });
  it('is stronger as the water goes down than as it rises', () => {
    const at = (levels: readonly number[]) => {
      const whirls = new Whirls();
      let touches: LiveTouch[] = [];
      levels.forEach((level, i) => {
        for (let k = 0; k < 40; k++)
          touches = whirls.step(scene({ now: i * 4000 + k * 100, level }));
      });
      return Number(drawn(touches[0]!).whole.split('/')[5]);
    };
    expect(at([1, 0.98, 0.96, 0.94])).toBe(1);
    expect(at([0.5, 0.52, 0.54, 0.56])).toBe(0);
  });
  it('goes round once in under two seconds, and takes leaves down with it', () => {
    const looks = (time: number) => {
      let whole = '';
      const marks: [number, number][] = [];
      drawWhirl(
        {
          ...{ age: 0, wide: 0.55, tall: 0.91, night: 0, bird: () => {} },
          mark: (_, x, y) => marks.push([x, y]),
          art: ({ key }) => (whole = key),
        },
        7,
        1,
        time,
      );
      return { whole, marks };
    };
    // Its two arms look the same.
    expect(looks(WHIRLS.turn / 2 + 0.01).whole).toBe(looks(0.01).whole);
    const turn = Array.from({ length: 24 }, (_, i) => looks((i * WHIRLS.turn) / 48).whole);
    expect(new Set(turn).size).toBeGreaterThan(9);
    for (let i = 0; i < 20; i++) {
      const { marks } = looks(i / 3);
      expect(marks.length).toBeLessThanOrEqual(WHIRLS.leaves);
      for (const [x, y] of marks) expect(Math.hypot(x / 4.5, y / 2.5)).toBeLessThan(1.1);
    }
  });
  it('is a round of water with the drain in its middle, in printable characters', () => {
    const art = whirlArt(3, 2, 1, 0, true);
    expect(art).toHaveLength(5);
    expect(art[2]![0][3]).toBe('@');
    expect(art[0]![0][0]).toBe(' ');
    for (const [glyphs, roles] of art) {
      expect(glyphs).toHaveLength(7);
      expect(roles).toHaveLength(7);
      expect(glyphs).toMatch(/^[ -~]*$/);
    }
    // The other way round is another drawing.
    expect(whirlArt(3, 2, -1, 3, true)).not.toEqual(whirlArt(3, 2, 1, 3, true));
  });
});

it('finds places along a street and beside it', () => {
  const [street] = streetsOf(cross);
  const at = placeOn(street!, 100);
  expect(at.x).toBeCloseTo(120, 1);
  expect(at.y).toBeCloseTo(300, 1);
  expect(beside(at, 3).y).toBeCloseTo(303, 1);
  const there = placeBy(street!, beside(at, 3));
  expect(there.off).toBeCloseTo(3, 1);
  expect(there.right).toBeCloseTo(3, 1);
  expect(there.far).toBeCloseTo(100, 1);
});
