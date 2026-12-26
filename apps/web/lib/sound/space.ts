/**
 * The air between the visitor and what is far (SPEC.md §4 "Sound"): walls, ground and trees on the way
 * scatter it, so that it arrives blurred, with a short, dull tail around it, and what is right here
 * doesn't. This is not the echo between tall buildings (player.ts `ECHO`), which one hears as such.
 */

/** How long the tail lasts until it is gone (-60 dB), s, and over how long it builds up. */
const TAIL = { lasts: 1.1, builds: 0.02 } as const;
/** What is left of its bright end: a one-pole filter that closes from the first to the second, Hz. */
const DULL = [4200, 900] as const;
/** So much of a sound at the edge of earshot is tail, beside the sound itself; in open fields less. */
const MOST = 0.5;
const IN_FIELDS = 0.4;

/** How much tail there is around a sound this `near`, 0-1, where the land is so `open`, 0-1. */
export const blur = (near = 1, open = 0) => MOST * (1 - near) * (1 - (1 - IN_FIELDS) * open);

/**
 * One ear's tail: what goes in comes out as loud, but for the bright end, at any `rate` (Hz). No two are
 * alike, so it is heard all around.
 */
export function tail(rate: number, random = Math.random): Float32Array<ArrayBuffer> {
  const out = new Float32Array(Math.round(TAIL.lasts * rate));
  let low = 0;
  let power = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    const cutoff = DULL[0] * (DULL[1] / DULL[0]) ** (t / TAIL.lasts);
    const loud = Math.min(1, t / TAIL.builds) * 10 ** ((-3 * t) / TAIL.lasts);
    low += (1 - Math.exp((-2 * Math.PI * cutoff) / rate)) * (2 * random() - 1 - low);
    out[i] = low * loud;
    // Of the noise as it was before the filter, a third on average: what is left of it below `DULL`.
    power += loud ** 2 / 3;
  }
  const gain = 1 / Math.sqrt(power);
  for (let i = 0; i < out.length; i++) out[i]! *= gain;
  return out;
}

/** What gives whatever is sent into it that tail. */
export function createSpace(context: BaseAudioContext): ConvolverNode {
  const { sampleRate: rate } = context;
  const ears = [tail(rate), tail(rate)] as const;
  const buffer = context.createBuffer(2, ears[0].length, rate);
  ears.forEach((ear, side) => buffer.copyToChannel(ear, side));
  const space = context.createConvolver();
  space.normalize = false;
  space.buffer = buffer;
  return space;
}
