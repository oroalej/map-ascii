import type { FacadeLook } from '@atlas/shared';
import type * as DrawingsModule from '../drawings';
import { isFocused } from '../focus';
import { focusLinked } from '../gpu-context';
import { linkAhead as linkNext, linking } from '../optional-programs';
import type { View } from '../passes';
import type * as RoadsModule from '../roads';
import type * as SurfacesModule from '../surfaces';
import type { Stand } from '../drawings/stand';
import type { TiltRead } from '../tilt-read';
import type * as TouchModule from '../touch';
import { lampsDay } from './day';
import { loadFire } from './fire';
import { lifeView } from './people';
import { loadScreens } from './screens';
import type { AtlasState } from './state';
import { loadStorm } from './storm';
import { loadFields, loadWater, loadWildlife } from './wild';

/** The simulation starts this long after the first tiles show, however busy the compiler still is. */
const LIFE_START_MS = 8000;

/** The parts that load after the first frame: streets, drawings and what answers a touch. */
export class ModulesState {
  /** The surfaces' module (surfaces.ts), fetched after the first full frame; the map draws without. */
  surfaces: typeof SurfacesModule | undefined;
  surfacesAsked = false;

  /** Its download is over, one way or the other. */
  surfacesLoaded = false;

  /** The road layer's module (roads.ts), which comes and goes with them. */
  roads: typeof RoadsModule | undefined;

  /** The ASCII drawings over the ground's characters (drawings.ts). */
  drawings: typeof DrawingsModule | undefined;

  /** What gives whoever moves their height (drawings/stand), once somebody has tilted the map. */
  stand: Stand | undefined;
  standAsked = false;

  /** What known buildings' walls look like, once somebody has tilted the map. */
  facades: readonly FacadeLook[] | undefined;
  facadesAsked = false;

  /** What each character shows, once buildings have leaned. */
  tiltRead: TiltRead | undefined;

  /** What answers a click on the map itself (touch.ts), and what of it is under way. */
  touch: typeof TouchModule | undefined;

  /** How many of their programs have linked, for the view. */
  drawingsLinked = 0;
  roadsSince: number | undefined;
  shadowsSince: number | undefined;

  /** When they first drew on this context, ms; they fade in from there. */
  surfacesSince: number | undefined;
}

/** Fetches what gives them their height, for the first map that leans; until then they are flat. */
export const standOf = (atlas: AtlasState): Stand | undefined => {
  const { modules } = atlas;
  if (!modules.standAsked) {
    modules.standAsked = true;
    import('../drawings/stand').then(
      (stand) => {
        modules.stand = stand;
        atlas.drawDirty = true;
      },
      // They are drawn from straight above.
      () => {},
    );
  }
  return modules.stand;
};

/** Fetches what known buildings' walls look like, for the first map that leans. */
export const facadesOf = (atlas: AtlasState): readonly FacadeLook[] | undefined => {
  const { modules, options } = atlas;
  if (!modules.facadesAsked && options.facades) {
    modules.facadesAsked = true;
    options.facades().then(
      (facades) => {
        modules.facades = facades;
        atlas.drawDirty = true;
      },
      // Their walls go by class and height, like all others.
      () => {},
    );
  }
  return modules.facades;
};

