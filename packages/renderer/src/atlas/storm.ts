import { characterMeters, isFar } from '../characters';
import { metersPerCssPx } from '../grid';
import type { Strike } from '../life/lightning';
import { RUNOFF } from '../life/runoff';
import type { TapQueue } from '../life/tap';
import type { WindNow } from '../life/wind';
import type { Runoff } from '../runoff';
import type { Bolts, Cuts, Drains, DrainTap, Sights, Waters } from '../storm';
import type { SightScene } from '../storm/sights';
import { tiltOf } from '../tilt';
import { feelAt } from './answers';
import { reportOutage } from './mains';
import { openTreeAt } from './parting';
import { lifeView } from './people';
import { type AtlasState, lifeActive, lifeRunning } from './state';
import { inPast } from './timeline';
import { cssSize, groundAt, groundFrame, view, viewBounds } from './view';
import { cityRain, lightning, passingShower, storming } from './weather';

/** What a storm does: floods, streams in the streets, fallen lines and what blows about. */
export class StormState {
  /** The water in the low streets (storm/waters.ts), the lines a storm brings down (storm/cuts.ts), and what else it shows. */
  waters: Waters | undefined;
  cuts: Cuts | undefined;
  drains: Drains | undefined;
  sights: Sights | undefined;
  /** Where its lightning comes down in view, on a map that leans (storm/bolt.ts). */
  bolts: Bolts | undefined;

  /** The streams that hard rain makes in the streets (runoff/), once it has rained that hard. */
  runoff: Runoff | undefined;
  runoffAsked = false;
  runoffMissed = false;
}

export const loadStorm = (atlas: AtlasState) =>
  void import('../storm').then(
    (storm) => {
      atlas.storm.waters = new storm.Waters(atlas.sky, atlas.options.climate?.floods);
      atlas.storm.cuts = new storm.Cuts({
        power: atlas.mains.power!,
        seed: atlas.sky.seed,
        fixtures: () => atlas.street.fixtures,
        poles: () => (atlas.options.utilities?.derive ? atlas.street.fixtureInputs : []),
        streets: atlas.mains.streetsAround,
        stir: (touch) => atlas.answers.touches!.add([touch], performance.now()),
        report: (on) => reportOutage(atlas, on, atlas.mains.power!.outage!),
        crackled: ([lng, lat], loud) => atlas.emit('interact', { kind: 'sparks', loud, lng, lat }),
      });
      atlas.storm.drains = new storm.Drains();
      atlas.storm.bolts = new storm.Bolts();
      atlas.storm.sights = new storm.Sights([
        atlas.storm.drains,
        atlas.storm.bolts,
        new storm.Whirls(atlas.storm.drains.stuck),
        new storm.Rafts(),
        new storm.Swirls(),
        new storm.Wire(),
        new storm.Generators(),
        new storm.Sparks(),
        new storm.CrewLight(),
        new storm.Cheers(([lng, lat], houses) =>
          atlas.emit('interact', { kind: 'cheers', houses, lng, lat }),
        ),
        ...storm.windSights(
          atlas.sky.seed,
          (did, [lng, lat], mood) => {
            atlas.emit('interact', { kind: 'roofing', did, lng, lat });
            if (mood) atlas.answers.touches!.add([storm.bubbleOver([lng, lat], mood, [0, 3], 'tarp')], performance.now()); // prettier-ignore
            // It comes down where nobody is, so those next to it are a few steps off.
            if (did === 'lands') feelAt(atlas, [lng, lat], ['scared'], 16, 3);
          },
          ([lng, lat], force, fence, told) => {
            atlas.emit('interact', { kind: 'slap', force, fence, lng, lat });
            if (told) feelAt(atlas, [lng, lat], ['sideeye'], 14, 1, 'waves');
          },
        ),
      ]);
      atlas.drawDirty = true;
    },
    // It rains, and no more than that.
    () => {},
  );

/** Whether a storm leaves its marks on the streets: none in a year of the past, nor in a story. */
export const stormsHere = (atlas: AtlasState) => !inPast(atlas) && !atlas.timeline.playbill.story;

