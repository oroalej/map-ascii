/**
 * Trains of the scenes, seen from above and as large as they are: a steam engine with its tender and
 * coaches, worked out for every character they cover (crafts.ts `carve`), and the map's own diesel.
 */
import type { SceneActOf } from '@atlas/shared';
import { carve, craft, haltAt, placeOn, type Dot, type Pose } from './crafts';
import { lighten } from './light';
import { clamp, dimmed, mix, On, type Ink, type Stage } from './stage';

/** A car on the track: how long it is, m, and what draws it, `gone` m on its way. */
export type Car = {
  length: number;
  draw: (stage: Stage, pose: Pose, gone: number) => void;
};
/** How broad they all are, m, and what is left between two of them. */
export const BROAD = 2.8,
  COUPLING = 0.8;

const STEEL = 0x8a97b0,
  BRASS = 0xffcf5a,
  RED = 0xd8452f;

/** How much light falls on something round that lies along its way, `v` of the way to its right side. */
const roundly = ({ angle }: Pose, v: number) =>
  clamp(0.52 + 0.62 * v * (Math.sin(angle) * 0.55 - Math.cos(angle) * 0.83));

/** Nothing but dark ground round a car, so it stands apart. */
export const apart = (stage: Stage, pose: Pose, length: number) =>
  carve(stage, pose, [length, BROAD + 1.2], () => [' ', 0]);

/** m from the middle of a steam engine: where its cab ends, its coal begins, and its boiler ends. */
const CAB = -1.8,
  COAL = -3.9,
  ROUND = 3.6;
/** Half as broad as its boiler, m, and how far it goes while its rods turn once. */
const BOILER = 0.95,
  TURN = 1.7;
/** Round boiler, funnel and dome, a cab at the back, and rods that drive its wheels. */
const steamer: Car = {
  length: 9,
  draw(stage, pose, gone) {
    const { length } = this;
    const at = (u: number, v: number): Dot | undefined => {
      const off = Math.abs(v);
      // A cab with a roof over it, open to the coal behind.
      if (u < CAB) return u < COAL ? ['=', 0x8f4a36] : ['#', off > 1.1 ? dimmed(RED, 0.25) : RED];
      if (off > BOILER) {
        if (u > 3.1) return undefined;
        const spoke = (((u - gone) % TURN) + TURN) % TURN;
        return spoke < TURN / 2 ? ['O', 0xff7a55] : ['=', 0xd6deec];
      }
      // Its front is round.
      if (u > ROUND && off > BOILER - (u - ROUND) * 0.8) return undefined;
      if (Math.abs(u + 0.5) < 0.28 || Math.abs(u - 1.5) < 0.28) return ['H', BRASS];
      const light = roundly(pose, v / BOILER);
      return [light > 0.62 ? 'M' : '#', mix(dimmed(STEEL, 0.35), 0xf2f6ff, light)];
    };
    carve(stage, pose, [length, BROAD], at, { flat: true });
    // Its dome and its funnel, the lamp, and the fire where the stoker feeds it.
    stage.mark(...placeOn(pose, 0.5, 0), '@', BRASS);
    stage.mark(...placeOn(pose, 2.8, 0), '@', 0xffa45a);
    lamp(stage, pose, length / 2 - 0.2, 0);
    stage.mark(...placeOn(pose, COAL - 0.2, 0), stage.beat(4) & 1 ? '%' : '&', 0xff9c2e, On.lit);
  },
};
/** A lamp `u` m ahead of the middle of a car and `v` m to its right, and how far it shines about, m. */
const SHINES = 7;
function lamp(stage: Stage, pose: Pose, u: number, v: number) {
  stage.mark(...placeOn(pose, u, v), '*', 0xfff2bd, On.lit);
  stage.glow(...placeOn(pose, u + 2, v), SHINES, 0xffd98a, 0.45);
}

/** Coal heaped between low walls. */
const tender: Car = {
  length: 5,
  draw(stage, pose) {
    carve(stage, pose, [this.length, BROAD], (u, v) => {
      if (Math.abs(v) > 0.95 || Math.abs(u) > 2.1) return ['#', RED];
      const lump = stage.dice(Math.round(u * 1.6 + 9) * 32 + Math.round(v * 1.6 + 9), 5);
      return ['%&@8'[Math.floor(lump * 4)]!, mix(0xa2a4b0, 0x4c4e5a, lump)];
    });
  },
};

