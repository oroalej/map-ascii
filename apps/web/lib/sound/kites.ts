/** The kites in the air (`VisibleAgent.kite`), and the children who fly them. */
import type { SoundingAgent, Surroundings } from '@atlas/renderer';
import { carryOf } from './carry';
import { closeness, hearFrom, metersBetween } from './view';

/** A child no farther than this from under a kite, m, holds its line. */
const LINE_M = 59;

/** How near it is, 0-1, and on which side, -1 to 1. */
type Near = { near: number; pan: number };
export type KiteHeard = Near & {
  /** How hard the wind pulls at it, 0-1. */
  pull: number;
  /** The child nearest to it, if one flies it. */
  child?: Near;
};

/** The nearest kite within earshot. Another one, however hard it pulls, waits until it is nearer. */
export function kiteHeard(s: Surroundings): KiteHeard | undefined {
  let best: (KiteHeard & { agent: SoundingAgent }) | undefined;
  for (const agent of s.agents) {
    if (!agent.kite || agent.kite.held) continue;
    const from = hearFrom(s, agent, true);
    const near = closeness(from, carryOf('kite'));
    if (near > (best?.near ?? 0)) best = { near, pan: from.pan, pull: agent.kite.pull, agent };
  }
  if (!best) return;
  const { agent: kite, ...heard } = best;
  let away = LINE_M;
  let child: SoundingAgent | undefined;
  for (const agent of s.agents) {
    if (!agent.people?.some(({ figure }) => figure === 'child')) continue;
    const meters = metersBetween(kite, agent);
    if (meters > away) continue;
    away = meters;
    child = agent;
  }
  if (!child) return heard;
  const from = hearFrom(s, child);
  return { ...heard, child: { near: closeness(from, carryOf('kids')), pan: from.pan } };
}
