/**
 * All Saints and All Souls among the graves: the candles (field.ts), who comes and what they bring
 * (people.ts), and what clicks light and lay there (answers.ts), in the cemeteries that the tiles have
 * (ground.ts), by the hours of the city's season (hours.ts).
 */
import type { EmojiMood } from '@atlas/shared';
import type { LifeTile } from '../life/simulate';
import type { Stage } from '../scenes/stage';
import { alleyOf, along } from './undas/alley';
import { sample } from '../life/random';
import { Answers, lngLatIn, placeIn, SAYS } from './undas/answers';
import { Field } from './undas/field';
import { inside, yardsOf, type Place, type Yard } from './undas/ground';
import { hourOf, type Hour } from './undas/hours';
import { Layer } from './undas/layer';
import { comes, doingOf, shelterOf, SITE } from './undas/families';
import { blesses, islands, ISLES, isShown, moving, priestAt, resting, sells, standsOf, THINGS } from './undas/people'; // prettier-ignore
import { layoutOf } from './undas/tombs';
import { Toll } from './toll';
import type { FestiveBubble } from './bubbles';
import type { WeatherSeen } from './weather';
import type { FestiveClick, Festivity, FestiveFrame, FestiveSound } from './types';

export type UndasSound =
  | 'undas-candles'
  | 'undas-family'
  | 'undas-talk'
  | 'undas-guitar'
  | 'undas-blessing'
  | 'undas-bell'
  | 'undas-vendor'
  | 'undas-broom';
/** A flame goes from grave to grave, one by the map's own candle; a family prays; somebody takes flowers. */
export type UndasTap = 'undas-candle' | 'undas-flame' | 'undas-prayer' | 'undas-flowers';
export type UndasSeen =
  'undas-candles' | 'undas-families' | 'undas-tents' | 'undas-blessing' | 'undas-stands';

/** From where on a cemetery is more than a character. */
const FROM_ZOOM = 14.5;
/** As close as this to a grave one is among them, and to a family or a stand it is them one clicks, m. */
const NEAR = { grave: 3.2, family: 2.6, stand: 2.2 };
/** The strokes of the chapel's bell as it tolls for the dead, s. */
const TOLLS = [0, 2.7, 5.4, 8.1, 10.8, 13.5, 16.2, 18.9, 21.6];
/** How often a vendor calls, s. */
const CALLS = 23,
  SWEEPS = 6.5;
/** Who talks while they are there: the others pray, play or work. */
const SITS: ReadonlySet<ReturnType<typeof doingOf>> = new Set(['camps', 'eats']);
/** Now and then a family says or feels something by itself: every so many s. */
const TELLS = 9;
/** How often a second those who stay at a grave are drawn anew. */
const STIRS = 3;

/** What one sees of them by what they do; whoever is at the grave itself says a word, or prays. */
const MOODS: Partial<Record<ReturnType<typeof doingOf>, EmojiMood>> = {
  ...{ paints: 'working', sweeps: 'working', camps: 'relaxed', eats: 'yummy', plays: 'music' },
};

