/**
 * A street that is rebuilt while traffic goes on (grounds/rebuilt/), from straight above: the lane along
 * the curb dug open for the cables, the pavement torn up behind it, and what is finished: a curb, a lane
 * for bicycles, tiles with a yellow line for whoever feels their way along, and young trees.
 */
import { REBUILD } from '../../life/rebuilding/plan';
import { letters } from '../drawings';
import { float } from '../float';
import { laidGlsl, ribbonGlsl } from './ribbon';
export { ribbonVertex as rebuiltVertex } from './ribbon';

export const REBUILT_LOOK = {
  /** Up to how much ground a character covers, m, one sees any of it, and its lines. */
  far: 6,
  lines: 0.75,
  /** How many streets that come in it knows of. */
  mouths: 16,
  /** The trench, m from the curb; and the board walk over what is torn up beside it. */
  trench: [-2.8, -0.9],
  walk: [0.1, 1.4],
  /** Behind the curb: the lane for bicycles, where there is so much room for it, and the yellow line, m. */
  bikes: [0.3, 1.5],
  room: 2.7,
  tactile: [2, 0.95],
  /** A tree every so many m, so far behind the curb, and how large its crown is, m. */
  trees: { every: 8, at: 0.95, crown: [0.85, 1.35] },
  /** A lamp every so many m, and how far it shines, m. */
  lamps: { every: 24, at: 0.35, shines: 8 },
} as const;
const { trench, walk, bikes, trees, lamps } = REBUILT_LOOK;

