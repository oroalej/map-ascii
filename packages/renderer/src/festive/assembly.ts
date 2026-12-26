/**
 * The flag ceremony that opens a school's week, from above (SPEC.md §4): pupils line up by class in
 * their yard, stand still while the flag goes up, say the pledge with a hand raised, and stream into
 * their rooms. Which yards, and on which mornings, is the city's (atlas/gatherings.ts). No anthem is
 * played: one sees them sing it.
 */
import type { SchoolYard } from '@atlas/shared';
import { sample } from '../life/random';
import type { VisibleAgent } from '../life/simulate';
import { isGone, isMark } from '../scenes/people';
import { shouldered, type Uniform } from '../scenes/ranks';
import { clamp, mix, On, type Ink, type Stage } from '../scenes/stage';
import { lngLatOf, metersOf, poleAt, wayOf, type Meters } from '../yards';
import { courseAt, OPENS, phaseAt, type Course, type Phase } from './assembly/hours';
import { bareRod, raiseFlag } from './assembly/flag';
import { atPole, rowsOf, whereIs, type Rows } from './assembly/rows';
import type { FestiveBubble } from './bubbles';
import { brolly } from './shelter';
import type { FestiveFrame, FestiveSound, Festivity } from './types';
import { RAINCOATS, raincoatsOf, umbrellasOf, type WeatherSeen } from './weather';

export type AssemblySound =
  'assembly-bell' | 'assembly-yard' | 'assembly-flag' | 'assembly-pledge' | 'assembly-dismissed';
/** The flag beats in the wind; pupils wave, or giggle and are told to hush. */
export type AssemblyTap = 'assembly-flag' | 'assembly-wave' | 'assembly-giggle';
export type AssemblySeen = 'assembly-rows' | 'assembly-flag';

/** From where on rows of them can be told from the ground. */
const FROM_ZOOM = 16.4;
/** How far from the pole, and from the edge of a yard, a click still means that, m. */
const NEAR = { pole: 3, yard: 2.5 } as const;
/** How long an answer to a click lasts, s, and how far it spreads, m. */
const ANSWERS = { lasts: 3.4, reach: 7 } as const;
/** How often somebody speaks up by themselves, s. */
const SPEAKS = 7;

const SHIRT: Ink = 0xf6f8fc;
const SKIRTS: readonly Ink[] = [0x5f86d0, 0x5f86d0, 0xb0584f];
const HAIR: readonly Ink[] = [0x8a6a5c, 0x745448, 0x9a7458];
const RIBBONS: readonly Ink[] = [0xff7a6a, 0xffd24a, 0x7fc8ff];
const BLOUSES: readonly Ink[] = [0xe88fb4, 0xf0c25a, 0x8fd0a0, 0x9fb8f0, 0xd8a0e0];

type Answer = { yard: string; at: Meters; from: number; kind: AssemblyTap; turn: number };

/** Which way whoever looks to the flag holds up their right hand, as it is seen from above. */
const raised = (yard: SchoolYard) => (yard.faces === 2 || yard.faces === 3 ? '\\#' : '#/');

