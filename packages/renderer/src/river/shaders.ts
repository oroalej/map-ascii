/**
 * The light and the waves on open water (river/draw.ts), a character each:
 *
 * - `banksFragment` finds, as often as the ground is drawn, which characters are open water and which
 *   its shore, and the light that the windows along the banks throw on it;
 * - `glowFragment` lays out the reflections of the lamps, `washFragment` the boats' waves, both into
 *   small targets with a texel a character;
 * - `gleamFragment` breaks the light up by the wind, the waves and the rain, and draws what is left of
 *   it; `crestFragment` draws the waves' crests over that, each as one line of characters.
 */
import { MAX_CLASSES, PAINT_MASK } from '../classes';
import { gustGlsl } from '../life/gusts';
import { muddyGlsl } from '../life/river-look';
import { ROOM, roomGlsl } from '../life/rooms';
import { SKY, skyNoiseGlsl } from '../life/sky';
import { SUB } from '../glyphs/select';
import { cutGlsl, ownGlsl } from '../power/mark';
import { homeGlowGlsl, homeGlsl, homeRoomGlsl } from '../shaders/drawings/homes';
import { Ground, placeGlsl } from '../shaders/drawings/streets';
import { drawingGlsl, letters } from '../shaders/drawings';
import { float } from '../shaders/float';
import { cellHashGlsl } from '../shaders/hash';
import { openGlsl } from '../shaders/tilt';
import { SWELL, swellGlsl } from './swell';

/**
 * What tells the lamps behind the panes apart by their color: a television (shaders/drawings/homes.ts)
 * is so many times as blue as it is red, and a warm lamp so many times as red as blue and as green. All
 * else is a cool one (shaders/drawings/lamplight.ts).
 */
export const PANES = { screen: 1.38, warm: [1.3, 1.05] } as const;

export const GLEAM = {
  /** How far over the water a window's light goes, m, and from how far off the bank it still gets there. */
  window: 26,
  setBack: 30,
  /** The least that a building with windows is high, m, as the roofs have it (shaders/drawings/roofs.ts). */
  high: 2.4,
  /** How wide a lamp's reflection begins, m, and how much wider it gets with each m. */
  wide: 1,
  widens: 0.1,
  /** The faintest that is still drawn, 0-1. */
  from: 0.1,
  /** How often the water is another, in a second. */
  turns: 2.3,
} as const;
/** The lowest crest that is drawn, 0-1, and from how high they come it lights up a shore. */
export const CREST = {
  from: 0.15,
  shore: 0.12,
  /** For how long the hull's own way stays white, s, and how high the waves are that follow it, 0-1. */
  churn: 3.2,
  follows: 0.55,
} as const;

/** Whether the river's own ends here, as the ground has it (shaders/drawings/streets.ts). */
const shoreGlsl = /* glsl */ `
// 1 where this is open water, 0.5 where its shore's line runs, 0 on land.
float wetness(vec2 mid) {
  if (madeAt(mid) != ${Ground.water} || inside(mid) > 0.0) return 0.0;
  vec2 past = vec2(0.0);
  for (int i = 0; i < 12; i++) {
    float turn = float(i) * 0.5235988;
    vec2 way = vec2(cos(turn), sin(turn));
    int beside = madeAt(mid + way * u_box * 0.66);
    if (beside != ${Ground.water} && beside != ${Ground.none}) past += way;
  }
  return dot(past, past) > 1.0 ? 0.5 : 1.0;
}
`;

