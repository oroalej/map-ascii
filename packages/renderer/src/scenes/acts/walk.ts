import type { ScenePerson } from '@atlas/shared';
import type { Act } from '../act';
import { coffin, coffinSize, crowning, portrait, portraitSize, statue, statueSize } from '../andas'; // prettier-ignore
import { bust, person, roomOf, type Doing, type Kept, type Shoulders } from '../people';
import { sprite } from '../sprite';
import { clamp, On, type Plan, type Route, type Stage } from '../stage';

/** Steps a second at a walking pace of so many m a second, and how much faster they get running. */
const PACE = 1.8,
  STROLL = 3,
  HURRY = 1.8;
/** From this many abreast on they go shoulder to shoulder, if they don't march. */
const PACKED = 4;
/** Who marches in step, in straight ranks. */
const IN_STEP: ReadonlySet<ScenePerson> = new Set(['soldier-japanese', 'soldier-american', 'guard']); // prettier-ignore
/** What each of them has in their own hands. */
const KEPT: ReadonlySet<string> = new Set<Kept>(['basket', 'books', 'candle', 'desk', 'flowers', 'umbrella']); // prettier-ignore
/** How many carry the statue and a coffin, at most. */
const BEARERS = { image: 9, portrait: 6, coffin: 6 } as const;

/** Heads and shoulders as they walk in the thick of it. */
const SWAY: readonly Shoulders[] = ['##', '/#', '##', '#\\'];

