/**
 * Bridges from straight above (drawings/bridges.ts), from their records (raster/deck-records.ts): a
 * concrete walk on either side of the street with a railing at its edge, one post every few meters; the
 * joints that part the deck, right across the street; boards from side to side on a footbridge, and
 * girders along a railway's. A creek only has a slab over it with a low wall on either side. Beside and
 * under all of them lies the shadow they throw on the water, away from the sun.
 *
 * What the railings of the first city's bridges look like was found nowhere: they are an impression.
 */
import { DECK, DECK_CODE, DeckKind } from '../../raster/deck-records';
import { drawingGlsl, letters } from '../drawings';
import { float } from '../float';
import { cellHashGlsl } from '../hash';
import { BAND, Ground, placeGlsl } from './streets';

export const BRIDGE = {
  /** How far apart the railing's posts are, m, and at least so many characters. */
  posts: [2.4, 2],
  /** And the joints between two pieces of the deck. */
  joints: 12,
  /** How wide the dark is right beside the deck, m, wherever the sun stands. */
  beside: 0.7,
  /** And for how far on the deck lies in the water, broken up by the waves, m. */
  mirrored: 1.9,
  /** Up to how much ground a character covers, m, a footbridge shows its boards. */
  boards: 0.7,
} as const;

/** `u_fall` moves a deck to where its shadow lies: 0 for the deck itself. */
export const bridgeVertex = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec4 a_ends;   // tile units: from and to
layout(location = 1) in vec3 a_shape;  // half the deck and half the street, m, and the code
layout(location = 2) in vec3 a_runs;   // how far along it is, and how far from either end of the bridge, m
uniform vec4 u_place;                  // tile units to canvas px: scale, offset
uniform vec2 u_slots;
uniform vec2 u_box;
uniform vec2 u_offset;
uniform float u_perMeter;
uniform vec3 u_fall;                   // how far a shadow falls to a m of height, canvas px, and 1 for that pass
flat out vec4 v_ends;                  // canvas px
flat out vec3 v_shape;
flat out vec3 v_runs;
void main() {
  bool slab = (int(a_shape.z + 0.5) & ${DECK_CODE.slab}) != 0;
  vec2 fall = u_fall.xy * (slab ? ${float(DECK.low)} : ${float(DECK.high)});
  v_ends = a_ends * u_place.xyxy + u_place.zwzw + fall.xyxy;
  v_shape = a_shape;
  v_runs = a_runs;
  vec2 way = v_ends.zw - v_ends.xy;
  vec2 dir = way / max(length(way), 1e-3), n = vec2(-dir.y, dir.x);
  float past = length(u_box), wide = (a_shape.x + ${float(BRIDGE.beside + BRIDGE.mirrored)}) * u_perMeter + past;
  vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vec2 to = mix(v_ends.xy - dir * past, v_ends.zw + dir * past, q.x) + n * mix(-wide, wide, q.y);
  gl_Position = vec4((to + u_offset) / u_box / u_slots * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const bridgeFragment = letters(
  drawingGlsl +
    placeGlsl +
    /* glsl */ `
${cellHashGlsl}
flat in vec4 v_ends;
flat in vec3 v_shape;
flat in vec3 v_runs;
uniform vec3 u_fall;
uniform float u_sunny;         // 0-1: how dark the sun has it, or the moon
void main() {
  vec2 mid = middle();
  int made = madeAt(mid);
  if (made == ${Ground.none}) discard;
  vec2 a = v_ends.xy, way = v_ends.zw - a;
  float span = max(length(way), 1e-3);
  vec2 dir = way / span, n = vec2(-dir.y, dir.x);
  // Along it and across, m, and what one step of a line reaches: across it, and along.
  float x = dot(mid - a, dir), y = dot(mid - a, n);
  if (x < 0.0 || x >= span) discard;
  x /= u_perMeter, y /= u_perMeter;
  vec2 over = abs(n) * u_box, on = abs(dir) * u_box;
  bool steep = over.x >= over.y;
  float pace = max(over.x, over.y) / u_perMeter, next = max(on.x, on.y) / u_perMeter;
  int code = int(v_shape.z + 0.5), kind = code & ${DECK_CODE.kinds};
  bool slab = (code & ${DECK_CODE.slab}) != 0;
  float half_ = v_shape.x, road = v_shape.y, side = abs(y), d = inside(mid);
  uint hash = cellHash(site() + 1700);
  float dice = float(hash & 255u) / 255.0;
  look(mid);
  if (u_fall.z > 0.0) {
    // Its shadow, on the water only: hardly a wave of it catches any light, and its rim is ragged.
    if (made != ${Ground.water} || d > 0.0) discard;
    float rim = half_ + ${float(BRIDGE.beside)} - side;
    if (rim < dice * min(pace, 0.6)) discard;
    vec3 ink = mix(vec3(0.12, 0.28, 0.46), vec3(0.07, 0.15, 0.27), u_sunny);
    put(dice < 0.12 ? '~' : dice < 0.34 ? '-' : ' ', dice < 0.34 ? ink * (0.8 + 0.4 * float(hash >> 8u & 255u) / 255.0) : vec3(0.0), seen);
    return;
  }
  vec2 up = y < 0.0 ? -n : n;
  bool band = u_box.x > ${float(BAND)} * u_perMeter;
  // The railing's line is drawn just inside the edge, and never on the kerb's.
  float rail = max(half_ - 0.15, band ? road + 0.6 * pace : kind == ${DeckKind.road} ? road + pace : 0.0);
  int line = stroke((side - rail) * u_perMeter, up);
  // What repeats goes by how far east or south it is (packDecks, raster/bridges.ts).
  float turn = abs(dir.y) > abs(dir.x) ? dir.y : dir.x, s = v_runs.x + x * turn, since = v_runs.y + x, left = v_runs.z + span / u_perMeter - x;
  bool last = min(since, left) < next;
  // Where another street comes onto the deck there is no railing, nor on the street itself.
  if (line >= 0 && (d <= 0.0 || kind != ${DeckKind.road})) {
    float apart = max(${float(BRIDGE.posts[0])}, ${float(BRIDGE.posts[1])} * next);
    bool post = last || abs(fract(s / apart + 0.5) - 0.5) * apart <= 0.5 * next * abs(turn);
    vec3 stone = kind == ${DeckKind.rail} ? vec3(0.6, 0.66, 0.78) : slab ? vec3(0.8, 0.78, 0.72) : vec3(1.0, 0.95, 0.82);
    // From farther up it is one row of posts.
    post = post || (band && !slab && kind == ${DeckKind.road});
    put(kind == ${DeckKind.rail} ? (post ? '+' : line) : post ? '#' : line == '-' ? '=' : line, clear(stone) * (post || band ? 1.3 : 1.05), seen);
    return;
  }
  if (!slab && !band && side > half_ && made == ${Ground.water} && d <= 0.0) {
    // The deck lies in the water beside it, wherever the sun has its shadow, broken up by the waves.
    float far = (side - half_) / ${float(BRIDGE.beside + BRIDGE.mirrored)};
    if (far > 1.0 || float(hash >> 16u & 255u) / 255.0 < 0.1 + 0.9 * far) discard;
    put(dice < 0.3 ? '~' : dice < 0.65 ? '-' : ' ', dice < 0.65 ? mix(vec3(0.32, 0.36, 0.38), vec3(0.1, 0.24, 0.42), far) * (1.0 - 0.6 * u_lamps) : vec3(0.0), seen);
    return;
  }
  if (side > rail || band) discard;
  if (kind == ${DeckKind.rail}) {
    // Between the ties one looks through onto the dark water.
    put(' ', vec3(0.0), seen);
    return;
  }
  if (kind == ${DeckKind.foot}) {
    bool gap = steep ? (site().y & 1) == 1 : (site().x & 1) == 1;
    bool near = u_box.x < ${float(BRIDGE.boards)} * u_perMeter;
    put(near && gap ? ' ' : steep ? '=' : '|', near && gap ? vec3(0.0) : quiet(vec3(0.66, 0.58, 0.46), 3.6) * (0.8 + 0.4 * dice), seen);
    return;
  }
  bool walk = side > road && d <= 0.0;
  if (!walk && d <= 0.0) discard;
  // The joints, and one at either end where the road comes onto the deck.
  float joint = (fract(s / ${float(BRIDGE.joints)} + 0.5) - 0.5) * ${float(BRIDGE.joints)} / turn;
  if (min(since, left) < 0.4 * ${float(BRIDGE.joints)}) joint = since < left ? since - 0.5 * next : 0.5 * next - left;
  int part = slab ? -1 : stroke(joint * u_perMeter, dir);
  if (part >= 0) {
    put(part, quiet(walk ? vec3(0.7, 0.7, 0.68) : vec3(0.56, 0.6, 0.68), 3.4), seen);
    return;
  }
  if (!walk) discard;
  put(dice < 0.55 ? ':' : '.', quiet(vec3(0.7, 0.7, 0.66), 3.6) * (0.8 + 0.3 * dice), seen);
}
`,
);
