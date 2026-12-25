/** The night of a New Year's revels: then the sky and the streets have the lights, and Christmas steps back. */
import { revelsAt } from '@atlas/shared';
import type { FestiveFrame } from '../types';

export function outshone(frame: FestiveFrame): boolean {
  const revels = frame.season?.revels;
  if (!revels) return false;
  return frame.preview ? frame.night > 0.5 : revelsAt(revels, frame) > 0.05;
}
