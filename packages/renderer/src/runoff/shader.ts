/**
 * Rainwater that runs down the streets, a character each (index.ts): threads of silty water along
 * the kerbs, dim at the tail and bright at the head, so which way they run shows even in a still;
 * on steep streets the slanted fronts of waves that roll down; and the whole street under water
 * where many streets have run together. The street's own characters show between them.
 */
import { FITS } from '../characters';
import { ringGlsl } from '../life/rings';
import { RoadRank } from '../raster/road-records';
import { drawingGlsl, letters } from '../shaders/drawings';
import { Ground, placeGlsl, wetGlsl } from '../shaders/drawings/streets';
import { float } from '../shaders/float';
import { floodFlowGlsl, FLOWS, vec3 } from './flood-flow';
import { Part } from './records';

/** How far from a stretch's middle anything of it is drawn, m past the street's half width. */
const PAST = 1.5;
/** How much wider a stream gets with each meter past the bank, to a side. */
const OPENS = 0.7;
/** How far the foam goes where water meets water, m. */
const FOAMS = 1.8;

export const LOOK = {
  /** How far a gutter spreads, m: of 1 ha of ground in full rain, on a slope of 1 in 100. */
  spread: 2.1,
  /** From how steep a street on waves roll down it, per mille, and all of them do. */
  waves: [14, 30],
  /** How far apart those are, m. */
  apart: 2.4,
  /** What the water looks like: a little of it, much of it, where the sky is in it, and where it breaks. */
  thin: [0.62, 0.7, 0.78],
  silt: [1, 0.72, 0.4],
  sky: [0.8, 0.86, 0.92],
  foam: [0.96, 0.94, 0.87],
} as const;

