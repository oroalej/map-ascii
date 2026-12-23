import type { Act } from '../act';
import { carve, haltAt, isFar, placeOn, poseOn, seated, trail, type Dot } from '../crafts';
import { smoke } from '../smoke';
import { dimmed, mix, On } from '../stage';
import { wake } from '../vessels';

/** A small gunboat of the 1890s: how long it is and its beam, m. */
const LONG = 28,
  BEAM = 5;
/** m a second, and over how many m before its end it slows down. */
const PACE = 9,
  BRAKES = 20;
/** Where its parts are, m ahead of its middle: its two masts, its funnel, its cabin, and its guns. */
const MASTS = [8, -8],
  FUNNEL = 0,
  CABIN = [-3.4, 4.6] as const,
  GUNS = [10.5, -11.5];

const HULL = 0xffffff,
  DECK = 0xd2a468,
  HOUSE = 0xe8ddc4,
  STEEL = 0xb8c4d8;

/** What of it is `u` m ahead of its middle and `v` m to its right. */
function shipAt(u: number, v: number): Dot | undefined {
  const s = (2 * u) / LONG;
  // A sharp bow, and a round stern.
  const half = (BEAM / 2) * (s > 0.2 ? 1 - ((s - 0.2) / 0.8) ** 2 : 1 - Math.max(0, -s - 0.7) ** 2 * 6); // prettier-ignore
  const off = Math.abs(v);
  if (off > half) return undefined;
  if (off > half - 0.6) return ['#', HULL];
  if (u > CABIN[0] && u < CABIN[1] && off < 1.4) return ['#', off > 0.9 ? HOUSE : 0xfff6de];
  return ['=', DECK];
}

export const gunboat: Act<'gunboat'> = (stage, { path, speed = PACE }, time) => {
  const route = stage.route(path);
  const gone = stage.still ? route.length : haltAt(time * speed, route.length, BRAKES);
  const runs = gone < route.length - 1;
  const pose = seated(stage, poseOn(route, gone, LONG), [LONG, BEAM]);
  if (!stage.sees(pose.x, pose.y, LONG * 2)) return;
  const { wide, tall } = stage;
  wake(stage, route, gone - LONG / 2, BEAM / 2, runs ? 1 : 0);
  if (isFar(stage, LONG))
    trail(stage, route, gone + LONG / 2, LONG, (i, count) => (i < count ? ['#', HULL] : undefined));
  else {
    // Dark water round its hull, and foam along it: more at the bow while it runs.
    carve(
      stage,
      pose,
      [LONG + 2.5, BEAM + 2.5],
      (u, v) => {
        const inside = shipAt((u * LONG) / (LONG + 2.5), (v * BEAM) / (BEAM + 2.5));
        if (!inside) return undefined;
        const ahead = u / LONG + 0.5;
        const lap = stage.dice(Math.round(u * 2) + 64, stage.beat(runs ? 5 : 1.5, v) & 1023);
        const foam = Math.abs(v) > 1 && lap < (runs ? 0.15 + 0.6 * ahead : 0.2);
        return foam ? ['~', mix(0x5fa8e0, 0xf2fbff, runs ? 0.4 + 0.6 * ahead : 0.2)] : [' ', 0];
      },
      { flat: true, on: On.water },
    );
    carve(stage, pose, [LONG, BEAM], shipAt, { rim: true });
    // Its guns point ahead and astern; the masts are seen from their tips.
    for (const [i, u] of GUNS.entries()) {
      const tip = u + (i ? -1.8 : 1.8);
      stage.line(placeOn(pose, u, 0), placeOn(pose, tip, 0), STEEL, { glyph: '=' });
      stage.mark(...placeOn(pose, u, 0), 'O', STEEL);
    }
    for (const u of MASTS) stage.mark(...placeOn(pose, u, 0), '+', 0xf0c878);
    // Sailors on deck, where one can still tell them from the ship.
    if (wide < 1)
      for (const [u, v] of [
        [6.4, 1.1],
        [6, -1.2],
        [-5.2, 1],
        [-9.6, -0.8],
        [-6.4, -1.2],
      ] as const)
        // prettier-ignore
        stage.mark(...placeOn(pose, u, v), 'o', 0xf4f8ff);
  }
  const funnel = placeOn(pose, FUNNEL, 0);
  stage.mark(...funnel, '@', dimmed(0xf0c070, 0.1));
  // The wind takes its smoke aft while it runs, and off to one side, so that its deck shows.
  const drift = runs ? speed * 0.5 : 0.6;
  smoke(
    stage,
    {
      source: () => [funnel[0], funnel[1]],
      heads: runs ? 11 : 6,
      lasts: 5.5,
      grows: [Math.max(0.6, wide * 0.5), Math.max(3.4, tall)],
      drift: [-Math.cos(pose.angle) * drift + 1.2, -Math.sin(pose.angle) * drift - 2.8],
      thick: runs ? 0.85 : 0.55,
      color: 0xa8aab4,
      tag: 5,
    },
    time + 20,
  );
};
