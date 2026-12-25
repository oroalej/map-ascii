/**
 * What a home has on (drawings/homes.ts), for the roofs' shaders: it is found by the id of whatever
 * stands there, and nothing is known of what isn't a home.
 */
/** Of a home's rooms along a wall, every so manieth is the one it lives in, lit while anyone is up. */
const LIVING = 3;
/** The others are lit by turns, so many to each spell of life/rooms.ts: people go from one to another. */
const TURNS = 2.5;
/**
 * What a television shows is another blue so many times a second, a bit sooner or later. No place may
 * get brighter more than twice a second (SPEC.md §4), so this stays well under that.
 */
const TELEVISION = { changes: 0.9, uneven: 0.3, wave: 0.8 } as const;
/** Which picture it shows, for one with a number of its `own`: twin of the shader's `televisionOf`. */
export const televisionPicture = (time: number, own: number) =>
  Math.trunc(
    time * TELEVISION.changes + TELEVISION.uneven * Math.sin(time * TELEVISION.wave + own) + own,
  );

/** What stands for the television of a home that nobody lives in (raster/homes.ts), of 255. */
export const EMPTY_HOME = 1;

export const homeGlsl = /* glsl */ `
uniform sampler2D u_homes;     // rooms lit, dice, television, and how bright the roof is: 0 for no home
vec4 homeAt(uint id) {
  ivec2 at = ivec2(id & 255u, id >> 8u);
  return at.y < textureSize(u_homes, 0).y ? texelFetch(u_homes, at, 0) : vec4(0.0);
}
bool emptyHome(vec4 home) { return int(home.b * 255.0 + 0.5) == ${EMPTY_HOME}; }
`;

/** Needs `cellHash` before it. */
export const homeGlowGlsl = /* glsl */ `
uniform float u_time;
const vec3 LAMP = vec3(1.0, 0.78, 0.36);
int diceOf(vec4 home) { return int(home.g * 255.0 + 0.5); }
// The light of a home's television, the same in every window it shines through.
vec3 televisionOf(vec4 home) {
  float own = home.g * 40.0;
  int shown = int(u_time * ${TELEVISION.changes} + ${TELEVISION.uneven} * sin(u_time * ${TELEVISION.wave} + own) + own);
  uint scene = cellHash(ivec2(shown, diceOf(home)));
  vec3 color = mix(vec3(0.16, 0.34, 1.0), vec3(0.66, 0.9, 1.0), float(scene & 3u) / 3.0);
  return (scene & 28u) == 0u ? vec3(0.62, 0.5, 1.0) : color;
}
`;

/** Needs `roomGlsl` (life/rooms.ts), `cellHash` and `homeGlowGlsl` before it. */
export const homeRoomGlsl = /* glsl */ `
bool livingRoom(ivec2 place, vec4 home) { return (place.x + place.y + diceOf(home)) % ${LIVING} == 0; }
// Whether a room of a home is lit: a place is of so many rooms on the ground.
bool homeLit(ivec2 place, uint room, vec4 home) {
  if (home.r == 0.0) return false;
  int turn = int(u_spell * ${TURNS} + float(room & 255u) / 256.0);
  return livingRoom(place, home) || float(cellHash(ivec2(room, turn)) & 255u) < home.r * 255.0 - 1.0;
}
`;