export const walk: Act<'walk'> = (
  stage,
  { path, who, count, abreast = 1, speed = 2.5, start, stops, crowned, carries },
  time,
  seed,
) => {
  const route = stage.route(path);
  if (!route.length) return;
  const inStep = IN_STEP.has(who);
  const packed = abreast >= PACKED && !inStep;
  const [wide, tall] = packed ? [stage.wide * 3, stage.tall] : roomOf(stage);
  const [first, last] = [route.after(0), route.after(route.length)];
  const chord = Math.hypot(last.x - first.x, last.y - first.y);
  /** Whether they go round and round. */
  const round = chord < 1;
  /** Room along their way, the same all along it, so nobody falls behind in a bend. */
  const along = round ? 0.7 : Math.abs(last.x - first.x) / chord,
    up = round ? 0.7 : Math.abs(last.y - first.y) / chord;
  // With a blackboard between every two of them there is more of it.
  const behind = (along * wide + up * tall) * (carries === 'board' ? 1.5 : 1);

  // What they carry between them goes in the middle, and leaves a gap in their ranks.
  const heavy = carries === 'image' || carries === 'portrait' || carries === 'coffin' ? carries : undefined; // prettier-ignore
  const bearers = heavy ? Math.min(BEARERS[heavy], count) : 0;
  const [longest, broadest] =
    heavy === 'coffin' ? coffinSize(stage) : heavy === 'portrait' ? portraitSize(stage) : statueSize(stage); // prettier-ignore
  const gap = heavy === 'coffin' ? longest : along * longest + up * broadest;
  const leads = carries === 'cross' || carries === 'flag';
  const walkers = count - bearers;
  const ranks = Math.ceil((walkers - (leads ? 1 : 0)) / abreast) + (leads ? 1 : 0);
  const before = heavy ? Math.ceil(ranks / 2) : ranks;
  const hole = heavy ? gap + behind * 1.5 : 0;
  const long = ranks * behind + hole;

  // Without an end they are on their way already when the scene begins.
  const begun = start ?? (stops ? 0 : heavy ? before * behind + gap : Math.min(long, route.length * 0.6)); // prettier-ignore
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

  /** Where whoever holds the other end of a blackboard is. */
  let ahead: readonly [number, number] | undefined;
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
    const { x, y, angle } = inStep ? marched(stage, route, gone, behind) : route.after(gone);
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const file = (at % abreast) - (Math.min(abreast, walkers) - 1) / 2;
    const apart = Math.abs(sin) * wide + Math.abs(cos) * tall;
    const aside = first ? 0 : (file + (stage.dice(own, 8) - 0.5) * loose) * apart;
    const [px, py] = [x - sin * aside, y + cos * aside];
    if (!stage.sees(px, py, stage.wide * 4)) continue;
    if (packed) {
      const step = moves ? stage.beat(paces, stage.dice(own, 2)) & 3 : 0;
      bust(stage, who, own, Math.floor(px / stage.wide), Math.floor(py / stage.tall), SWAY[step]!, On.land); // prettier-ignore
      continue;
    }
    person(stage, who, own, px, py, angle, {
      ...doing(own),
      ...(carries === 'load' && who !== 'porter' && { with: 'bundle' }),
      ...(carries === 'bucket' && { with: 'bucket' }),
      ...(carries === 'torch' && { holds: 'torch' }),
      ...(first && { holds: carries }),
      ...(carries && KEPT.has(carries) && { keeps: carries as Kept }),
    });
    if (carries === 'board') {
      if (n % 2 && ahead) board(stage, (ahead[0] + px) / 2, (ahead[1] + py) / 2);
      ahead = n % 2 ? undefined : [px, py];
    }
  }

  if (!heavy) return;
  const gone = placeOf(ranks && before * behind + gap / 2 + behind * 0.25);
  if (gone === undefined) return;
  const { x, y, angle } = route.after(gone);
  if (heavy === 'coffin') {
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const [cw, ch] = roomOf(stage);
    // Three to each side, close to it.
    const side = (broadest + Math.abs(sin) * cw * 0.7 + Math.abs(cos) * ch * 0.8) / 2;
    for (let n = 0; n < bearers; n++) {
      const down = (((n >> 1) - 1) * longest) / 2.6,
        out = n & 1 ? side : -side;
      person(stage, who, seed * 512 + walkers + n, x + cos * down - sin * out, y + sin * down + cos * out, angle, doing(seed * 512)); // prettier-ignore
    }
    coffin(stage, x, y, angle);
    return;
  }
  // The statue faces us, so those who carry it are seen under its platform, with their hands up to
  // it, and to its sides.
  const [sw, sh] = [longest, broadest];
  const foot = y + sh * 0.15;
  const beside = (n: number, dx: number, dy: number, toward: number, does: Doing['does']) =>
    person(stage, who, seed * 512 + walkers + n, x + dx, foot + dy, toward, {
      ...doing(seed * 512 + walkers + n),
      ...(does && { does }),
    });
  if (crowned !== undefined) {
    // It stands on an altar, and they kneel before that in a bow.
    crowning(stage, x, foot - sh / 2, time - crowned);
    for (let n = 0; n < bearers; n++) {
      const off = n - (bearers - 1) / 2;
      const bow = (off / bearers) ** 2 * 12;
      beside(n, off * stage.wide * 7, (7 - bow) * stage.tall, -Math.PI / 2, 'kneels');
    }
    return;
  }
  const under = Math.min(bearers, Math.max(2, Math.round((sw * 0.8) / (stage.wide * 6))));
  for (let n = under; n < bearers; n++) {
    const row = (n - under) >> 1;
    beside(n, (n & 1 ? 1 : -1) * (sw / 2 + stage.wide * 4), -row * stage.tall * 4, angle, 'bears');
  }
  for (let n = 0; n < under; n++)
    beside(n, (n - (under - 1) / 2) * stage.wide * 6, stage.tall * 2, -Math.PI / 2, 'bears');
  (heavy === 'portrait' ? portrait : statue)(stage, x, foot - sh / 2);
};

/** A blackboard on its way, somebody's sums still on it. */
const BOARD: Plan = {
  glyphs: ['#=======#', '# 2+2=4 #', '# A B C #', '#=======#'],
  parts: ['fffffffff', 'f_wwwww_f', 'f_w_w_w_f', 'fffffffff'],
  inks: { f: 0xc08848, w: 0xffffff },
};
function board(stage: Stage, x: number, y: number) {
  const [col, row] = [Math.floor(x / stage.wide), Math.floor(y / stage.tall)];
  sprite(stage, BOARD, col - (BOARD.glyphs[0]!.length >> 1), row - 2, 0);
}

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
  const past = gone % behind;
  const [from, to] = [route.after(gone - past), route.after(gone)];
  const on = (value: number, unit: number) => Math.round(value / unit) * unit;
  return {
    x: on(from.x, stage.wide) + on(to.x - from.x, stage.wide) + stage.wide / 2,
    y: on(from.y, stage.tall) + on(to.y - from.y, stage.tall) + stage.tall / 2,
    angle: to.angle,
  };
}
