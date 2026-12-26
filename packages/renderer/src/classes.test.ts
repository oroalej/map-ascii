import { describe, expect, it } from 'vitest';
import { WINDOW_GROUPS, windowShares } from '@atlas/shared';
import { CellBit, cellBits, WINDOW_GROUP_OF, windowShareUniform } from './life/config';
import { seeThroughMask, seeThrough, subcellAreas } from './glyphs/select';
import { CLASS_LABELS, themes } from './theme';
import { legendEntries } from './legend';
import {
  cellClassName,
  classDepths,
  classesIn,
  classTally,
  classId,
  classVisibility,
  crownSurfaces,
  groundDepth,
  wildDepth,
  groundFlags,
  pavingOverrideBase,
  pavingOverrideDepth,
  renderClasses,
  MAX_CLASSES,
} from './classes';

it('fits heritage and all see-through classes in their masks without losing building parts', () => {
  expect(renderClasses.length).toBeLessThan(MAX_CLASSES - 5);
  expect(new Set(renderClasses).size).toBe(renderClasses.length);
  const heritage = classId('marker_heritage');
  expect(heritage).toBeLessThan(32);
  expect((seeThroughMask() >>> heritage) & 1).toBe(1);
  expect(classDepths()[heritage]).toBe(classDepths()[classId('marker_landmark')]);
  expect(classId('building_part')).toBeGreaterThan(31);
  expect(subcellAreas()[classId('building_part')]).toBe(1);
  expect(classDepths()[classId('building_part')]).toBe(classDepths()[classId('building')]);
  expect(classVisibility(7)[heritage]).toBe(1);
});

it('treats hospital roofs as buildings and keeps their marker within the connectivity mask', () => {
  const roof = classId('building_hospital');
  expect(classDepths()[roof]).toBe(classDepths()[classId('building')]);
  expect(crownSurfaces()[roof]).toBe(2);
  expect(subcellAreas()[roof]).toBe(1);
  expect(cellBits()[roof]! & CellBit.person).toBe(0);
  expect(cellBits()[roof]! & CellBit.grounds).toBeTruthy();
  expect(cellBits()[roof]! & CellBit.window).toBeTruthy();
  expect((seeThroughMask() >>> classId('marker_hospital')) & 1).toBe(1);
});

it('admits heightless building grounds above id 31 without admitting roads or markers', () => {
  const flags = groundFlags();
  for (const cls of ['building_station', 'building_hospital']) {
    expect(classId(cls)).toBeGreaterThan(31);
    expect(flags[classId(cls)]).toBe(1);
  }
  for (const cls of ['road_major', 'road_mid', 'road_minor', 'marker_station', 'marker_hospital'])
    expect(flags[classId(cls)]).toBe(0);
  expect(flags[0]).toBe(0);
  expect(Array.from(flags).filter(Boolean)).toHaveLength(7);
});

it('limits paving overrides to surfaces below the planting tier', () => {
  const depths = classDepths();
  for (const cls of renderClasses) {
    expect(pavingOverrideBase.includes(cls), cls).toBe(
      depths[classId(cls)]! < 2 && depths[classId(cls)]! > pavingOverrideDepth(),
    );
  }
  expect(pavingOverrideBase).toHaveLength(8);
  for (const cls of ['road_major', 'building', 'water_area', 'shrubs', 'planting', 'tree_crown'])
    expect(pavingOverrideBase).not.toContain(cls);
});

describe('classesIn', () => {
  it('lists the class ids in a class-buffer read, once each, in id order', () => {
    const texel = (id: number) => [id, 0, 0, 255];
    const texels = new Uint8Array(
      [classId('road_major'), 0, classId('marker_school'), classId('road_major'), 250].flatMap(
        texel,
      ),
    );
    const tally = classTally(texels);
    expect(tally[classId('road_major')]).toBe(2);
    expect(classesIn(tally)).toEqual(['marker_school', 'road_major']);
  });
});

describe('classVisibility', () => {
  const at = (zoom: number, cls: string) => classVisibility(zoom)[classId(cls)]!;

  it('fades a class in over the half zoom before its band starts', () => {
    expect(at(12.4, 'building')).toBe(0);
    expect(at(12.75, 'building')).toBeCloseTo(0.5);
    expect(at(13, 'building')).toBe(1);
  });

  it('reveals stone edges and shrubs at their detail zooms', () => {
    expect(at(17.4, 'seating')).toBe(0);
    expect(at(18, 'seating')).toBe(1);
    expect(at(18.4, 'shrubs')).toBe(0);
    expect(at(18.75, 'shrubs')).toBeCloseTo(0.5);
    expect(at(19, 'shrubs')).toBe(1);
  });

  it('fades a class out after its band ends', () => {
    expect(at(9, 'terrain')).toBe(1);
    expect(at(9.75, 'terrain')).toBeCloseTo(0.5);
    expect(at(10, 'terrain')).toBe(0);
    expect(at(16.25, 'admin_subdivision')).toBeCloseTo(0.5);
  });

  it('always shows markers, which follow their features', () => {
    expect(at(7, 'marker_landmark')).toBe(1);
  });
});

