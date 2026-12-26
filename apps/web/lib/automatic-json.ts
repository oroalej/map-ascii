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
  // The tile worker's own (packages/renderer/src/tiles.worker.ts): these with the first tile that some of
  // them may lie in, which is not one of the first view's,
  grounds: 'first-tile',
  // and these with the very first.
  quarters: 'startup',
  roofs: 'startup',
};
