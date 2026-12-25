/**
 * Moves vehicles that are beside each other apart.
 */
import { asides, BESIDE, stepOut } from '../beside';
import { casters } from '../shade';
import { type Aside, frames, moved } from './known';
import { abreast, count, drawn, folk, list, owners, vehicles } from './list';
import { STRIDE } from './sheet';

/**
 * Moves the vehicles that are beside each other apart, with all that goes with them, so both are
 * whole (beside.ts). They part and close up bit by bit, on whole px as whoever glides.
 */
export function stepAside(box: readonly [number, number], time: number) {
  const by = asides(abreast, box);
  /** How far one is moved by now, on its way to where it is to be. */
  const eased = (id: number, x: number, y: number): Aside | undefined => {
    let now = moved.get(id);
    if (!now) {
      if (!x && !y) return;
      moved.set(id, (now = { x, y, time, frame: frames }));
    }
    // Whoever has just come into view is where it should be, and so is everybody where nothing moves.
    const seconds = now.frame < frames - 1 || !time ? Infinity : Math.max(0, time - now.time);
    const share = seconds === Infinity ? 1 : 1 - Math.exp(-seconds / BESIDE.seconds);
    now.x += (x - now.x) * share;
    now.y += (y - now.y) * share;
    now.time = time;
    now.frame = frames;
    if (x || y || Math.hypot(now.x, now.y) >= 0.5) return now;
    moved.delete(id);
    return;
  };
  const shift = (one: number, aside: Aside) => {
    const [x, y] = [Math.round(aside.x) / box[0], Math.round(aside.y) / box[1]];
    list[one * STRIDE]! += x;
    list[one * STRIDE + 1]! += y;
    casters.shift(one, x, y);
  };
  const at = new Map<number, Aside>();
  for (const [i, one] of vehicles.entries()) {
    const owner = owners[one]!;
    if (owner < 0 || abreast[i]!.stands) continue;
    const now = eased(owner, by[i * 2]!, by[i * 2 + 1]!);
    if (now) at.set(owner, now);
    abreast[i]!.x += now ? Math.round(now.x) : 0;
    abreast[i]!.y += now ? Math.round(now.y) : 0;
  }
  if (at.size)
    for (let one = 0; one < count; one++) {
      const aside = at.get(owners[one]!);
      if (aside) shift(one, aside);
    }
  for (const { id, from, end } of folk) {
    const place = from * STRIDE;
    const who = { stamp: drawn[from]!, x: list[place]! * box[0], y: list[place + 1]! * box[1] };
    const now = eased(id, ...stepOut(who, abreast, box));
    for (let one = from; now && one < end; one++) shift(one, now);
  }
}
