import { bandVisibility, type RainKind, SEASON_ZOOM, UTILITY_ZOOM } from '@atlas/shared';
import { sameReferenceMembers } from '../cache-inputs';
import { FIREWORKS } from '../fireworks-layout';
import { NO_FIREWORK_SITES, residentialFireworkSites } from '../fireworks-sites';
import { LIFE_TILE_MIN_ZOOM } from '../life/config';
import {
  type LegacyStreetFixture,
  type PalayFixture,
  palayFixtures,
  palayStateOf,
  type StreetFixture,
  tileFixtures,
} from '../life/fixtures';
import { createSeasonalFixtureCache, type SeasonalTile } from '../life/seasonal';
import { candleLamps } from '../life/seasonal-candles';
import { type InstallationFixture, installationLamps } from '../life/seasonal-installations';
import { RAINS } from '../life/showers';
import { createUtilityFixtureCache } from '../life/utilities';
import { fixturePass } from '../passes';
import type { LoadedTile } from '../tile-cache';
import type { TileId } from '../tiles';
import { type Season, sharedTime } from './day';
import { lightFestive } from './lights';
import { signalShifts } from './mains';
import { type AtlasState, lifeActive } from './state';
import { inPast } from './timeline';
import { cssSize, view } from './view';

/** What stands along the streets: hardware, decorations, and palay that dries. */
export class StreetState {
  fixtures: StreetFixture[] = [];
  readonly fixtureTiles = new WeakMap<LoadedTile['life'], LegacyStreetFixture[]>();
  readonly palayTiles = new WeakMap<LoadedTile['life'], PalayFixture[]>();

  /** The strips where palay can dry among the fixtures, and how it lies there now. */
  palayStrips: PalayFixture[] = [];
  fixturesKey = '';
  readonly cachedUtilities = createUtilityFixtureCache();
  readonly cachedSeasonal = createSeasonalFixtureCache();
  fixtureSeason: Season | undefined;
  fixtureInputs: readonly LoadedTile[] = [];
  hadUtilities = false;
  fixtureDisplaysShown = false;
  fixtureBuntingShown = false;
  fixtureCandlesShown = false;
  fireworkSites = NO_FIREWORK_SITES;
  residentialInputs: readonly Float64Array[] = [];

  /** `shownFixtures` for whoever is given it, the same each time. */
  readonly shownFixtures: () => readonly StreetFixture[];

  constructor(atlas: AtlasState) {
    this.fixtureSeason = atlas.day.season;
    this.shownFixtures = () => shownFixtures(atlas);
  }
}

export const syncResidentialSites = (atlas: AtlasState, tiles: readonly TileId[]) => {
  const { street } = atlas;
  const active = !!atlas.day.season?.fireworks && atlas.camera.zoom < FIREWORKS.hideZoom;
  const groups = atlas.tileCache.residentialSitesFor(atlas.camera, cssSize(atlas), active, tiles);
  if (!active) {
    street.residentialInputs = [];
    street.fireworkSites = NO_FIREWORK_SITES;
    return;
  }
  const inputs = groups.map((group) => group.sites);
  if (sameReferenceMembers(inputs, street.residentialInputs)) return;
  street.residentialInputs = inputs;
  street.fireworkSites = residentialFireworkSites(groups, FIREWORKS.referenceZoom);
};

