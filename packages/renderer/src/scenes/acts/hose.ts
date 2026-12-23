import type { Act } from '../act';
import { smoke } from '../smoke';
import { clamp, leanOf, mix, On, type Stage } from '../stage';

/** How high the jet goes, as a share of how far. */
const ARC = 0.3;
/** How fast the water goes, jets' lengths a second. */
const SPEED = 1.3;
/** From where on it breaks up into drops, as a share of the way. */
const BREAKS = 0.5;
const WATER = 0x8fc8f4;
const BRIGHT = 0xeefaff;
const DROPS = "8o*:'";

export const hose: Act<'hose'> = (stage, { path }, time, seed) => {
  const from = stage.spot(path[0]!);
  const [aimX, aimY] = stage.spot(path.at(-1)!);
  const { wide, tall } = stage;
  const long = Math.hypot(aimX - from[0], aimY - from[1]);
  if (!stage.sees(aimX, aimY, long * 1.5)) return;
  // Whoever holds it sweeps it slowly to and fro.
  const to = [aimX + Math.sin(time * 0.6 + seed) * 3 * wide, aimY + Math.sin(time * 0.43 + seed) * tall]; // prettier-ignore
  const reaches = clamp(time * SPEED);
  const place = (share: number): [number, number] => [
    from[0] + (to[0]! - from[0]) * share,
    from[1] + (to[1]! - from[1]) * share - ARC * long * 4 * share * (1 - share),
  ];
  if (reaches === 1) lands(stage, to[0]!, to[1]!, time - 1 / SPEED, seed);
  const steps = Math.ceil((long * 2.4) / wide);
  for (let i = 0; i < steps * reaches; i++) {
    const share = i / steps;
    const [x, y] = place(share);
    const [ax, ay] = place(share + 0.02);
    const lean = leanOf(ax - x, ay - y);
    // Which water it is that is here now: it carries its shape along.
    const own = Math.round((share - time * SPEED) * steps);
    const loose = clamp((share - BREAKS) / (1 - BREAKS));
    const ink = mix(WATER, BRIGHT, 0.25 + 0.75 * stage.dice(own, seed + 71));
    for (let strand = 0; strand < 4; strand++) {
      const roll = stage.dice(own * 4 + strand, seed + 72);
      if (roll < loose * 0.62) continue;
      // It fans out, and the drops fall behind it.
      const aside = (strand - 1.5) * (0.42 + loose * 0.8) + (roll - 0.5) * loose * 1.6;
      const glyph = strand === 1 || strand === 2 ? (loose < 0.35 ? (lean === '-' ? '=' : lean) : DROPS[Math.floor(roll * 3)]!) : loose < 0.1 ? undefined : DROPS[1 + Math.floor(roll * 4)]!; // prettier-ignore
      if (glyph)
        stage.mark(
          x + (lean === '-' ? 0 : aside * wide * 0.8),
          y + (lean === '-' ? aside * tall * 0.6 : 0) + loose * loose * roll * tall * 2,
          glyph,
          strand === 1 ? ink : mix(ink, WATER, 0.7),
          On.lit,
        );
    }
  }
};

/** Where it comes down it splashes, and what is hot there turns it to steam. */
function lands(stage: Stage, x: number, y: number, time: number, seed: number) {
  const { wide, tall } = stage;
  smoke(
    stage,
    {
      source: (n) => [x + (stage.dice(n, 73) - 0.5) * wide * 5, y - tall],
      heads: 6,
      lasts: 1.8,
      grows: [wide * 0.9, wide * 2.1],
      drift: [-1.6 * wide, -3.4 * tall],
      thick: 0.45,
      color: 0xf4f8ff,
      tag: seed + 5,
    },
    time,
  );
  for (let n = 0; n < 8; n++) {
    const at = time * 2.4 + stage.dice(n, 74);
    const age = at % 1;
    const turn = stage.dice(n + Math.floor(at) * 17, 75) * Math.PI * 2;
    const far = age * 3.4 * wide;
    stage.mark(
      x + Math.cos(turn) * far,
      y + Math.sin(turn) * far * 0.6 - Math.sin(age * Math.PI) * tall * 1.6,
      age < 0.4 ? 'o' : age < 0.75 ? "'" : '.',
      mix(BRIGHT, WATER, age),
      On.lit,
    );
  }
}
