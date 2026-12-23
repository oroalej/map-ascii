import type { Act } from '../act';
import { smoke } from '../smoke';
import { clamp, leanOf, mix, On, type Stage } from '../stage';

/** How broad the jet is where it comes out and where it lands, and how far it is swept aside, m. */
const BROAD = [0.25, 2.2] as const,
  SWEEPS = 3;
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
  const to = [aimX + Math.sin(time * 0.6 + seed) * SWEEPS, aimY + Math.sin(time * 0.43 + seed) * SWEEPS * 0.6]; // prettier-ignore
  const reaches = clamp(time * SPEED);
  const place = (share: number): [number, number] => [
    from[0] + (to[0]! - from[0]) * share,
    from[1] + (to[1]! - from[1]) * share,
  ];
  if (reaches === 1) lands(stage, to[0]!, to[1]!, time - 1 / SPEED, seed);
  const lean = leanOf(to[0]! - from[0], to[1]! - from[1]);
  const [nx, ny] = [-(to[1]! - from[1]) / long, (to[0]! - from[0]) / long];
  // As many strands side by side as there is room for where it lands.
  const strands = Math.max(1, Math.round(BROAD[1] / (Math.abs(nx) * wide + Math.abs(ny) * tall)));
  const steps = Math.ceil((long * 1.6) / wide);
  for (let i = 0; i < steps * reaches; i++) {
    const share = i / steps;
    const [x, y] = place(share);
    // Which water it is that is here now: it carries its shape along.
    const own = Math.round((share - time * SPEED) * steps);
    const loose = clamp((share - BREAKS) / (1 - BREAKS));
    const ink = mix(WATER, BRIGHT, 0.25 + 0.75 * stage.dice(own, seed + 71));
    const broad = BROAD[0] + (BROAD[1] - BROAD[0]) * share;
    for (let strand = 0; strand < strands; strand++) {
      const roll = stage.dice(own * 4 + strand, seed + 72);
      if (roll < loose * 0.5) continue;
      const aside = ((strand + 0.5) / strands - 0.5) * broad + (roll - 0.5) * loose;
      const glyph = loose > 0.35 ? DROPS[Math.floor(roll * DROPS.length)]! : lean === '-' ? '=' : lean; // prettier-ignore
      stage.mark(x + nx * aside, y + ny * aside, glyph, mix(ink, WATER, loose * roll), On.lit | On.over); // prettier-ignore
    }
  }
};

/** How far from there drops fly, m. */
const SPLASH = 3.5;
/** Where it comes down it splashes, and what is hot there turns it to steam. */
function lands(stage: Stage, x: number, y: number, time: number, seed: number) {
  smoke(
    stage,
    {
      source: (n) => [
        x + (stage.dice(n, 73) - 0.5) * SPLASH,
        y + (stage.dice(n, 76) - 0.5) * SPLASH,
      ],
      heads: 6,
      lasts: 1.8,
      grows: [0.8, 2.4],
      drift: [-2.2, -3],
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
    const far = age * SPLASH;
    stage.mark(
      x + Math.cos(turn) * far,
      y + Math.sin(turn) * far,
      age < 0.4 ? 'o' : age < 0.75 ? "'" : '.',
      mix(BRIGHT, WATER, age),
      On.lit,
    );
  }
}