/** `dt` seconds later. A still map has no water in its streets. */
export const stepWaters = (atlas: AtlasState, dt: number) => {
  const { storm, weather } = atlas;
  if (!storm.waters) return;
  if (atlas.reducedMotion || !stormsHere(atlas)) return storm.waters.clear();
  storm.waters.step(dt, {
    rain: cityRain(atlas),
    storm: storming(atlas),
    ago: (seconds) =>
      passingShower(atlas, new Date(atlas.now().getTime() - seconds * 1000))?.rain ?? 0,
    ponds: (gutter) => storm.drains?.ponds(gutter, performance.now()) ?? [],
  });
  // The streets are wet for as long as water stands in them.
  const { flood } = storm.waters;
  if (flood && weather.wetness)
    weather.wetness = {
      ...weather.wetness,
      wet: Math.max(weather.wetness.wet, Math.min(1, 8 * flood.level)),
    };
};

/** How far the rain on the city has swollen its creeks and the river, 0-1 (river/). */
export const swollen = (atlas: AtlasState) =>
  (stormsHere(atlas) && !atlas.reducedMotion && atlas.storm.waters?.swell) || 0;

export const stepCuts = (atlas: AtlasState, at: number) => {
  const here = stormsHere(atlas);
  const changed = atlas.storm.cuts?.step({
    time: atlas.people.lifePause.time,
    now: at,
    camera: atlas.camera,
    bounds: viewBounds(atlas),
    lively: lifeActive(atlas) && here,
    open: lifeRunning(atlas) && !atlas.travel.flight && here,
    storm: storming(atlas),
    shower: atlas.weather.shower,
    moment: atlas.now().getTime() / 1000,
    // A strike that comes within 2.2 s, or came up to 1.1 s ago.
    bright: (lightning(atlas, 2200)?.since ?? 9) < 3.3,
    receipt: lifeView(atlas)?.repair,
  });
  if (changed) atlas.drawDirty = true;
};

/** How the flood goes there (storm/sights.ts `SightScene`), by the lie of the streets (runoff/). */
const flowAt = (atlas: AtlasState, lng: number, lat: number, beside: number) => {
  const { runoff, waters } = atlas.storm;
  const down = runoff?.reach.down(lng, lat, beside);
  return down && { ...down, pace: runoff!.pace(waters!.depth(lng, lat), down.slope) };
};

/** A strike has just begun to flash: where the map leans, it may be seen to come down on a roof or a tree. */
export const strikeDown = (atlas: AtlasState, strike: Strike, now: number) => {
  const { tiltRead } = atlas.modules;
  if (!tiltRead?.leans || !tiltOf(atlas.tilt, view(atlas)) || !stormsHere(atlas)) return;
  const { width, height } = cssSize(atlas);
  atlas.storm.bolts?.begin(
    strike,
    atlas.sky.seed,
    {
      size: [width, height],
      seen: (point) => tiltRead.at(point),
      ground: (point) => groundAt(atlas, point),
      metersPerPx: metersPerCssPx(atlas.camera),
    },
    now,
  );
};

/** What stands where a leaning map shows it (storm/sights.ts `SightScene.seen`). */
const seenFrom = (atlas: AtlasState): SightScene['seen'] => {
  const { tiltRead } = atlas.modules;
  if (!atlas.tilt || !tiltRead?.leans) return undefined;
  const { width, height } = cssSize(atlas);
  const perPx = metersPerCssPx(atlas.camera);
  return ([x, y]) => {
    const there = tiltRead.at([width / 2 + x / perPx, height / 2 + y / perPx]);
    if (!there?.built) return undefined;
    return [(there.foot[0] - width / 2) * perPx, (there.foot[1] - height / 2) * perPx];
  };
};

