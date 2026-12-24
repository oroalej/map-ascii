/** What drives along between the contingents: floats full of flowers, and trucks and jeeps of the army. */
import type { FormationPart } from '../../life/formation-layout';
import { carve, seated, type Dot, type Pose, type Size } from '../../scenes/crafts';
import { dimmed, mix, On, type Ink, type Stage } from '../../scenes/stage';
import type { Track } from './track';

const BLOOMS: readonly Ink[] = [0xff6fa3, 0xffffff, 0xffd23f, 0xff4d5e];
const LEAF: Ink = 0x3f9a4a,
  OLIVE: Ink = 0x7f9a4c,
  HELMET: Ink = 0xc8dc90,
  GLASS: Ink = 0x9fd8ff,
  SKIN: Ink = 0xe8b088;

const FLOAT: Size = [8.6, 4],
  TRUCK: Size = [7.4, 2.6],
  JEEP: Size = [3.6, 1.9];

/** Someone aboard who waves: an arm up on one side and then on the other. */
const waves = (stage: Stage, own: number): string => (stage.beat(3, stage.dice(own, 60)) & 1 ? 'Y' : '@'); // prettier-ignore

/** Garlands round its edge, a bed of leaves, and a tier of blooms with those who wave on it. */
function flowers(stage: Stage, own: number, petals: number, u: number, v: number): Dot {
  const [du, dv] = [Math.abs(u) / (FLOAT[0] / 2), Math.abs(v) / (FLOAT[1] / 2)];
  const out = Math.max(du, dv);
  const [a, b] = [Math.round((u + 8) / stage.wide), Math.round((v + 8) / stage.tall)];
  if (Math.abs(v) < 0.75 && Math.abs(Math.abs(u) - 1.5) < stage.wide * 0.55)
    return [waves(stage, own + a), u > 0 ? 0xffffff : 0xffe9a8];
  if (Math.hypot(du, dv) < 0.5) return ['*', petals ? 0xffffff : BLOOMS[2]!];
  if (out > 0.68) {
    const ink = BLOOMS[(a + b * 2 + own) % BLOOMS.length]!;
    return [(a + b) & 1 ? '@' : '*', mix(ink, 0xffffff, 0.3 * petals)];
  }
  return ['%', LEAF];
}

/** The cab with its windscreen, and helmets on two benches behind it. */
function truck(stage: Stage, own: number, u: number, v: number): Dot {
  const front = TRUCK[0] / 2;
  if (u > front - 0.8) return ['#', OLIVE];
  if (u > front - 0.8 - Math.max(0.7, stage.wide)) return ['=', GLASS];
  if (u > front - 2.6) return ['#', mix(OLIVE, 0xffffff, 0.15)];
  const bench = Math.floor((u + front) / Math.max(1, stage.wide * 1.9));
  const seat = (u + front) / Math.max(1, stage.wide * 1.9) - bench < 0.5;
  if (Math.abs(v) < 0.3 && stage.tall < 1) return ['=', dimmed(OLIVE, 0.45)];
  return seat ? [waves(stage, own + bench * 2 + +(v > 0)), HELMET] : ['=', dimmed(OLIVE, 0.25)];
}

function jeep(stage: Stage, own: number, u: number, v: number): Dot {
  if (u > 0.7) return ['#', OLIVE];
  if (u > 0.7 - Math.max(0.5, stage.wide * 0.9)) return ['=', GLASS];
  if (u < -1.2) return ['#', dimmed(OLIVE, 0.2)];
  return [waves(stage, own + +(v > 0)), u < -0.4 ? SKIN : HELMET];
}

/** One of them, its front `front` m along; `petals`: 1 while its flowers are thrown to the crowd. */
export function float(
  track: Track,
  { index, length }: FormationPart,
  front: number,
  petals: number,
) {
  const { stage } = track;
  const drive = (ahead: number, size: Size, at: (u: number, v: number) => Dot) => {
    const middle = front - ahead - size[0] / 2;
    const [a, b] = [middle + size[0] / 2, middle - size[0] / 2].map((s) => track.place(s, track.layout.across(s, 0))); // prettier-ignore
    if (!a || !b) return false;
    const angle = Math.atan2(a.y - b.y, a.x - b.x);
    const turn = Math.PI / 16;
    const pose: Pose = {
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
      angle: Math.round(angle / turn) * turn,
    };
    if (!stage.sees(pose.x, pose.y, size[0])) return false;
    carve(stage, seated(stage, pose, size), size, at, { on: On.land });
    return true;
  };
  switch (index % 3) {
    case 0:
      return drive((length - FLOAT[0]) / 2, FLOAT, (u, v) => flowers(stage, index * 32, petals, u, v)); // prettier-ignore
    case 1:
      return drive((length - TRUCK[0]) / 2, TRUCK, (u, v) => truck(stage, index * 32, u, v));
    default: {
      const near = drive(0, JEEP, (u, v) => jeep(stage, index * 32, u, v));
      return drive(5, JEEP, (u, v) => jeep(stage, index * 32 + 8, u, v)) || near;
    }
  }
}