export const syncFixtures = (atlas: AtlasState, tiles: readonly TileId[]) => {
  const { street, lights, tileCache, options, day } = atlas;
  if (atlas.camera.zoom < 15) {
    street.fixtures = [];
    street.palayStrips = [];
    if (lights.rideLamps.length || lights.graveLamps.length) {
      lights.rideLamps = lights.graveLamps = [];
      lightFestive(atlas);
    }
    street.fixtureInputs = [];
    street.hadUtilities = false;
    street.cachedSeasonal([], undefined, 0);
    return;
  }
  const inputs = tiles
    .filter((tile) => tile.z >= LIFE_TILE_MIN_ZOOM)
    .map((tile) => tileCache.get(tile))
    .filter((t): t is LoadedTile => !!t);
  const showUtilities =
    options.utilities?.derive === true && bandVisibility(UTILITY_ZOOM, atlas.camera.zoom) > 0;
  const displaysShown = atlas.camera.zoom >= 18;
  const buntingShown = bandVisibility(SEASON_ZOOM.bunting, atlas.camera.zoom) > 0;
  const candlesShown =
    !!day.season?.candles && bandVisibility(SEASON_ZOOM.installations, atlas.camera.zoom) > 0;
  if (
    displaysShown === street.fixtureDisplaysShown &&
    buntingShown === street.fixtureBuntingShown &&
    candlesShown === street.fixtureCandlesShown &&
    showUtilities === street.hadUtilities &&
    day.season === street.fixtureSeason &&
    sameReferenceMembers(inputs, street.fixtureInputs)
  )
    return;
  street.fixtureDisplaysShown = displaysShown;
  street.fixtureBuntingShown = buntingShown;
  street.fixtureCandlesShown = candlesShown;
  street.fixtureSeason = day.season;
  street.fixtureInputs = inputs;
  street.hadUtilities = showUtilities;
  street.fixtures = [];
  street.palayStrips = [];
  const seasonalGroups: SeasonalTile[] = [];
  for (const tile of tiles) {
    if (tile.z < LIFE_TILE_MIN_ZOOM) continue;
    const loaded = tileCache.get(tile);
    if (!loaded) continue;
    let found = street.fixtureTiles.get(loaded.life);
    if (!found) {
      found = tileFixtures(tile, loaded.life);
      street.fixtureTiles.set(loaded.life, found);
    }
    street.fixtures.push(...found);
    if (loaded.life.drying) {
      let strips = street.palayTiles.get(loaded.life);
      if (!strips) street.palayTiles.set(loaded.life, (strips = palayFixtures(tile, loaded.life)));
      street.palayStrips.push(...strips);
    }
    seasonalGroups.push({
      tile,
      life: loaded.life,
      fixtures: found,
      ...(loaded.utilities ? { utilities: loaded.utilities } : {}),
      ...(loaded.seasonal ? { seasonal: loaded.seasonal } : {}),
    });
  }
  const utilityGroups = showUtilities
    ? inputs.flatMap((t) => (t.utilities ? [t.utilities] : []))
    : [];
  street.fixtures.push(...street.palayStrips);
  street.fixtures.push(...street.cachedUtilities(utilityGroups));
  const ornaments = street.cachedSeasonal(
    seasonalGroups,
    day.season,
    (options.bounds[1] + options.bounds[3]) / 2,
    buntingShown,
    candlesShown,
  );
  street.fixtures.push(...ornaments);
  lights.rideLamps = installationLamps(
    street.fixtures.filter((f): f is InstallationFixture => f.kind === 'season-installation'),
    atlas.camera.zoom,
  );
  lights.graveLamps = day.season?.candles ? candleLamps(ornaments, atlas.camera.zoom) : [];
  lightFestive(atlas);
};

/** The palay along the roads: Life off and the past take it away, reduced motion doesn't. */
const palayState = (atlas: AtlasState) =>
  atlas.life.enabled && !inPast(atlas) && atlas.day.activity.harvest?.drying
    ? atlas.day.activity.harvest
    : undefined;

/** How each strip lies in this frame, before the ground and the people at it are drawn. */
export const gatherPalay = (atlas: AtlasState) => {
  const harvest = palayState(atlas);
  const hours = atlas.options.climate?.crops?.rice?.harvest?.dryingHours;
  atlas.wild.fields?.gathering.update(
    atlas.street.palayStrips,
    harvest &&
      hours && {
        drying: harvest.drying,
        time: lifeActive(atlas) ? sharedTime(atlas) : undefined,
        weather:
          atlas.weather.stormy || RAINS[atlas.life.rain as RainKind]
            ? 'storm'
            : atlas.life.rain === 'live' && atlas.life.wind === 'live'
              ? 'live'
              : 'dry',
        showers: atlas.weather.downpours?.showers ?? [],
        out: harvest.spread,
        hours,
        midnight: atlas.day.midnight,
        bursts: atlas.answers.showers,
      },
  );
};

/** The streetlights with those marked that aren't on yet (power/wave.ts). */
export const wokenFixtures = (atlas: AtlasState) =>
  atlas.mains.wave?.fixtures(atlas.street.fixtures) ?? atlas.street.fixtures;

/** The street hardware as it is drawn, with what stands dark marked so (power.ts). */
export const shownFixtures = (atlas: AtlasState) =>
  inPast(atlas) || !atlas.mains.power
    ? wokenFixtures(atlas)
    : atlas.mains.power.fixtures(wokenFixtures(atlas));

export const drawFixtures = (atlas: AtlasState, cellsDrawn: boolean) => {
  const { picture, cells, street } = atlas;
  if (!picture.targets || !picture.themeRes || !cells.placement) return;
  const visible = fixturePass(
    atlas.gl,
    picture.targets,
    picture.themeRes,
    view(atlas),
    cells.placement,
    shownFixtures(atlas),
    atlas.people.drawnLife?.signalClock ?? 0,
    cellsDrawn,
    signalShifts(atlas),
    palayState(atlas) && palayStateOf(street.palayStrips),
  );
  const key = `${visible.palay ?? false} ${visible.streetlights} ${visible.trafficSignals} ${visible.pedestrianSignals ?? false} ${visible.utilities} ${visible.seasonal?.lanterns ?? false} ${visible.seasonal?.bunting ?? false} ${visible.seasonal?.installations ?? false} ${visible.seasonal?.candles ?? false}`;
  if (key !== street.fixturesKey) {
    street.fixturesKey = key;
    // The pass goes on writing into its own, where whoever listens would see no change.
    const { seasonal } = visible;
    atlas.emit('fixtureschange', { ...visible, ...(seasonal && { seasonal: { ...seasonal } }) });
  }
};
