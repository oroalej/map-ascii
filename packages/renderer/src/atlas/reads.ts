import { asciiGrid } from '../ascii';
import { characterMeters, characterWidth } from '../characters';
import { classesIn, classTally } from '../classes';
import type * as DrawingsModule from '../drawings';
import { fireworkShellCount } from '../fireworks-layout';
import { screenArea } from '../grid';
import type { ClassRead } from '../in-view';
import { SKY, skyGrid } from '../life/sky';
import { lifeRaster, metersPerCssPx } from '../passes';
import {
  BELOW_M,
  classCover,
  classesNearby,
  groundUnder,
  groupsInView,
  type Surroundings,
  wallsBetween,
} from '../surroundings';
import { agentsShown } from './people';
import { cellDev } from './picture';
import { shadeHere } from './slopes';
import { type AtlasState, lifeActive } from './state';
import { billboardsSeen } from './billboards';
import { screensSeen } from './screens';
import { floodHere, waterInReach } from './storm';
import { shownFixtures } from './street';
import { inPast } from './timeline';
import { view, viewBounds } from './view';
import { fogOffset, leavesLie } from './weather';
import { watered } from './wild';
import { species } from './year';

/** The on-screen classes are read back at most this often. */
const CLASS_READ_MS = 250;
/** What the legend lists can wait while the map moves, but no longer than this: it is a long look. */
const MOVING_LOOK_MS = 3000;

/** What is on screen, read back from the cells: for the legend, the sound and whoever goes by the ground. */
export class ReadsState {
  // Which classes are on screen (the `classeschange` event): the on-screen part of the class
  // buffer is read back after cell passes, throttled, so the last one is always read.
  classesStale = false;
  lastClassRead = -Infinity;
  presentKey = '';
  classShares: Surroundings['cover'] = {};

  /** The last read, and what else is on screen (in-view.ts), which comes with the drawings. */
  classRead: ClassRead | undefined;
  lookout: ReturnType<typeof DrawingsModule.createLookout> | undefined;
  lastLook = -Infinity;

  /** What lies around the middle of the last read, worked out when it is first asked for. */
  classesAround: () => Pick<Surroundings, 'nearby' | 'below'> = () => ({
    nearby: {},
    below: {},
  });
  underfoot: Surroundings['underfoot'] = () => undefined;
  wallsTo: Surroundings['wallsTo'] = () => 0;

  /** Some of the mist or the fog is in view, as last looked for. */
  mistShows = false;
}

export const readClasses = (atlas: AtlasState, now: number) => {
  const { reads, picture, cells } = atlas;
  if (
    !reads.classesStale ||
    !picture.targets ||
    !cells.placement ||
    now - reads.lastClassRead < CLASS_READ_MS
  )
    return;
  reads.classesStale = false;
  reads.lastClassRead = now;
  const area = screenArea(view(atlas), cells.grid);
  const left = Math.max(0, area.left);
  const top = Math.max(0, area.top);
  const width = Math.min(picture.targets.cols, area.right) - left;
  const height = Math.min(picture.targets.rows, area.bottom) - top;
  if (width <= 0 || height <= 0) return;
  const generation = picture.targetsGeneration;
  const { toCell, world } = cells.placement;
  const ground = world && skyGrid(atlas.sky, world);
  const { w, h } = cellDev(atlas);
  const perPixel = metersPerCssPx(atlas.camera) / atlas.dpr;
  const cellMeters = { w: w * perPixel, h: h * perPixel };
  atlas.readback.request(
    picture.targets.cellFbo,
    atlas.gl.COLOR_ATTACHMENT0,
    { x: left, y: top, width, height },
    (texels) => {
      if (generation !== picture.targetsGeneration) {
        reads.classesStale = true;
        return;
      }
      reads.classRead = { texels, left, top, width, height, toCell, ground };
      const tally = classTally(texels);
      reads.classShares = classCover(tally);
      let around: ReturnType<typeof reads.classesAround> | undefined;
      reads.classesAround = () =>
        (around ??= {
          nearby: classesNearby(texels, width, cellMeters),
          below: classesNearby(texels, width, cellMeters, BELOW_M),
        });
      reads.underfoot = (lng, lat) => {
        const [col, row] = toCell(lng, lat);
        return groundUnder(texels, width, cellMeters, [col - left, row - top]);
      };
      reads.wallsTo = (lng, lat) => {
        const [col, row] = toCell(lng, lat);
        return wallsBetween(texels, width, cellMeters, [col - left, row - top]);
      };
      const classes = classesIn(tally);
      const key = classes.join(',');
      if (key === reads.presentKey) return;
      reads.presentKey = key;
      atlas.emit('classeschange', classes);
    },
  );
};

/** How dark the clouds' shadows may be: where the mountain's own stand, the ground is dark below those. */
export const cloudShadows = (atlas: AtlasState) =>
  atlas.weather.clouds.share * (1 - (atlas.slopes.mountain?.high(viewBounds(atlas)) ?? 0));