export const runoffVertex = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec4 a_ends;   // tile units: from and to, the way it runs
layout(location = 1) in vec4 a_lay;    // half its width, m; the ground it drains at each end, ha; m from the mouth to its start, up it below 0
layout(location = 2) in vec4 a_joints; // the way across the bend at each end
layout(location = 3) in vec4 a_way;    // its slope, per mille; what it is; a number of its own; 1: its end joins a larger one
uniform vec4 u_place;                  // tile units to canvas px: scale, offset
uniform vec2 u_slots;
uniform vec2 u_box;
uniform vec2 u_offset;
uniform float u_perMeter;
uniform vec2 u_flow;                   // 0-1: how full the small ones run, and the large ones, which lag
uniform float u_least;                 // the least ground a stream drains to be drawn from here, ha
uniform float u_flood;                 // 0-1: how high the water stands in the low streets, which runs in all of them
flat out vec4 v_ends;
flat out vec4 v_lay;
flat out vec4 v_joints;
flat out vec4 v_way;
flat out float v_full;                  // how much of its width it has by now, 0-1; below 0 it has no stream
void main() {
  v_ends = a_ends * u_place.xyxy + u_place.zwzw;
  v_joints = a_joints;
  v_way = a_way;
  vec2 area = a_lay.yz * mix(vec2(u_flow.x), vec2(u_flow.y), smoothstep(0.0, 1.5, log(max(a_lay.yz, 0.1)) / 2.3));
  v_full = pow(area.y / max(a_lay.z, 0.001), 0.375);
  // What pours out of a street gets wider and farther the fuller it runs.
  bool pours = a_way.y > ${Part.ground}.5;
  if (pours) v_ends.zw = mix(v_ends.xy, v_ends.zw, v_full);
  v_lay = vec4(a_lay.x * (a_way.y > ${Part.street}.5 && !pours ? v_full : 1.0), area, a_lay.w);
  bool runs = max(area.x, area.y) > 0.02 && a_lay.z >= u_least, drawn = runs || u_flood > 0.0 && a_way.y == ${Part.street}.0;
  if (!runs) v_full = -1.0;
  float wide = pours ? ${float(OPENS)} * length(v_ends.zw - v_ends.xy) / u_perMeter : ${float(PAST)};
  float reach = (a_lay.x + wide) * u_perMeter + 2.0 * u_box.y;
  vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vec2 low = min(v_ends.xy, v_ends.zw) - reach, high = max(v_ends.xy, v_ends.zw) + reach;
  vec2 to = (mix(low, high, q) + u_offset) / u_box;
  gl_Position = drawn ? vec4(to / u_slots * 2.0 - 1.0, 0.0, 1.0) : vec4(-9.0, -9.0, 0.0, 1.0);
}
`;

/** What both of them know of a stretch, and how its threads run. */
const threadGlsl = /* glsl */ `${wetGlsl}
uniform float u_time;
uniform float u_unit;          // about how much ground a character is wide, m: in steps, or the threads would slide while one zooms
flat in vec4 v_ends;
flat in vec4 v_lay;
flat in vec4 v_joints;
flat in vec4 v_way;
flat in float v_full;
float hash1(int a, int b) { return float(cellHash(ivec2(a, b) + 40000) & 1023u) / 1023.0; }
// Noise along a line, 0-1.
float wave(float at, int row) {
  float whole = floor(at), part = at - whole;
  return mix(hash1(int(whole), row), hash1(int(whole) + 1, row), part * part * (3.0 - 2.0 * part));
}
// How fast it runs, m/s: the steeper the faster, and from farther up more so, or nobody would see it go.
float speedOf(float along) {
  float speed = 0.35 + 0.24 * sqrt(max(v_way.x, 1.0));
  return min(speed * pow(max(1.0, 2.0 * u_unit), 0.8), 8.0 * along);
}
// Along which thread of its row this is, from its tail at 0 to its head at 1, or below 0 for none;
// and a number of the thread's own.
vec2 threadAt(float s, int row, float speed, float along, float most, float cover) {
  float period = max(3.2, 12.0 * along), pace = speed * (0.75 + 0.4 * hash1(row, 9));
  float at = (s - pace * u_time) / period + 7.0 * hash1(row, 3);
  int which = int(floor(at));
  float whole = most * (0.55 + 0.6 * hash1(which, row + 12)), part = fract(at) / whole;
  return vec2(part < 1.0 && hash1(which, row + 11) < cover ? part : -1.0, hash1(which, row + 14));
}
// A piece of a thread that runs that way: what it looks like at its tail, on the way, and at its head.
int threadGlyph(vec2 dir, float at) {
  float rise = abs(dir.y) / max(abs(dir.x), 0.001) * u_box.x / u_box.y;
  if (rise < 0.36) return at > 0.55 ? '~' : at > 0.2 ? '-' : '.';
  if (rise > 2.25) return at > 0.5 ? ((site().y & 1) == 0 ? '(' : ')') : at > 0.2 ? ';' : ''';
  return at > 0.5 ? (dir.x * dir.y > 0.0 ? '\\' : '/') : at > 0.2 ? ';' : '.';
}
vec3 waterInk(float area) { return mix(${vec3(LOOK.thin)}, ${vec3(LOOK.silt)}, smoothstep(-1.6, 0.8, log(max(area, 0.05)))); }
vec3 threadInk(float area, vec2 thread) {
  return (thread.y < 0.18 ? ${vec3(LOOK.sky)} : waterInk(area)) * (0.55 + 0.5 * thread.x);
}
`;

export const runoffFragment = letters(
  drawingGlsl +
    placeGlsl +
    threadGlsl +
    floodFlowGlsl +
    ringGlsl +
    /* glsl */ `
uniform float u_rain;
// It shows by what light there is, and a little by itself: the sky is in it.
vec3 wet(vec3 ink) {
  float lit = smoothstep(0.02, 0.16, light);
  ink = mix(vec3(0.8, 0.88, 1.0) * lightOf(ink), ink, 0.4 + 0.6 * lit);
  return moonlit(ink * clamp(0.32 + 2.8 * light, 0.32, 1.15), light);
}
void main() {
  vec2 mid = middle();
  int made = madeAt(mid), part = int(v_way.y + 0.5), own = int(v_way.z * 1024.0);
  vec2 a = v_ends.xy, b = v_ends.zw;
  float span = length(b - a);
  // Each character belongs to one stretch of a stream.
  if (span < 0.01 || dot(mid - a, v_joints.xy) < 0.0 || dot(mid - b, v_joints.zw) >= 0.0) discard;
  if (part == ${Part.creek} ? made == ${Ground.street} : (made == ${Ground.water}) != (part == ${Part.water})) discard;
  vec2 dir = (b - a) / span, n = vec2(-dir.y, dir.x);
  float px = 1.0 / u_perMeter, x = dot(mid - a, dir) * px, y = dot(mid - a, n) * px, long_ = span * px;
  // How much ground one character along it and across it is, m.
  float along = px / max(abs(dir.x) / u_box.x, abs(dir.y) / u_box.y), pitch = px * max(abs(n.x) * u_box.x, abs(n.y) * u_box.y);
  float even = u_unit / (u_box.x * px), t = clamp(x / long_, 0.0, 1.0);
  float half_ = v_lay.x, area = mix(v_lay.y, v_lay.z, t), slope = max(v_way.x, 1.0), s = v_lay.w + x;
  bool band = u_box.x > ${float(FITS.kerbs)} * u_perMeter;
  float cover = 0.55, side = y < 0.0 ? -1.0 : 1.0, edge, spread;
  if (part == ${Part.street}) {
    float d = inside(mid) * px, room = half_ - abs(y);
    if (made == ${Ground.none} || d <= 0.0 || room < -${float(PAST)}) discard;
    // It ends where the water of a flood stands, and that runs over all of the street.
    float deep = floodAt(metersAt(mid)).x;
    if (deep > 0.0) {
      if (deep < ${float(FLOWS.shows[0])} || band || u_flood <= 0.0) discard;
      look(mid);
      flow(mid, dir, n, s, y, slope, deep, 64 * own, px);
      return;
    }
    if (v_full < 0.0) discard;
    // From the kerb, or where streets cross, from where it would be.
    edge = min(d, max(room, 0.0) + 1.0);
    spread = ${float(LOOK.spread)} * pow(area, 0.375) * pow(slope * 0.1, -0.1875);
    // More of it runs along one kerb than the other, by turns.
    spread *= 1.0 + 0.4 * side * (2.0 * wave(s / 45.0, own) - 1.0);
    spread *= 1.0 + 0.12 * sin(s * 1.1 + 3.0 * side) + 0.08 * sin(s * 2.7 + 1.3 * u_time);
    // A main street has its kerbs from farther out, which it runs beside.
    float kerb = band && asphaltAt(mid).x >= ${RoadRank.mid}.0 ? pitch : 0.0;
    if (band ? spread < 0.5 || edge < 0.5 * kerb || edge - kerb - 0.5 * pitch > spread : edge > spread || edge < 0.5 * pitch) discard;
  } else {
    // Nothing holds it in: it spreads, and gets lost in the river or on the land.
    float wide = half_;
    // On bare ground a few threads would be lost.
    cover = part == ${Part.ground} ? 0.9 : part == ${Part.creek} ? 1.1 - 0.6 * t : cover * (1.2 - 1.1 * t);
    if (part == ${Part.creek}) wide = x < ${float(FOAMS)} ? half_ : 0.0;
    else if (part != ${Part.ground}) y *= half_ / (half_ + ${float(OPENS)} * x);
    wide = max(wide, 0.6 * pitch);
    if (abs(y) > wide) discard;
    edge = wide - abs(y);
    spread = 2.0 * wide;
    if (floodAt(metersAt(mid)).x > 0.0) discard;
  }
  look(mid);
  // Fewer of the rain's rings show on it than on the street, or they would hide which way it runs.
  if (u_rain > 0.0) {
    vec3 drop = dropAt(site(), 0.25 * u_rain);
    if (drop.z < 0.42 && ringPart(drop.xy, drop.z * 2.2) >= 0) discard;
  }
  float speed = speedOf(along * even), deep = clamp(1.0 - edge / min(spread, 1.4 * half_), 0.25, 1.0), shade = 1.0;
  float steep = part >= ${Part.water} ? 0.0 : smoothstep(${LOOK.waves.map(float).join(', ')}, slope);
  if (steep > 0.0 && !band) {
    // The fronts of the waves: ahead along the kerb, where it is deepest, and behind at the crown.
    float apart = max(${float(LOOK.apart)}, 6.0 * along * even), back = 0.8;
    float at = (s + edge * back - 1.5 * speed * u_time) / apart + 0.13 * sin(0.31 * s) + (side > 0.0 ? 0.5 : 0.0);
    int which = int(floor(at));
    float from = fract(at);
    if (from * apart < max(0.62 * along, 0.55 * pitch * back) && hash1(which, own + int(side)) < 0.92 * steep) {
      vec2 way = vec2(-back * dir.x + side * dir.y, -back * dir.y - side * dir.x) / u_box;
      float rise = abs(way.y) / max(abs(way.x), 0.0001);
      int front = rise > 2.6 ? (side * dir.y > 0.0 ? '(' : ')') : rise < 0.34 ? '-' : way.x * way.y > 0.0 ? '\\' : '/';
      put(front, wet(${vec3(LOOK.foam)}) * (0.75 + 0.3 * deep), seen);
      return;
    }
    shade = mix(1.0, 0.5 + 0.5 * from, steep);
  }
  // Where it comes to a larger one, or to the river, it foams.
  // The river may be high or low, so that is wherever it begins now.
  bool foams = part == ${Part.water} ? madeAt(mid - dir * ${float(FOAMS)} * u_perMeter) != ${Ground.water} :
    part == ${Part.creek} ? x < ${float(FOAMS)} : v_way.w > 0.5 && long_ - x < ${float(FOAMS)};
  if (foams && hash1(site().x + 31 * int(u_time * 4.0), site().y) < 0.45) {
    put(part != ${Part.street} && hash1(site().x, site().y + 7) < 0.4 ? '*' : hash1(site().y, site().x) < 0.5 ? ''' : '"', wet(${vec3(LOOK.foam)}), seen);
    return;
  }
  // Up and down, two threads side by side would read as other letters.
  float lane = pitch * (abs(dir.y) > 0.35 && !band ? 2.0 : 1.0), over = y + pitch * 1.4 * (wave(s / (14.0 * along * even), own) - 0.5);
  if (band) over += 0.5 * lane;
  float row = floor(over / lane);
  if (band || over - row * lane < pitch * 1.001) {
    float most = band ? 0.75 : cover + 0.3 * deep;
    vec2 thread = threadAt(s, int(row) + 64 * own, speed, along * even, 0.85, most);
    if (thread.x >= 0.0) {
      put(threadGlyph(dir, thread.x), wet(threadInk(area, thread)) * shade * (0.85 + 0.25 * deep), seen);
      return;
    }
  }
  // Between them it runs too, dark; here and there the street shows through.
  float grain = hash1(int(floor((s - 0.8 * speed * u_time) / (2.0 * along * even))) + 64 * int(floor(y / pitch)), own + 5);
  if (grain > 0.35 + 0.55 * cover) discard;
  put(threadGlyph(dir, grain < 0.2 ? 0.1 : 0.4), wet(waterInk(area)) * 0.42, seen);
}
`,
);

export const runoffFarVertex = runoffVertex;

/** From afar, where a street is a line a character wide (shaders/drawings/streets.ts `farFragment`). */
export const runoffFarFragment = letters(
  drawingGlsl +
    threadGlsl +
    /* glsl */ `
