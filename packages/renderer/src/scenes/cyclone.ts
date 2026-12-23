/**
 * A tropical storm as it looks from high above: bands of cloud that wind in to a clear eye, which
 * wanders along a path. It turns to the left, as they do north of the equator.
 */
import type { ScenePath } from '@atlas/shared';
import { noise } from './noise';
import { clamp, ease, leanOf, mix, type Stage } from './stage';

/** How long the eye takes from one end of its path to the other, s; it stays there. */
const CROSSING = 20;
/** How far its clouds reach, as a share of its radius, and how loosely they are wound. */
const EDGE = 1.2;
const WOUND = 0.44;
/** Turns a second, all of it together. */
const TURNS = 0.045;
/** How large the eye is, as a share of the storm. */
const EYE = 0.075;
/** At how many distances from the middle it is worked out how far it is wound. */
const STEPS = 1024;
/** Where its clouds are thinned out to less than this, they are gone. */
const THIN = 0.11;
/** Its rain: how much of it, near and far, how long a streak is, how fast it goes round (chars). */
const RAIN = { share: 0.17, least: 0.45, long: 5, speed: 52, out: 3 };
const DROPS = [0x46627e, 0x7ea2c4];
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
  // It turns, and winds in to its eye: how far, only depends on how far from the middle one is.
  const cos = new Float32Array(STEPS + 1);
  const sin = new Float32Array(STEPS + 1);
  for (let i = 0; i <= STEPS; i++) {
    const turn = Math.log((i / STEPS) * EDGE + 0.02) / WOUND - spin;
    cos[i] = Math.cos(turn);
    sin[i] = Math.sin(turn);
  }
  /** Rain that is driven round it: one sees it through the gaps between bands, and beside them. */
  const rainAt = (col: number, row: number, dx: number, dy: number, far: number) => {
    if (far > RAIN.out) return;
    const ring = Math.round((far * radius) / tall);
    const round = Math.atan2(-dy, dx) * far * radius;
    const at = Math.floor((round / wide - time * RAIN.speed) / RAIN.long + stage.dice(ring, 56));
    const drop = stage.dice(at & 0xffff, 1000 + ring);
    if (drop < RAIN.share * Math.max(RAIN.least, 1.35 - far / EDGE))
      stage.set(col, row, leanOf(dy - dx * 0.25, -dx - dy * 0.25), DROPS[drop < RAIN.share * 0.4 ? 1 : 0]!); // prettier-ignore
  };
  for (let row = 0; row < rows; row++) {
    const dy = ((row + 0.5) * tall - y) / radius;
    for (let col = 0; col < cols; col++) {
      const dx = ((col + 0.5) * wide - x) / radius;
      const far = Math.sqrt(dx * dx + dy * dy);
      if (far < EYE * 0.75) continue;
      const thins = 1 - ease(EDGE / 2, EDGE, far);
      if (thins < THIN) {
        rainAt(col, row, dx, dy, far);
        continue;
      }
      const step = Math.round((far / EDGE) * STEPS);
      const u = dx * cos[step]! + dy * sin[step]!;
      const v = dx * sin[step]! - dy * cos[step]!;
      const rough = noise(u * 9, v * 9, 51) - 0.5 + (noise(u * 26, v * 26, 52) - 0.5) * 0.85;
      // Two bands: they come twice in a turn.
      const long = u * u + v * v || 1e-9;
      const band = (u * u - v * v - 2 * u * v * rough * 1.3) / long;
      const wall = 1 - clamp(Math.abs(far - EYE * 1.7) / (EYE * 1.5));
      const dense =
        (0.36 + 0.5 * band + rough * 0.55 + wall * 0.9) * ease(EYE * 0.75, EYE * 1.25, far) * thins;
      if (dense < 0.16) {
        if (far > EYE * 1.2) rainAt(col, row, dx, dy, far);
        continue;
      }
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
