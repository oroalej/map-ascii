/** `FieldLay` (lay.ts) as the ground's shader has it: the same sums, over what `drawing.ts` sends it. */
import { ARC_SLACK, LAY, type LayArc } from '@atlas/shared';
import { float } from '../shaders/float';
import { ACROSS, PATCH } from './plots';
import { BLOCK, LEFT, LONG, NEAR, ROUND, ROWS, type FieldLay } from './lay';

/** Texels to an arc, and how many arcs side by side. */
export const ARCS = { texels: 3, across: 256 } as const;
/** Texels to a square, for the arcs near it; one with this in its first has no farmland. */
export const SQUARES = { texels: NEAR.arcs / 4, bare: 65535 } as const;

/** What an area of long farms has where an arc has its `cap`. */
const AREA = 2;

/**
 * What the arcs' texels hold: where one is and which way it goes, how it bends, and its line. After them
 * come the areas: where one starts and which way it runs, how far it reaches, and its blocks.
 */
export function packArcs({ arcs, areas, lines }: FieldLay): { texels: Float32Array; rows: number } {
  const rows = Math.max(1, Math.ceil((arcs.length + areas.length) / ARCS.across));
  const texels = new Float32Array(rows * ARCS.across * ARCS.texels * 4);
  arcs.forEach(({ x, y, heading, bend, since, cap, line }: LayArc, i) => {
    const { slot, first, cols, phase } = lines[line]!;
    texels.set(
      [
        x,
        y,
        Math.cos(heading),
        Math.sin(heading),
        bend,
        since,
        cap,
        line,
        slot,
        first,
        cols,
        phase,
      ],
      i * ARCS.texels * 4,
    );
  });
  areas.forEach(({ x, y, cos, sin, long, wide, slot, cols }, i) => {
    const at = (arcs.length + i) * ARCS.texels * 4;
    texels.set([x, y, cos, sin, long, wide, AREA, -1, slot, 0, cols, 0], at);
  });
  return { texels, rows };
}