describe('classDepths', () => {
  const depth = (cls: string) => classDepths()[classId(cls)]!;

  it('puts the region layers under everything else they meet', () => {
    expect(depth('coastline')).toBeLessThan(depth('water_sea'));
    expect(depth('water_sea')).toBeLessThan(depth('terrain'));
    expect(depth('park')).toBeLessThan(depth('terrain'));
    expect(depth('road_major')).toBeLessThan(depth('admin_city'));
    expect(depth('admin_city')).toBeLessThan(depth('building'));
  });

  it('draws grass under the parks, woods, and fields on it, and crowns over them', () => {
    expect(depth('grass')).toBeGreaterThan(depth('park'));
    expect(depth('grass')).toBeLessThan(depth('terrain'));
    expect(depth('tree_crown')).toBeLessThan(depth('park'));
    expect(depth('tree_crown')).toBeGreaterThan(depth('building'));
    expect(depth('tree')).toBeLessThan(depth('tree_crown'));
  });

  it('draws grounds under the grass, parks, and water on them, over terrain', () => {
    const ground = groundDepth();
    for (const cls of ['grass', 'park', 'water_area', 'road_minor'])
      expect(ground).toBeGreaterThan(depth(cls));
    expect(ground).toBeLessThan(depth('terrain'));
    // And under those what satellites see growing where no map says.
    expect(wildDepth()).toBeGreaterThan(ground);
    expect(wildDepth()).toBeLessThan(depth('terrain'));
  });

  it('draws the bed of a river over its water, and under what crosses it', () => {
    expect(depth('river_bed')).toBeLessThan(depth('water_area'));
    for (const cls of ['water_river', 'road_minor', 'path', 'building'])
      expect(depth(cls)).toBeLessThan(depth('river_bed'));
  });

  it('never draws place labels as cells', () => {
    expect(depth('place_label')).toBe(2);
  });
});

it('allows crown overlap on roads and compares every roof class, including ids above 31', () => {
  const surfaces = crownSurfaces();
  for (const cls of ['road_major', 'road_mid', 'road_minor'])
    expect(surfaces[classId(cls)]).toBe(1);
  for (const cls of [
    'building',
    'building_religious',
    'building_school',
    'building_hospital',
    'building_market',
    'building_station',
    'building_part',
  ])
    expect(surfaces[classId(cls)]).toBe(2);
  for (const cls of ['water_river', 'marker_landmark', 'tree', 'trees', 'grass'])
    expect(surfaces[classId(cls)]).toBe(0);
});

describe('building_daytime', () => {
  const daytime = classId('building_daytime');
  const building = classId('building');

  it('matches `building` in every class table', () => {
    const tables: [string, ArrayLike<number>][] = [
      ['depth', classDepths()],
      ['visibility at 12', classVisibility(12)],
      ['visibility at 17', classVisibility(17)],
      ['ground', groundFlags()],
      ['crown surface', crownSurfaces()],
      ['subcell', subcellAreas()],
      ['cell bits', cellBits()],
    ];
    for (const [name, table] of tables) expect(table[daytime], name).toBe(table[building]);
    expect(seeThrough).not.toContain('building_daytime');
    expect(CLASS_LABELS.building_daytime).toBe(CLASS_LABELS.building);
  });

  it('has the style of `building` in both themes', () => {
    for (const theme of Object.values(themes))
      expect(theme.styles.building_daytime).toEqual(theme.styles.building);
  });

  it('shares the legend entry of `building`', () => {
    const entries = legendEntries('dark', 17, ['building', 'building_daytime']);
    const matching = entries.filter((e) => e.id === 'class:building');
    expect(matching).toHaveLength(1);
    expect(matching[0]!.classes).toEqual(expect.arrayContaining(['building', 'building_daytime']));
    expect(entries.some((e) => e.id === 'class:building_daytime')).toBe(false);
  });

  it('applies only to the pipeline class `building` of a daytime kind', () => {
    for (const kind of ['school', 'college', 'university', 'commercial'])
      expect(cellClassName('building', `building=${kind}`)).toBe('building_daytime');
    for (const kind of ['retail', 'office', 'public', 'industrial'])
      expect(cellClassName('building', `building=${kind}`)).toBe('building_daytime');
    expect(cellClassName('building', 'building=yes')).toBe('building');
    expect(cellClassName('building', 'amenity=restaurant')).toBe('building');
    expect(cellClassName('building', undefined)).toBe('building');
    expect(cellClassName('building_school', 'building=school')).toBe('building_school');
    expect(cellClassName('park', 'building=school')).toBe('park');
  });
});

describe('window groups', () => {
  it('names a group for every class with windows', () => {
    const bits = cellBits();
    const lit = renderClasses.filter((cls) => bits[classId(cls)]! & CellBit.window);
    expect(lit.sort()).toEqual(Object.keys(WINDOW_GROUP_OF).sort());
    expect(WINDOW_GROUP_OF.building).toBe('home');
    expect(WINDOW_GROUP_OF.building_daytime).toBe('daytime');
    expect(WINDOW_GROUP_OF.building_school).toBe('daytime');
  });

  it('packs shares in group order, the single default without a pack option', () => {
    const shares = windowShareUniform(windowShares(0));
    expect(shares).toHaveLength(WINDOW_GROUPS.length);
    expect(new Set(shares)).toEqual(new Set([Float32Array.of(0.12)[0]]));
    const packed = windowShareUniform({
      home: 1,
      daytime: 2,
      market: 3,
      worship: 4,
      hospital: 5,
      station: 6,
    });
    expect(Array.from(packed)).toEqual([1, 2, 3, 4, 5, 6]);
  });
});
