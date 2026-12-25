/**
 * Dirt roads (the pack's `streets.unpaved`) from above, for the streets' shaders (streets.ts): bare
 * trodden earth between ragged edges, where the weeds come in and there is no kerb. Wheels have worn
 * a pair of tracks into it, one for each way where it is wide enough, pale and smooth; between them
 * lie stones and loose earth, and down the middle of a narrow one the grass still stands. Rain turns
 * it dark and stands brown in the tracks; the dry months make it pale with dust.
 *
 * Their strips say where they are (shaders/roads.ts), so all of it follows their bends.
 */
import { utilitySeed } from '@atlas/shared';
import { SKY } from '../../life/sky';
import { SCENE } from '../../scene';
import { float } from '../float';

const cells = (meters: number) => Math.round(SKY.wrap / meters);

export const DIRT = {
  /** How far the weeds come in over the edge of a wide one, m: from at least so much to at most. */
  frays: [-0.15, 0.75],
  /** How far apart the bays between them are, m. */
  bays: 3.4,
  /** Half the way between the wheels of whoever drives there, m. */
  gauge: 0.74,
  /** Half as wide as this, m, a road has a pair of tracks for each way. */
  wide: 2.1,
  /** From how much ground a character covers, m, a pair is too close together for two: one, then. */
  pairs: 0.95,
  /** How long a stretch is, m, that is worn as much as itself: tracks fade and come back. */
  worn: 9,
  /** How far beside its edge the weeds stand thick, m. */
  verge: 1.1,
  /** How much deeper water stands in the tracks, and how much less between them (life/puddles.ts). */
  holds: [0.19, 0],
  /** How much of the paved street that it comes to has some of it on, brought by the wheels. */
  carried: 0.4,
  /** Its colors in the sun: loose earth, darker and paler, a wheel's track, a stone, and the dust. */
  earth: [
    [0.6, 0.38, 0.2],
    [0.8, 0.53, 0.29],
  ],
  track: [0.96, 0.68, 0.38],
  stone: [0.78, 0.7, 0.6],
  dust: [1, 0.76, 0.48],
  /** The water on it, brown with what it has stirred up, and what the wet does to its own colors. */
  water: [0.76, 0.55, 0.33],
  mud: [0.6, 0.52, 0.47],
  /** What stands in the middle and at its edges: green, and what is left of that in the dust. */
  grass: [0.36, 0.52, 0.18],
} as const;

const vec = (color: readonly number[]) => `vec3(${color.map(float).join()})`;

/** Needs `strip`, `unpackInside` and `unpackDirt` (`placeGlsl`) before it. */
export const dirtAtGlsl = /* glsl */ `
// Half the width of the dirt road that is here or right beside, m; 0 where there is none, or a paved
// street that lies over it; road is what the strips have at that place.
float dirtOf(vec4 road, vec2 at) {
  if (road.r <= road.b + 0.002 || unpackInside(road.b) > 0.0) return 0.0;
  // Read texel by texel: between two of them another width is written.
  ivec2 all = textureSize(u_road, 0), px = ivec2(at / ${SCENE}.0);
  return unpackDirt(texelFetch(u_road, clamp(ivec2(px.x, all.y - 1 - px.y), ivec2(0), all - 1), 0).a);
}
`;

/** Needs `strip` as well: what stands on one (wet.ts). */
export const dirtWaterGlsl = /* glsl */ `
${dirtAtGlsl}
// How far past the nearest wheel track this is, m from the middle of the road, which is half_ wide.
float trackOff(float y, float half_, float meters) {
  if (half_ < ${float(DIRT.wide)}) return y - min(${float(DIRT.gauge)}, 0.55 * half_);
  float lane = 0.5 * half_;
  if (meters > ${float(DIRT.pairs)}) return y - lane;
  return y - (y < lane ? max(lane - ${float(DIRT.gauge)}, 0.5) : lane + ${float(DIRT.gauge)});
}
// How much deeper water stands there than on a paved street.
float dirtHolds(float y, float half_) {
  return mix(${DIRT.holds.map(float).join()}, smoothstep(0.15, 0.5, abs(trackOff(y, half_, 0.0))));
}
`;