export function undas(): Festivity {
  let known: readonly LifeTile[] = [];
  let yards: Yard[] = [];
  let wide = 1;
  let last: Stage | undefined;
  let told: { turn: number; bubble: FestiveBubble } | undefined;
  const crowd = new Layer();
  const field = new Field();
  const answers = new Answers();
  const bell = new Toll(TOLLS);
  const observed = ({ season, zoom }: FestiveFrame) => !!season?.candles && zoom >= FROM_ZOOM;
  const grounds = ({ tiles }: FestiveFrame) => {
    if (tiles.length !== known.length || tiles.some(({ life }, i) => life !== known[i]!.life)) {
      known = tiles;
      yards = tiles.length ? yardsOf(tiles) : [];
    }
    return yards;
  };

  /** The yard one clicks in, and where. */
  const under = ({ at }: FestiveClick, frame: FestiveFrame): [Yard, Place] | undefined => {
    for (const yard of grounds(frame)) {
      const place = placeIn(yard, at);
      const [x, y] = place;
      if (x < -20 || y < -20 || x > yard.east + 20 || y > yard.south + 20) continue;
      const among = yard.graves.some((grave) => Math.hypot(grave.x - x, grave.y - y) < NEAR.grave);
      const on = (ring: readonly Place[]) => inside(place, ring);
      if (among || (yard.rings.some(on) && !yard.holes.some(on))) return [yard, place];
    }
    return undefined;
  };

  /** Of a yard's families, the one closest to a place that is there, and `is` so. */
  const closest = (yard: Yard, [x, y]: Place, hour: Hour, is: (own: number) => boolean) => {
    let best: Place | undefined,
      least = Infinity;
    for (const n of yard.sites) {
      const grave = yard.graves[n]!;
      const at: Place = [grave.x - grave.dy * SITE, grave.y + grave.dx * SITE];
      const far = Math.hypot(at[0] - x, at[1] - y);
      if (far < least && is(grave.own) && comes(grave, hour)) [best, least] = [at, far];
    }
    return best && { at: best, far: least };
  };

  return {
    on(frame) {
      bell.watch(frame.season?.candles?.bells, frame.minutes);
      return observed(frame) && grounds(frame).length > 0;
    },
    hangs: ({ kind }) => kind === 'season-candle',
    draw(stage, frame) {
      const hour = hourOf(frame);
      wide = stage.wide;
      last = stage;
      answers.step(frame.time);
      field.bake(stage, grounds(frame), hour, answers.gifts);
      field.draw(stage, frame.wind);
      answers.draw(stage, field, hour);
      const sceneOn = (stage: Stage) => ({ stage, field, hour, wind: frame.wind, prays: (x: number, y: number) => answers.depth(stage, x, y) }); // prettier-ignore
      // Whoever stays with a grave only shifts from foot to foot.
      field.smoulders(stage, frame.wind);
      const rest = wide < THINGS ? resting : hour.cover && wide < ISLES ? islands : undefined;
      if (rest) crowd.lay(stage, STIRS, [yards.length, hour.night, Math.floor(hour.minutes)].join(), (own) => rest(sceneOn(own), yards)); // prettier-ignore
      const scene = sceneOn(stage);
      moving(scene, yards);
      if (wide < THINGS) answers.holding(scene);
      answers.errand(scene);
    },

    tap(click, frame) {
      const { agent, placed, ground, lamp } = click;
      // A lamp keeps its switch.
      if (lamp) return undefined;
      // A crown answers with whoever lives in it, and what isn't theirs with itself.
      if (ground === 'crown' || click.crowd || placed === 'carnival') return undefined;
      if (agent && !agent.season) return undefined;
      const found = under(click, frame);
      if (!found) return undefined;
      const [yard, place] = found;
      const hour = hourOf(frame);
      const alley = wide < THINGS && sells(hour) ? alleyOf(yard) : undefined;
      const stand = alley && standsOf(yard, alley).find(({ x, y }) => Math.hypot(x - place[0], y - place[1]) < NEAR.stand); // prettier-ignore
      const seen = last && field.lone && yard.each === 1 ? layoutOf(yard, last.wide, last.tall).has : undefined; // prettier-ignore
      // Once all the graves near it have flowers, it is a place like any other.
      if (stand && answers.send(yard, stand, alley, frame.time, seen)) return 'undas-flowers';
      const family = wide < THINGS && !placed ? closest(yard, place, hour, (own) => isShown(own, wide)) : undefined; // prettier-ignore
      if (agent || (family && family.far < NEAR.family)) {
        answers.pray(yard, family && family.far < 6 ? family.at : place, frame.time);
        return 'undas-prayer';
      }
      answers.light(yard, place, wide, frame.time, hour.cover > 0.3);
      return placed ? 'undas-flame' : 'undas-candle';
    },

    sounds(frame) {
      if (!observed(frame)) return [];
      const [west, south, east, north] = frame.bounds;
      const hour = hourOf(frame);
      // Of several cemeteries, the one whose graves are closest is heard.
      let yard: Yard | undefined,
        here: Place = [0, 0],
        least = Infinity;
      for (const one of grounds(frame)) {
        const place = placeIn(one, [(west + east) / 2, (south + north) / 2]);
        const far = Math.hypot(place[0] - Math.min(one.east, Math.max(0, place[0])), place[1] - Math.min(one.south, Math.max(0, place[1]))); // prettier-ignore
        if (far < least) [yard, here, least] = [one, place, far];
      }
      if (!yard) return [];
      const { time } = frame;
      const out: FestiveSound[] = [];
      const say = (of: UndasSound, at: Place, more: Partial<FestiveSound> = {}) => {
        const [lng, lat] = lngLatIn(yard, at);
        out.push({ of, lng, lat, ...more });
      };
      const site = closest(yard, here, { ...hour, folk: 9 }, () => true);
      if (site && hour.lit > 0.02) say('undas-candles', site.at, { level: Math.min(1, 1.5 * hour.lit) * (0.35 + 0.65 * hour.night) * (1 - 0.7 * hour.cover) }); // prettier-ignore
      // One family kneels and prays; the ones who sit round what they brought talk among themselves.
      const family = !hour.eve && closest(yard, here, hour, (own) => doingOf(own, hour) === 'kneels'); // prettier-ignore
      if (family) say('undas-family', family.at, { level: 0.7 * (1 - 0.4 * hour.cover) });
      const talk = closest(yard, here, hour, (own) => SITS.has(doingOf(own, hour)));
      if (talk) say('undas-talk', talk.at, { level: 1 - 0.5 * hour.cover });
      if (answers.praying?.yard === yard) say('undas-family', answers.praying.at);
      const player = hour.night > 0.5 && closest(yard, here, hour, (own) => doingOf(own, hour) === 'plays'); // prettier-ignore
      // In the rain only who has canvas over it still plays, and softly.
      if (player)
        say('undas-guitar', player.at, { level: 1 - 0.45 * hour.cover - 0.2 * hour.gale });
      const sweeper = hour.eve && closest(yard, here, hour, (own) => doingOf(own, hour) === 'sweeps'); // prettier-ignore
      if (sweeper) say('undas-broom', sweeper.at, { id: Math.floor(time / SWEEPS), age: time % SWEEPS }); // prettier-ignore
      const alley = alleyOf(yard);
      if (alley && blesses(hour)) {
        const { x, y } = along(alley, priestAt(frame, alley).gone);
        say('undas-blessing', [x, y], { level: 1 - 0.4 * hour.cover });
      }
      const stand =
        alley &&
        sells(hour) &&
        hour.folk > 0.2 &&
        standsOf(yard, alley)[Math.floor(time / CALLS) % 5];
      // Every other time nobody comes by to call to.
      if (stand && (hour.cover < 0.5 || Math.floor(time / CALLS) & 1)) say('undas-vendor', [stand.x, stand.y], { id: Math.floor(time / CALLS), age: time % CALLS }); // prettier-ignore
      const stroke = bell.step(frame.season?.candles?.bells, frame.minutes, time);
      if (stroke) say('undas-bell', [yard.east / 2, 0], stroke);
      return out;
    },

    seen(frame) {
      const hour = hourOf(frame);
      const near = wide < THINGS;
      const far = !near && hour.cover > 0 && wide < ISLES;
      const inView = (yard: Yard, at: Place) => {
        const [lng, lat] = lngLatIn(yard, at);
        const [west, south, east, north] = frame.bounds;
        return lng > west && lng < east && lat > south && lat < north;
      };
      const some = (yes: (yard: Yard) => boolean) => near && grounds(frame).some(yes);
      const doing = (are: (what: ReturnType<typeof doingOf>, own: number) => boolean) =>
        some((yard) =>
          yard.sites.some((n) => {
            const grave = yard.graves[n]!;
            return isShown(grave.own, wide) && comes(grave, hour) && are(doingOf(grave.own, hour), grave.own) && inView(yard, [grave.x, grave.y]); // prettier-ignore
          }),
        );
      const out: (UndasSeen | WeatherSeen)[] = [];
      // From close by the season has a row for them already.
      if (last && field.shows(last) && !frame.fixtures.some(({ kind }) => kind === 'season-candle')) out.push('undas-candles'); // prettier-ignore
      if (doing((what) => what !== 'camps')) out.push('undas-families');
      if (far && grounds(frame).some((yard) => yard.sites.some((n) => {
        const grave = yard.graves[n]!;
        return comes(grave, hour) && shelterOf(grave.own, hour) === 'tent' && inView(yard, [grave.x, grave.y]);
      }))) out.push('undas-tents'); // prettier-ignore
      if (doing((what, own) => what === 'camps' || shelterOf(own, hour) === 'tent')) out.push('undas-tents'); // prettier-ignore
      if (doing((_, own) => shelterOf(own, hour) === 'umbrella')) out.push('umbrellas');
      if (blesses(hour) && some((yard) => {
        const alley = alleyOf(yard);
        if (!alley) return false;
        const { x, y } = along(alley, priestAt(frame, alley).gone);
        return inView(yard, [x, y]);
      })) out.push('undas-blessing'); // prettier-ignore
      if (sells(hour) && some((yard) => {
        const alley = alleyOf(yard);
        return !!alley && standsOf(yard, alley).some(({ x, y }) => inView(yard, [x, y]));
      })) out.push('undas-stands'); // prettier-ignore
      return out;
    },

    bubbles(frame) {
      const { time, bounds } = frame;
      const out = answers.bubbles(time);
      const turn = Math.floor(time / TELLS);
      if (wide >= THINGS || time % TELLS > SAYS) return out;
      if (told?.turn !== turn) {
        const [west, south, east, north] = bounds;
        const hour = hourOf(frame);
        const there = grounds(frame).flatMap((yard) =>
          yard.sites.flatMap((n) => {
            const grave = yard.graves[n]!;
            if (!isShown(grave.own, wide) || !comes(grave, hour)) return [];
            const at = lngLatIn(yard, [grave.x - grave.dy * SITE, grave.y + grave.dx * SITE]);
            const [lng, lat] = at;
            return lng > west && lng < east && lat > south && lat < north ? [{ at, own: grave.own }] : []; // prettier-ignore
          }),
        );
        const one = there[Math.floor(sample(turn, 1, 671) * there.length)];
        if (!one) return out;
        const mood = MOODS[doingOf(one.own, hour)] ?? (turn & 1 ? 'pray' : undefined);
        const at = { id: `undas/by-itself/${turn}`, at: one.at, own: true };
        told = {
          turn,
          bubble: mood ? { ...at, mood } : { ...at, topic: 'undas', turn: turn >> 1 },
        };
      }
      return [...out, told.bubble];
    },

    clear() {
      answers.clear();
      told = undefined;
    },
  };
}
