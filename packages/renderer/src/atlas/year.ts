import { RIVER_STEP } from '../life/river-look';
import { betweenYears, EVERGREEN, sameYear, type YearNow } from '../life/year';
import type { CityTrees } from '../species';
import type { AtlasState } from './state';

/** How long the trees, grass, rivers and street works take to a month that is picked. */
export const YEAR_MS = 1600;

/** What the time of the year makes of trees, grass and rivers, and of the street works. */
export class YearState {
  /** The trees, grass and rivers as they are shown; and where they are going, since when. */
  nature: YearNow = EVERGREEN;

  /** How high the rivers stand in the cells, and whether those are to be drawn again for them. */
  cellRiver = 0;
  riverDirty = false;

  /**
   * And where they came to rest last, in steps: those who keep to their edges go by that. It is what
   * the month makes of them, `monthRiver`: they ride out the few minutes that rain from the mountain
   * is on its way through, rather than be found anew.
   */
  restRiver = 0;
  monthRiver = 0;
  turning: { from: YearNow; to: YearNow; at: number } | undefined;

  /** The same for the street works, in days ahead of today. */
  leap = { from: 0, to: 0, at: -Infinity };

  /** The day they count from: the real one, as no season moves them, or that of the event that is played. */
  worksDay: number;
  natureSet = false;
  cityTrees: CityTrees | undefined;

  constructor(atlas: AtlasState) {
    this.worksDay = atlas.day.cityDay;
  }
}

/** Show the year so; `arrived` where it stays, and is not on its way. */
const showNature = (atlas: AtlasState, next: YearNow, arrived: boolean) => {
  const { year } = atlas;
  year.nature = next;
  if (arrived) year.restRiver = Math.round(year.monthRiver / RIVER_STEP) * RIVER_STEP;
  // The rivers' banks are in the cells, which follow in steps and where there are any.
  const { region = [], tiles = [] } = atlas.cells.roadLayers ?? {};
  if (
    Math.abs(next.river - year.cellRiver) > (arrived ? 0 : RIVER_STEP) &&
    [...region, ...tiles].some(({ mesh }) => mesh.banks)
  )
    year.riverDirty = true;
  // So are the crowns that hide whoever is under them.
  atlas.drawDirty = atlas.pointer.cursorCrownDirty = true;
};

/** How far on its way to a month something is that set out `since` then, 0–1. */
const onTheWay = (since: number, at: number) => {
  const t = Math.min(1, (at - since) / YEAR_MS);
  return t * t * (3 - 2 * t);
};

export const daysOn = (atlas: AtlasState, at: number) => {
  const { year } = atlas;
  return Math.round(year.leap.from + (year.leap.to - year.leap.from) * onTheWay(year.leap.at, at));
};

export const turnNature = (atlas: AtlasState, next: YearNow, at: number) => {
  const { year } = atlas;
  const first = !year.natureSet;
  year.natureSet = true;
  if (sameYear(next, year.turning?.to ?? year.nature)) return;
  // Rain on the mountain moves the rivers so little at a time that it needs no easing.
  const { river, rush = 0 } = year.nature;
  const come = Math.abs((next.rush ?? 0) - rush);
  const risen =
    !year.turning &&
    come > 0 &&
    come <= 1.5 * RIVER_STEP &&
    sameYear({ ...next, river, rush }, year.nature);
  if (first || atlas.reducedMotion || risen) {
    year.turning = undefined;
    showNature(atlas, next, true);
  } else year.turning = { from: year.nature, to: next, at };
};

export const advanceNature = (atlas: AtlasState, at: number) => {
  const { year, day } = atlas;
  if (!year.turning) return;
  const t = Math.min(1, (at - year.turning.at) / YEAR_MS);
  if (t < 1)
    showNature(
      atlas,
      betweenYears(year.turning.from, year.turning.to, onTheWay(year.turning.at, at)),
      false,
    );
  else showNature(atlas, year.turning.to, true);
  // The fields change halfway (`updateSun`).
  if (t >= 0.5 && day.lastSun < year.turning.at + YEAR_MS / 2) day.lastSun = -Infinity;
  if (t === 1) year.turning = undefined;
};

/** Which trees the city has, once the surfaces have loaded. */
export const species = (atlas: AtlasState) =>
  (atlas.year.cityTrees ??= atlas.modules.surfaces!.cityTrees(atlas.options.climate?.trees));
