import { expect, it } from 'vitest';
import { legendEntries } from '../../legend';
import { ROAD_CODE, RoadLine, RoadRank } from '../../raster/road-records';
import { RoadBuilder } from '../../raster/roads';
import { TileMark, tileMarks, MARK_STRIDE } from '../../raster/tile-marks';
import { LETTERS } from '../ascii';
import { ROAD_LOOK, roadStripFragment, roadStripVertex } from '../roads';
import { DIRT, dirtGlsl } from './dirt';
import { farFragment, farVertex, groundFragment, markFragment } from './streets';

const shaders = { groundFragment, markFragment, farVertex, farFragment, roadStripFragment, roadStripVertex }; // prettier-ignore

it('leaves nothing out of the shaders that it is written into', () => {
  for (const [name, source] of Object.entries(shaders))
    expect(source, name).not.toMatch(/undefined|NaN|\[object|\$\{/);
  for (const [name, source] of Object.entries({ groundFragment, markFragment })) {
    // Every one of its functions once, whichever part it came with.
    for (const own of ['float dirtOf', 'vec3 dirtBand'])
      expect(source.split(own).length, `${name}: ${own}`).toBe(2);
    expect(source, name).not.toMatch(/'.'/);
  }
});

it('is told apart in the strips: green for a dirt road, and blue for a paved one', () => {
  expect(roadStripVertex).toContain(`((code >> ${ROAD_CODE.line}) & 3) == ${RoadLine.dirt}`);
  // As much blue as red says that the street is paved.
  expect(roadStripFragment).toContain('o_road = vec4(inside, 0.0, inside,');
  expect(roadStripFragment).toMatch(/if \(v_code\.z == 1\) o_road\.gb = vec2\([^;]+, 0\.0\);/);
  // Any road's half width fits into it.
  expect(dirtGlsl).toContain(`road.g * ${ROAD_LOOK.halves}.0`);
  expect(ROAD_LOOK.halves).toBeGreaterThanOrEqual(15);
});

it('keeps its wheel tracks inside its edges, whatever the weeds take', () => {
  for (const half of [1.5, 1.6, 3, 4]) {
    const lane = half / 2;
    const tracks =
      half < DIRT.wide ? [Math.min(DIRT.gauge, 0.55 * half)] : [lane, lane + DIRT.gauge];
    const frays = DIRT.frays[1] * Math.min(1, half / DIRT.wide) ** 2;
    expect(Math.max(...tracks), `${half} m`).toBeLessThanOrEqual(half - frays + 0.01);
  }
});

it('is in the legend after the streets, with the characters it is drawn with', () => {
  const inView = { seen: ['dirt-roads' as const], installations: [] };
  const entries = legendEntries('dark', 20, ['road_minor', 'path'], { inView });
  const at = entries.findIndex(({ id }) => id === 'info:dirt-roads');
  expect(entries[at - 1]!.id).toBe('class:road_minor');
  const drawn = new Set(
    [...dirtGlsl.matchAll(/'(.)'/g)].map(([, letter]) => letter!).concat('|', '-', '_'),
  );
  for (const glyph of entries[at]!.glyphs) expect([...drawn]).toContain(glyph);
  for (const glyph of drawn) expect(LETTERS).toContain(glyph);
  // A city that knows of none, and a view without any, do not promise one.
  const without = [
    legendEntries('dark', 20, ['road_minor']),
    legendEntries('dark', 20, ['road_minor'], { inView: { seen: [], installations: [] } }),
  ];
  for (const all of without) expect(all.map(({ id }) => id)).not.toContain('info:dirt-roads');
});

it('is marked in its tile for the legend, and has no sidewalk beside it', () => {
  const marks = (dirt: boolean) => {
    const roads = new RoadBuilder();
    const points = [
      { x: 100, y: 100 },
      { x: 200, y: 100 },
    ];
    const street = { points, bends: [], width: 6, rank: RoadRank.minor, oneway: false, tag: 0 };
    roads.line({ ...street, dirt });
    const none = {
      positions: new Int16Array(),
      meta: new Uint8Array(),
      indices: new Uint32Array(),
    };
    const all = [...tileMarks({ roads: roads.finish(0.5, 1000), points: none, fills: none })!];
    return Array.from({ length: all.length / MARK_STRIDE }, (_, i) =>
      all.slice(i * MARK_STRIDE, (i + 1) * MARK_STRIDE),
    );
  };
  expect(marks(true)).toEqual([[TileMark.dirt, 100, 100, 200, 100]]);
  expect(marks(false).map(([kind]) => kind)).toEqual([TileMark.verge, TileMark.verge]);
});
