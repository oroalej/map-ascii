/**
 * A large field that tractors work, from straight above (grounds/tilled/): dark wet furrows where one
 * has just plowed, fine pale earth behind the harrow, and rows of cuttings behind whoever plants, each
 * up to where its tractor is (lands.ts `Tilth`). Round it lies the edge that they turn on.
 */
import { TILL } from '../../grounds/tilled/lands';
import { letters } from '../drawings';
import { soilGlsl } from '../drawings/soil';
import { float } from '../float';
import { litGlsl, sheetGlsl, startGlsl } from './sheet';
export { sheetVertex as tilledVertex } from './sheet';

export const TILLED_LOOK = {
  /** Up to how much ground a character covers, m, there is any of it, and single plants. */
  far: 9,
  plants: 1.1,
  /** How far apart furrows and rows are up close, m: twice as far each time there is no room for them. */
  apart: 0.8,
} as const;
/** The earth where the pack does not say what color it has. */
const RED = [0.66, 0.33, 0.21] as const;

export const tilledFragment = letters(/* glsl */ `${sheetGlsl}${soilGlsl}
uniform vec2 u_middle;         // the field's middle on the ground, m
uniform vec2 u_along;          // a meter along its strips
uniform float u_first;         // where the strips begin across it, m
uniform vec4 u_lands[3];       // the first strip of each land, how many it has, how many of them are done, and how far the next is, m
uniform vec3 u_looks[3];       // which way its tractor goes there; what the land was before, and what it makes of it
uniform float u_wet;           // 0-1: how wet the earth is
// The character of a line that runs that way.
int lies(vec2 way, int flat_, int up) {
  vec2 cells = abs(way) / u_box;
  if (cells.y < 0.42 * cells.x) return flat_;
  if (cells.x < 0.42 * cells.y) return up;
  return way.x * way.y < 0.0 ? '/' : '\\';
}
void main() {
${startGlsl}  uint edgy = cellHash(site() + 311);
  if (edge.r < 1.6 * diceOf(edgy, 8)) discard;
${litGlsl}  vec2 off = on - u_middle, across = vec2(-u_along.y, u_along.x);
  float u = dot(off, u_along), v = dot(off, across) - u_first;
  float strip = floor(v / ${float(TILL.strip)});
  // What was done to it last.
  int stage = int(u_looks[0].y);
  bool fresh = false;
  for (int i = 0; i < 3; i++) {
    float k = strip - u_lands[i].x;
    if (k < 0.0 || k >= u_lands[i].y) continue;
    bool done = k < u_lands[i].z || (k == u_lands[i].z && (u - u_lands[i].w) * u_looks[i].x < 0.0);
    stage = int(done ? u_looks[i].z : u_looks[i].y);
    fresh = done && u_lands[i].z - k < 3.0;
  }
  bool rim = edge.r < ${float(TILL.headland - 1.5)};
  float speck = diceOf(hash, 16), other = diceOf(hash, 24);
  // As many meters across the strips as a character takes: each line of them is one of furrows.
  vec2 cell = u_box / u_perMeter;
  float thick = max(abs(across.x) * cell.x, abs(across.y) * cell.y);
  float along = floor(u / max(abs(u_along.x) * cell.x, abs(u_along.y) * cell.y));
  float gap = ${float(TILLED_LOOK.apart)} * exp2(max(0.0, ceil(log2(1.9 * thick / ${float(TILLED_LOOK.apart)}))));
  int line = stroke((mod(v, gap) - 0.5 * gap) * u_perMeter, across);
  bool ridge = line >= 0;
  vec3 soil = u_soils[1].r > 0.0 ? u_soils[1] : vec3(${RED.map(float).join(', ')});
  soil /= max(soil.r, 0.01);
  // Broad stains, where the ground holds more water.
  float stain = 0.88 + 0.24 * float(cellHash(ivec2(floor((off + 4096.0) / vec2(17.0, 11.0)))) & 255u) / 255.0;
  int glyph;
  vec3 ink;
  if (rim) {
    // Driven over again and again as they turn, with grass at its very edge.
    bool weed = edge.r < 3.0 + 4.0 * speck && dice < 0.45;
    glyph = weed ? (dice < 0.2 ? '"' : ',') : dice < 0.3 ? ':' : dice < 0.55 ? '.' : dice < 0.7 ? lies(across, '-', '|') : ' ';
    ink = weed ? vec3(0.44, 0.66, 0.26) : mix(soil, vec3(0.9, 0.72, 0.52), 0.3) * 0.72;
  } else if (stage == 0) {
    // Turned over, clod beside clod: the wet side of a furrow is the darker one.
    glyph = ridge ? line : dice < 0.26 ? '%' : dice < 0.5 ? ':' : dice < 0.66 ? ',' : ' ';
    ink = soil * vec3(1.0, 0.74, 0.68) * (ridge ? 1.12 : 0.66) * (fresh ? 0.82 : 1.0);
  } else if (stage == 1) {
    // Broken up fine and drawn level, with the marks of the harrow's teeth.
    glyph = ridge && dice < 0.5 ? line : dice < 0.62 ? ':' : dice < 0.86 ? ';' : '~';
    ink = mix(soil, vec3(1.0, 0.7, 0.44), 0.45) * (ridge ? 1.25 : 1.0);
  } else {
    // Cuttings of cane in rows, with their first leaves.
    bool plant = ridge && (wide > ${float(TILLED_LOOK.plants)} ? other < 0.62 : mod(along, 3.0) < 2.0);
    glyph = plant ? (dice < 0.4 ? '"' : dice < 0.7 ? 'v' : ''') : ridge ? line : dice < 0.24 ? ':' : dice < 0.5 ? '.' : ' ';
    ink = plant ? mix(vec3(0.5, 0.86, 0.3), vec3(0.78, 0.9, 0.42), speck) : mix(soil, vec3(1.0, 0.7, 0.44), 0.25) * 0.86;
  }
  ink *= tone * (0.9 + 0.2 * speck) * stain * (1.0 - 0.38 * u_wet);
  put(glyph, quiet(ink, 8.0), seen);
}
`);
