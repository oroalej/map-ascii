/**
 * The first drops of a hard rain on the roofs (drawings/splash-line.ts): where its edge comes over them
 * (life/rain-front.ts) every iron sheet jumps with splashes at once, so that a bright line runs from
 * roof to roof. Between them only a few drops raise the dust.
 */
import { MAX_CLASSES } from '../../classes';
import { FRONT, frontGlsl } from '../../life/rain-front';
import { SPLASHES } from '../../life/splashes';
import { drawingGlsl, letters } from '../drawings';
import { float } from '../float';
import { cellHashGlsl } from '../hash';
import { leaningGlsl, Shown, tiltGlsl } from '../tilt';
import { Built } from './roofs';

const range = ([from, to]: readonly [number, number], share: string) =>
  `mix(${float(from)}, ${float(to)}, ${share})`;

export const splashLineFragment = letters(/* glsl */ `${drawingGlsl}
${cellHashGlsl}${frontGlsl}${tiltGlsl}${leaningGlsl}
uniform vec4 u_look[${MAX_CLASSES}]; // each class's color, and what of \`Built\` it is
uniform float u_night;
void main() {
  ivec2 slot = ivec2(gl_FragCoord.xy);
  vec2 mid = middle();
  int built = int(u_look[classAt(mid)].a + 0.5);
  if (u_tilt.z > 0.0) {
    // A roof that leans has the rain where it stands.
    Seen seen = seenIn(slot);
    if (seen.leaves || seen.what > ${Shown.roof}) discard;
    mid -= vec2(seen.by) * u_box;
    built = seen.what == ${Shown.roof} ? ${Built.roof} : built == ${Built.street} ? built : ${Built.ground};
  }
  bool roof = built == ${Built.roof} || built == ${Built.slab} || built == ${Built.part};
  if (!roof && built != ${Built.street} && built != ${Built.ground}) discard;
  // Seconds since the edge was here.
  float since = behindFront(mid) / (u_fronted.z / ${float(FRONT.pours)});
  if (since < 0.0 || since > ${float(SPLASHES.over)}) discard;
  uint hash = cellHash(site() + ivec2(211, 53)), more = cellHash(site() + ivec2(17, 907));
  vec4 dice = vec4(hash & 255u, hash >> 8 & 255u, hash >> 16 & 255u, more & 255u) / 255.0;
  if (dice.x > (roof ? ${float(SPLASHES.share.roof)} : ${float(SPLASHES.share.ground)})) discard;
  float first = ${range(SPLASHES.first, 'dice.y')}, second = first + ${range(SPLASHES.again, 'dice.z')};
  bool again = roof && dice.w < ${float(SPLASHES.twice)} && since >= second;
  float age = since - (again ? second : first);
  if (age < 0.0 || age > ${float(SPLASHES.seconds)}) discard;
  float part = age / ${float(SPLASHES.seconds)};
  int glyph = !roof ? '.' : part < 0.45 ? '*' : part < 0.75 ? 'o' : '.';
  float bright = (roof ? 1.0 : 0.5) * (again ? 0.75 : 1.0) * (1.0 - 0.55 * part);
  put(glyph, bright * mix(vec3(0.95, 0.98, 1.0), vec3(0.8, 0.92, 1.0), u_night), sceneAt(mid, 1.5));
}
`);