export const banksFragment = letters(/* glsl */ `${drawingGlsl}
${placeGlsl}
${cellHashGlsl}
${roomGlsl}
${homeGlsl}
${homeGlowGlsl}
${homeRoomGlsl}
uniform sampler2D u_ground;    // the ground's characters
uniform sampler2D u_subId;
uniform sampler2D u_light;     // the cells' lights, and which have no power (power/mark.ts)
uniform bool u_cut;            // whether any has none
uniform float u_windows;       // how many of the lit windows show, 0-1
uniform vec2 u_lit[${MAX_CLASSES}];    // of a class's windows, how many are lit, and of those by a television
uniform vec2 u_meterOrigin;
uniform vec2 u_meterStep;
uniform vec2 u_slots;
const vec3 WARM = vec3(1.0, 0.7, 0.3), SCREEN = vec3(0.35, 0.6, 1.0), COOL = vec3(0.82, 0.93, 1.0);
${shoreGlsl}
${openGlsl}
// The light of a window that is drawn there, on the wall that a house shows to the south and the east.
vec3 paneAt(ivec2 at) {
  vec4 pick = texelFetch(u_ground, at, 0);
  float most = max(pick.r, max(pick.g, pick.b));
  if (int(pick.a * 255.0 + 0.5) - 128 != '"' || most < 0.5) return vec3(0.0);
  return pick.b > ${float(PANES.screen)} * pick.r ? SCREEN * most : pick.g > pick.r && pick.b > pick.g ? COOL * most
    : pick.r > ${float(PANES.warm[0])} * pick.b && pick.r > ${float(PANES.warm[1])} * pick.g ? WARM * most : vec3(0.0);
}
// The same of the walls it doesn't show, to the north and the west: the rooms behind them are lit by
// the same bedtimes (shaders/drawings/roofs.ts lampAt). A roof on columns has none.
vec3 roomAt(vec2 at) {
  vec2 cells = (at + u_shift) / u_cell;
  ivec2 sub = clamp(ivec2(cells * vec2(${SUB.cols}.0, ${SUB.rows}.0)), ivec2(0), textureSize(u_subAttr, 0) - 1);
  vec2 lit = u_lit[int(texelFetch(u_subClass, sub, 0).r * 255.0 + 0.5)];
  if (lit.x == 0.0 || texelFetch(u_subAttr, sub, 0).r * 255.0 < ${GLEAM.high} || openAt(sub)) return vec3(-1.0);
  uvec4 id = uvec4(texelFetch(u_subId, sub, 0) * 255.0 + 0.5);
  ivec2 place = ivec2(mod(u_meterOrigin + cells * u_meterStep, ${SKY.wrap}.0) / ${ROOM.size});
  uint room = cellHash(place + ivec2((int(id.a) & ${PAINT_MASK}) * 4096, 0));
  vec4 home = homeAt(id.r | id.g << 8u | id.b << 16u);
  float power = u_cut ? texelFetch(u_light, ivec2(cells), 0).b : 0.0;
  bool supplied = ${ownGlsl('power')};
  if (${cutGlsl('power')} || (home.a > 0.0 ? !homeLit(place, room, home) : !roomLit(room, (supplied ? max(lit.x, 0.8) : lit.x) * u_windows))) return vec3(0.0);
  if (supplied) return WARM;
  if (home.a > 0.0) return home.b > 0.0 && livingRoom(place, home) ? televisionOf(home) * 0.8 : WARM;
  return float(room >> 8u & 255u) / 256.0 < lit.y ? SCREEN * 0.8 : WARM;
}
// What the nearest window that way throws here: over the water to the bank, and from there to the house.
vec3 windowOn(vec2 mid, ivec2 way) {
  vec2 step_ = vec2(way) * u_box;
  float each = length(step_) / u_perMeter, bank = -1.0;
  // A wall's windows are at every other character.
  ivec2 slot = site();
  if (((way.x == 0 ? slot.x : slot.y) & 1) == 1) return vec3(0.0);
  for (int i = 1; i <= 48; i++) {
    float went = each * float(i);
    vec2 at = mid + step_ * float(i);
    ivec2 there = ivec2(gl_FragCoord.xy) + way * i;
    if (any(lessThan(there, ivec2(0))) || any(greaterThanEqual(there, ivec2(u_slots)))) break;
    if (bank < 0.0) {
      if (madeAt(at) == ${Ground.water} && went < ${float(GLEAM.window)}) continue;
      if (went >= ${float(GLEAM.window)}) break;
      bank = went;
    }
    if (went - bank > ${float(GLEAM.setBack)}) break;
    vec3 lamp = way.x + way.y < 0 ? paneAt(there) : roomAt(at);
    if (lamp.r < 0.0 || lamp == vec3(0.0) && way.x + way.y < 0) continue;
    return lamp * (1.0 - 0.75 * (went - bank) / ${float(GLEAM.setBack)}) * pow(1.0 - bank / ${float(GLEAM.window)}, 0.9);
  }
  return vec3(0.0);
}
void main() {
  vec2 mid = middle();
  float wet = wetness(mid);
  vec3 light_ = vec3(0.0);
  if (wet == 1.0 && u_windows > 0.0)
    light_ = max(max(windowOn(mid, ivec2(0, -1)), windowOn(mid, ivec2(-1, 0))), max(windowOn(mid, ivec2(0, 1)), windowOn(mid, ivec2(1, 0)))) * u_windows;
  o_pick = vec4(light_, wet);
}
`);