/** Whether the clouds have shapes: not in a tier without them, nor smaller than a few px. */
export const cloudDetail = (atlas: AtlasState) =>
  atlas.knobs.clouds &&
  atlas.sky.meters / (2 ** atlas.camera.zoom * atlas.dpr) <=
    SKY.wrap / SKY.fineCells / SKY.detailPixels;

export const fishLeap = (atlas: AtlasState) =>
  lifeActive(atlas) && atlas.camera.zoom >= 18 && atlas.knobs.fish;

export const lookInView = (atlas: AtlasState, now: number) => {
  const {
    reads,
    picture,
    timeline,
    bubbles,
    cells,
    canvas,
    weather,
    answers,
    wild,
    events,
    day,
    slopes,
    year,
  } = atlas;
  const every = now - cells.movedAt < CLASS_READ_MS ? MOVING_LOOK_MS : CLASS_READ_MS;
  if (!reads.lookout || !reads.classRead || now - reads.lastLook < every) return;
  reads.lastLook = now;
  const sparks = picture.programs?.fireworks;
  reads.lookout(now, {
    camera: atlas.camera,
    dpr: atlas.dpr,
    bounds: viewBounds(atlas),
    read: reads.classRead,
    agents: agentsShown(atlas),
    everyday:
      timeline.playbill.shown &&
      groupsInView(
        timeline.playbill.shown,
        viewBounds(atlas),
        metersPerCssPx(atlas.camera) * characterWidth(atlas.camera.zoom),
      ),
    carried: atlas.holds.carried?.agent,
    crowd: picture.targets ? lifeRaster(picture.targets)?.crowd?.cells : undefined,
    moods: bubbles.moods.length + bubbles.touchMoods.length + bubbles.festiveMoods.length > 0,
    fish: fishLeap(atlas)
      ? {
          ...asciiGrid(view(atlas), cells.grid),
          width: canvas.width,
          height: canvas.height,
          time: (now - atlas.start) / 1000,
        }
      : undefined,
    wet: weather.wetness?.wet,
    flood: floodHere(atlas),
    showers: answers.showers,
    fireflies: answers.fireflies?.shown(now),
    frogs: !!wild.wildlife?.chorus.count,
    runoff: waterInReach(atlas)?.shows(viewBounds(atlas), characterMeters(atlas.camera)),
    wild: [
      ...(wild.wildlife?.seen ?? []),
      ...(wild.grounds.now(atlas)?.seen ?? []),
      ...(wild.grounds.now(atlas)?.names(viewBounds(atlas), atlas.camera) ?? []),
      ...(watered(atlas)?.seen(characterMeters(atlas.camera)) ?? []),
      ...(screensSeen(atlas) ? (['screens'] as const) : []),
      ...(billboardsSeen(atlas) ? (['billboards'] as const) : []),
      ...(atlas.raised.all?.names(viewBounds(atlas)) ?? []),
      ...(atlas.nightlife.all?.seen ?? []),
    ],
    festive: events.festive?.seen,
    crops: inPast(atlas) ? undefined : wild.fields?.crops(characterMeters(atlas.camera)),
    ages: !!picture.programs?.roads && !inPast(atlas),
    lots: !!picture.programs?.roads && !inPast(atlas) && atlas.year.nature.overgrown !== undefined,
    mist: atlas.knobs.clouds ? day.mist : 0,
    mistOffset: weather.mistOffset,
    fog: atlas.knobs.clouds ? day.fog : 0,
    fogOffset: fogOffset(atlas),
    clouds: {
      cloudCover: day.cover,
      cloudDetail: cloudDetail(atlas),
      cloudSeed: atlas.sky.seed,
      cloudOffset: weather.cloudOffset,
      cloudShadows: cloudShadows(atlas),
      clouds: weather.clouds.base,
      shaded: shadeHere(atlas),
      daylight: day.daylight,
    },
    mountainClouds: !!slopes.mountain?.shown(viewBounds(atlas), atlas.camera),
    mountainShade: !!slopes.mountain?.shades(viewBounds(atlas)),
    valleyFog: !!slopes.mountain?.foggy(viewBounds(atlas), atlas.camera),
    dry: year.nature.dry,
    streets: !!picture.programs?.roads,
    tiles: cells.crownTiles,
    fixtures: events.festive?.others(shownFixtures(atlas)) ?? shownFixtures(atlas),
    lit: atlas.lights.lampsShown,
    installations: day.season?.installations,
    species: species(atlas),
    year: year.nature,
    lay: leavesLie(atlas),
    // Its shells stay as they were once none are drawn.
    fireworks:
      sparks &&
      day.season?.fireworks &&
      (fireworkShellCount(atlas.camera.zoom) || sparks.display.requested)
        ? { shells: sparks.shells, width: canvas.width, height: canvas.height }
        : undefined,
  });
};
