import type { DialogueChoice, EmergencyData, GreetingPeriods } from '@atlas/shared';
import { stepCell } from '../density';
import type { Heard } from '../life/bystander';
import type { Noise } from '../life/noise';
import { LIFE_TILE_MIN_ZOOM, spawnMargin } from '../life/config';
import { deferredHost } from '../life/deferred-host';
import type { Glide } from '../life/glide';
import type { FrameView } from '../life/host';
import { LifePause, LivePauseOffset } from '../life/pause';
import type { LifeTile, VisibleAgent } from '../life/simulate';
import type { createThrongPool } from '../life/throng-pool';
import type { LifeInit } from '../life/worker-api';
import { lateLife } from '../late-loader';
import { metersPerCssPx } from '../passes';
import { type TileId, tileKey } from '../tiles';
import { clearTaps } from './clicks';
import { clearFolklore } from './events';
import { type AtlasState, lifeActive } from './state';
import { viewBounds } from './view';

/** What people can say to each other, and when (`AtlasOptions.scenes`). */
type Moments = { dialogue?: readonly DialogueChoice[]; periods: GreetingPeriods | undefined };

/** And no longer than this does it wait for what people can say to each other. */
const SCENES_WAIT_MS = 6000;

/** The simulation (life/) as the map sees it: its host, and everyone as they are drawn. */
export class PeopleState {
  crowdPool: ReturnType<typeof createThrongPool> | undefined;
  readonly lifePause: LifePause<FrameView>;
  readonly itemInspection: boolean;
  inspected: { id: number; generation: number | undefined } | undefined;
  inspectionRevision = 0;
  readonly livePause = new LivePauseOffset();

  /** The answer that is drawn; its agents are drawn further along (`lifeAgents`). */
  drawnLife: FrameView | undefined;
  glide: Glide | undefined;
  readonly moments: Moments;
  scenesAwaited: boolean;
  emergency: EmergencyData | undefined;
  readonly host: ReturnType<typeof deferredHost>;

  /** What the banks let be heard since the simulation last took a step (life/bystander.ts). */
  heard: Heard[] = [];
  /** And what has banged (noises.ts). */
  noises: readonly Noise[] = [];
  hostTurn = 0;
  lifeInputs: LifeTile[] = [];

  /** The same of the view, also where nobody lives: with Life off the fields are still there. */
  landTiles: LifeTile[] = [];

  /** Whether the life texture holds agents (so turning the layer off clears it once). */
  lifeShown = false;
  agentsDrawn = 0;

  /** The agents last drawn, where they were drawn, and as the cells have them, in the same order. */
  lifeAgents: VisibleAgent[] = [];
  packedAgents: VisibleAgent[] = [];

  /** Where in the answer the one in the hand is, who is in neither list, or Infinity. */
  leftOut = Infinity;

  /** The answer's agents that the cells were packed for, and those with whoever joined them. */
  packedFor: VisibleAgent[] | undefined;
  joinedCells: VisibleAgent[] = [];

  /** Step pacing (pacing.ts `stepDue`): when the last step was asked for and how long it took. */
  stepAskedAt = -Infinity;

  constructor(atlas: AtlasState) {
    this.lifePause = new LifePause<FrameView>(
      atlas.start,
      atlas.life.enabled && !atlas.reducedMotion,
    );
    this.itemInspection = atlas.options.lifeHoverPause !== 'all';
    this.moments = {
      periods: atlas.options.dialogue?.periods,
    };
    this.scenesAwaited = !!atlas.options.scenes;
    this.emergency = atlas.options.emergency;
    this.host = openHost(atlas, this.moments, this.itemInspection);
  }
}

/** Everyone as they are drawn. Before what draws them has come, that is the latest answer. */
export const posed = (atlas: AtlasState): Pick<Glide, 'view' | 'agents' | 'fastest'> => {
  if (atlas.people.glide) return atlas.people.glide;
  const view = lifeView(atlas);
  return { view, agents: view?.agents ?? [], fastest: 0 };
};

