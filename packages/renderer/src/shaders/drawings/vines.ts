/** Vines as characters (life/vines.ts): leaves, a flower here and there, and in the dry months bare stems. */
import { VINES } from '../../life/vines';
import { float } from '../float';

/** Needs `cellHashGlsl` and `skyNoiseGlsl` before it. */
export const vineGlsl = /* glsl */ `
uniform float u_vines;         // 0-1: how far they have grown at this time of the year; below 0 in a city without any
// What of them is at a place: 2 leaves, 1 stems without any, 0 nothing. room is 1 at their roots, and
// less the farther they have crept.
int vineAt(vec2 meters, float room) {
  if (u_vines < 0.0) return 0;
  float own = 0.6 * skyNoise(meters, ${VINES.cells[0]}, 81u) + 0.4 * skyNoise(meters, ${VINES.cells[1]}, 82u) - ${float(VINES.least)} + ${float(VINES.room)} * room;
  return own <= 0.0 ? 0 : own > ${float(VINES.loses)} * (1.0 - u_vines) ? 2 : 1;
}
// Its character, and how bright it is of itself; hash is the character's own dice.
int vinePart(int part, uint hash, out vec3 ink) {
  float dice = float(hash & 255u) / 256.0, tone = float(hash >> 8u & 255u) / 255.0;
  if (part == 1) {
    ink = vec3(0.56, 0.44, 0.28) * (0.7 + 0.4 * tone);
    return dice < 0.3 ? '~' : dice < 0.5 ? ''' : dice < 0.7 ? ',' : dice < 0.85 ? ';' : '-';
  }
  if ((hash >> 16u) % 23u == 0u && u_vines > 0.4) {
    ink = vec3(0.82, 0.6, 0.98);
    return '*';
  }
  ink = mix(vec3(0.12, 0.46, 0.2), vec3(0.5, 0.82, 0.3), tone);
  return dice < 0.34 ? '&' : dice < 0.6 ? '%' : dice < 0.76 ? '8' : dice < 0.9 ? '"' : '*';
}
`;

/** On the roof of a house that nobody lives in: they come in over its eaves. Needs the roofs' own. */
export const overgrownGlsl = /* glsl */ `${vineGlsl}
bool overgrown(vec2 mid, float high, uint hash) {
  float room = 0.0;
  for (int i = 0; i < 4 && room < 1.0; i++) {
    vec2 out_ = SIDES[i] * ${float(VINES.creeps)} * u_perMeter;
    room = !stands(mid + 0.3 * out_, high) ? 1.0 : !stands(mid + out_, high) ? max(room, 0.4) : room;
  }
  int part = room > 0.0 ? vineAt(metersAt(mid), room) : 0;
  if (part == 0) return false;
  glyph = vinePart(part, hash, ink);
  return true;
}
`;
