import { ARTS } from '../../drawings/stamps';
import type { Act } from '../act';
import { facingOf, stepsOf } from '../people';
import { ease, type Paints } from '../stage';

const WHITE: Paints = { paint: 0xffffff, accent: 0xffe6c0, crown: 0xffffff };
/** They are let go within so many s, circle for a while, and then fly off, m a second. */
const LETS_GO = 1.6,
  CIRCLES = 6.5,
  OFF = 13;

export const doves: Act<'doves'> = (stage, { at, radius, count, every }, time, seed) => {
  const [x, y] = stage.spot(at);
  const since = every ? time % every : time;
  const size = stage.wide < 2.9 ? 0 : stage.wide < 6 ? 1 : 2;
  for (let n = 0; n < count; n++) {
    const own = seed * 256 + n;
    const up = since - stage.dice(own, 1) * LETS_GO;
    if (up < 0) continue;
    // Out from there all round, in widening rings the same way about, and higher as they go.
    const round = Math.min(up, CIRCLES + stage.dice(own, 2) * 2);
    const reach =
      radius * (0.12 + ease(0, CIRCLES, round) * (0.3 + 0.7 * Math.sqrt(stage.dice(own, 3))));
    const turn = (n / count + stage.dice(own, 4) * 0.1) * Math.PI * 2 + round * 0.8;
    const rise = round * radius * 0.03;
    const gone = (up - round) * OFF;
    // They leave along the ring, so nobody turns on the spot.
    const heads = turn + Math.PI / 2;
    const px = x + Math.cos(turn) * reach * 1.25 + Math.cos(heads) * gone,
      py = y + Math.sin(turn) * reach * 0.8 - rise + Math.sin(heads) * gone;
    if (!stage.sees(px, py, stage.wide * 2)) continue;
    const [facing, turned] = facingOf(heads);
    const steps = stepsOf(ARTS.pigeon[size]!, size > 1 ? 0 : facing);
    // Hard at first, and then they glide between two beats.
    const beats = stage.beat(up < 3 ? 9 : 5, stage.dice(own, 6)) & 3;
    const step = (beats === 3 ? 1 : beats) % steps.length;
    stage.art(`dove${size}/${facing}/${step}`, steps[step]!, px, py, WHITE, { turn: turned, bare: true }); // prettier-ignore
  }
};