/** How the reflections are laid out: a light's place and way, its length and strength, and its color. */
export const glowVertex = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec4 a_from;   // where it begins, in characters, and the way it goes from there, in those too, a meter
layout(location = 1) in vec4 a_look;   // its color, and how far it goes, m
uniform vec2 u_slots;
uniform vec2 u_slim;                   // half of a character, m, across and down
out vec2 v_at;                         // how far along it and aside, m
flat out vec3 v_color;
flat out vec2 v_long;                  // how far it goes, and how wide it is at least, m
void main() {
  vec2 way = a_from.zw, side = vec2(-way.y * u_slim.y / u_slim.x, way.x * u_slim.x / u_slim.y);
  // As wide as a character is across it.
  float least = 2.4 * u_slim.x * u_slim.y * (abs(way.x) + abs(way.y));
  float wide = max(${float(GLEAM.wide)} + ${float(GLEAM.widens)} * a_look.a, least);
  v_at = vec2(mix(-least, a_look.a, float(gl_VertexID & 1)), (float(gl_VertexID >> 1) * 2.0 - 1.0) * 2.2 * wide);
  v_color = a_look.rgb;
  v_long = vec2(a_look.a, least);
  gl_Position = vec4((a_from.xy + way * v_at.x + side * v_at.y) / u_slots * 2.0 - 1.0, 0.0, 1.0);
}
`;
export const glowFragment = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_at;
flat in vec3 v_color;
flat in vec2 v_long;
out vec4 o_glow;
void main() {
  float along = max(v_at.x, 0.0), wide = max(${float(GLEAM.wide)} + ${float(GLEAM.widens)} * along, v_long.y);
  float x = v_at.y / wide, left = clamp(1.0 - along / v_long.x, 0.0, 1.0);
  o_glow = vec4(1.4 * v_color * exp(-x * x) * pow(left, 0.8), 1.0);
}
`;

