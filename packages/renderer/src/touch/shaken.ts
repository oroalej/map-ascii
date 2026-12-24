/** Which trees the visitor shakes (tree.ts), for those who draw them and what they shade. */
import type { Grid, GridPlacement, View } from '../grid';
import type { LiveTouch } from './touches';

/** How many trees the visitor can shake at once. */
export const SHAKEN = 3;

/** Where each is, canvas px, and how far it leans by now, -1 left to 1 right; the latest first. */
export function shakenNow({
  touches = [],
  placement,
  grid,
  view,
}: {
  touches?: readonly LiveTouch[] | undefined;
  placement: GridPlacement;
  grid: Grid;
  view: View;
}): number[] {
  const now = touches.flatMap(({ at, age, shake }) => {
    if (!shake) return [];
    const [col, row] = placement.toCell(...at);
    return [[col * view.cellDev.w - grid.shiftX, row * view.cellDev.h - grid.shiftY, shake(age)]];
  });
  return Array.from({ length: SHAKEN }, (_, i) => now.at(-1 - i) ?? [0, 0, 0]).flat();
}

/** How far any of them shake whoever stands at `trunk` and reaches `reach` px. */
export const shakenGlsl = /* glsl */ `
uniform vec3 u_shaken[${SHAKEN}];
float shakenAt(vec2 trunk, float reach) {
  float shaken = 0.0;
  // The cells' crown, which was clicked, bulges a little past its circle.
  for (int i = 0; i < ${SHAKEN}; i++)
    if (distance(u_shaken[i].xy, trunk) < 1.2 * reach) shaken += u_shaken[i].z;
  return shaken;
}
`;
