/** Those who direct the traffic, by a sign (life/narrows.ts) or by hand (life/enforcers.ts), and whistle. */
import type { SoundingAgent, Surroundings } from '@atlas/renderer';
import type { ShotName } from './synth';
import { BREATHS, WHISTLES } from './takes';
import { hearFrom } from './view';
import { type Cry, heardAt, within } from './wild';

type Work = NonNullable<SoundingAgent['work']>;
type Blast = 'flagWhistle' | 'haltWhistle' | 'goWhistle';
/**
 * What is whistled as a sign or a hand turns to this: a flagger's one short blast, and of a traffic
 * enforcer one long blast to stop and two short ones to go.
 */
const BLASTS: Partial<Record<Work, Blast>> = {
  stop: 'flagWhistle',
  halt: 'haltWhistle',
  beckon: 'goWhistle',
  'beckon-both': 'goWhistle',
};
/** One whistle is heard at a time, and all over the map no other within so many s of it. */
const APART = 3;
/**
 * An enforcer who has only just taken their place whistles as loud as they can. After that it is so
 * loud, and those who may go are often only waved on: so many times, 0-1, there is a whistle to it.
 */
const AFTER = { loud: [0.55, 0.9], go: 0.6 } as const;
/** Whoever wasn't looked at for this long, s, may have turned anywhere since. */
const STALE = 1;

const idOf = ({ inspectionId, drawSeed }: SoundingAgent) => inspectionId ?? drawSeed;
const isEnforcer = ({ people }: SoundingAgent) => people?.[0]?.kind === 'enforcer';
/** Every enforcer has a whistle of their own: the first of the takes that are blown on it. */
const whistleOf = (id: number) => BREATHS * (Math.abs(id) % WHISTLES);

/**
 * The blast for what they last had the traffic do, heard or not: with their hands down it still goes.
 * And whether they have begun, which an enforcer who walks up hasn't.
 */
type Order = { blast?: Blast | undefined; begun: boolean };

export class Whistles {
  private looked = -Infinity;
  private blew = -Infinity;
  /** Of those in view at the last look. */
  private orders = new Map<number, Order>();
  /** The blasts of the enforcer in view that may be next, each by its sound and take. */
  ready: readonly (readonly [name: ShotName, who: number])[] = [];

  /** What is heard of them at `now` (s). */
  step(s: Surroundings, now: number): Cry[] {
    if (now - this.looked > STALE) this.orders.clear();
    this.looked = now;
    const orders: typeof this.orders = new Map();
    const turned: { agent: SoundingAgent; id: number; name: Blast; meters: number }[] = [];
    let enforcer: number | undefined;
    for (const agent of s.agents) {
      const id = idOf(agent);
      const { work } = agent;
      const directs = !!work && (work === 'go' || work in BLASTS);
      if (id === undefined || !(directs || isEnforcer(agent))) continue;
      if (isEnforcer(agent)) enforcer ??= id;
      const last = this.orders.get(id);
      const blast = work ? BLASTS[work] : last?.blast;
      orders.set(id, { blast, begun: !!work || !!last?.begun });
      if (last && blast && blast !== last.blast)
        turned.push({ agent, id, name: blast, meters: hearFrom(s, agent).meters });
    }
    const known = this.orders;
    this.orders = orders;
    this.ready = enforcer === undefined ? [] : blastsOf(enforcer);
    if (!turned.length || now - this.blew < APART) return [];
    // Of two who turn at once it is the nearer one's.
    const heard = turned
      .sort((a, b) => a.meters - b.meters)
      .flatMap(({ agent, id, name }) => blown(s, agent, id, name, !known.get(id)!.begun))
      .slice(0, 1);
    if (heard.length) this.blew = now;
    return heard;
  }
}

const blastsOf = (id: number) =>
  (['haltWhistle', 'goWhistle'] as const).flatMap((name) =>
    Array.from({ length: BREATHS }, (_, breath) => [name, whistleOf(id) + breath] as const),
  );

/** The blast as they give it, if they do this time; `first`: they have only just taken their place. */
function blown(
  s: Surroundings,
  agent: SoundingAgent,
  id: number,
  name: Blast,
  first: boolean,
): Cry[] {
  // The traffic takes turns at a flagger's sign seldom enough for each of them.
  const flags = name === 'flagWhistle';
  if (name === 'goWhistle' && !first && Math.random() > AFTER.go) return [];
  return heardAt(s, agent, name).map(({ level, ...cry }) => ({
    ...cry,
    rate: flags ? 1 : within([0.98, 1.02]),
    level: { ...level, gain: level.gain * (flags || first ? 1 : within(AFTER.loud)) },
    ...(!flags && { who: whistleOf(id) + Math.floor(BREATHS * Math.random()) }),
  }));
}
