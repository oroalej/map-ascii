/** Where a scene's river is. */
import type { ScenePath } from '@atlas/shared';
import { clamp, type Stage } from './stage';

/** How far a character is from a line on the ground, m. */
export function awayFrom(stage: Stage, line: ScenePath) {
  const { wide, tall } = stage;
  const points = line.map((at) => stage.spot(at));
  return (col: number, row: number) => {
    const x = col * wide;
    const y = row * tall;
    let least = Infinity;
    for (let i = 1; i < points.length; i++) {
      const from = points[i - 1]!;
      const dx = points[i]![0] - from[0];
      const dy = points[i]![1] - from[1];
      const offX = x - from[0];
      const offY = y - from[1];
      const share = clamp((offX * dx + offY * dy) / (dx * dx + dy * dy || 1));
      least = Math.min(least, (offX - dx * share) ** 2 + (offY - dy * share) ** 2);
    }
    return Math.sqrt(least);
  };
}
