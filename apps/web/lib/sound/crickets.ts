/**
 * The crickets that go quiet where somebody walks or a car passes, and begin again behind them (SPEC.md
 * §4 "Noise"). The ground around the visitor is a grid of patches; each has its own few crickets, and
 * what is heard is all that still sing, from the side they are on.
 */
import type { SoundingAgent, Surroundings } from '@atlas/renderer';
import { trait } from './wild';
import { ramp } from './view';

const PATCH = {
  /** How far apart they are, and how far off the visitor still hears them, m. */
  size: 16,
  reach: 44,
  /** How close somebody has to come to one's middle, m. */
  walker: 12,
  wheels: 24,
  /** So long after that they wait, s, each its own time. */
  waits: [3.5, 9],
  /** They stop at once, and take so long to be all there again, s. */
  stops: 0.35,
  starts: 2.2,
} as const;
const METERS = 111_200;

type Patch = { level: number; until: number; seen: number };
/** How many of them sing, 0-1, and from which side. */
export type Singing = { level: number; pan: number };

const startles = ({ kind, vehicle, parked, rest, resting, aboard, speed }: SoundingAgent) =>
  vehicle
    ? !parked && kind !== 'boat' && speed !== 0 && PATCH.wheels
    : (kind === 'person' || kind === 'dog') && !rest && !resting && !aboard && PATCH.walker;

export class Crickets {
  private patches = new Map<string, Patch>();
  private looked = -Infinity;

  step({ bounds, agents, zoom }: Pick<Surroundings, 'bounds' | 'agents' | 'zoom'>, now: number) {
    const dt = Math.min(1, now - this.looked);
    this.looked = now;
    const [west, south, east, north] = bounds;
    const lat = (south + north) / 2;
    const down = METERS,
      across = METERS * Math.cos((Math.round(lat * 100) / 100) * (Math.PI / 180));
    // Meters from 0° 0', so that a patch stays where it is while the map moves.
    const [x, y] = [((west + east) / 2) * across, lat * down];
    const feet = agents.flatMap((agent) => {
      const reach = startles(agent);
      return reach ? [{ x: agent.lng * across, y: agent.lat * down, reach }] : [];
    });
    const { size, reach } = PATCH;
    let [all, sing, side] = [0, 0, 0];
    for (let i = Math.floor((x - reach) / size); i <= (x + reach) / size; i++)
      for (let j = Math.floor((y - reach) / size); j <= (y + reach) / size; j++) {
        const [px, py] = [(i + 0.5) * size, (j + 0.5) * size];
        const far = Math.hypot(px - x, py - y);
        if (far >= reach) continue;
        const key = `${i} ${j}`;
        let patch = this.patches.get(key);
        // Whatever comes into earshot has sung all along.
        if (!patch) this.patches.set(key, (patch = { level: 1, until: -Infinity, seen: now }));
        patch.seen = now;
        if (feet.some((foot) => Math.hypot(foot.x - px, foot.y - py) < foot.reach)) {
          const [least, most] = PATCH.waits;
          patch.until = now + least + (most - least) * trait(i * 7919 + j, Math.floor(now / 8));
        }
        patch.level =
          now < patch.until
            ? Math.max(0, patch.level - dt / PATCH.stops)
            : Math.min(1, patch.level + dt / PATCH.starts);
        const weight = (1 - far / reach) ** 1.5;
        all += weight;
        sing += weight * patch.level;
        side += (weight * patch.level * (px - x)) / reach;
      }
    for (const [key, { seen }] of this.patches) if (seen < now - 20) this.patches.delete(key);
    // From higher up there are more of them than anybody could hush.
    const close = ramp(16, 18, zoom);
    const level = all ? sing / all : 1;
    return {
      level: 1 - close * (1 - level),
      pan: sing ? (close * side) / sing : 0,
    } satisfies Singing;
  }
}