/** Its roof of boards with a rib every few m, over a row of windows down both sides. */
const RIB = 2.4,
  PANE = 1.5;
const coach: Car = {
  length: 12,
  draw(stage, pose) {
    const { length } = this;
    carve(stage, pose, [length, BROAD], (u, v) => {
      if (Math.abs(u) > length / 2 - 0.4) return ['#', 0xa9552e];
      if (Math.abs(v) > 1.1)
        return (u + 60) % PANE < PANE * 0.55 ? ['o', 0xffe3a0] : ['#', 0xa9552e];
      const rib = Math.abs(((u + 60) % RIB) - RIB / 2) < 0.35;
      return [rib ? '=' : '#', mix(0xe4cd98, 0x2a2622, 0.2 + 0.4 * (1 - roundly(pose, v / 1.1)))];
    });
  },
};

/** The map's own diesel engine (life/vehicles.ts), its two lamps lit. */
const diesel: Car = {
  length: 14,
  draw(stage, pose) {
    craft(stage, 'locomotive', pose, { paint: 0xff8a2a, accent: 0x4d8df0, crown: 0xf4f4f4 });
    for (const side of [-1, 1]) lamp(stage, pose, this.length / 2 - 0.3, side * 0.7);
  },
};
/** And its coaches. */
const carriage: Car = {
  length: 18,
  draw(stage, pose) {
    craft(stage, 'coach', pose, { paint: 0xe9edf2, accent: 0x4d8df0, crown: 0xff8a2a });
  },
};

/** What pulls, and what is pulled; and where the funnel is, m from the front of the train. */
export const TRAINS = {
  steam: { engine: [steamer, tender], coach, funnel: 1.7 },
  diesel: { engine: [diesel], coach: carriage, funnel: 8 },
} as const satisfies Record<string, { engine: readonly Car[]; coach: Car; funnel: number }>;

/** All that a train is made of, and how long that is, m. */
export function trainOf({ look, cars }: SceneActOf<'train'>) {
  const { engine, coach } = TRAINS[look];
  const all: readonly Car[] = [...engine, ...Array.from({ length: cars }, () => coach)];
  return { all, long: all.reduce((sum, { length }) => sum + length + COUPLING, 0) };
}

/** How fast it goes if the scene doesn't say, m/s. */
export const SPEED = 12;
/** How long it brakes, m, for each m/s it goes. */
export const BRAKES = 2.6;
/** How long it stays away before it comes round again, s. */
const AWAY = 4;
/**
 * How far the front of a train is along its `way` m, and how fast it goes, 0-1 of its full speed,
 * `at` s after the act began.
 */
export function runOf(act: SceneActOf<'train'>, way: number) {
  const { speed = SPEED, ahead = 0, stops, waits } = act;
  const { long } = trainOf(act);
  const brakes = speed * BRAKES;
  if (stops)
    return (at: number) => {
      const wants = ahead + at * speed;
      return {
        gone: haltAt(wants, way, brakes),
        pace: clamp(1 - (wants - way + brakes) / (2 * brakes)),
      };
    };
  const lap = way + long + speed * AWAY;
  if (waits === undefined)
    return (at: number) => {
      const wants = ahead + at * speed;
      return { gone: wants < lap ? wants : wants % lap, pace: 1 };
    };
  // It gathers speed over as far as it takes to brake, which is as long as twice that way at full
  // speed; so each of the two costs it as much time as `brakes` m more of its way.
  const leaves = (lap - ahead + brakes) / speed,
    comes = (ahead + brakes) / speed;
  return (at: number) => {
    const turn = at < 0 ? at + waits + leaves + comes : at % (waits + leaves + comes);
    const off = (turn - waits) * speed;
    if (off <= 0) return { gone: ahead, pace: 0 };
    if (off < leaves * speed)
      return {
        gone: ahead + (off < 2 * brakes ? off ** 2 / (4 * brakes) : off - brakes),
        pace: clamp(off / (2 * brakes)),
      };
    const wants = off - leaves * speed;
    return {
      gone: haltAt(wants, ahead, brakes),
      pace: clamp(1 - (wants - ahead + brakes) / (2 * brakes)),
    };
  };
}

/** How far a headlamp reaches, m, how broad its beam is, and how much broader it gets on the way. */
const BEAM = 34,
  SLIT = 1.2,
  WIDENS = 0.24;
