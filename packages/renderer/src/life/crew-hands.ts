/**
 * How each of a road crew (life/road-repair.ts) gets about and does their work: one thing after the
 * other, each brought to its end. Whoever is sent elsewhere finishes the stroke, turns round, walks
 * over with the tool in their hands, turns to what they do there and only then begins.
 */
import { sample } from './random';
import type { StreetWork } from './street-works';

/** Along the street, and right of its center line, m; or a way there. */
export type Spot = readonly [along: number, across: number];

export const HANDS = {
  /** m/s, and what they walk no further than without turning round, m, and how fast that is. */
  walk: 1.15,
  shuffle: { within: 0.8, pace: 0.5 },
  /** How they get going and stop again, m/s², and how fast they turn, rad/s. */
  speeds: 1.8,
  brakes: 1.5,
  turns: 4,
  /** How near to where they are to face they begin, rad. */
  faced: 0.15,
  /** How far they keep to their right from the straight way there, m, or to their left, or further,
   * until they come nobody nearer than so. */
  asides: [0.5, -0.5, 1, -1],
  clear: 0.8,
  stride: 0.7,
  /** How long a stroke takes, s, at the quickest, and how much longer at times. */
  strokes: { dig: 2.9, rake: 2.2, drill: 0.22 } as Partial<Record<StreetWork, number>>,
  slower: 0.3,
  /** After so many of their strokes they get their breath back, for so long, s. */
  breathers: { dig: 0.3, rake: 0.2 } as Partial<Record<StreetWork, number>>,
  breath: [0.5, 2.6],
  /** How long a sign takes to turn round, s. */
  sign: 0.5,
} as const;

/** What someone does, where, and what they face there; and where they throw what they dig up. */
export type Task = {
  at: Spot;
  faces: Spot;
  work?: StreetWork;
  /** Whose tool they have in their hands if they do nothing. */
  carries?: StreetWork;
  /** Goes there straight, whoever is near. */
  straight?: boolean;
  throws?: { to: Spot; what: 'soil' | 'gravel' };
};
export type Hand = {
  /** Decides whatever is left to chance about them. */
  seed: number;
  at: Spot;
  /** Which way they face, rad from along the street to its right. */
  way: number;
  task: Task;
  /** Where they come from, how far they keep to the right halfway, m along the way so far, and m/s. */
  from: Spot;
  aside: number;
  gone: number;
  pace: number;
  walked: number;
  /** Whether they are on their feet to somewhere, and whether they are at it. */
  walks: boolean;
  busy: boolean;
  /** How many strokes they have done, and how far they are with the next; s until that begins. */
  worked: number;
  rests: number;
  /** How long they have waited to go where they are sent, s. */
  waits: number;
};

const angleOf = ([x, y]: Spot) => Math.atan2(y, x);
/** The short way round from one to the other. */
const turned = (from: number, to: number) => {
  const by = to - from;
  return by - 2 * Math.PI * Math.round(by / (2 * Math.PI));
};

/** Someone who is there already. */
export const handAt = (seed: number, task: Task): Hand => ({
  ...{ seed, task, at: task.at, from: task.at, way: angleOf(task.faces) },
  // Not all of them at the same point of a stroke.
  worked: isSign(task.work) ? 1 : sample(seed, 0, 1),
  ...{ aside: 0, gone: 0, pace: 0, walked: 0, walks: false, busy: true, rests: 0, waits: 0 },
});

const isSign = (work: StreetWork | undefined) => work === 'stop' || work === 'go';

/** Whether they can go and do something else: nobody drops a full shovel. */
export const idles = ({ walks, busy, worked, task: { work } }: Hand) =>
  !walks && (!busy || !work || !HANDS.strokes[work] || isSign(work) || Number.isInteger(worked));

/** Where one who goes from one place to another is after a `share` of the way, so far aside halfway. */
const onWay = ([a, b]: Spot, [c, d]: Spot, aside: number, share: number): Spot => {
  const bulge = (aside * Math.sin(Math.PI * share)) / (Math.hypot(c - a, d - b) || 1);
  return [a + (c - a) * share - (d - b) * bulge, b + (d - b) * share + (c - a) * bulge];
};
export const apart = ([a, b]: Spot, [c, d]: Spot) => Math.hypot(c - a, d - b);

