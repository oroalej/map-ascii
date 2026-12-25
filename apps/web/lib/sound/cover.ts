import type { Surroundings } from '@atlas/renderer';

type RenderClass = keyof Surroundings['cover'];
const classes = <const T extends readonly RenderClass[]>(...of: T) => of;

/** What covers the ground, by what it sounds like in the wind, in the rain and underfoot. */
export const ROOFS = classes(
  'building',
  'building_daytime',
  'building_school',
  'building_market',
  'building_religious',
  'building_hospital',
  'building_station',
);
export const TREES = classes('trees', 'tree', 'tree_crown');
export const LAWNS = classes('grass', 'park');
export const FIELDS = classes('farmland');
export const SHRUBS = classes('shrubs', 'planting');
export const GREEN = classes(...TREES, ...LAWNS, ...FIELDS, ...SHRUBS);
export const WET = classes('water_river', 'water_area', 'water_stream', 'water_sea');
export const PAVED = classes('road_major', 'road_mid', 'road_minor', 'path', 'paving', 'parking');
