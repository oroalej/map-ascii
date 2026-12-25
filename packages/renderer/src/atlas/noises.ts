import { fireworkBursts } from '../surroundings';
import { rollingIn } from '../life/lightning';
import type { Noise } from '../life/noise';
import type { VisibleAgent } from '../life/simulate';
import type { AtlasState } from './state';
import { inPast } from './timeline';
import { groundAt, viewBounds } from './view';
import { thundering } from './weather';

/** So many of them wait at most for the simulation's next step. */
const MOST = 6;

/** What has just banged in or near the view, for the animals here and for the simulation's next step. */
export const listen = (atlas: AtlasState, agents: readonly VisibleAgent[]): readonly Noise[] => {
  const { wild, people, picture, day, events } = atlas;
  const fireworks = day.season?.fireworks && picture.programs?.fireworks;
  const { width, height } = atlas.canvas;
  const strike = thundering(atlas);
  const heard = wild.wildlife!.listening.hear({
    bounds: viewBounds(atlas),
    strike: rollingIn(strike) === undefined ? undefined : strike,
    shells: fireworks
      ? fireworkBursts(fireworks.shells, fireworks.display.flights, width, height)
          .filter(({ x, y }) => Math.abs(x) < 1.5 && Math.abs(y) < 1.5)
          .map(({ id, x, y }) => ({
            id,
            at: groundAt(atlas, [
              ((x + 1) * width) / 2 / atlas.dpr,
              ((y + 1) * height) / 2 / atlas.dpr,
            ]),
          }))
      : [],
    rockets: (events.festive?.sounds ?? []).flatMap(({ of, id, lng, lat }) =>
      of === 'new-year-burst' && id !== undefined ? [{ id, at: [lng, lat] as const }] : [],
    ),
    trains: people.drawnLife?.horns ?? [],
    agents,
  });
  // Nobody in the simulation is there in a past year to hear it.
  if (heard.length && !inPast(atlas)) people.noises = [...people.noises, ...heard].slice(-MOST);
  return heard;
};
