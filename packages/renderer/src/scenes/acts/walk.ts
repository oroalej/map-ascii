import type { ScenePerson } from '@atlas/shared';
import type { Act } from '../act';
import { bearerAt, burden, spanOf } from '../andas';
import {
  bust,
  isGone,
  isMark,
  person,
  roomOf,
  type Carried,
  type Doing,
  type Shoulders,
} from '../people';
import { clamp, On, type Route, type Stage } from '../stage';

/** Steps a second at a walking pace of so many m a second, and how much faster they get running. */
const PACE = 1.8,
  STROLL = 3,
  HURRY = 1.8;
/** From this many abreast on they go shoulder to shoulder, if they don't march. */
const PACKED = 4;
/** Who marches in step, in straight ranks. */
const IN_STEP: ReadonlySet<ScenePerson> = new Set(['soldier-japanese', 'soldier-american', 'guard']); // prettier-ignore
/** What people carry between them, and how many of them do so at most. */
const BEARERS = { image: 9, icon: 6, coffin: 6, litter: 4 } as const;

/** Heads and shoulders as they walk in the thick of it. */
const SWAY: readonly Shoulders[] = ['##', '/#', '##', '#\\'];
/**
 * A throng round what it carries is pushed along and from side to side like water: how far, m, how
 * many times a second (in radians), and how many m along it that is behind.
 */
const SURGE = { far: 1.3, rate: 1.5, behind: 2.6 },
  SWELL = { far: 1.1, rate: 0.9, behind: 6 };
/** Those within so many m of it reach for it now and then, this share of them at a time. */
const REACH = 7,
  REACHING = 0.3;
/** How far a throng keeps from the middle of what it is round, m. */
const CLEAR = 2.8;

