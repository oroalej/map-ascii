/** Automatic network policy shared by loader scheduling and the export budget. */
export type AutomaticJson =
  | 'landmarks'
  | 'subdivisions'
  | 'processions'
  | 'emergency'
  | 'relief'
  | 'silt'
  | 'quarters'
  | 'roofs'
  | 'grounds';
export type JsonSchedule = 'startup' | 'first-tile';
export type AutomaticJsonPolicy = Readonly<Record<AutomaticJson, JsonSchedule>>;
export const AUTOMATIC_JSON: AutomaticJsonPolicy = {
  landmarks: 'first-tile',
  subdivisions: 'first-tile',
  processions: 'first-tile',
  emergency: 'first-tile',
  relief: 'first-tile',
  silt: 'first-tile',
  // The tile worker's own (packages/renderer/src/tiles.worker.ts): it asks for them with the first tile.
  quarters: 'startup',
  roofs: 'startup',
  grounds: 'startup',
};
