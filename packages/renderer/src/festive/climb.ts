/**
 * Climbers on a mountain (SPEC.md §4): their tents glow at a camp on the trail in the evening, and
 * before dawn their headlamps go up to the top one behind the other. By day the next party comes up.
 * Whose trail and which hours is the city's (atlas/gatherings.ts); climb/hours.ts has where each group
 * is. In the woods one sees them in clearings, and of whoever is under the trees only the light.
 */
import type { EmojiMood } from '@atlas/shared';
import { sample } from '../life/random';
import { alongside, isGone, isMark, roomOf } from '../scenes/people';
import { mix, On, type Ink, type Stage } from '../scenes/stage';
import type { Meters } from '../yards';
import type { FestiveBubble } from './bubbles';
import { campAt, FILE, goneOf, tentsOf, type Camp, type Walk } from './climb/hours';
import { pool, tent } from './climb/tent';
import { Trail } from './climb/trail';
import { drawOne } from './meet/field';
import { RAINCOATS, raincoatsOf } from './weather';
import type { Climb, Parted, FestiveFrame, FestiveSound, Festivity, LngLat } from './types';

export type ClimbSound = 'climb-talk' | 'climb-guitar' | 'climb-steps' | 'climb-zip';
/** A tent was clicked, and lights up, or somebody on the trail, who waves. */
export type ClimbTap = 'climb-tent' | 'climb-wave';
export type ClimbSeen = 'climb-tents' | 'climb-lamps' | 'climb-hikers';

const FROM_ZOOM = 14.5,
  SPEAKS_FROM = 16.8;
/** How far off the middle of the trail they walk, m. */
const ASIDE = 0.5;
/** How far apart their tents are, m. */
const PITCH = 9;
/** And from the lantern in their middle. */
const HEARTH = 9.5;
/** How many sit round the lantern at most, of all who are up what share, and how far from it, m. */
const CIRCLE = { most: 7, share: 0.62, far: 1.9 } as const;
/** A headlamp lights the ground before it: how far ahead, and how far round that, m. */
const BEAM = { ahead: 3, reach: 8, strength: 0.72 } as const;
/** How far wisps of cloud part for a lamp on the trail, for the camp by night and for those at the top, m. */
const PARTS = { lamp: 7.5, camp: 15, top: 9 } as const;
/** What share of the trail under leaves one sees a lamp from above on, by stretches of so many m. */
const GLINTS = { share: 0.62, each: 1.1 } as const;
/** From so dark on they need a lamp. */
const DARK = 0.25;
/** How long an answer lasts, s, how near a click has to be, and how far a wave carries, m. */
const ANSWERS = { lasts: 7, tent: 3.4, walker: 4.5, top: 3, reach: 12 } as const;
const SPEAKS = 9,
  SAYS = 3.6;
/** After so many s that nobody looked, the small hours that are only shown begin anew. */
const AWAY = 45;
/** In such a storm nobody is up there. */
const GALE = 0.4;

const LAMP: Ink = 0xffe48c,
  LANTERN: Ink = 0xffc067;
const CLOTHS: readonly Ink[] = [
  0xff9a3c, 0x46b4ff, 0xffd93c, 0x5fe07a, 0xff5f56, 0xc08cff, 0x3fe0d0,
];
const COATS: readonly Ink[] = [0xff7a4a, 0x5ac8ff, 0xffe066, 0x9cf07a, 0xff8ac8, 0xe8ecf4];
const PACKS: readonly Ink[] = [0xd8483c, 0x3c78d8, 0x48a860, 0xe0a030];
const LEGS: Ink = 0x7d86a4,
  HAIR: readonly Ink[] = [0x9a7c68, 0x86665a, 0xc8c4c0];
/** Whoever leads them. */
const GUIDE: Ink = 0xc8f04a;