/** The light of a lamp on the way ahead of what is `u` m from its middle to its front. */
export function headlamp(stage: Stage, pose: Pose, u: number) {
  const { wide, tall } = stage;
  const [x, y] = placeOn(pose, u, 0);
  const [cos, sin] = [Math.cos(pose.angle), Math.sin(pose.angle)];
  const reach = BEAM * 1.1;
  if (!stage.sees(x, y, reach)) return;
  for (let row = Math.floor((y - reach) / tall); row <= (y + reach) / tall; row++)
    for (let col = Math.floor((x - reach) / wide); col <= (x + reach) / wide; col++) {
      const [dx, dy] = [(col + 0.5) * wide - x, (row + 0.5) * tall - y];
      const ahead = dx * cos + dy * sin;
      if (ahead <= 0 || ahead > BEAM) continue;
      const off = Math.abs(dy * cos - dx * sin) / (SLIT + ahead * WIDENS);
      if (off < 1) lighten(stage, col, row, 0xffe2a0, 0.62 * (1 - off * off) * (1 - ahead / BEAM));
    }
}

/** Which way the wind takes the clouds of a train that heads `angle`: across its way, or they would hide it. */
export function windAcross(angle: number): readonly [number, number] {
  const [nx, ny] = [-Math.sin(angle), Math.cos(angle)];
  // To the right or up the screen, whichever side that is.
  const side = Math.abs(nx) > 0.3 ? Math.sign(nx) : -Math.sign(ny);
  return [nx * side, ny * side];
}
/** From dense to thin. */
const CLOUD = '@&8%o*:.';

/**
 * One round cloud `age` s after it left the funnel at `x`, `y`: the wind takes it over whatever is
 * there, it swells, and comes apart. `size`: how large it is, 1 for that of a train.
 */
export function puff(
  stage: Stage,
  [x, y]: readonly [number, number],
  { age, lasts, size = 1, n, big, color, wind }: Puff,
) {
  const old = age / lasts;
  if (old < 0 || old >= 1) return;
  const side =
    size * (9 * (1 - Math.exp(-age * 1.1)) + age * 0.8) * (0.85 + 0.3 * stage.dice(n, 1));
  const radius = size * big * (0.34 + 2.5 * old ** 0.8) * (0.8 + 0.4 * stage.dice(n, 2));
  const [cx, cy] = [x + wind[0] * side, y + wind[1] * side + (stage.dice(n, 3) - 0.5) * radius];
  if (!stage.sees(cx, cy, radius)) return;
  const { wide, tall } = stage;
  for (let row = Math.floor((cy - radius) / tall); row <= (cy + radius) / tall; row++)
    for (let col = Math.floor((cx - radius) / wide); col <= (cx + radius) / wide; col++) {
      const [u, v] = [((col + 0.5) * wide - cx) / radius, ((row + 0.5) * tall - cy) / radius];
      const off = Math.hypot(u, v);
      if (off > 1) continue;
      const grain = stage.grain(col, row, 40 + (n & 7));
      // It frays from its edge inward.
      const thin = old * 0.95 + off * off * 0.4 + (grain - 0.5) * 0.35;
      if (thin > 1) continue;
      const light = clamp(0.8 - 0.5 * (u * 0.55 + v * 0.8) - off * 0.12);
      stage.set(
        col,
        row,
        CLOUD[Math.min(CLOUD.length - 1, Math.floor(Math.max(0, thin) * CLOUD.length))]!,
        dimmed(mix(dimmed(color, 0.55), 0xffffff, light), old * 0.5),
        On.over,
      );
    }
}
type Puff = {
  age: number;
  lasts: number;
  size?: number;
  n: number;
  big: number;
  color: Ink;
  wind: readonly [number, number];
};

/** White steam that rushes out of a valve and is gone, `old` 0-1. */
export function jet(stage: Stage, x: number, y: number, radius: number, old: number, n: number) {
  const { wide, tall } = stage;
  for (let row = Math.floor((y - radius) / tall); row <= (y + radius) / tall; row++)
    for (let col = Math.floor((x - radius) / wide); col <= (x + radius) / wide; col++) {
      const off = Math.hypot((col + 0.5) * wide - x, (row + 0.5) * tall - y) / radius;
      const thin = old + off * 0.3 + (stage.grain(col, row, n & 15) - 0.5) * 0.4;
      if (off < 1 && thin < 1)
        stage.set(col, row, thin < 0.35 ? '%' : thin < 0.6 ? 'o' : thin < 0.8 ? '*' : ':', mix(0xffffff, 0x8f97a6, old)); // prettier-ignore
    }
}
