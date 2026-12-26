/** Whoever jogs or walks round an oval early in the morning, alone or in pairs, each in a lane and at a pace of their own. */
import { lapOf, laneOut, onTrack, type Oval } from '../../gatherings/oval';
import { sample } from '../../life/random';
import { clamp } from '../../scenes/stage';

/** One for so many m of the track, but no fewer and no more than these. */
const ROOM = { each: 24, least: 5, most: 17 } as const;
/** How many walk, and how many have somebody beside them. */
const WALKS = 0.3,
  PAIRS = 0.45;
/** How fast they go, m/s: slowest, and by how much more the fastest. */
const PACE = { walks: [1.2, 0.35], jogs: [2.2, 0.9] } as const;
/** They come and leave through this much of their hours at either end, and join across so much grass, m, within a minute. */
const COMES = 0.4,
  JOINS = 12;

export type Jogger = {
  /** Their own number: the same one has it all morning. */
  n: number;
  x: number;
  y: number;
  angle: number;
  /** 0-3 through a stride. */
  step: number;
};

/** All who are out just now. `rain`, 0-1, sends one after another home. */
export function joggersOf(
  oval: Oval,
  hours: readonly [from: number, to: number],
  { time, minutes, rain }: { time: number; minutes: number; rain: number },
  each: (jogger: Jogger) => void,
) {
  const span = (hours[1] - hours[0]) * COMES;
  const all = clamp(Math.round(lapOf(oval, oval.radius) / ROOM.each), ROOM.least, ROOM.most);
  for (let g = 0; g < all; g++) {
    if (sample(g, 1, 741) < 1.4 * rain) continue;
    // Between two full minutes, so nobody is halfway there on a clock that stands still.
    const came = minutes - (hours[0] + Math.floor(span * sample(g, 2, 741) ** 2)) - 0.2;
    const left = hours[1] - Math.floor(span * sample(g, 3, 741) ** 2) - 0.2 - minutes;
    // The first are there when it opens.
    const on = clamp((came >= 0 || g < 2 ? Math.min(g < 2 ? 1 : came, left) : 0) / 0.6);
    if (!on) continue;
    const walks = sample(g, 4, 741) < WALKS;
    const [least, more] = walks ? PACE.walks : PACE.jogs;
    const pace = least + more * sample(g, 5, 741);
    // Whoever walks keeps to the outside.
    const lane = walks ? oval.lanes - 1 - (g & 1) : g % Math.max(1, oval.lanes - 2);
    const out = laneOut(oval, lane + 0.5 * (sample(g, 6, 741) - 0.5));
    // By how much of a lap they have gone, so whoever joins is not carried along it.
    const lap = lapOf(oval, out);
    const gone = sample(g, 7, 741) * lap + pace * time;
    const inward = (1 - on) * Math.min(JOINS, out - 2);
    const at = onTrack(oval, out - inward, (gone / lap) * lapOf(oval, out - inward));
    const [sx, sy] = [-Math.sin(at.angle), Math.cos(at.angle)];
    const two = sample(g, 8, 741) < PAIRS;
    const stride = Math.floor(gone / (walks ? 0.65 : 0.95));
    for (let i = 0; i < (two ? 2 : 1); i++) {
      const aside = two ? (i ? 0.75 : -0.75) : 0;
      each({ n: 2 * g + i, x: at.x + sx * aside, y: at.y + sy * aside, angle: at.angle, step: (stride + i) & 3 }); // prettier-ignore
    }
  }
}
