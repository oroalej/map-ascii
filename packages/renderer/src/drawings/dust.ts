/** What the shaders are told of the dirt roads' dust (shaders/drawings/dust.ts). */
import { isFar } from '../characters';
import type { CellTargets } from '../gpu';
import type { Programs } from '../gpu-context';
import { DUST, dustSeason, type Washed } from '../life/dust';
import { SCENE } from '../scene';
import { ROAD_LOOK } from '../shaders/roads';
import type { DrawingFrame } from './frame';

const CLEAN = { u_dust: [0, 0, 0], u_washedCount: 0, u_washed: Array<number>(4 * DUST.washed).fill(0), u_washedWet: Array<number>(DUST.washed).fill(0) }; // prettier-ignore

/** None in a season without, nor in a past year: then all is drawn as if there were no such thing. */
export function dustUniforms({
  weather: { dust, wet = 0, year, washed = [] },
  placement,
  view,
  grid,
  metersPerPx,
}: Pick<DrawingFrame, 'weather' | 'placement' | 'view' | 'grid' | 'metersPerPx'>) {
  const season = dust === undefined || !year ? 0 : dustSeason(year);
  if (!season) return CLEAN;
  const places = washed.slice(-DUST.washed);
  const px = ({ at, radiusM, clean }: Washed) => {
    const [col, row] = placement.toCell(...at);
    return [
      col * view.cellDev.w - grid.shiftX,
      row * view.cellDev.h - grid.shiftY,
      radiusM / metersPerPx,
      clean,
    ];
  };
  return {
    u_dust: [dust, season, wet],
    u_washedCount: places.length,
    u_washed: Array.from({ length: DUST.washed }, (_, i) => places[i]).flatMap((place) =>
      place ? px(place) : [0, 0, 1, 0],
    ),
    u_washedWet: Array.from({ length: DUST.washed }, (_, i) => places[i]?.wet ?? 0),
  };
}

/** The streets' strips, for what no record tells how near a dirt road is: none from afar. */
export const stripUniforms = (
  { roads }: Pick<Programs, 'roads'>,
  { glyphTex }: Pick<CellTargets, 'glyphTex'>,
  { view }: Pick<DrawingFrame, 'view'>,
) => ({
  u_road: roads?.texture ?? glyphTex,
  u_hasRoad: !!roads && !isFar(view.camera),
  u_outside: (ROAD_LOOK.outside * view.dpr) / SCENE,
  u_scale: (ROAD_LOOK.scale * view.dpr) / SCENE,
});