/** Gives them something to do, once they are ready for it; `around` is what they go round. */
export function give(hand: Hand, task: Task, around: readonly Spot[] = []) {
  const { work } = hand.task;
  // A sign turns round wherever they stand or go.
  if (isSign(work) && isSign(task.work) && task.work !== work) {
    hand.task = { ...hand.task, work: task.work };
    hand.worked = 0;
  }
  if (!idles(hand)) return;
  hand.task = task;
  if (isSign(task.work)) {
    if (!isSign(work)) hand.worked = 0;
  } else if (task.work !== work) hand.busy = false;
  const far = apart(hand.at, task.at);
  if (far < 0.02) return;
  hand.from = hand.at;
  hand.aside = 0;
  let clearest = -1;
  if (far >= HANDS.shuffle.within && !task.straight)
    for (const aside of HANDS.asides) {
      const ways = [0.2, 0.35, 0.5, 0.65, 0.8].map((share) =>
        onWay(hand.at, task.at, aside, share),
      );
      const clear = Math.min(HANDS.clear, ...ways.flatMap((p) => around.map((q) => apart(p, q))));
      if (clear > clearest) [clearest, hand.aside] = [clear, aside];
    }
  hand.gone = 0;
  hand.walks = true;
  // For a step they keep the tool where it is.
  hand.busy = isSign(task.work) || (far < HANDS.shuffle.within && task.work === work);
}

/** Moves them on. */
export function stepHand(hand: Hand, dt: number) {
  const { task, from } = hand;
  const { shuffle } = HANDS;
  const [x, y] = [task.at[0] - from[0], task.at[1] - from[1]];
  const far = Math.hypot(x, y);
  let goal = angleOf(task.faces);
  const turn = () => {
    const by = turned(hand.way, goal);
    hand.way += Math.sign(by) * Math.min(Math.abs(by), HANDS.turns * dt);
    return Math.abs(turned(hand.way, goal));
  };
  if (hand.walks) {
    const near = far < shuffle.within;
    const veers = (hand.aside * Math.PI * Math.cos((Math.PI * hand.gone) / far)) / far;
    if (!near) goal = angleOf([x, y]) + Math.atan(veers);
    const off = turn();
    const left = Math.max(0, far - hand.gone);
    const most = near ? shuffle.pace : HANDS.walk * Math.max(0, Math.cos(off)) ** 2;
    const pace = Math.min(most, Math.sqrt(2 * HANDS.brakes * left) + 0.02);
    hand.pace = Math.min(pace, hand.pace + HANDS.speeds * dt);
    const by = Math.min(left, (hand.pace * dt) / Math.hypot(1, veers));
    hand.gone += by;
    hand.walked += by;
    if (hand.gone >= far - 0.005) {
      hand.at = task.at;
      hand.pace = 0;
      hand.walks = false;
      return;
    }
    hand.at = onWay(from, task.at, hand.aside, hand.gone / far);
    if (!isSign(task.work)) return;
  } else if (turn() > HANDS.faced && !hand.busy) return;
  hand.busy = true;
  work(hand, dt);
}

function work(hand: Hand, dt: number) {
  const { seed, task } = hand;
  const takes = task.work && HANDS.strokes[task.work];
  // A sign turns, and is there.
  if (isSign(task.work)) {
    hand.worked = Math.min(1, hand.worked + dt / HANDS.sign);
    return;
  }
  if (!takes) return;
  if ((hand.rests -= dt) > 0) return;
  const stroke = Math.floor(hand.worked);
  const next = hand.worked + dt / (takes * (1 + HANDS.slower * sample(seed, stroke, 2)));
  if (next < stroke + 1) return void (hand.worked = next);
  hand.worked = stroke + 1;
  const [least, most] = HANDS.breath;
  const breathes = sample(seed, stroke, 3) < (HANDS.breathers[task.work!] ?? 0);
  hand.rests = breathes ? least + (most - least) * sample(seed, stroke, 4) : 0;
}
