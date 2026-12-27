/** Who is on the field at a sports meet: the teams in blocks before the stand, their tents, and those who run it. */
import { sample } from '../../life/random';
import type { Frame, Oval } from '../../gatherings/oval';
import { alongside, isMark } from '../../scenes/people';
import { clasped, closeOf, shouldered, uniformed, type Uniform } from '../../scenes/ranks';
import { clamp, mix, On, type Ink, type Stage } from '../../scenes/stage';
import { apart } from '../pupils';
import { brolly, sheet, yields } from '../shelter';
import type { FestiveFrame } from '../types';
import { RAINCOATS, raincoatsOf, umbrellasOf } from '../weather';
import type { Race } from './races';

/** A color each; which school has which is nobody's business. */
export const TEAMS: readonly Ink[] = [0xff5a4e, 0x5a9cff, 0xffd93c, 0x5fd86e, 0xff9a3c, 0xc583ff, 0x4fe0e0, 0xff86c0]; // prettier-ignore
const SHORTS: Ink = 0xd8dce6;
const HAIR: readonly Ink[] = [0x9a7c68, 0x86665a, 0xb08c68];
/** Whoever blows the whistle, holds a watch or carries the tape. */
const OFFICIAL: Uniform = [0xf8f8ff, 0x5a6076, 0xffb03c];

/** How many of a team stand in a block, side by side and one behind the other. */
const BLOCK = { files: 5, rows: 4 } as const;
/** How far in from the track the first of them are, and how far apart the blocks are, m. */
const FRONT = 6,
  APART = 11.6;
/** The tents of the teams: how far out from the track, and half their size, m. */
const TENT = { out: 6, half: [2.4, 1.8] } as const;
/** How far from one of them a click still means that team, m. */
const NEAR = 5.5;

/** Where a team's block has its middle, m of the complex. */
export const blockOf = (oval: Oval, side: 1 | -1, team: number): readonly [number, number] => [
  side * (oval.radius - oval.ring - FRONT - 3),
  (team - (TEAMS.length - 1) / 2) * Math.min(APART, (2 * oval.half + 6) / TEAMS.length),
];
/** Which team is there, if one is. */
export function teamAt(oval: Oval, side: 1 | -1, x: number, y: number): number | undefined {
  for (let team = 0; team < TEAMS.length; team++) {
    const [bx, by] = blockOf(oval, side, team);
    if (Math.hypot(x - bx, y - by) < NEAR) return team;
    if (Math.hypot(x - side * (oval.radius + TENT.out), y - by) < 4) return team;
  }
  return undefined;
}

/** `yells`: the team that jumps, since a click or because it has won. */
export function drawTeams(
  stage: Stage,
  frame: FestiveFrame,
  local: Frame,
  oval: Oval,
  side: 1 | -1,
  yells: ReadonlySet<number>,
): { stands: boolean; covered: boolean; tents: boolean } {
  const { weather, wind, night } = frame;
  const { stand } = stage;
  const seen = { stands: false, covered: false, tents: false };
  const [wide, tall] = closeOf(stage);
  // A gap between two of them, and whoever stands up hides who is right behind.
  const [across, down] = isMark(stage)
    ? [wide, tall]
    : [wide + stage.wide, stand ? 2 * tall : tall];
  const [ahead] = [local.turn + (side > 0 ? 0 : Math.PI)];
  const [fx, fy] = [Math.cos(ahead), Math.sin(ahead)];
  const [coats, covers] = [raincoatsOf(weather), umbrellasOf(0.45, weather)];
  // Which way they stand in rows on the screen: files run along whichever axis they face the most.
  const level = Math.abs(fx) >= Math.abs(fy);
  const [alongs, abreast] = level ? [across, down] : [down, across];
  const files = clamp(Math.round((level ? 6 : 8) / abreast), 3, BLOCK.files + 1);
  const deep = clamp(Math.round(7 / alongs), 2, BLOCK.rows);
  for (let team = 0; team < TEAMS.length; team++) {
    const coat = TEAMS[team]!;
    const [bx, by] = blockOf(oval, side, team);
    const tent = local.out(side * (oval.radius + TENT.out), by);
    if (stage.sees(...tent, 5) && weather.gale < 0.9) {
      const place = {
        x: tent[0],
        y: tent[1],
        cos: Math.cos(local.turn),
        sin: Math.sin(local.turn),
      };
      sheet(stage, place, [TENT.half[1], TENT.half[0]], team, frame, { ink: mix(coat, 0xffffff, 0.12) }); // prettier-ignore
      seen.tents = true;
    }
    const [x, y] = local.out(bx, by);
    if (!stage.sees(x, y, 9)) continue;
    const happy = yells.has(team);
    const beat = stage.beat(5);
    for (let row = 0; row < deep; row++)
      for (let file = 0; file < files; file++) {
        const own = (team << 6) | (row << 3) | file;
        // Those who run are not in it; and in the rain they go under their tents.
        if (
          sample(own, 1, 721) < 0.08 ||
          yields(own, 723, 0.5 * weather.cover + 0.5 * weather.gale)
        )
          continue;
        const [back, aside] = [(row - (deep - 1) / 2) * alongs, (file - (files - 1) / 2) * abreast];
        const [px, py] = level ? [x - Math.sign(fx) * back, y + aside] : [x + aside, y - Math.sign(fy) * back]; // prettier-ignore
        const jumps = happy && ((beat + own) & 1) === 0;
        const claps = sample(own, beat & 255, 725) < 0.08;
        const hair = HAIR[own % HAIR.length]!;
        seen.stands = true;
        const wears = sample(own, 2, 721) < coats ? RAINCOATS[own & 3]! : coat;
        if (sample(own, 3, 721) < covers) {
          brolly(stage, own, px, py, night, On.land);
          seen.covered = true;
        } else if (stand) {
          const { relief, figure, SKIN } = stand;
          relief.at(px, py);
          const face = relief.faces(fx, fy) > 0.2 ? SKIN : undefined;
          figure(relief, { coat: wears, legs: SHORTS, hair, face, arms: happy ? (jumps ? 'up' : 'out') : claps ? 'out' : 'down', on: On.land }, jumps ? 0.3 : 0, 1.6); // prettier-ignore
        } else {
          shouldered(stage, [wears, SHORTS, hair], px, py, jumps ? '\\/' : '##', On.land);
          if (claps && !jumps) clasped(stage, px, py, Math.atan2(fy, fx), On.land);
        }
      }
    if (weather.gale > 0.5) continue;
    // Their banner, ahead of them.
    const [qx, qy] = level ? [x + Math.sign(fx) * ((deep / 2) * alongs + 1.6), y] : [x, y + Math.sign(fy) * ((deep / 2) * alongs + 1.6)]; // prettier-ignore
    banner(stage, qx, qy, coat, wind, team);
  }
  return seen;
}

