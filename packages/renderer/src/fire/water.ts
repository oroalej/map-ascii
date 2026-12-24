/** The hoses on the street, and the water that comes out of them. */
import type { Hose } from '../life/fire-call';
import type { LiveTouch } from '../touch/touches';
import type { Stream } from './blaze';
import type { Cells } from './cells';
import type { View } from './view';

/** The jets over the roof, each from its nozzle to where it comes down. */
export function drawJets(cells: Cells, streams: readonly Stream[], view: View) {
  void [cells, streams, view];
}
/** The hoses, which lie on the ground under whoever walks over them. */
export function layHoses(hoses: readonly Hose[], view: View): Omit<LiveTouch, 'id'>[] {
  void [hoses, view];
  return [];
}
