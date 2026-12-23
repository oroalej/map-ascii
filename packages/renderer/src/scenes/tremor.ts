import { clamp } from './stage';

/** How hard the ground shakes `time` s after a quake began, 0-1: it swells, and dies away. */
export const tremor = (time: number, { strength, seconds, every }: QuakeTimes) => {
  const at = every ? time % every : time;
  if (at < 0 || at > seconds) return 0;
  return strength * clamp(at / 0.6) * clamp((seconds - at) / (seconds * 0.6));
};
type QuakeTimes = { strength: number; seconds: number; every?: number };