void main() {
  vec2 mid = middle(), way = v_ends.zw - v_ends.xy;
  float span = length(way);
  if (span < 0.01 || v_way.y > ${Part.ground}.5) discard;
  vec2 dir = way / span, n = vec2(-dir.y, dir.x), from = mid - v_ends.xy;
  bool steep = abs(n.x) * u_box.x >= abs(n.y) * u_box.y;
  float t = steep ? from.y / way.y : from.x / way.x;
  if (!(t >= 0.0 && t < 1.0) || abs(dot(from, n)) > 0.5 * (steep ? abs(n.x) * u_box.x : abs(n.y) * u_box.y)) discard;
  vec4 seen = sceneAt(mid, 2.0);
  if (sparked(seen) || floodAt(metersAt(mid)).x > 0.0) discard;
  float px = 1.0 / u_perMeter, along = px / max(abs(dir.x) / u_box.x, abs(dir.y) / u_box.y), even = u_unit / (u_box.x * px);
  // All of it silty: next to nothing would tell a little water from a street.
  float area = max(mix(v_lay.y, v_lay.z, t), 2.0);
  vec2 thread = threadAt(v_lay.w + t * span * px, 64 * int(v_way.z * 1024.0), speedOf(along * even), along * even, 0.9 * (0.4 + 0.6 * v_full), v_full);
  if (thread.x < 0.0) discard;
  put(threadGlyph(dir, thread.x), threadInk(area, thread) * clamp(0.6 + 3.0 * lightOf(seen.rgb), 0.7, 1.1), seen);
}
`,
);
