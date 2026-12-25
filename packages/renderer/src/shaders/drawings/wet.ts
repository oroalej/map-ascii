/**
 * How wet the ground is, character by character, for all that is drawn from it: the ground itself
 * (streets.ts), the lights in it (streaks.ts) and the steam off it (steam.ts), so they agree.
 */
import { FITS } from '../../characters';
import { showerGlsl } from '../../life/cloudburst';
import { DAMP, dampGlsl } from '../../life/damp';
import { SHADE } from '../../life/moss';
import { puddleGlsl } from '../../life/puddles';
import { SCENE } from '../../scene';
import { float } from '../float';
import { dirtWaterGlsl } from './dirt';
import { shelterGlsl } from './shelter';

/** Needs `placeGlsl`, `cellHashGlsl` and `skyNoiseGlsl` before it, and `u_rain` and `u_wet`. */
export const waterGlsl = /* glsl */ `
${puddleGlsl}${dampGlsl}${showerGlsl}${shelterGlsl}${dirtWaterGlsl}
// Where waterAt was asked last: how hard it rains and how wet the streets are there, 0-1; whether
// there would be a film if no tires had dried it, 1 or 0; and how much of the rain has reached it;
// and how much wetter it still is than in the sun.
float raining = 0.0, soaking = 0.0, untracked = 0.0, open = 1.0, shaded = 0.0;
// How deep a puddle stands on paved ground here, none from 0 down, and whether there is a film of
// water at least, 1 or 0; d px inside a street (0 or less beside it).
vec2 waterAt(vec2 at, vec2 meters, float d) {
  float soaked = soakedAt(at), size = u_box.x / u_perMeter;
  raining = max(u_rain, showerAt(at));
  soaking = max(u_wet, soaked);
  untracked = shaded = 0.0;
  if (soaking <= 0.001) return vec2(-1.0, 0.0);
  open = openAt(at);
  raining *= open;
  if (open <= 0.0) return vec2(-1.0, 0.0);
  // Out of the sun it dries last; but it gets wet no sooner there.
  float wet = soaking * open, deep = raining < ${float(SHADE.rain)} ? shadeAt(at) * (1.0 - raining / ${float(SHADE.rain)}) : 0.0;
  // That goes for the film alone: the puddles are where wheels splash and the legend looks for them.
  float film = shadedWet(wet, deep);
  shaded = film - wet;
  float hollow = hollowAt(meters);
  // Under a little cloud it stands higher, or a round between two hollows would stay dry; and there
  // is less where a street is a band, which puddles would cut to pieces.
  vec4 road = strip(at);
  // A dirt road has no kerb that it runs to, but tracks; and it is mud, not a film on asphalt.
  float dirt = d > 0.0 ? dirtOf(road, at) : 0.0;
  float puddle = puddleIn(hollow, d > 0.0 && dirt == 0.0 ? d / u_perMeter : 1.0, wet) + 0.08 * soaked * open - (size > ${float(FITS.kerbs)} ? 0.05 : 0.0);
  if (dirt > 0.0) puddle += dirtHolds(dirt - ${SCENE}.0 * unpackInside(road.r) / u_perMeter, dirt);
  if (puddle > 0.0) {
    untracked = 1.0;
    return vec2(puddle, 1.0);
  }
  if (dirt > 0.0) return vec2(puddle, 0.0);
  float lane = d > 0.0 ? ${float(DAMP.reach)} * (1.0 - road.g) : ${float(DAMP.reach)};
  // A spot that is half dry is one or the other, character by character.
  uint drop = cellHash(site() + ivec2(877, 311));
  float dice = float(drop & 255u) / 256.0, spot = float(drop >> 8u & 255u) / 256.0;
  untracked = dampIn(hollow, ${float(DAMP.reach)}, film, size, raining, dice) > spot ? 1.0 : 0.0;
  return vec2(puddle, dampIn(hollow, lane, film, size, raining, dice) > spot ? 1.0 : 0.0);
}
`;
