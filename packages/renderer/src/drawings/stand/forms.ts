/**
 * What movers/ asks for as it lays somebody out: how the drawing it is about to add stands up. All of it
 * is as high off the ground as `pen.base` says.
 */
import { type CraftType, VEHICLES } from '../../life/vehicles';
import { raisedOf } from '../../tilt';
import { heading } from '../movers/facing';
import type { Casting, Pen } from '../movers/pen';
import type { FigureName, Lamps } from '../stamps';
import { hasBody, standBody } from './bodies';
import { type Lean, lifted, type Raised, type Reach } from './board';
import { standCraft, standsUp } from './crafts';
import { standPerson } from './people';
import type { Form } from './up';

/** The lowest that anything is stood up, m: a puddle, a rope on the ground and a coin are flat. */
const LEAST = 0.3;

/** From so high up on to so much higher. */
const formOf = (
  { base, tips }: Pen,
  key: string,
  height: number,
  make: (flat: Parameters<Form['make']>[0], lean: Lean, reach: Reach) => Raised,
): Form => {
  const reach = [base, base + height] as const;
  return { key, from: reach[0], to: reach[1], tips, make: (flat, lean) => make(flat, lean, reach) };
};

/** A vehicle, a train's car or a boat that is drawn from a plan. */
export const craftForm = (
  pen: Pen,
  craft: CraftType,
  look: number,
  lamps: Lamps | undefined,
): Form | undefined => {
  if (!standsUp(craft)) return;
  const { drawnAt: angle, wide, tall } = pen;
  return formOf(pen, '', VEHICLES[craft].height, (flat, lean, reach) =>
    standCraft(flat, { craft, look, angle, cell: [wide, tall], lean, reach, lamps }),
  );
};

/** Somebody on foot, seated or aboard. One with no name is drawn some way of its own. */
export const personForm = (
  pen: Pen,
  name: FigureName | undefined,
  size: number,
  step: number,
  worn: number,
  height: number,
  /** Their hands are laid out by themselves. */
  swings = false,
): Form => {
  const way = Math.round(heading(pen) * 8) + pen.aside + pen.spin;
  const look = { name, size, step, worn, way, swings, cell: [pen.wide, pen.tall] } as const;
  return formOf(pen, name ? (swings ? 'swings' : '') : `${way & 7}`, height, (flat, lean, reach) =>
    standPerson(flat, look, lean, reach),
  );
};

/** One of the drawings by hand that is no person: an animal, two wheels, a cart. */
export const bodyForm = (pen: Pen, name: string, height: number): Form | undefined => {
  if (!hasBody(name)) return;
  const angle = 2 * Math.PI * heading(pen);
  const cell = [pen.wide, pen.tall] as const;
  return formOf(pen, `${Math.round(heading(pen) * 16) & 15}`, height, (flat, lean, reach) =>
    standBody(flat, name, angle, cell, lean, reach),
  );
};

/** Whatever has no side of its own, and only is up there: what somebody holds, smoke, a canopy. */
export const liftedForm = (pen: Pen, casts?: Casting): Form | undefined => {
  const high = pen.base + (casts?.up ?? 0);
  return high < LEAST ? undefined : upForm(pen, high);
};

/** A hand or a foot (movers/gait.ts), so high up on somebody. */
export const limbForm = (pen: Pen, up: number): Form => upForm(pen, pen.base + up);

const upForm = ({ tips }: Pen, high: number): Form => ({
  key: 'up',
  from: high,
  to: high,
  tips,
  make: (flat) => lifted(flat, [0, 0], raisedOf(high)),
});
