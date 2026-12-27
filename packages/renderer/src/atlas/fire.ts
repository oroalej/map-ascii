import type { AllFires, breathing, packFire } from '../fire';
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
  /** The house fires, and what shows of them (fire/all.ts). */
  fires: AllFires | undefined;

  /** How they light the street by night, and as they last did. */
  firelight: { breathing: typeof breathing; packFire: typeof packFire } | undefined;
  shining: readonly FireLight[] = [];
  fireTouches: readonly LiveTouch[] = [];
}

export const loadFire = (atlas: AtlasState) =>
  void import('../fire').then(
    (fire) => {
      const known = (id: string) => atlas.source.featureById(id);
      atlas.fire.fires = new fire.AllFires({
        seed: atlas.sky.seed,
        houses: (bounds) => fire.housesIn(streetsAround(atlas), bounds, known),
        under: (at, reach) => fire.clickedHouse(streetsAround(atlas), at, reach, known),
        stir: (touch) => atlas.answers.touches?.add([touch], performance.now()),
        broke: (did, [lng, lat]) => {
          atlas.emit('interact', { kind: 'fire', did, lng, lat });
          feelAt(atlas, [lng, lat], ['scared'], 24, 3);
        },
      });
      atlas.fire.firelight = fire;
      atlas.drawDirty = true;
    },
    // No house burns, and that is fine.
    () => {},
  );

/** The wind that a fire goes by. */
export const fanning = (atlas: AtlasState, at: number) =>
  atlas.reducedMotion ? undefined : worldWind(atlas, (at - atlas.start) / 1000);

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
    bursts: atlas.answers.showers,
    wind: fanning(atlas, at),
    receipts: lifeView(atlas)?.fires,
  });