export const layGlsl = /* glsl */ `
uniform highp sampler2D u_arcs;
uniform highp usampler2D u_near;
uniform vec4 u_lay;            // the squares' corner, m, and how many there are; none: it all lies straight
uniform vec2 u_ground;         // the first cell's place on the ground, m, not wrapped
vec4 arcTexel(int arc, int part) {
  return texelFetch(u_arcs, ivec2((arc % ${ARCS.across}) * ${ARCS.texels} + part, arc / ${ARCS.across}), 0);
}
// Where a place is along an arc's line, how far to its right, and how far off: twin of onArc (shared/lay.ts).
bool onArc(vec4 from, vec4 bends, vec2 at, out vec3 on) {
  vec2 to = at - from.xy;
  float u = dot(to, from.zw), v = to.y * from.z - to.x * from.w;
  if (bends.z != 0.0) {
    on = vec3(bends.y + u, v, length(to));
    return u * bends.z >= -${float(ARC_SLACK)};
  }
  float inner = 1.0 - bends.x * v;
  if (inner <= 0.0) return false;
  float along = abs(bends.x) < 1e-6 ? u : atan(bends.x * u, inner) / bends.x;
  float across = (2.0 * v - bends.x * (u * u + v * v)) / (1.0 + length(vec2(inner, bends.x * u)));
  on = vec3(bends.y + along, across, abs(across));
  return along >= -${float(ARC_SLACK)} && along <= ${float(LAY.arc + ARC_SLACK)};
}
struct Lies {
  vec2 p;        // where in its block, m
  ivec2 patch_;  // its block's texels
  vec2 along;    // which way the line goes there, and away from it
  vec2 away;
  float stretch; // how much ground there is to a meter of the line
  float seam;    // how far the next line's fields are, m, and across which way
  vec2 across;
  float long_;   // how long its block is, m
};
ivec2 slotAt(int slot) { return ivec2((slot % ${ACROSS}) * ${PATCH.cols}, (slot / ${ACROSS}) * ${PATCH.rows}); }
Lies straight(vec2 at) {
  vec2 block = floor(at / ${float(BLOCK)});
  ivec2 place = ivec2(block - floor(block / ${float(ROUND)}) * ${float(ROUND)});
  return Lies(at - block * ${float(BLOCK)}, slotAt(place.y * ${ROUND} + place.x), vec2(1, 0), vec2(0, 1), 1.0, 1e6, vec2(1, 0), ${float(BLOCK)});
}
// Which way is straight away from an arc's nearest point.
vec2 awayFrom(vec4 from, vec4 bends, vec3 on, vec2 at) {
  if (bends.z != 0.0) return on.z > 0.0 ? (at - from.xy) / on.z : from.zw;
  float turn = bends.x * (on.x - bends.y);
  return vec2(-from.w * cos(turn) - from.z * sin(turn), from.z * cos(turn) - from.w * sin(turn)) * (on.y < 0.0 ? -1.0 : 1.0);
}
bool layAt(vec2 at, out Lies lies) {
  if (u_lay.z == 0.0) { lies = straight(at); return true; }
  ivec2 square = ivec2(floor((at - u_lay.xy) / ${float(LAY.square)}));
  if (any(lessThan(square, ivec2(0))) || any(greaterThanEqual(square, ivec2(u_lay.zw)))) return false;
  uint near[${NEAR.arcs}];
  for (int i = 0; i < ${SQUARES.texels}; i++) {
    uvec4 four = texelFetch(u_near, ivec2(square.x * ${SQUARES.texels} + i, square.y), 0);
    for (int j = 0; j < 4; j++) near[i * 4 + j] = four[j];
  }
  if (near[0] == ${SQUARES.bare}u) return false;
  lies.long_ = ${float(BLOCK)};
  // The long farms: a place in their area lies there, whatever line is near, and one outside of it
  // has the dike at its edge.
  int first = 0;
  float rim = 1e6;
  vec2 rimAcross = vec2(1, 0);
  for (; first < ${NEAR.arcs} && near[first] != 0u; first++) {
    int area = int(near[first]) - 1;
    vec4 reach = arcTexel(area, 1);
    if (reach.z != ${float(AREA)}) break;
    vec4 from = arcTexel(area, 0);
    vec2 to = at - from.xy, land = vec2(dot(to, from.zw), to.y * from.z - to.x * from.w);
    vec2 room = min(land, reach.xy - land);
    float off = min(room.x, room.y);
    vec2 away = vec2(-from.w, from.z), way = room.x < room.y ? from.zw : away;
    if (off < 0.0) {
      if (-off < rim) { rim = -off; rimAcross = way; }
      continue;
    }
    vec4 blocks = arcTexel(area, 2);
    vec2 size = vec2(${float(LONG)}, ${float(BLOCK)}), block = floor(land / size);
    ivec2 slot = ivec2(block);
    lies = Lies(land - block * size, slotAt(int(blocks.x) + slot.y * int(blocks.z) + slot.x), from.zw, away, 1.0, off, way, ${float(LONG)});
    return true;
  }
  vec3 ons[${NEAR.arcs}];
  int best = -1;
  float off = ${float(NEAR.reach)};
  for (int i = first; i < ${NEAR.arcs} && near[i] != 0u; i++) {
    int arc = int(near[i]) - 1;
    vec3 on;
    if (!onArc(arcTexel(arc, 0), arcTexel(arc, 1), at, on)) on.z = 1e6;
    ons[i] = on;
    if (on.z < off) { off = on.z; best = i; }
  }
  if (best < 0) {
    lies = straight(at);
    lies.seam = rim;
    lies.across = rimAcross;
    return true;
  }
  int arc = int(near[best]) - 1;
  vec4 from = arcTexel(arc, 0), bends = arcTexel(arc, 1), line = arcTexel(arc, 2);
  vec3 on = ons[best];
  float turn = bends.z != 0.0 ? 0.0 : bends.x * (on.x - bends.y);
  lies.along = vec2(from.z * cos(turn) - from.w * sin(turn), from.w * cos(turn) + from.z * sin(turn));
  float side = on.y < 0.0 ? -1.0 : 1.0;
  lies.away = vec2(-lies.along.y, lies.along.x) * side;
  lies.stretch = max(0.1, 1.0 - bends.x * on.y);
  vec2 land = vec2(on.x + line.w + (side < 0.0 ? ${float(LEFT)} : 0.0), abs(on.y));
  vec2 block = floor(land / ${float(BLOCK)});
  lies.p = land - block * ${float(BLOCK)};
  int cols = int(line.z);
  lies.patch_ = slotAt(int(line.x) + ((side < 0.0 ? ${ROWS} : 0) + int(block.y)) * cols + int(block.x) - int(line.y));
  // The dike where another line's fields begin: as far off as the two are from being equally near.
  lies.seam = rim;
  lies.across = rimAcross;
  vec2 mine = awayFrom(from, bends, on, at);
  for (int i = first; i < ${NEAR.arcs} && near[i] != 0u; i++) {
    if (i == best || ons[i].z > off + 24.0) continue;
    int other = int(near[i]) - 1;
    vec4 theirs = arcTexel(other, 1);
    if (theirs.w == bends.w && abs(theirs.y - bends.y) <= ${float(1.5 * LAY.arc)}) continue;
    vec2 between = awayFrom(arcTexel(other, 0), theirs, ons[i], at) - mine;
    float gap = (ons[i].z - off) / max(length(between), 0.05);
    if (gap < lies.seam) { lies.seam = gap; lies.across = between / max(length(between), 0.05); }
  }
  return true;
}
`;
