/**
 * People on a map that leans. Wherever they are on the screen one looks down on their head and
 * shoulders, exactly as on a map without a tilt, with whatever they do and carry; those are where their
 * head is, and a little of their body goes back from there to their feet.
 */
import { raisedOf } from '../../tilt';
import { Role, type Stamp } from '../stamps';
import { extrude, type Lean, lifted, type Mark, postOf, type Raised, type Reach } from './board';

/** Their back is in the shade, or it would be one more shoulder. */
const BACK: Mark = [Role.shade, '8'];
/** From here up it is their back, 0-1 of the way, and their legs under that. */
const HIPS = 0.45;

/** Whoever is drawn as `flat` from above, standing `reach` m up. */
export function standPerson(flat: Stamp, lean: Lean, reach: Reach): Raised {
  if (!lean[0] && !lean[1]) return lifted(flat, lean, raisedOf(reach[1]));
  const [x, y] = [(flat.cols - 1) / 2, (flat.rows - 1) / 2];
  const legs: Mark = [Role.under, postOf(lean)];
  return extrude(flat, lean, reach, {
    top: (_at, role) => +(role !== Role.clear),
    side(at, _role, share) {
      const [col, row] = [at % flat.cols, Math.floor(at / flat.cols)];
      if (Math.max(Math.abs(col - x), Math.abs(row - y)) >= 0.6) return;
      return share > HIPS ? BACK : legs;
    },
  });
}