export function assembly(): Festivity {
  /** Since when it is looked at, where the clock stands still. */
  let looked: number | undefined;
  let answers: Answer[] = [];
  let turns = 0;
  let shown = new Set<AssemblySeen | WeatherSeen>();
  let scale = '';
  const layouts = new Map<string, Rows>();
  const yardsIn = ({ gathering, zoom }: FestiveFrame) => (zoom >= FROM_ZOOM && gathering?.yards) || []; // prettier-ignore

  /** How far it has got. */
  const now = ({ gathering, time }: FestiveFrame): readonly [Course, number, Phase] => {
    const [course, at] = courseAt(gathering?.since, time - (looked ?? time));
    return [course, at, phaseAt(course, at)];
  };
  /** In a storm they stay in their rooms, and there is no flag out. */
  const isOff = ({ weather }: FestiveFrame) => weather.gale > 0.6;
  const rowsIn = (stage: Stage, yard: SchoolYard) => {
    const key = `${stage.wide}/${stage.tall}/${!!stage.stand}`;
    if (key !== scale) layouts.clear();
    scale = key;
    let rows = layouts.get(yard.school);
    if (!rows) layouts.set(yard.school, (rows = rowsOf(stage, yard)));
    return rows;
  };
  const answerOf = (yard: SchoolYard, kind: AssemblyTap, time: number) =>
    answers.find((one) => one.yard === yard.school && one.kind === kind && time - one.from < ANSWERS.lasts); // prettier-ignore

  function drawYard(stage: Stage, frame: FestiveFrame, yard: SchoolYard) {
    const [cx, cy] = stage.spot(yard.at);
    if (!stage.sees(cx, cy, 60)) return;
    const [course, at, phase] = now(frame);
    const { time, weather, wind, night } = frame;
    const up = clamp((at - course.raises) / (course.pledges - course.raises));
    const [px, py] = poleAt(yard);
    const pole = [stage, cx + px, cy + py] as const;
    if (isOff(frame)) bareRod(...pole);
    else {
      raiseFlag(...pole, at >= course.over ? 1 : up, wind, { gale: weather.gale, pressed: time - (answerOf(yard, 'assembly-flag', time)?.from ?? -9) }); // prettier-ignore
      if (stage.sees(cx + px, cy + py)) shown.add('assembly-flag');
    }
    if (isGone(stage)) return;
    const rows = rowsIn(stage, yard);
    const [wx, wy] = wayOf(yard);
    const faces = Math.atan2(wy, wx);
    const { stand } = stage;
    const beat = stage.beat(3.2);
    const wave = answerOf(yard, 'assembly-wave', time) ?? answerOf(yard, 'assembly-giggle', time);
    const covered = umbrellasOf(0.4, weather);
    const coats = raincoatsOf(weather);
    const brollies: number[] = [];

    /** One of them with their middle there: from above, or standing. */
    const draw = (
      [x, y]: Meters,
      [coat, legs, hair]: Uniform,
      angle: number,
      arms: Parameters<typeof shouldered>[4],
      slim = true,
    ) => {
      if (!stand) {
        shouldered(stage, [coat, legs, hair], cx + x, cy + y, arms, On.land);
        // They are lost on sunlit ground: a file has it dark to both sides.
        const [col, row] = [Math.floor((cx + x) / stage.wide), Math.floor((cy + y) / stage.tall)];
        const beside = isMark(stage) ? 1 : 2;
        stage.whole(cx + x, cy + y, () => {
          for (const next of [col - beside, col + beside])
            if (stage.isFree(next, row)) stage.clear(next, row, On.land);
        });
        return;
      }
      const { relief, figure, SKIN } = stand;
      relief.at(cx + x, cy + y);
      const seen = relief.faces(Math.cos(angle), Math.sin(angle)) > 0.2;
      const lifted = typeof arms === 'string' && arms !== '##' && arms !== '#)';
      const step = typeof arms === 'number' ? 1 + (arms >> 1) : 0;
      figure(relief, { coat, legs, hair, face: seen ? SKIN : undefined, arms: lifted ? (arms === '\\/' ? 'up' : arms === '\\#' ? 'left' : 'right') : 'down', slim, step, on: On.land }, 0, slim ? 1.35 : 1.65); // prettier-ignore
    };

    for (const pupil of rows.pupils) {
      const { own, row } = pupil;
      const teacher = row < 0;
      // Some stay in, or come later, when it rains.
      if (!teacher && weather.cover && sample(own, 6, 691) < 0.3 * weather.cover) continue;
      if (weather.gale && sample(own, 7, 691) < 1.6 * weather.gale) continue;
      const there = whereIs(yard, rows, pupil, course, at);
      if (!there) continue;
      const { x, y, walks, angle } = there;
      if (!stage.sees(cx + x, cy + y, 3)) continue;
      shown.add('assembly-rows');
      const dice = sample(own, 4, 691);
      const coat = weather.cover > 0 && sample(own, 8, 691) < coats;
      let shirt = teacher ? BLOUSES[own % BLOUSES.length]! : (yard.wears?.[0] ?? SHIRT);
      if (coat) shirt = RAINCOATS[own & 3]!;
      const hair = !teacher && dice < 0.22 ? RIBBONS[own % 3]! : HAIR[own % 3]!;
      const legs = teacher ? 0x6a6f86 : (yard.wears?.[1] ?? SKIRTS[(pupil.of * 7) % 3]!);
      let arms: Parameters<typeof shouldered>[4] = '##';
      if (walks) arms = (beat + own) & 3;
      else if (wave && Math.hypot(x - wave.at[0], y - wave.at[1]) < ANSWERS.reach)
        arms = (stage.beat(4, dice) & 1) ? '\\/' : raised(yard); // prettier-ignore
      else if (phase === 'raises') arms = '#)';
      else if (phase === 'pledges') arms = raised(yard);
      // While they wait and while somebody speaks, one or another shifts from foot to foot.
      else if (phase !== 'hushes' && sample(own, stage.beat(0.7, dice) & 1023, 693) < 0.16)
        arms = dice < 0.5 ? '/#' : '#\\';
      if (isMark(stage) && !stand && arms !== '##' && typeof arms === 'string') shirt = mix(shirt, 0xffe9b0, 0.35); // prettier-ignore
      draw([x, y], [shirt, legs, hair], walks ? angle : faces, arms, !teacher);
      if (covered && sample(own, 9, 691) < covered) brollies.push(own, cx + x, cy + y);
    }

    // Two with the rope, and whoever leads the singing and the pledge.
    if (phase !== 'over' && at > 0.2 * course.hushes && at < course.streams + 8 && !isOff(frame)) {
      const { leader, hands } = atPole(yard);
      const hauls = phase === 'raises' ? (stage.beat(2.4) & 1 ? '/#' : '#\\') : '##';
      for (const [i, hand] of hands.entries()) draw(hand, [0xffe27a, yard.wears?.[1] ?? SKIRTS[0]!, HAIR[i]!], faces, hauls); // prettier-ignore
      const conducts = phase === 'raises' ? (stage.beat(1.6) & 1 ? '\\/' : '##') : phase === 'pledges' ? raised(yard) : '##'; // prettier-ignore
      draw(leader, [0xff9a5a, 0x5a6076, HAIR[1]!], faces + Math.PI, conducts, false);
    }
    for (let i = 0; i < brollies.length; i += 3)
      brolly(stage, brollies[i]!, brollies[i + 1]!, brollies[i + 2]!, night, On.land);
    if (brollies.length) shown.add('umbrellas');
  }

  /** Whether somebody of the simulation is where they line up: these stand in the rows instead. */
  const inYard = (yards: readonly SchoolYard[], agent: VisibleAgent) =>
    yards.some((yard) => {
      const [x, y] = metersOf(yard, [agent.lng, agent.lat]);
      return Math.abs(x) < yard.size[0] / 2 + 1 && Math.abs(y) < yard.size[1] / 2 + 1;
    });

  return {
    stands: true,
    anyone: true,
    on(frame) {
      const is = yardsIn(frame).length > 0;
      if (!is) looked = undefined;
      else looked ??= frame.time;
      return is;
    },
    draws(agent, frame) {
      if (agent.kind !== 'person' || agent.vehicle || isOff(frame)) return false;
      const phase = now(frame)[2];
      return phase !== 'over' && inYard(yardsIn(frame), agent);
    },
    // Those of all schools, for the ones on the screen are drawn here.
    hangs: (fixture) => fixture.kind === 'flagpole' && !!fixture.school,

    draw(stage, frame) {
      shown = new Set();
      answers = answers.filter(({ from }) => frame.time - from < ANSWERS.lasts);
      for (const yard of yardsIn(frame)) drawYard(stage, frame, yard);
    },

    tap({ at, agent, ground }, frame) {
      // A school's grounds are of the class of its buildings; its yard has none of these.
      if (ground === 'crown') return undefined;
      const [, , phase] = now(frame);
      if (isOff(frame)) return undefined;
      for (const yard of yardsIn(frame)) {
        const [x, y] = metersOf(yard, at);
        const [px, py] = poleAt(yard);
        const say = (kind: AssemblyTap) => {
          answers = answers.filter((one) => one.yard !== yard.school);
          answers.push({ yard: yard.school, at: [x, y], from: frame.time, kind, turn: turns++ });
          return kind;
        };
        if (Math.hypot(x - px, y - py) < NEAR.pole) return say('assembly-flag');
        if (phase === 'over' || (agent && !inYard([yard], agent))) continue;
        if (Math.abs(x) > yard.size[0] / 2 + NEAR.yard || Math.abs(y) > yard.size[1] / 2 + NEAR.yard) continue; // prettier-ignore
        // Nobody waves while the flag goes up.
        const still = phase === 'hushes' || phase === 'raises' || phase === 'pledges';
        return say(still ? 'assembly-giggle' : 'assembly-wave');
      }
      return undefined;
    },

    sounds(frame) {
      const yards = yardsIn(frame);
      if (!yards.length || isOff(frame)) return [];
      const [west, south, east, north] = frame.bounds;
      const middle = [(west + east) / 2, (south + north) / 2] as const;
      // Of several schools the nearest is heard.
      const far = (yard: SchoolYard) => Math.hypot(...(metersOf(yard, middle) as [number, number]));
      const yard = yards.reduce((a, b) => (far(b) < far(a) ? b : a));
      const [course, at, phase] = now(frame);
      const level = 1 - 0.4 * frame.weather.cover;
      const [lng, lat] = yard.at;
      const out: FestiveSound[] = [];
      // Two bells for each ceremony, or for each time round.
      const round = course.again ? Math.floor((frame.time - (looked ?? frame.time) + OPENS) / course.again) : frame.date; // prettier-ignore
      const id = 2 * round;
      const add = (of: AssemblySound, more: Partial<FestiveSound> = {}) => out.push({ of, lng, lat, ...more }); // prettier-ignore
      if (phase === 'over') return out;
      if (at < 5) add('assembly-bell', { id, age: at });
      if (at >= course.streams && at < course.streams + 5)
        add('assembly-bell', { id: id + 1, age: at - course.streams });
      if (phase === 'gathers') add('assembly-yard', { level: level * clamp(1.15 - at / course.hushes, 0.25, 0.8) }); // prettier-ignore
      if (phase === 'raises') add('assembly-flag', { level });
      if (phase === 'pledges') add('assembly-pledge', { level });
      if (phase === 'streams') add('assembly-dismissed', { level: level * clamp((course.over - at) / 6) }); // prettier-ignore
      return out;
    },

    bubbles(frame) {
      const { time } = frame;
      const yards = yardsIn(frame);
      if (isOff(frame) || !yards.length) return [];
      const [course, at, phase] = now(frame);
      const out: FestiveBubble[] = [];
      for (const { yard: school, at: where, kind, turn } of answers) {
        const yard = yards.find((one) => one.school === school);
        if (!yard) continue;
        const id = `assembly/${school}/${turn}`;
        const here = { id, at: lngLatOf(yard, where) };
        if (kind === 'assembly-giggle') {
          out.push({ ...here, mood: 'laugh' });
          out.push({ id: `${id}/hush`, at: lngLatOf(yard, atPole(yard).leader), mood: 'hush' });
        } else out.push({ ...here, mood: kind === 'assembly-flag' ? 'moved' : 'wave' });
      }
      if (out.length || phase === 'over') return out;
      const turn = Math.floor(time / SPEAKS);
      if (time % SPEAKS > ANSWERS.lasts) return out;
      for (const yard of yards) {
        const own = sample(turn, Math.round(yard.at[0] * 1e5) & 0xffff, 695);
        const rows = layouts.get(yard.school);
        if (!rows) continue;
        const { leader } = atPole(yard);
        const one = rows.pupils[Math.floor(own * rows.pupils.length)]!;
        const leads = lngLatOf(yard, leader);
        const id = `assembly/${yard.school}/by-itself/${turn}`;
        const pupil = () => {
          const there = whereIs(yard, rows, one, course, at);
          return there && lngLatOf(yard, [there.x, there.y]);
        };
        if (phase === 'raises') out.push({ id, at: leads, topic: 'flag-raising', turn });
        else if (phase === 'pledges')
          out.push({ id, at: turn & 1 ? leads : (pupil() ?? leads), topic: 'flag-pledge', turn }); // prettier-ignore
        else if (phase === 'hushes') out.push({ id, at: leads, mood: 'hush' });
        else {
          const from = pupil();
          if (!from) continue;
          if (phase === 'listens') out.push(turn % 3 ? { id, at: from, own: true, mood: own < 0.5 ? 'yawn' : 'sleepy' } : { id, at: leads, own: true, topic: 'flag-lineup', turn }); // prettier-ignore
          else if (phase === 'gathers') out.push(turn & 1 ? { id, at: from, own: true, topic: 'flag-lineup', turn } : { id, at: from, own: true, mood: own < 0.5 ? 'rushing' : 'yawn' }); // prettier-ignore
          else out.push(turn & 1 ? { id, at: from, own: true, topic: 'flag-dismissed', turn } : { id, at: from, own: true, mood: 'study' }); // prettier-ignore
        }
      }
      return out;
    },

    seen: () => [...shown],
    clear() {
      answers = [];
      looked = undefined;
    },
  };
}