export const walk: Act<'walk'> = (
  stage,
  { path, who, count, abreast = 1, speed = 2.5, start, stops, faces, carries },
  time,
  seed,
) => {
  const route = stage.route(path);
  if (!route.length || (isGone(stage) && carries !== 'image')) return;
  const inStep = IN_STEP.has(who);
  const packed = abreast >= PACKED && !inStep;
  // What they carry between them goes in the middle, and leaves a gap in their ranks.
  const heavy = carries && carries in BEARERS ? (carries as keyof typeof BEARERS) : undefined;
  /** They are all round it, as close as they can be, and leave no more room than it takes. */
  const throng = heavy !== undefined && packed;
  const thick = Math.sqrt((isMark(stage) ? 1 : 3) * stage.wide * stage.tall);
  const [wide, tall] = throng
    ? [thick, thick]
    : packed && !isMark(stage)
      ? [stage.wide * 3, stage.tall]
      : roomOf(stage);
  const [first, last] = [route.after(0), route.after(route.length)];
  const chord = Math.hypot(last.x - first.x, last.y - first.y);
  /** Whether they go round and round. */
  const round = chord < 1;
  /** Room along their way, the same all along it, so nobody falls behind in a bend. */
  const along = round ? 0.7 : Math.abs(last.x - first.x) / chord,
    up = round ? 0.7 : Math.abs(last.y - first.y) / chord;
  const behind = throng ? thick : along * wide + up * tall;

  const bearers = heavy ? Math.min(BEARERS[heavy], count) : 0;
  const gap = heavy ? spanOf(stage, heavy, bearers, Math.atan2(up, along)) : 0;
  /** What each of the others has with them, or only the first; a porter has a load anyway. */
  const held: Doing =
    !carries || carries === heavy || (carries === 'load' && who === 'porter')
      ? {}
      : { with: carries === 'load' ? 'bundle' : carries === 'flags' ? 'pennant' : (carries as Carried) }; // prettier-ignore
  const leads = carries === 'cross' || carries === 'flag';
  const walkers = count - bearers;
  const ranks = Math.ceil((walkers - (leads ? 1 : 0)) / abreast) + (leads ? 1 : 0);
  const before = heavy ? Math.ceil(ranks / 2) : ranks;
  const hole = heavy && !throng ? gap + behind * 1.5 : 0;
  const long = ranks * behind + hole;

  // Without an end they are on their way already when the scene begins.
  const begun = start ?? (stops ? 0 : heavy ? before * behind + gap : Math.min(long, route.length * 0.6)); // prettier-ignore
  const to = faces && stage.spot(faces);
  const lead = stops ? Math.min(begun + time * speed, route.length) : begun + time * speed;
  const paces = 2 * PACE * clamp(speed / STROLL, 1, HURRY);
  const moves = !stops || lead < route.length;
  /** How far along the way what is `back` m behind the first one is, or nowhere. */
  const placeOf = (back: number) => {
    const all = route.length + (round ? 0 : long);
    const gone = stops ? Math.min(lead - back, route.length) : (((lead - back) % all) + all) % all;
    return gone < 0 || gone > route.length ? undefined : gone;
  };
  const doing = (own: number): Doing => ({
    ...(moves
      ? { walks: stage.beat(paces, inStep ? 0 : stage.dice(own, 2)) & 3 }
      : { stands: inStep ? 0 : look(stage, own) }),
  });

  /** How far the throng pushes whoever is `gone` m along the way, m along it and to the side. */
  const pushAt = (gone: number): readonly [number, number] =>
    throng
      ? [
          SURGE.far * Math.sin(time * SURGE.rate - gone / SURGE.behind),
          SWELL.far * Math.sin(time * SWELL.rate - gone / SWELL.behind),
        ]
      : [0, 0];
  /** Where what is in their middle is: too heavy to go as far as they do. */
  const pushedAt = (gone: number) => {
    const [surge, swell] = pushAt(gone);
    const { x, y, angle } = route.after(gone + surge * 0.4);
    return { x: x - Math.sin(angle) * swell, y: y + Math.cos(angle) * swell, angle };
  };
  /** What they carry is in their middle. */
  const middle = heavy && placeOf(throng ? long / 2 : ranks && before * behind + gap / 2 + behind * 0.25); // prettier-ignore
  const carried = middle === undefined ? undefined : pushedAt(middle);

  for (let n = 0; n < walkers; n++) {
    const own = seed * 512 + n;
    // Whoever holds the cross or the flag goes ahead of the ranks.
    const first = leads && n === 0;
    const at = leads ? n - 1 : n;
    const rank = first ? 0 : Math.floor(at / abreast) + (leads ? 1 : 0);
    const loose = inStep ? 0 : 0.3;
    const back = rank * behind + (rank >= before ? hole : 0);
    const gone = placeOf(back + (first ? 0 : (stage.dice(own, 7) - 0.5) * loose * behind));
    if (gone === undefined) continue;
    const [surge, swell] = pushAt(gone);
    const { x, y, angle } = inStep ? marched(stage, route, gone, behind) : route.after(gone + surge); // prettier-ignore
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const file = (at % abreast) - (Math.min(abreast, walkers) - 1) / 2;
    const apart = throng ? thick : Math.abs(sin) * wide + Math.abs(cos) * tall;
    const aside = first ? 0 : (file + (stage.dice(own, 8) - 0.5) * loose) * apart + swell;
    const [px, py] = [x - sin * aside, y + cos * aside];
    if (!stage.sees(px, py, stage.wide * 4)) continue;
    // Nobody but those who carry it is that close to it.
    if (throng && carried && Math.hypot(px - carried.x, py - carried.y) < CLEAR) continue;
    if (packed) {
      const step = moves ? stage.beat(paces, stage.dice(own, 2)) & 3 : 0;
      const near = throng && middle !== undefined && Math.abs(gone - middle) < REACH;
      const reaches = near && stage.dice(own, 71 + (stage.beat(0.8, stage.dice(own, 72)) & 255)) < REACHING; // prettier-ignore
      bust(stage, who, own, Math.floor(px / stage.wide), Math.floor(py / stage.tall), reaches ? '\\/' : SWAY[step]!, On.land, moves ? [px, py] : undefined); // prettier-ignore
      continue;
    }
    const heads = to && !moves ? Math.atan2(to[1] - py, to[0] - px) : angle;
    person(stage, who, own, px, py, heads, { ...doing(own), ...((first || !leads) && held) });
  }

  if (!heavy || !carried) return;
  const at = carried;
  burden(stage, heavy, at.x, at.y, at.angle, false, moves ? `carried${seed}` : undefined);
  // They keep in step, or it would sway.
  for (let n = 0; n < bearers; n++)
    person(stage, who, seed * 512 + walkers + n, ...bearerAt(stage, heavy, [n, bearers], at), at.angle, { ...doing(seed * 512), bare: true }); // prettier-ignore
};

/** Which step of `idle` whoever has arrived is on: they look about, each in their own time. */
const look = (stage: Stage, own: number) => {
  const turn = stage.beat(0.35 + stage.dice(own, 5) * 0.2, stage.dice(own, 6));
  const at = stage.dice(own * 31 + turn, 9);
  return at < 0.6 ? 0 : at < 0.8 ? 1 : 2;
};

/**
 * Where a rank is that keeps in line with the others: all of them go on by a character at the same
 * moment, or their ranks would ripple.
 */
export function marched(stage: Stage, route: Route, gone: number, behind: number) {
  // Those whom the map draws between its characters go on evenly.
  if (stage.walkers?.takes) return route.after(gone);
  const past = gone % behind;
  const [from, to] = [route.after(gone - past), route.after(gone)];
  const on = (value: number, unit: number) => Math.round(value / unit) * unit;
  return {
    x: on(from.x, stage.wide) + on(to.x - from.x, stage.wide) + stage.wide / 2,
    y: on(from.y, stage.tall) + on(to.y - from.y, stage.tall) + stage.tall / 2,
    angle: to.angle,
  };
}