/** Where the click was: on a tent (whose number it has), at the lantern, on the trail or at the top. */
type Where = { tent: number } | 'camp' | 'trail' | 'top';
type Answer = { kind: ClimbTap; at: LngLat; from: number; turn: number; where: Where };
type Place = {
  of: Climb['of'];
  trail: Trail;
  /** Where they sit, in the open. */
  fire: Meters;
  tents: readonly Meters[];
  /** Where those at the top stand. */
  top: readonly Meters[];
};
/** Somebody who sits at the camp or stands at the top: which place they have there, of how many. */
type Resting = { own: number; guide: boolean; seat: number; of: number };
type Walker = {
  own: number;
  guide: boolean;
  x: number;
  y: number;
  angle: number;
  gone: number;
  way: 1 | -1;
};

export function climb(): Festivity {
  let answers: Answer[] = [];
  let parted: Parted[] = [];
  let turns = 0;
  /** Whether people are too small to be drawn. */
  let small = false;
  let shown = new Set<ClimbSeen>();
  let known: Place | undefined;
  let last: { frame: FestiveFrame; camp: Camp } | undefined;
  /** Since when an hour that is only shown has been, on the frame's clock, and which. */
  let since: { from: number; seen: number; minutes: number } | undefined;

  const placeOf = ({ of, isOpen }: Climb): Place => {
    if (known?.of !== of) {
      const trail = new Trail(of);
      const { x, y } = trail.after(trail.length);
      const fire = trail.clearings([0, 0], 1, 0, isOpen, 0)[0] ?? [0, 0];
      known = {
        of,
        trail,
        fire,
        tents: trail.clearings(
          fire,
          of.groups * Math.ceil((of.each + 1) / 2),
          PITCH,
          isOpen,
          HEARTH,
        ),
        top: trail.clearings([x, y], of.groups * (of.each + 1), 2.4, isOpen, 2.4),
      };
    }
    return known;
  };
  const campOf = (frame: FestiveFrame): Camp => {
    if (last?.frame !== frame) {
      const now = frame.gathering!.climb!;
      const { time, minutes } = frame;
      // Whoever picks the small hours sees them from the start.
      if (since?.minutes !== minutes || time - since.seen > AWAY || time < since.seen)
        since = { from: time, seen: time, minutes };
      since.seen = time;
      const when = { ...frame, clock: now.clock, shown: time - since.from };
      last = { frame, camp: campAt(now.of, placeOf(now).trail, when) };
    }
    return last.camp;
  };
  const isOn = ({ gathering, zoom, weather }: FestiveFrame) =>
    !!gathering?.climb && zoom >= FROM_ZOOM && weather.gale < GALE;

  /** Everybody of a group who is on the trail, the guide first. */
  const each = ({ trail }: Place, walk: Walk, take: (one: Walker) => void) => {
    const { group, way, from, to } = walk;
    const [low, high] = from < to ? [from, to] : [to, from];
    for (let i = 0; i < group.people; i++) {
      const own = group.own * 16 + i;
      const at = goneOf(walk, i);
      if (at <= low || at >= high) continue;
      const { x, y, angle } = trail.after(at);
      const aside = ASIDE * Math.sin(at * 0.17 + own * 2.3);
      take({
        ...{ own, gone: at, way, guide: i === 0 },
        x: x - Math.sin(angle) * aside,
        y: y + Math.cos(angle) * aside,
        angle: way > 0 ? angle : angle + Math.PI,
      });
    }
  };
  const nearest = (place: Place, { walks }: Camp, x: number, y: number) => {
    let best: Walker | undefined;
    let far = Infinity;
    for (const walk of walks)
      each(place, walk, (one) => {
        const d = Math.hypot(one.x - x, one.y - y);
        if (d < far) [best, far] = [one, d];
      });
    return { best, far };
  };
  /** Each tent that stands, how far it is lit, also by whoever a click has woken, and whether anybody is at home. */
  const tentsIn = (
    { tents }: Place,
    camp: Camp,
    take: (at: Meters, own: number, lit: number, home: boolean) => void,
  ) => {
    let n = 0;
    for (const { group, lit, home } of camp.tents)
      for (let i = 0; i < tentsOf(group); i++) {
        const at = tents[n++];
        if (!at) return;
        const own = group.own * 16 + i;
        const woken = answers.some(({ where }) => typeof where === 'object' && where.tent === own);
        take(at, own, woken ? 1 : lit(i), home);
      }
  };
  /** Who sits round the lantern, each at a place of their own: in the rain they go into their tents one after another. */
  const sittersOf = ({ up }: Camp, { weather }: FestiveFrame): Resting[] => {
    const counts = up.map(({ group }) => Math.ceil(CIRCLE.share * group.people));
    const of = Math.min(
      CIRCLE.most,
      counts.reduce((sum, count) => sum + count, 0),
    );
    const out: Resting[] = [];
    let seat = 0;
    for (const [k, { group, has }] of up.entries())
      for (let i = 0; i < counts[k]! && seat < of; i++, seat++) {
        const own = group.own * 16 + i;
        if (has(i) && sample(own, 9, 815) >= weather.cover)
          out.push({ own, guide: i === 0, seat, of });
      }
    return out;
  };
  /** Who stands at the top, and which place each has there. */
  const seersOf = ({ of }: Place, { top }: Camp): Resting[] =>
    top.flatMap(({ group, has }) =>
      Array.from({ length: group.people }, (_, i) => ({
        ...{ own: group.own * 16 + i, guide: i === 0 },
        ...{ seat: group.nth * (of.each + 1) + i, of: 0 },
      })).filter((_, i) => has(i)),
    );
  /** Whether somebody there waves back at a click. */
  const waves = (at: Where, own: number, frame: FestiveFrame) =>
    answers.some(({ where }) => where === at) &&
    sample(own, Math.floor(frame.time * 1.5) & 0xffff, 819) < 0.7;
  const wears = (own: number, guide: boolean, coats: number) =>
    [
      sample(own, 5, 815) < coats
        ? RAINCOATS[own & 3]!
        : guide
          ? GUIDE
          : COATS[own % COATS.length]!,
      LEGS,
      HAIR[own % HAIR.length]!,
    ] as const;

  /** A lamp on somebody's forehead: under the leaves one sees it through a gap now and then. */
  const lamp = (stage: Stage, x: number, y: number, one: Walker, dark: number, open: boolean) => {
    const { angle, gone, own } = one;
    const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
    const [ax, ay] = [x + dx * BEAM.ahead, y + dy * BEAM.ahead];
    stage.glow(ax, ay, BEAM.reach, LAMP, BEAM.strength * dark);
    const gap = open || sample(own, Math.floor(gone / GLINTS.each), 816) < GLINTS.share;
    if (!gap) return;
    stage.aloft = true;
    const afar = isGone(stage);
    // One a step ahead of their face, or it would hide who it is.
    const ahead = afar || isMark(stage) ? 0 : 1.5;
    stage.mark(x + dx * ahead * stage.wide, y + dy * ahead * stage.tall, '*', mix(0, open ? 0xfffbe6 : LAMP, 0.35 + 0.65 * dark), On.lit); // prettier-ignore
    if (open && !afar) pool(stage, ax, ay, 0.5 * BEAM.reach, LAMP, 0.9 * dark, 0);
    stage.aloft = false;
  };

  function drawWalks(stage: Stage, frame: FestiveFrame, place: Place, camp: Camp, middle: Meters) {
    const { night, weather, gathering } = frame;
    const dark = Math.max(0, (night - DARK) / (1 - DARK));
    const coats = raincoatsOf(weather);
    const waved = answers.find(({ where }) => where === 'trail');
    const [wx, wy] = waved ? place.trail.meters(waved.at) : [0, 0];
    const lights: (() => void)[] = [];
    const afar = isGone(stage);
    for (const walk of camp.walks) {
      let before = NaN;
      each(place, walk, (one) => {
        const [x, y] = [middle[0] + one.x, middle[1] + one.y];
        if (!stage.sees(x, y, 8)) return;
        const at = place.trail.lngLat(one.x, one.y);
        const open = gathering!.climb!.isOpen(at);
        if (dark > 0) {
          const joined = Math.abs(one.gone - before) < 2 * FILE;
          parted.push({ at, reach: PARTS.lamp, joined });
          before = one.gone;
          lights.push(() => lamp(stage, x, y, one, dark, open));
          shown.add('climb-lamps');
        }
        if (afar) return;
        shown.add('climb-hikers');
        // On open ground of a wood nothing is over them; elsewhere the map knows what is.
        stage.aloft = open && !stage.stand;
        const up = !!waved && Math.hypot(one.x - wx, one.y - wy) < ANSWERS.reach;
        const step = Math.floor(one.gone / 0.55 + one.own) & 3;
        drawOne(stage, wears(one.own, one.guide, coats), x, y, one.angle, { step, up, grass: true }); // prettier-ignore
        // What they carry for two days, on their back.
        if (
          !isMark(stage) &&
          !stage.stand &&
          walk.to !== place.trail.length &&
          walk.from !== place.trail.length
        ) {
          const [bx, by] = [Math.cos(one.angle), Math.sin(one.angle)];
          alongside(stage, `pack${one.own}`, x - 1.4 * bx * stage.wide, y - by * stage.tall, '#', PACKS[one.own & 3]!, On.land); // prettier-ignore
        }
        stage.aloft = false;
      });
    }
    for (const light of lights) light();
  }

  /** Whoever is up at the camp, round a lantern by night. */
  function drawUp(stage: Stage, frame: FestiveFrame, sitters: readonly Resting[], [x, y]: Meters) {
    const { night, weather, time } = frame;
    const dark = Math.max(0, (night - DARK) / (1 - DARK));
    if (!sitters.length || !stage.sees(x, y, 14)) return;
    stage.aloft = !stage.stand;
    if (dark > 0) {
      const strength = dark * (0.5 + 0.03 * Math.sin(time * 2.1));
      stage.glow(x, y, 13, LANTERN, 1.5 * strength, 1);
      stage.mark(x, y, '*', mix(LANTERN, 0xffffff, 0.35), On.lit | On.land);
    }
    if (!isGone(stage)) {
      shown.add('climb-hikers');
      const [wide, tall] = roomOf(stage);
      const [across, down] = [Math.max(CIRCLE.far, 1.1 * wide), Math.max(CIRCLE.far, 1.1 * tall)];
      for (const { own, guide, seat, of } of sitters) {
        const angle = ((seat + 0.3 * sample(own, 6, 815)) / of) * 2 * Math.PI;
        const [px, py] = [x + across * Math.cos(angle), y + down * Math.sin(angle)];
        drawOne(stage, wears(own, guide, raincoatsOf(weather)), px, py, angle + Math.PI, { up: waves('camp', own, frame), grass: true }); // prettier-ignore
      }
    }
    stage.aloft = false;
  }

  function drawTop(
    stage: Stage,
    frame: FestiveFrame,
    { top, trail }: Place,
    seers: readonly Resting[],
    middle: Meters,
  ) {
    // prettier-ignore
    if (!seers.length || !top[0]) return;
    const dark = Math.max(0, (frame.night - DARK) / (1 - DARK));
    parted.push({ at: trail.lngLat(...top[0]), reach: PARTS.top });
    for (const { own, guide, seat } of seers) {
      const spot = top[seat];
      if (!spot) continue;
      const [x, y] = [middle[0] + spot[0], middle[1] + spot[1]];
      if (!stage.sees(x, y, 6)) continue;
      if (dark > 0) stage.glow(x, y, 4, LAMP, 0.3 * dark);
      if (isGone(stage)) continue;
      shown.add('climb-hikers');
      stage.aloft = !stage.stand;
      // They look east, where the sun comes up, and now and then somebody throws up their arms.
      const up = waves('top', own, frame) || sample(own, Math.floor(frame.time / 2.5) & 0xffff, 817) < 0.14; // prettier-ignore
      drawOne(stage, wears(own, guide, raincoatsOf(frame.weather)), x, y, 0.5 * (sample(own, 7, 815) - 0.5), { up, grass: true }); // prettier-ignore
      stage.aloft = false;
    }
  }

  return {
    stands: true,

    on(frame) {
      if (!isOn(frame)) return false;
      const { tents, walks, top } = campOf(frame);
      return tents.length + walks.length + top.length > 0;
    },

    draw(stage, frame) {
      shown = new Set();
      parted = [];
      answers = answers.filter(({ from }) => frame.time - from < ANSWERS.lasts);
      const place = placeOf(frame.gathering!.climb!);
      const camp = campOf(frame);
      const middle = stage.spot(frame.gathering!.climb!.of.camp);
      const { night } = frame;
      small = isGone(stage);
      const [fx, fy] = place.fire;
      if (stage.sees(...middle, 60)) {
        const lit: [Meters, number, number][] = [];
        tentsIn(place, camp, ([x, y], own, light) => {
          const at: Meters = [middle[0] + x, middle[1] + y];
          if (!stage.sees(...at, 10)) return;
          shown.add('climb-tents');
          lit.push([at, own, light]);
          stage.aloft = !stage.stand;
          tent(stage, ...at, CLOTHS[own % CLOTHS.length]!, { lit: light, night, own: sample(own, 8, 815), on: On.land }); // prettier-ignore
          stage.aloft = false;
        });
        if (lit.length && night > DARK)
          parted.push({ at: place.trail.lngLat(fx, fy), reach: PARTS.camp });
        drawUp(stage, frame, sittersOf(camp, frame), [middle[0] + fx, middle[1] + fy]);
        if (!isGone(stage)) {
          stage.aloft = true;
          for (const [at, own, light] of lit)
            if (light * night > 0.1) pool(stage, ...at, 11, CLOTHS[own % CLOTHS.length]!, 0.95 * light * night, 0); // prettier-ignore
          stage.aloft = false;
        }
      }
      drawTop(stage, frame, place, seersOf(place, camp), middle);
      drawWalks(stage, frame, place, camp, middle);
    },

    tap({ at, ground, agent }, frame) {
      if (!isOn(frame) || agent || ground === 'crown') return undefined;
      const place = placeOf(frame.gathering!.climb!);
      const camp = campOf(frame);
      const [x, y] = place.trail.meters(at);
      const say = (kind: ClimbTap, where: Where) => {
        answers = [{ kind, at, from: frame.time, turn: turns++, where }];
        return kind;
      };
      const near = ([a, b]: Meters, far: number) => Math.hypot(a - x, b - y) < far;
      // From far up there is nobody to be seen, but for their lamps.
      if (!small || frame.night > DARK) {
        if (nearest(place, camp, x, y).far < ANSWERS.walker) return say('climb-wave', 'trail');
        if (near(place.fire, ANSWERS.walker) && sittersOf(camp, frame).length)
          return say('climb-wave', 'camp');
        if (
          seersOf(place, camp).some(
            ({ seat }) => place.top[seat] && near(place.top[seat], ANSWERS.top),
          )
        )
          return say('climb-wave', 'top');
      }
      let hit: number | undefined;
      tentsIn(place, camp, (tentAt, own, _, home) => {
        if (home && near(tentAt, ANSWERS.tent)) hit = own;
      });
      return hit === undefined ? undefined : say('climb-tent', { tent: hit });
    },

    sounds(frame) {
      if (!isOn(frame)) return [];
      const place = placeOf(frame.gathering!.climb!);
      const camp = campOf(frame);
      const { bounds, time, weather, minutes } = frame;
      const out: FestiveSound[] = [];
      const [lng, lat] = place.trail.lngLat(...place.fire);
      const up = sittersOf(camp, frame).length > 0;
      const calm = 1 - 0.6 * weather.rain;
      if (up) {
        out.push({ of: 'climb-talk', lng, lat, level: calm });
        if (minutes > 19 * 60) out.push({ of: 'climb-guitar', lng, lat, level: calm });
      }
      const [x, y] = place.trail.meters([(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2]);
      const { best, far } = nearest(place, camp, x, y);
      if (best && far < 80) {
        const [a, b] = place.trail.lngLat(best.x, best.y);
        out.push({ of: 'climb-steps', lng: a, lat: b, level: calm });
      }
      // Somebody opens their tent, as others get up.
      const zips = up ? Math.floor(time / 23) : undefined;
      if (zips !== undefined && time % 23 < 1) out.push({ of: 'climb-zip', lng, lat, id: zips, age: time % 23, level: 0.6 }); // prettier-ignore
      return out;
    },

    bubbles(frame) {
      if (!isOn(frame) || frame.zoom < SPEAKS_FROM) return [];
      const { time, night, weather, bounds, minutes } = frame;
      const place = placeOf(frame.gathering!.climb!);
      const camp = campOf(frame);
      const wet = weather.rain > 0.1;
      const dark = night > 0.5;
      const up = sittersOf(camp, frame).length > 0;
      // What is said at the lantern is for the evening.
      const evening = dark && minutes > 12 * 60 && up;
      if (answers.length)
        return answers
          .filter(({ from }) => time - from < SAYS)
          .map(({ at, turn, where }) => {
            const by = { id: `climb/${turn}`, at };
            const topic =
              where === 'trail'
                ? dark
                  ? 'climb-dark'
                  : 'climb-trail'
                : where === 'top'
                  ? 'climb-top'
                  : evening
                    ? 'climb-camp'
                    : where !== 'camp' && dark && !up
                      ? 'climb-asleep'
                      : undefined;
            // Whoever waves only does that every other time.
            if (topic && (typeof where === 'object' || turn & 1)) return { ...by, topic, turn };
            return { ...by, mood: wet ? 'rained' : 'wave' };
          });
      const turn = Math.floor(time / SPEAKS);
      if (time % SPEAKS > SAYS) return [];
      const own = sample(turn & 0xffff, 3, 814);
      const by = { id: `climb/by-itself/${turn}`, own: true };
      const say = (at: LngLat, topic: 'climb-camp' | 'climb-dark' | 'climb-trail' | 'climb-top' | undefined, moods: readonly EmojiMood[]): FestiveBubble[] => // prettier-ignore
        turn % 3 || !topic ? [{ ...by, at, mood: moods[Math.floor(own * moods.length)]! }] : [{ ...by, at, topic, turn }]; // prettier-ignore
      const inView = ([lng, lat]: LngLat) =>
        lng > bounds[0] && lng < bounds[2] && lat > bounds[1] && lat < bounds[3];
      const [x, y] = place.trail.meters([(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2]);
      const { best } = nearest(place, camp, x, y);
      const walker = best && place.trail.lngLat(best.x, best.y);
      if (place.top[0] && seersOf(place, camp).length) {
        const at = place.trail.lngLat(...place.top[0]);
        if (inView(at)) return say(at, 'climb-top', ['sunrise', 'photo', 'cold', 'happy']);
      }
      const middle = place.trail.lngLat(...place.fire);
      if (up && inView(middle) && (turn & 1 || !walker || !inView(walker)))
        return say(middle, evening ? 'climb-camp' : undefined, wet ? ['rained', 'cold'] : evening ? ['star', 'cold', 'music', 'feast'] : ['coffee', 'happy', 'cold']); // prettier-ignore
      if (!walker || !inView(walker)) return [];
      return say(walker, dark ? 'climb-dark' : 'climb-trail', wet ? ['rained', 'tired'] : dark ? ['tired', 'cold', 'yawn', 'star'] : ['tired', 'sprout', 'cool']); // prettier-ignore
    },

    seen: () => [...shown],
    parts: () => parted,
    clear() {
      parted = [];
      answers = [];
      last = undefined;
    },
  };
}