/** Asks for what people can say, for the simulation to start with. */
export const awaitScenes = (atlas: AtlasState) => {
  if (atlas.options.scenes) {
    const late = new Promise<undefined>((done) => setTimeout(done, SCENES_WAIT_MS));
    const settled = (found?: readonly DialogueChoice[]) => {
      if (found) atlas.people.moments.dialogue = found;
      atlas.people.scenesAwaited = false;
      // The next frame starts it, unless the map still loads.
      atlas.drawDirty = true;
    };
    Promise.race([atlas.options.scenes(), late]).then(settled, () => settled());
  }
};

const openHost = (atlas: AtlasState, moments: Moments, itemInspection: boolean) => {
  const { options, events } = atlas;
  const { crops } = options.climate ?? {};
  // With a lay it is told once that is there (`loadFields`).
  const farmland: LifeInit['farmland'] =
    crops?.rice && !options.lay ? [crops, options.bounds] : undefined;
  const hostOptions = { ...options, farmland, itemInspection, moments, staged: true };
  return deferredHost(
    () =>
      options.lifeWorker !== false && typeof Worker !== 'undefined'
        ? lateLife()!.createWorkerHost(hostOptions, events.processions, atlas.profiler)
        : lateLife()!.createInlineHostLazy(hostOptions, events.processions, atlas.profiler),
    () => atlas.life.enabled && !atlas.reducedMotion && !atlas.lost && !atlas.destroyed,
    { processions: events.processions, emergency: options.emergency },
    () => atlas.people.scenesAwaited || !lateLife(),
  );
};

export const cancelHostTurn = (atlas: AtlasState) => {
  const { people } = atlas;
  if (people.hostTurn) cancelAnimationFrame(people.hostTurn);
  people.hostTurn = 0;
};

export const scheduleHost = (atlas: AtlasState) => {
  const { people } = atlas;
  if (
    people.hostTurn ||
    people.host.started ||
    !atlas.life.enabled ||
    atlas.reducedMotion ||
    atlas.lost ||
    atlas.destroyed
  )
    return;
  people.hostTurn = requestAnimationFrame(() => {
    people.hostTurn = 0;
    if (people.host.start()) {
      atlas.day.lastSun = -Infinity;
      atlas.drawDirty = true;
    }
  });
};

export const lifeView = (atlas: AtlasState) =>
  atlas.people.lifePause.view(atlas.people.host.latest());

export const syncLife = (atlas: AtlasState, tiles: readonly TileId[]) => {
  const { people } = atlas;
  const lifeTiles: LifeTile[] = [];
  for (const tile of tiles) {
    if (tile.z < LIFE_TILE_MIN_ZOOM) continue;
    const loaded = atlas.tileCache.get(tile);
    if (loaded) lifeTiles.push({ key: tileKey(tile), tile, life: loaded.life });
  }
  people.landTiles = lifeTiles;
  if (!lifeActive(atlas)) {
    clearTaps(atlas);
    clearFolklore(atlas);
    people.host.clearTiles();
    return;
  }
  if (
    lifeTiles.length !== people.lifeInputs.length ||
    lifeTiles.some(
      (tile) => !people.lifeInputs.some((old) => old.key === tile.key && old.life === tile.life),
    )
  )
    atlas.pointer.lifeHover.clear();
  people.lifeInputs = lifeTiles;
  const cell = stepCell(atlas.schedule, atlas.picture.step ?? 0);
  people.host.sync(lifeTiles, [atlas.camera.lng, atlas.camera.lat], {
    bounds: viewBounds(atlas),
    spawnMarginM: spawnMargin(metersPerCssPx(atlas.camera) * cell.width, cell.height / cell.width),
  });
};

/** Those of them on screen: none while a story keeps today's city away. */
export const agentsShown = (atlas: AtlasState) =>
  atlas.timeline.playbill.story?.quiet ? [] : atlas.people.lifeAgents;

/**
 * Everyone's poses for this moment (life/glide.ts); a held picture keeps those it has, and one
 * whose camera follows someone until that moves too, or they would shake in the middle.
 */
export const easeLife = (atlas: AtlasState) => {
  const { people, holds, travel } = atlas;
  if (!people.glide) return;
  if (holds.carried) people.glide.forget(holds.carried.id);
  people.glide.hold(holds.hold?.still ?? people.inspected?.id ?? holds.hand?.petting);
  if (!people.lifePause.inspecting)
    people.glide.accept(people.host.latest(), people.lifePause.time);
  if (!travel.ride || !travel.rideWaits) people.glide.advance(people.lifePause.time);
};
