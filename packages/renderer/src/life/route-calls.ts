import type { RuntimeRoutes } from '@atlas/shared';
import { random } from './random';

const RAD = Math.PI / 180;
const M_PER_DEG = 111_320;
/** Closer to an end than this, m, a driver has arrived and is off to the other one. */
export const ARRIVED_M = 500;

type Line = RuntimeRoutes['lines'][number];
/**
 * Which way a jeepney or a bus is bound. Its driver takes one of the city's routes, most likely one
 * that goes the way they are driving, and keeps to it from then on. The streets they take are still
 * their own choice at every corner: a route is only what they call out.
 */
export class RouteCalls {
  private readonly at: Map<string, readonly [number, number]>;
  private readonly taken = new WeakMap<object, Line>();
  constructor(private readonly routes: RuntimeRoutes) {
    this.at = new Map(routes.ends.map(({ id, at }) => [id, at]));
  }
  /** The end they are on the way to: of the two, the one that is more ahead of them. */
  bound(
    owner: { rank: number },
    vehicle: string,
    from: readonly [number, number],
    ahead: readonly [number, number],
  ): string | undefined {
    const cos = Math.cos(from[1] * RAD);
    const [hx, hy] = [(ahead[0] - from[0]) * cos, ahead[1] - from[1]];
    const facing = Math.hypot(hx, hy) || 1;
    /** From 1 for an end straight ahead to -1 for one behind them. */
    const towards = (id: string) => {
      const [lng, lat] = this.at.get(id)!;
      const [x, y] = [(lng - from[0]) * cos, lat - from[1]];
      const far = Math.hypot(x, y);
      return far * M_PER_DEG < ARRIVED_M ? -1 : (x * hx + y * hy) / (far * facing);
    };
    let line = this.taken.get(owner);
    if (!line) {
      const lines = this.routes.lines.filter((l) => l.modes.some((mode) => mode === vehicle));
      const weights = lines.map(({ ends }) => 0.02 + Math.max(0, ...ends.map(towards)) ** 4);
      let pick =
        random(Math.floor(owner.rank * 2 ** 32) ^ 0x4c61b2e9)() *
        weights.reduce((a, b) => a + b, 0);
      line = lines.find((_, i) => (pick -= weights[i]!) < 0) ?? lines.at(-1);
      if (!line) return;
      this.taken.set(owner, line);
    }
    const [a, b] = line.ends;
    return towards(a) >= towards(b) ? a : b;
  }
}
