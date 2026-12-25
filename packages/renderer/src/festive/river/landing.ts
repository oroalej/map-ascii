/** Fireworks over the landing, as the images come near their church. */
import { dimmed, mix, On, type Ink, type Stage } from '../../scenes/stage';
import type { FestiveWeather } from '../weather';
import type { Mirror } from './mirror';

/** From how far along on they go up. */
export const NEARS = 0.93;
/** One goes up every so many s, bursts at once for who looks down on it, and is gone after that. */
export const EVERY = 1.4;
const FALLS = 2.4;
/** How far from the landing they burst, and how far their sparks fly, m. */
const STRAYS = 38,
  BURST = 24;
const COLORS: readonly Ink[] = [0xffd060, 0xffffff, 0x8cc8ff, 0xffa0c0];
const ARMS = 16,
  SPARKS = 3;

/** Whether the `n`th goes up: every third in the rain, and none in a storm. */
export const goesUp = (n: number, { cover, gale }: Pick<FestiveWeather, 'cover' | 'gale'>) =>
  gale < 0.3 && (cover < 0.5 || n % 3 === 0);

/** `since` s after the first, over a place on the stage. */
export function fireworks(
  stage: Stage,
  mirror: Mirror | undefined,
  [x, y]: readonly [number, number],
  since: number,
  weather: FestiveWeather,
) {
  // From high up as many characters, not as many meters.
  const size = Math.max(BURST, stage.wide * 9);
  if (!stage.sees(x, y, STRAYS + size * 2)) return;
  const last = Math.floor(since / EVERY);
  for (let n = Math.max(0, last - 1); n <= last; n++) {
    const age = since - n * EVERY;
    if (age > FALLS || !goesUp(n, weather)) continue;
    const share = age / FALLS;
    const turn = stage.dice(n, 121) * 2 * Math.PI;
    const out = STRAYS * Math.sqrt(stage.dice(n, 122));
    const [bx, by] = [x + Math.cos(turn) * out, y + Math.sin(turn) * out];
    const ink = COLORS[n % COLORS.length]!;
    if (mirror) {
      // First its light, on the ground and on the water.
      stage.glow(bx, by, size * 1.7, ink, 0.55 * (1 - share) ** 2);
      mirror.shine(bx, by, size * 2.2, 0.8 * (1 - share) ** 2);
      continue;
    }
    // It is out at once and hangs there: characters that change take a moment to come up.
    const gone = size * (0.7 + 0.3 * stage.dice(n, 123)) * (1 - (1 - share) ** 6);
    for (let arm = 0; arm < ARMS; arm++) {
      const to = ((arm + stage.dice(n, 124)) / ARMS) * 2 * Math.PI;
      for (let i = 0; i < SPARKS; i++) {
        if (stage.dice(n * 64 + arm * 4 + i, 125) < share * share * 1.3) continue;
        const far = gone * (1 - i * 0.2);
        stage.mark(bx + Math.cos(to) * far, by + Math.sin(to) * far, i === 2 ? '+' : '*', dimmed(mix(0xffffff, ink, 0.3 + share), share * 0.35), On.lit); // prettier-ignore
      }
    }
  }
}