/** A team's flag on its pole, which beats in the wind. */
function banner(
  stage: Stage,
  x: number,
  y: number,
  ink: Ink,
  wind: FestiveFrame['wind'],
  own: number,
) {
  const { wide, tall, time } = stage;
  const beats = 2.4 + 2 * Math.min(1.5, wind.strength);
  if (stage.stand) {
    const { relief, stick, cloth } = stage.stand;
    relief.at(x, y);
    stick(relief, [x, y, 0], [x, y, 3.2], 0xc8d0de, On.land);
    cloth(relief, { top: 3.1, hoist: 1.1, long: 2.2, way: Math.atan2(wind.dir[1], wind.dir[0]), inks: [ink], own, beats, shine: 0.4, on: On.land }); // prettier-ignore
    return;
  }
  if (isMark(stage)) return stage.mark(x, y, '>', mix(ink, 0xffffff, 0.3), On.land);
  const [col, row] = [Math.floor(x / wide), Math.floor(y / tall)];
  const way = wind.dir[0] < -0.05 ? -1 : 1;
  const long = clamp(Math.round(2.2 / wide), 2, 5);
  stage.whole(x, y, () => {
    stage.set(col, row, '|', 0xc8d0de, On.land);
    stage.set(col, row + 1, 'o', 0xc8d0de, On.land);
    for (let c = 1; c <= long; c++) {
      const wave = Math.sin(time * beats - c * 0.9 + own);
      stage.set(col + c * way, row, wave > 0 ? '#' : '=', mix(ink, 0xffffff, wave > 0 ? 0.3 : 0.05), On.land); // prettier-ignore
    }
  });
}

/** One of those who run the meet, or of those who run or play: from above as the map draws people, or standing. */
export function drawOne(
  stage: Stage,
  [coat, legs, hair]: Uniform,
  x: number,
  y: number,
  angle: number,
  { step, up = false, grass = false }: { step?: number | undefined; up?: boolean; grass?: boolean } = {}, // prettier-ignore
) {
  if (!stage.sees(x, y, 5)) return;
  if (!stage.stand) {
    // The lanes of a track run on right beside them; among blades of grass they would be lost.
    uniformed(stage, [coat, legs, hair], x, y, angle, step, !grass);
    if (grass && isMark(stage)) apart(stage, x, y);
    // An arm up, beyond the shoulder.
    if (up && !isMark(stage)) alongside(stage, step === undefined ? undefined : `arm${coat}`, x + 2 * stage.wide, y - stage.tall, '/', coat, On.land); // prettier-ignore
    return;
  }
  const { relief, figure, SKIN } = stage.stand;
  relief.at(x, y);
  if (grass) relief.trace();
  const face = relief.faces(Math.cos(angle), Math.sin(angle)) > 0.2 ? SKIN : undefined;
  figure(relief, { coat, legs, hair, face, arms: up ? 'right' : step === undefined ? 'down' : step & 1 ? 'left' : 'right', step, on: On.land, goes: step === undefined ? undefined : [`goes${coat}`, x, y] }, 0, 1.65); // prettier-ignore
  if (grass) relief.rim(On.land);
}

/** The starter beside the first lane, with an arm up until the whistle, and two at the finish with the tape. */
export function drawOfficials(
  stage: Stage,
  local: Frame,
  oval: Oval,
  side: 1 | -1,
  race: Race,
  start: readonly [x: number, y: number],
) {
  const inner = oval.radius - oval.ring - 1.4;
  const outer = oval.radius + 1.4;
  const finish = -side * oval.half;
  const [fx, fy] = [local.turn + (side > 0 ? 0 : Math.PI), local.turn + (side > 0 ? Math.PI : 0)];
  drawOne(stage, OFFICIAL, ...local.out(...start), fx, { up: race.time > -3 && race.time < 1 });
  const [a, b] = [local.out(side * inner, finish), local.out(side * outer, finish)];
  drawOne(stage, OFFICIAL, ...a, fx);
  drawOne(stage, OFFICIAL, ...b, fy);
}
