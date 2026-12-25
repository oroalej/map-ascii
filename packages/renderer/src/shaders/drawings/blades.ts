/** What grass does as characters, wherever it stands: on the ground (streets.ts), and on empty lots (lots.ts). */
export const bladesGlsl = /* glsl */ `
// A blade that the air presses on leans, and lies flat at the crest of a gust; the short ones only that.
int bent(int blade, vec2 press, float push) {
  if (push < 0.16 || (blade == '.' && push < 0.62)) return blade;
  return abs(press.x) < 0.3 * abs(press.y) ? '|' : push > 0.62 ? '~' : press.x > 0.0 ? '/' : '\\';
}
// Dry grass is thinner and lies lower than green.
int withered(int blade, float dice) {
  return dice > 0.88 ? ' ' : blade == '"' && dice < 0.4 ? ''' : blade == 'v' ? ';' : blade == ';' && dice < 0.5 ? ':' : blade;
}
`;
