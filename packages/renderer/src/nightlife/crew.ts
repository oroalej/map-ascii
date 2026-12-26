/**
 * Who works at a front and what stands there besides its tables: a waiter who goes round with a tray,
 * somebody at the grill, and the guests' motorcycles in a row at the curb. Each is where the clock says.
 */
import { walkFlap, type PersonLook } from '../life/people';
import { sample } from '../life/random';
import { Paint, VEHICLES } from '../life/vehicles';
import { GRILL } from './figures';
import type { Front, Seat } from './fronts';
import { along, EVENING, type Extra, lengthOf, placed, SEEDS, type Table, wayTo } from './tables';

export const CREW = {
  /** How long a waiter is at a table and inside, s. */
  serves: 4,
  inside: [2, 7],
  /** A round is at least so long, s: each begins a new one with the clock, wherever the table is. */
  round: 34,
  /** The cook turns the skewers and fans the coals by turns of so long, s. */
  turns: 3.1,
  /** Behind the grill, m. */
  behind: 0.85,
} as const;
const TAGS = { table: 41, waits: 42, comes: 43, paint: 44, aside: 45, apron: 46 } as const;
const APRONS = [Paint.white, Paint.red, Paint.graphite, Paint.green] as const;
const LABELS = {
  waiter: 'Waiter (simulated)',
  cook: 'Cook at the grill (simulated)',
  grill: 'Charcoal grill (simulated)',
  bike: 'Parked motorcycle (simulated)',
} as const;
const seedOf = (front: Front, one: number) => SEEDS + ((front.own * 8 + 4096 + one) % 0xfffff0);
const apronOf = ({ own }: Front) => APRONS[Math.floor(sample(own, 0, TAGS.apron) * APRONS.length)]!;

/** The waiter on the way to one table after another; nobody while they are inside. */
export function waiter(front: Front, tables: readonly Table[], time: number): Extra | undefined {
  const served = tables.filter(({ stage }) => stage === 'sits' || stage === 'goes' || stage === 'free'); // prettier-ignore
  if (!served.length) return undefined;
  const { round, serves, inside } = CREW;
  const clock = time / round + sample(front.own, 0, TAGS.waits),
    nth = Math.floor(clock);
  const dice = (tag: number) => sample(front.own, nth, tag);
  const { seat } = served[Math.floor(dice(TAGS.table) * served.length)]!;
  const way = wayTo(front, seat),
    far = lengthOf(way) / EVENING.walks;
  const at = (clock - nth) * round - inside[0] - (inside[1] - inside[0]) * dice(TAGS.waits);
  if (at < 0 || at > 2 * far + serves) return undefined;
  const [out, back] = [at < far, at > far + serves];
  const walked = (out ? at : back ? at - far - serves : 0) * EVENING.walks;
  const gone = out ? walked : back ? far * EVENING.walks - walked : far * EVENING.walks;
  const { spot, way: heads } = along(way, gone);
  const flap = out || back ? walkFlap(walked, EVENING.stride) : 0;
  const look: PersonLook = {
    ...{ figure: out ? 'chest-tray' : 'adult', paint: apronOf(front), lateral: 0, back: 0, flap },
    ...(!out && !back && { pose: 'gesture' }),
  };
  return {
    ...{ kind: 'person', drawSeed: seedOf(front, 0), flap, stays: true, people: [look] },
    ...placed(front, spot, back ? [-heads[0], -heads[1]] : out ? heads : [0, -1]),
    fieldLabel: LABELS.waiter,
  };
}

/** The grill, and whoever turns what is on it, their back to the wall. */
export function atGrill(front: Front, burns: boolean, time: number): Extra[] {
  const [x, y] = front.grill!;
  const place = placed(front, [x, y], [1, 0]);
  const grill: Extra = {
    ...{ kind: 'person', drawSeed: seedOf(front, 1), flap: 0, stays: true, ...place },
    drawn: [{ figure: GRILL[burns ? 'burns' : 'cold'], colors: [0x9aa0a6, 0x9aa0a6, 0xc0643a], bare: true, tall: 0.9 }], // prettier-ignore
    fieldLabel: LABELS.grill,
  };
  if (!burns) return [grill];
  const fans = Math.floor(time / CREW.turns + front.own) & 1;
  return [
    grill,
    {
      ...{ kind: 'person', drawSeed: seedOf(front, 2), flap: 0, stays: true },
      ...placed(front, [x, y + CREW.behind], [0, -1]),
      people: [{ figure: 'adult', paint: apronOf(front), lateral: 0, back: 0, flap: 0, ...(fans && { pose: 'gesture' }) }], // prettier-ignore
      fieldLabel: LABELS.cook,
    },
  ];
}

const { paints } = VEHICLES.motorcycle;
/** One of the motorcycles, its front wheel to the curb or away from it. */
export function bike(front: Front, seat: Seat): Extra {
  const dice = (tag: number) => sample(seat.own, 0, tag);
  const faces = sample(front.own, 0, TAGS.aside) < 0.7 ? 1 : -1;
  // None of them stands quite straight.
  const slant = (dice(TAGS.aside) - 0.5) * 0.3;
  return {
    ...{ kind: 'vehicle', vehicle: 'motorcycle', parked: true, stays: true, flap: 0 },
    ...{ drawSeed: seedOf(front, 16 + (seat.own - front.own)), fieldLabel: LABELS.bike },
    ...placed(front, [seat.along, seat.across + (dice(TAGS.comes) - 0.5) * 0.3], [slant, faces]),
    paint: paints[Math.floor(dice(TAGS.paint) * paints.length)]!,
  };
}
/** Whether somebody's stands there, by how many of the tables are taken. */
export const stands = ({ own }: Seat, taken: number) =>
  sample(own, 0, TAGS.comes) < Math.min(1, 0.15 + taken);
