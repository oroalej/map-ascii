/**
 * Whoever can't be drawn is left out, or an error in one of them would stop the whole map in every
 * frame from then on. Each is told once, not in every frame.
 */
const told = new Set<string>();

export function leaveOut(error: Error, what = '') {
  if (told.has(error.message)) return;
  told.add(error.message);
  console.error(`ASCII Atlas: left somebody out of the picture ${what}`, error);
}