/** The strips of water to the left and right of where a boat went. */
export const washVertex = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_at;     // in characters
layout(location = 1) in vec4 a_past;   // how far past the hull, m; since when, s; how far behind the boat, m; from crest to crest, m
layout(location = 2) in vec4 a_bank;   // how far the bank is, m; the way the boat went, east and south; how high its waves are, less than 0 on its left
uniform vec2 u_slots;
out vec4 v_past;
out vec4 v_bank;
void main() {
  v_past = a_past;
  v_bank = a_bank;
  gl_Position = vec4(a_at / u_slots * 2.0 - 1.0, 0.0, 1.0);
}
`;
export const crestVertex = washVertex;
const washGlsl = /* glsl */ `
in vec4 v_past;
in vec4 v_bank;
${swellGlsl}
vec4 trains;
// The way the waves travel here: those on their way to the bank, and those it sends back.
vec2 outward, inward;
void washed() {
  float high = abs(v_bank.a), side = sign(v_bank.a);
  trains = swellAt(max(v_past.x, 0.0), v_bank.x, v_past.y, v_past.z, v_past.w) * vec4(high, 1.0, high, 1.0);
  vec2 ahead = normalize(v_bank.yz), aside = vec2(-ahead.y, ahead.x) * side;
  outward = ahead * ${float(SWELL.along)} + aside * ${float(SWELL.aside)};
  inward = ahead * ${float(SWELL.along)} - aside * ${float(SWELL.aside)};
}
`;
export const washFragment = /* glsl */ `#version 300 es
precision highp float;
out vec4 o_wash;
${washGlsl}
void main() {
  washed();
  float high = max(trains.x, trains.z);
  if (high < 0.02) discard;
  vec2 slope = (trains.x * sin(6.2832 * trains.y) * outward + trains.z * sin(6.2832 * trains.w) * inward) / (trains.x + trains.z);
  // How high the waves go here, and which way the water leans just now, to blend with another boat's.
  o_wash = vec4(0.5 + 0.5 * slope * min(1.0, 1.6 * high), 1.0, min(1.0, 1.5 * high));
}
`;

export const gleamFragment = letters(/* glsl */ `${drawingGlsl}
${cellHashGlsl}
${skyNoiseGlsl}
${gustGlsl}
${muddyGlsl}
uniform sampler2D u_banks;
uniform sampler2D u_glow;
uniform sampler2D u_wash;
uniform sampler2D u_ground;
uniform float u_night;         // how far the lamps are on, 0-1
uniform bool u_waves;          // whether any boat's are in u_wash
uniform vec2 u_meterOrigin;
uniform vec2 u_meterStep;
uniform float u_time;
uniform float u_rain;
uniform float u_veil;          // how much of the light the mist on the water hides, 0-1
uniform vec2 u_slots;
float rolled(ivec2 at, int turn) { return float(cellHash(at + turn * ivec2(7919, 104729)) >> 8u & 1023u) / 1023.0; }
vec3 lightAt(vec2 at) {
  ivec2 there = ivec2(floor(at));
  if (any(lessThan(there, ivec2(0))) || any(greaterThanEqual(there, ivec2(u_slots)))) return vec3(0.0);
  // A window's light is a character wide where it comes from: beside that it is dimmer.
  vec3 own = texelFetch(u_banks, there, 0).rgb;
  vec3 left = texelFetch(u_banks, max(there - ivec2(1, 0), ivec2(0)), 0).rgb, right = texelFetch(u_banks, min(there + ivec2(1, 0), ivec2(u_slots) - 1), 0).rgb;
  return texelFetch(u_glow, there, 0).rgb + max(own, 0.6 * max(left, right));
}
// By night the water is dark where nothing shines on it: the ground's own characters, dimmer.
void dark(ivec2 here, vec4 seen) {
  vec4 ground = texelFetch(u_ground, here, 0);
  put(int(ground.a * 255.0 + 0.5) - 128, ground.rgb * (1.0 - u_night * (0.52 - 0.3 * u_moonlight)), seen);
}
void main() {
  ivec2 here = ivec2(gl_FragCoord.xy), at = site();
  if (texelFetch(u_banks, here, 0).a < 0.75) discard;
  vec2 mid = middle();
  vec4 seen = sceneAt(mid, 1.5);
  if (sparked(seen)) discard;
  vec4 wash = u_waves ? texelFetch(u_wash, here, 0) : vec4(0.0);
  vec2 lean = wash.b > 0.02 ? 2.0 * wash.rg - 1.0 : vec2(0.0);
  float wind = min(1.0, 1.3 * length(pressAt(mid, u_meterOrigin + (mid + u_shift) / u_cell * u_meterStep)));
  float rough = clamp(wind + 0.8 * wash.b + 0.5 * u_rain, 0.0, 1.0);
  // Short runs of water lie this way and that, each until its own moment: a little on still water, far
  // apart where the wind presses on it, and all together as a wave goes under them.
  ivec2 run = ivec2(at.x >> 2, at.y);
  float own = float(cellHash(run) & 255u) / 255.0;
  int turn = int(floor(u_time * ${float(GLEAM.turns)} + own));
  float aside = (rolled(run, turn) - 0.5) * (1.3 + 5.0 * rough);
  vec3 lit = lightAt(vec2(here) + 0.5 + vec2(aside, 0.0) + lean * vec2(3.2, 1.7));
  // Mud gives less of it back, and browner.
  lit *= mix(vec3(1.0), 0.8 * mudInk(vec2(1.0, 0.0)), mudHere().r);
  float strong = max(lit.r, max(lit.g, lit.b));
  if (strong < ${float(GLEAM.from)}) { dark(here, seen); return; }
  // The farther out and the rougher, the more dark water between two glints.
  float dice = rolled(at, int(floor(u_time * ${float(GLEAM.turns)} + float(cellHash(at) & 255u) / 255.0)));
  if (dice > min(1.0, 0.3 + 1.5 * strong) * (1.0 - 0.5 * rough) + 0.25 * max(lean.x + lean.y, 0.0)) { dark(here, seen); return; }
  float bright = min(1.15 * strong, 1.0) * (0.8 + 0.4 * dice);
  int glyph = bright > 0.62 ? (rough > 0.45 ? '~' : '=') : bright > 0.36 ? '~' : bright > 0.18 ? '-' : '.';
  put(glyph, lit / strong * (0.5 + 0.65 * min(strong, 1.0)) * (1.0 - 0.6 * u_veil), seen);
}
`);

export const crestFragment = letters(/* glsl */ `${drawingGlsl}
${placeGlsl}
${cellHashGlsl}
${washGlsl}
uniform sampler2D u_banks;
uniform sampler2D u_glow;
uniform sampler2D u_ground;
uniform vec2 u_slots;
// The line of a train's crest in this character, or -1.
int crest(float high, float turn, vec2 way) {
  return high < ${float(CREST.from)} ? -1 : stroke((turn - floor(turn + 0.5)) * v_past.w * u_perMeter, way);
}
void main() {
  ivec2 here = ivec2(gl_FragCoord.xy);
  vec4 banks = texelFetch(u_banks, here, 0);
  if (banks.a == 0.0) discard;
  washed();
  float high = max(trains.x, trains.z), since = v_past.y, far = v_past.z;
  // Churned up by the hull, for a few seconds; and the waves that follow the boat, across its way.
  float churned = v_past.x < 0.4 * u_box.y / u_perMeter ? abs(v_bank.a) * exp(-since / ${float(CREST.churn)}) : 0.0;
  float aside = max(v_past.x, 0.0), follow = 1.5 * v_past.w;
  float follows = abs(v_bank.a) * ${float(CREST.follows)} * exp(-far / (3.0 * follow)) * (1.0 - smoothstep(0.7, 1.0, aside / max(${float(SWELL.cusp)} * far, 0.01)));
  if (max(high, max(churned, follows)) < ${float(CREST.shore)}) discard;
  vec2 mid = middle();
  look(mid);
  vec4 ground = texelFetch(u_ground, here, 0);
  vec3 foam = clear(vec3(0.8, 0.95, 1.0));
  if (banks.a < 0.75) {
    // They run up the bank, which turns white with each crest.
    float up = high * (0.5 + 0.5 * cos(6.2832 * (trains.x > trains.z ? trains.y : trains.w)));
    if (up < ${float(CREST.shore)}) discard;
    put(int(ground.a * 255.0 + 0.5) - 128, mix(ground.rgb, foam * 1.15, min(1.0, 2.2 * up)), seen);
    return;
  }
  float dice = float(cellHash(site()) & 255u) / 255.0;
  int line = crest(trains.x, trains.y, outward);
  bool back = line < 0 || trains.z > trains.x;
  if (back) { int other = crest(trains.z, trains.w, inward); if (other >= 0) line = other; else back = false; }
  float tall = back ? trains.z : trains.x;
  if (dice < 0.8 * churned) {
    float kind = fract(dice * 37.0);
    put(kind < 0.2 ? 'o' : kind < 0.45 ? ':' : kind < 0.7 ? '~' : '.', foam * (0.6 + 0.5 * churned), seen);
    return;
  }
  if (line < 0 && follows > ${float(CREST.from)} && far > 0.6 * follow) {
    // They bend back toward the arms.
    float turn = (far - 0.65 * aside * aside / max(far, 0.01)) / follow;
    vec2 ahead = normalize(v_bank.yz);
    line = stroke((turn - floor(turn + 0.5)) * follow * u_perMeter, normalize(-ahead - vec2(-ahead.y, ahead.x) * sign(v_bank.a) * 1.3 * aside / max(far, 0.01)));
    tall = follows;
  }
  if (line >= 0 && dice < 0.45 + 2.2 * (tall - ${float(CREST.from)})) {
    if (line == '"') line = ''';
    else if (line == '-') line = '~';
    vec3 lit = texelFetch(u_glow, here, 0).rgb + banks.rgb;
    put(line, foam * (0.6 + 0.65 * min(1.0, 1.5 * tall)) + lit * 0.7, seen);
    return;
  }
  // The water between two crests lies in their shade.
  float turn = trains.x > trains.z ? trains.y : trains.w;
  float trough = high * (0.5 - 0.5 * cos(6.2832 * turn));
  if (trough < 0.2) discard;
  put(int(ground.a * 255.0 + 0.5) - 128, ground.rgb * (1.0 - 0.7 * trough), seen);
}
`);
