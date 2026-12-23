/**
 * A tropical storm as it looks from high above: bands of cloud that wind in to a clear eye, which
 * wanders along a path. It turns to the left, as they do north of the equator.
 */
import type { ScenePath } from '@atlas/shared';
import { evenly, noise } from './noise';
import { clamp, ease, mix, type Stage } from './stage';

/** How long the eye takes from one end of its path to the other, s; it stays there. */
const CROSSING = 20;
/** How far its clouds reach, as a share of its radius, and how loosely they are wound. */
const EDGE = 1.2;
const WOUND = 0.44;
/** Turns a second, all of it together. */
const TURNS = 0.045;
/** How large the eye is, as a share of the storm. */
const EYE = 0.075;
/** Nearer to its middle than this it winds too tightly to tell from every few characters. */
const NEAR = 0.22;
const CLOUD = '.:o%8&@';
const SHADES = Array.from({ length: 16 }, (_, i) =>
  i < 8 ? mix(0x3c4654, 0x9fb0c4, i / 7) : mix(0x9fb0c4, 0xffffff, (i - 8) / 7),
);

export function cyclone(
  stage: Stage,
  { path, radius }: { path: ScenePath; radius: number },
  time: number,
) {
  const { cols, rows, wide, tall } = stage;
  const route = stage.route(path);
  const { x, y } = route.after(route.length * ease(-CROSSING * 0.35, CROSSING, time));
  const spin = time * TURNS * Math.PI * 2;
  /** Where in the storm a character is, as shares of it: it turns, and winds in to its eye. */
  const within = (col: number, row: number) => {
    const dx = ((col + 0.5) * wide - x) / radius;
    const dy = ((row + 0.5) * tall - y) / radius;
    const far = Math.hypot(dx, dy);
    const turn = Math.atan2(-dy, dx) - spin + Math.log(far + 0.02) / WOUND;
    return [Math.cos(turn) * far, Math.sin(turn) * far] as const;
  };
  // Far out it changes so slowly that some characters tell for those between them.
  const across = evenly(cols, rows, (col, row) => within(col, row)[0]);
  const down = evenly(cols, rows, (col, row) => within(col, row)[1]);
  for (let row = 0; row < rows; row++) {
    const dy = ((row + 0.5) * tall - y) / radius;
    for (let col = 0; col < cols; col++) {
      const dx = ((col + 0.5) * wide - x) / radius;
      const far = Math.sqrt(dx * dx + dy * dy);
      if (far > EDGE || far < EYE * 0.75) continue;
      const near = far < NEAR ? within(col, row) : undefined;
      const u = near ? near[0] : across(col, row);
      const v = near ? near[1] : down(col, row);
      const rough = noise(u * 9, v * 9, 51) - 0.5 + (noise(u * 26, v * 26, 52) - 0.5) * 0.85;
      // Two bands: they come twice in a turn.
      const long = u * u + v * v || 1e-9;
      const band = (u * u - v * v - 2 * u * v * rough * 1.3) / long;
      const wall = 1 - clamp(Math.abs(far - EYE * 1.7) / (EYE * 1.5));
      const dense =
        (0.36 + 0.5 * band + rough * 0.55 + wall * 0.9) *
        ease(EYE * 0.75, EYE * 1.25, far) *
        (1 - ease(EDGE / 2, EDGE, far));
      if (dense < 0.16) continue;
      const lit = clamp(dense * 0.75 + rough * 0.7 + 0.08);
      stage.set(
        col,
        row,
        CLOUD[Math.min(CLOUD.length - 1, Math.floor(clamp(dense) * CLOUD.length))]!,
        SHADES[Math.round(lit * 15)]!,
      );
    }
  }
}