/** Needs `cellHashGlsl` before it. */
export const dirtBandGlsl = /* glsl */ `
// A dirt road from so far that it is a band of characters, or a line of them: uneven, as the ground is.
vec3 dirtBand(ivec2 at, float wet, float dusty) {
  vec3 ink = mix(${vec(DIRT.earth[0])}, ${vec(DIRT.earth[1])}, float(cellHash(at + 700) & 255u) / 255.0) * 1.3;
  return mix(ink, ${vec(DIRT.dust)} * 0.85, 0.45 * dusty) * mix(vec3(1.0), ${vec(DIRT.mud)}, wet);
}
`;

/** Needs `skyNoiseGlsl`, `cellHashGlsl`, `strawGlsl`, `placeGlsl` and `dirtWaterGlsl` before it. */
export const dirtGlsl = /* glsl */ `
${dirtBandGlsl}
// How far the weeds come in over its edge here, m: less where it is narrow, or they would close it.
float frayed(vec2 meters, float half_) {
  float room = min(1.0, half_ / ${float(DIRT.wide)});
  return room * room * mix(${DIRT.frays.map(float).join()}, skyNoise(meters, ${cells(DIRT.bays)}, ${utilitySeed('dirt:bays')}u));
}
const vec3 DIRT_WATER = ${vec(DIRT.water)};
// Whether the weeds beside it stand thick here, so far inside its ragged edge, m.
bool dirtVerge(float side) { return side <= 0.0 && side > ${float(-DIRT.verge)}; }
// What the wheels have brought from it onto the asphalt.
vec3 dirtCarried(vec3 ink, vec4 road, float dice) {
  return road.r > road.b + 0.002 && dice < ${float(DIRT.carried)} ? ${vec(DIRT.earth[1])} * 1.1 * max(ink.r, max(ink.g, ink.b)) : ink;
}
float trackWorn(vec2 meters) { return skyNoise(meters, ${cells(DIRT.worn)}, ${utilitySeed('dirt:worn')}u); }
// Half a road is y m from its middle, and side m from its ragged edge. Its character, and its ink.
int dirtPart(ivec2 at, vec2 meters, float y, float side, float half_, vec2 n, float wet, float dusty, float straw, out vec3 ink) {
  uint h = cellHash(at + 700);
  float dice = float(h & 1023u) / 1023.0, tone = float(h >> 10 & 255u) / 255.0, more = float(h >> 18 & 255u) / 255.0;
  float wide = u_box.x / u_perMeter, pace = max(abs(n.x) * u_box.x, abs(n.y) * u_box.y);
  float worn = trackWorn(meters), off = trackOff(y, half_, pace / u_perMeter);
  int track = half_ > 0.6 ? stroke(-off * u_perMeter, n) : -1;
  ink = mix(${vec(DIRT.earth[0])}, ${vec(DIRT.earth[1])}, 0.55 * tone + 0.45 * worn);
  int glyph;
  vec3 green = strawed(${vec(DIRT.grass)} * (0.75 + 0.4 * tone), straw);
  // The grass in the middle of a narrow one, that no wheel touches, and at its edges.
  bool middle_ = y < (half_ < ${float(DIRT.wide)} ? 0.3 : 0.2) + 0.5 * wide * step(0.5, tone) && track < 0;
  if ((middle_ && more < (half_ < ${float(DIRT.wide)} ? 0.85 : 0.3) - 0.3 * worn) || side < 0.55 * more - 0.1) {
    glyph = dice < 0.34 ? '"' : dice < 0.62 ? ',' : dice < 0.82 ? ''' : ';';
    ink = green;
  } else if (track >= 0 && more < 0.6 + 0.6 * worn) {
    // Beaten smooth: a line where it is deep, and a few grains where it has filled up again.
    glyph = dice < 0.35 + 0.65 * worn ? track : ':';
    ink = ${vec(DIRT.track)} * (0.82 + 0.18 * tone);
  } else {
    glyph = dice < 0.36 ? '.' : dice < 0.62 ? ':' : dice < 0.76 ? ',' : dice < 0.85 ? ''' : dice < 0.91 ? ';' : ' ';
    if (more > 0.975 && wide < 0.9) {
      glyph = 'o';
      ink = ${vec(DIRT.stone)} * (0.7 + 0.4 * tone);
    }
  }
  ink = mix(ink, ${vec(DIRT.dust)} * max(ink.r, max(ink.g, ink.b)) * 1.08, 0.6 * dusty);
  ink *= mix(vec3(1.0), ${vec(DIRT.mud)}, wet);
  return glyph;
}
`;