/** `dt` seconds later, once it is known where the water stands. */
export const stepSights = (atlas: AtlasState, at: number, dt: number, wind: WindNow | null) => {
  const { storm, fire, people, picture } = atlas;
  if (atlas.reducedMotion || !stormsHere(atlas)) {
    storm.sights?.clear();
    fire.fires?.forget();
    return;
  }
  if (!storm.sights && !fire.fires?.any) return;
  const scene: SightScene = {
    now: at,
    time: people.lifePause.time,
    dt,
    camera: atlas.camera,
    bounds: viewBounds(atlas),
    tilt: tiltOf(atlas.tilt, view(atlas)),
    seen: seenFrom(atlas),
    night: 1 - atlas.day.daylight,
    lively: lifeActive(atlas),
    storm: storming(atlas),
    rain: cityRain(atlas),
    level: flooding(atlas)?.level ?? 0,
    depth: storm.waters?.depth ?? (() => 0),
    flow: (...at) => flowAt(atlas, ...at),
    wind,
    gustOffset: atlas.weather.gustOffset,
    anchor: atlas.sky,
    streets: atlas.mains.streetsAround,
    agents: people.lifeAgents,
    outage: atlas.mains.power?.outage,
    ground: (at) =>
      picture.targets && atlas.cells.placement
        ? { reads: atlas.readback, frame: groundFrame(atlas, at, picture.targets) }
        : undefined,
    fixtures: atlas.street.shownFixtures,
    roofPaints: () => picture.themeRes!.uniforms.roofs,
  };
  storm.sights?.step(scene);
  fire.fireTouches = fire.fires?.see(scene) ?? [];
};

/** The water that shows: on a tier without the streets' drawings nobody wades either. */
export const watersHere = (atlas: AtlasState) =>
  atlas.knobs.surfaces && (atlas.picture.programs?.roads || isFar(atlas.camera))
    ? atlas.storm.waters
    : undefined;

export const flooding = (atlas: AtlasState) => watersHere(atlas)?.flood;

/** Also of the mud that it leaves. */
export const floodHere = (atlas: AtlasState) =>
  atlas.cells.placement?.world && atlas.picture.targets
    ? watersHere(atlas)?.view(atlas.cells.placement.world, [
        atlas.picture.targets.cols,
        atlas.picture.targets.rows,
      ])
    : undefined;

const loadRunoff = (atlas: AtlasState) => {
  const { storm, options } = atlas;
  if (storm.runoffAsked || !options.runoff) return;
  storm.runoffAsked = true;
  void Promise.all([import('../runoff'), options.runoff()])
    .then(([of, data]) => {
      storm.runoff = new of.Runoff(data);
      atlas.drawDirty = true;
    })
    // The map does without, until the next hard rain.
    .catch(() => {
      storm.runoffMissed = true;
    });
};

/** Asks for them in the first hard rain, once the map stands, and after a failure in the next one. */
export const askForRunoff = (atlas: AtlasState, rain: number) => {
  const { storm } = atlas;
  const hard = rain > RUNOFF.rain[0];
  if (!hard && storm.runoffMissed) storm.runoffAsked = storm.runoffMissed = false;
  if (hard && atlas.readyMs !== null && stormsHere(atlas)) loadRunoff(atlas);
};

/** What there is of it to point at and to hear. From close by, a low tier draws none. */
export const waterInReach = (atlas: AtlasState) =>
  stormsHere(atlas) && (isFar(atlas.camera) || atlas.picture.programs?.roads)
    ? atlas.storm.runoff?.reach
    : undefined;

/** What the water under the mouse is called, unless a landmark, a tree or a flood is there. */
export const waterNamed = (atlas: AtlasState, point: readonly [number, number]) => {
  const { pointer } = atlas;
  if (pointer.mouseIndex === undefined || openTreeAt(atlas, point)) return;
  const { class: cls, name = 'the street' } = atlas.source.feature(pointer.mouseIndex) ?? {};
  if (pointer.hoverIndex || (cls && !cls.startsWith('road_'))) return;
  const place = groundAt(atlas, point);
  if (flooding(atlas) && atlas.storm.waters!.depth(...place) > 0) return;
  const here = waterInReach(atlas)?.at(...place, characterMeters(atlas.camera));
  return here && `Rainwater running down ${name} (simulated)`;
};

/** A storm drain was clicked (storm/drains.ts): whoever is near is glad that the water goes down. */
export const answerDrain = (
  atlas: AtlasState,
  { did, at }: DrainTap,
  tap: Parameters<TapQueue['add']>[0],
) => {
  const [lng, lat] = at;
  atlas.drawDirty = true;
  atlas.emit('interact', { kind: 'drain', did, lng, lat });
  if (did === 'plop') return atlas.clicks.taps.add({ ...tap, ground: 'water' });
  if (did === 'raked') return feelAt(atlas, at, ['thumbs'], 14, 1);
  feelAt(atlas, at, ['happy', 'cheers', 'thumbs'], 40, 2, 'drained');
};