export const rebuiltFragment = letters(/* glsl */ `${ribbonGlsl}
uniform float u_half;          // half as wide as it is from curb to curb, m
uniform float u_done;          // all that is nearer than that is finished, m
uniform float u_front;         // where they dig, m
uniform vec2 u_block;          // from where to where its outer lanes are closed, m
uniform vec3 u_mouths[${REBUILT_LOOK.mouths}]; // where others come in, on which side, and half as wide as each is
vec3 earth(float dice, float other, out int glyph) {
  glyph = dice < 0.3 ? ':' : dice < 0.52 ? ';' : dice < 0.7 ? '.' : dice < 0.82 ? ',' : dice < 0.88 ? 'o' : ' ';
  return mix(vec3(0.7, 0.46, 0.3), vec3(0.56, 0.36, 0.24), other);
}
void main() {
  float along = v_way.x, side = sign(v_way.y), off = abs(v_way.y) - u_half;
  float room = side < 0.0 ? v_room.x : v_room.y;
  bool done = along < u_done, open_ = along > u_block.x + 3.0 && along < u_block.y - 3.0;
  float past = u_front - along;
  if (off > room || off < -${float(REBUILD.lane)} || (!done && !open_)) discard;
  if (off < 0.0 ? !open_ : !done && past < 0.0) discard;
  // The lamp near by, if there is one: not where somebody comes in, nor without room for it.
  float lamp = nearest(along, ${float(lamps.every)});
  bool lamped = room >= ${float(2 * lamps.at)} && lamp < u_done - 2.0;
  for (int i = 0; i < ${REBUILT_LOOK.mouths}; i++) {
    vec3 mouth = u_mouths[i];
    if (mouth.z > 0.0 && mouth.y == side && abs(along - mouth.x) < mouth.z + 1.6) discard;
    if (mouth.z > 0.0 && mouth.y == side && abs(lamp - mouth.x) < mouth.z + 1.6) lamped = false;
  }
${laidGlsl}  if (off > 0.0 && d > 0.0) discard;
  bool lines = wide < ${float(REBUILT_LOOK.lines)};
  int glyph = -1;
  vec3 ink;
  if (off < 0.0) {
    // The lane along the curb: marked where they cut next, open, filled again, and paved.
    float in_ = off - ${float(trench[0])}, width = ${float(trench[1] - trench[0])};
    bool inside_ = in_ > 0.0 && in_ < width;
    int rim = lines ? max(alongAt(side * (u_half + ${float(trench[0])})), alongAt(side * (u_half + ${float(trench[1])}))) : -1;
    if (past < 0.0) {
      if (rim < 0 || mod(along, 3.0) > 1.6) discard;
      glyph = rim;
      ink = vec3(1.0, 0.82, 0.25);
    } else if (past < ${float(REBUILD.fills)}) {
      bool ducts = past > ${float(REBUILD.ducts)};
      if (rim >= 0) {
        glyph = dice < 0.4 ? '%' : '#';
        ink = vec3(0.6, 0.56, 0.52);
      } else if (inside_) {
        // Ducts side by side, orange with a red one among them; and couplings where one goes on in the next.
        int row = int(floor(in_ / max(0.32, reach.y)));
        float joint = nearest(along + float(row) * 1.7, 6.0) - along - float(row) * 1.7;
        glyph = !ducts ? (u_wet > 0.35 && other < 0.6 ? '~' : dice < 0.3 ? '.' : dice < 0.4 ? ':' : ' ') : abs(joint) < 0.6 * reach.x ? '#' : lines ? '=' : '-';
        ink = ducts ? ((row & 3) == 2 ? vec3(0.95, 0.24, 0.16) : vec3(1.0, 0.52, 0.12)) : glyph == '~' ? vec3(0.5, 0.46, 0.4) : vec3(0.5, 0.32, 0.2);
      } else if (off > ${float(trench[1] + 0.1)}) {
        // What came out of it, in a long heap.
        glyph = dice < 0.4 ? '%' : dice < 0.75 ? '&' : dice < 0.92 ? ':' : 'o';
        ink = mix(vec3(0.66, 0.44, 0.28), vec3(0.82, 0.58, 0.38), smoothstep(0.0, 0.5, -off)) * (0.8 + 0.4 * other);
      } else {
        // Dirt that fell off the shovels.
        if (dice > 0.24) discard;
        glyph = dice < 0.12 ? '.' : ',';
        ink = vec3(0.6, 0.42, 0.28);
      }
    } else if (inside_) {
      bool paved = past > ${float(REBUILD.paves)};
      glyph = paved ? (dice < 0.6 ? '.' : ' ') : dice < 0.4 ? ':' : dice < 0.7 ? '.' : dice < 0.85 ? 'o' : ';';
      ink = paved ? vec3(0.36, 0.37, 0.4) : vec3(0.72, 0.68, 0.6);
    } else discard;
  } else if (!done && past < ${float(REBUILD.paves)}) {
    // The pavement torn up, with boards for whoever walks there; and sand where the tiles come.
    if (past < ${float(REBUILD.fills)} && off > ${float(walk[0])} && off < min(room, ${float(walk[1])})) {
      int plank = lines ? acrossAt(nearest(along, max(0.6, 2.0 * reach.x))) : -1;
      glyph = plank >= 0 ? plank : '=';
      ink = vec3(0.84, 0.64, 0.42) * (plank >= 0 ? 0.6 : 1.0);
    } else if (past < ${float(REBUILD.fills)}) ink = earth(dice, other, glyph);
    else {
      glyph = dice < 0.55 ? ':' : dice < 0.85 ? '.' : ',';
      ink = vec3(0.86, 0.74, 0.5);
    }
  } else {
    // Finished.
    bool wide_ = room >= ${float(REBUILT_LOOK.room)};
    int curb = alongAt(side * u_half);
    int felt = lines ? alongAt(side * (u_half + (wide_ ? ${float(REBUILT_LOOK.tactile[0])} : ${float(REBUILT_LOOK.tactile[1])}))) : -1;
    if (curb >= 0) {
      glyph = curb;
      ink = vec3(0.92, 0.92, 0.88);
    } else if (felt >= 0) {
      glyph = ':';
      ink = vec3(1.0, 0.84, 0.22);
    } else if (wide_ && off > ${float(bikes[0])} && off < ${float(bikes[1])}) {
      int edge = lines ? alongAt(side * (u_half + ${float(bikes[1] - 0.05)})) : -1;
      glyph = edge >= 0 ? edge : dice < 0.7 ? '.' : ' ';
      ink = edge >= 0 ? vec3(0.88) : vec3(0.36, 0.56, 0.5);
    } else {
      ivec2 tile = site();
      bool odd = ((tile.x >> 1) + tile.y & 1) == 0;
      glyph = lines ? (odd ? '=' : ':') : ':';
      ink = odd ? vec3(0.84, 0.72, 0.6) : vec3(0.72, 0.64, 0.56);
    }
    // Young trees between the lamps.
    float tree = nearest(along, ${float(trees.every)});
    uint own = cellHash(ivec2(int(tree) + 700, int(side) + 31));
    float crown = mix(${trees.crown.map(float).join()}, diceOf(own, 0));
    vec2 from = vec2(along - tree, off - ${float(trees.at)});
    if (abs(tree - lamp) > 2.0 && room > 1.1 && tree < u_done - 2.0) {
      float far = length(from) / max(crown, 0.55 * max(reach.x, reach.y));
      if (far < 1.0) {
        // The light comes from the upper left.
        vec2 there = (from.x * on_ + from.y * side * right_) / crown;
        float lit = 0.85 - 0.3 * dot(there, vec2(0.7));
        glyph = dice < 0.4 ? '&' : dice < 0.7 ? '%' : dice < 0.88 ? '*' : '"';
        ink = mix(vec3(0.34, 0.62, 0.22), vec3(0.5, 0.74, 0.28), diceOf(own, 8)) * lit * (0.8 + 0.4 * other);
      }
    }
  }
  ink = sunned(ink * (1.0 - 0.25 * u_wet), sun, mix(5.0, 3.6, u_lamps)) * tone;
  // The new lamps shine as far as this, white.
  if (lamped && u_lamps > 0.0)
    ink += u_lamps * ink * vec3(0.9, 0.97, 1.05) * 1.1 * (1.0 - smoothstep(0.0, ${float(lamps.shines)}, length(vec2(along - lamp, off - ${float(lamps.at)}))));
  put(glyph, glyph == ' ' ? vec3(0.0) : ink, seen);
}
`);
