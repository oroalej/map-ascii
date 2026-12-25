import type { breathing, Fires, FireSight, packFire } from '../fire';
import type { FireLight } from '../fire/blaze';
import type { LiveTouch } from '../touch/touches';
import { feelAt } from './answers';
import { streetsAround } from './mains';
import { lifeView } from './people';
import { type AtlasState, lifeActive, lifeRunning } from './state';
import { stormsHere } from './storm';
import { viewBounds } from './view';
import { currentRain, storming, worldWind } from './weather';

/** House fires and their light. */
export class FireState {
  /** The house fires (fire/fires.ts), what shows of them, and whether the visitor asked for one before they were loaded. */
  fires: Fires | undefined;
  fireSight: FireSight | undefined;
  fireWished = false;

  /** How it lights the street by night, and as it last did. */
  firelight: { breathing: typeof breathing; packFire: typeof packFire } | undefined;
  shining: FireLight | undefined;
  fireTouches: readonly LiveTouch[] = [];
}

export const loadFire = (atlas: AtlasState) =>
  void import('../fire').then(
    (fire) => {
      atlas.fire.fires = new fire.Fires({
        seed: atlas.sky.seed,
        houses: (bounds) =>
          fire.housesIn(streetsAround(atlas), bounds, (id) => atlas.source.featureById(id)),
        report: (burning) => atlas.emit('firechange', burning),
        stir: (touch) => atlas.answers.touches?.add([touch], performance.now()),
        broke: (did, [lng, lat]) => {
          atlas.emit('interact', { kind: 'fire', did, lng, lat });
          feelAt(atlas, [lng, lat], ['scared'], 24, 3);
        },
      });
      atlas.fire.fireSight = new fire.FireSight(atlas.fire.fires);
      atlas.fire.firelight = fire;
      if (atlas.fire.fireWished)
        atlas.fire.fires.start({
          camera: atlas.camera,
          lively: lifeActive(atlas) && stormsHere(atlas),
        });
      atlas.drawDirty = true;
    },
    // No house burns, and that is fine.
    () => {},
  );

export const stepFires = (atlas: AtlasState, at: number) =>
  atlas.fire.fires?.step({
    time: atlas.people.lifePause.time,
    camera: atlas.camera,
    bounds: viewBounds(atlas),
    lively: lifeActive(atlas) && stormsHere(atlas),
    open: lifeRunning(atlas) && !atlas.travel.flight,
    quiet:
      !atlas.people.drawnLife?.procession &&
      !storming(atlas) &&
      !atlas.people.lifeAgents.some(({ wreck }) => wreck),
    rain: currentRain(atlas),
    wind: atlas.reducedMotion ? undefined : worldWind(atlas, (at - atlas.start) / 1000),
    receipt: lifeView(atlas)?.fire,
  });