/** Whether this frame draws them. Off once the legend's focus on a class shows. */
export const surfacesShow = (atlas: AtlasState, v: View): boolean => {
  const { picture, people, answers, holds, mains, reads } = atlas;
  // They come after the first frame, while the full shaders compile: theirs are to be next.
  if (!picture.programs || (picture.programs.boot && atlas.readyMs === null)) return false;
  // Fetched even for a tier that goes without them: the drawings come with them, and nothing else
  // draws whoever moves.
  if (!atlas.modules.surfaces) {
    if (!atlas.modules.surfacesAsked) {
      atlas.modules.surfacesAsked = true;
      Promise.all([
        import('../surfaces'),
        import('../roads'),
        import('../drawings'),
        import('../touch'),
        import('../power'),
      ]).then(
        (modules) => {
          [
            atlas.modules.surfaces,
            atlas.modules.roads,
            atlas.modules.drawings,
            atlas.modules.touch,
          ] = modules;
          people.glide = new atlas.modules.touch.Glide();
          // Whom the pointer holds already stays there.
          people.glide.accept(lifeView(atlas), people.lifePause.time);
          answers.touches = new atlas.modules.touch.Touches();
          const belfries = atlas.options.cityLife?.sounds?.bells;
          if (belfries)
            answers.bells = new atlas.modules.touch.ChurchBells(
              belfries.places,
              {
                angelus: belfries.angelus,
                worship: atlas.options.cityLife?.schedules?.worship,
              },
              answers.feelAt,
            );
          answers.breaking = new atlas.modules.touch.Breaking();
          answers.strain = new atlas.modules.touch.Strain();
          atlas.parting.trees = new atlas.modules.touch.Parting();
          holds.hand = new atlas.modules.touch.Hand(holds.handMap);
          answers.gusts = new atlas.modules.touch.RollingGust();
          answers.lights = new atlas.modules.touch.TrafficLights();
          mains.power = new modules[4].Power();
          mains.power.dawn(lampsDay(atlas));
          mains.wave = new modules[4].LampWave({
            cue: (cue) => atlas.emit('cue', cue),
            feel: answers.feelAt,
            show: (glint) => answers.touches!.add([glint], performance.now()),
          });
          answers.clouds = new atlas.modules.touch.LittleClouds();
          answers.flashlight = new atlas.modules.touch.Flashlight();
          answers.fireflies = new atlas.modules.touch.Fireflies();
          answers.chickens = new atlas.modules.touch.Chickens(answers.feelAt, (shown) =>
            answers.touches!.add(shown, performance.now()),
          );
          reads.lookout = atlas.modules.drawings.createLookout((view) => {
            reads.mistShows = view.seen.includes('mist');
            atlas.emit('inviewchange', view);
          });
          // With the crowns of trees that have lost their leaves left out from here.
          atlas.modules.surfacesLoaded = atlas.drawDirty = atlas.pointer.cursorCrownDirty = true;
          loadWildlife(atlas);
          loadStorm(atlas);
          loadFire(atlas);
          loadFields(atlas);
          loadWater(atlas);
          loadScreens(atlas);
        },
        // Offline or a stale deploy: the cells alone still make the map.
        () => (atlas.modules.surfacesLoaded = true),
      );
    }
    return false;
  }
  return (
    !picture.programs.boot &&
    atlas.knobs.surfaces &&
    atlas.modules.surfaces.surfaceStrength(v.camera.zoom) > 0 &&
    !(isFocused(atlas.focus) && focusLinked(picture.programs))
  );
};

/**
 * Whether the still map has all it asked for, so the simulation may start: its worker would take
 * the cores that are compiling. After `LIFE_START_MS` it starts anyway.
 */
export const mapSettled = (atlas: AtlasState, now: number) => {
  const { picture } = atlas;
  return (
    !!picture.programs &&
    ((!picture.programs.boot &&
      atlas.modules.surfacesLoaded &&
      !picture.programs.waiting &&
      !linking(picture.programs)) ||
      now - (atlas.readyAt ?? now) >= LIFE_START_MS)
  );
};

/** Gets ready what a closer or farther view is drawn with, while this one is at rest; `all` of it once it has been for long. */
export const linkAhead = (
  { modules, picture, knobs, wild, screens, weather, gl }: AtlasState,
  all: boolean,
) => {
  if (!modules.drawings || !knobs.surfaces) return;
  // What is loaded by itself brings its own.
  const links = [
    modules.drawings.AHEAD,
    wild.fields?.ahead,
    wild.water?.ahead,
    wild.grounds.ahead,
    screens.all?.ahead,
    // From afar the streets don't ask for it, though it rains on them.
    (all || !!weather.wetness?.wet) && modules.drawings.WEATHER_AHEAD,
  ];
  for (const some of links) if (some && linkNext(gl, picture.programs!, some)) return;
};

/** Before anything else asks for a program, and with a frame for each that has linked. */
export const linkDrawings = (atlas: AtlasState) => {
  const { modules, picture } = atlas;
  if (!modules.drawings || !picture.programs) return;
  // For a map that opens in the rain; from its first frame on the ground says so (drawings/streets.ts).
  const { wetness } = atlas.weather;
  if (wetness) picture.programs.foul ??= wetness.rain > 0 || wetness.wet > 0;
  const streets = atlas.knobs.surfaces && modules.surfaces!.surfaceStrength(atlas.camera.zoom) > 0;
  const linked = modules.drawings.linkDrawings(atlas.gl, picture.programs, atlas.camera, streets);
  if (linked !== modules.drawingsLinked) atlas.drawDirty = true;
  modules.drawingsLinked = linked;
};
