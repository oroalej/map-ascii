import { expect, it } from 'vitest';
import type { CrashPair } from './crash-pair';
import type { CalledScene } from './crash-called';
import type { Car } from './crash-actors';
import type { Emerging } from './crash-gates';
import type { CrashStreet, Stand } from './crash-street';
import { bodiesOverlap, type Body } from './occupancy';
import type { Gatherer } from './simulate';
import { housedRows, standerAt } from './testing/housed-rows';
import { at } from './testing/service';

type Called = { pair?: CrashPair; scene?: CalledScene };
type Inside = { called: Called[] };

/** An accident that somebody has called, and what of it is outside the traffic. */
function called() {
  const t = housedRows();
  t.step();
  t.acts = { orders: [{ id: 1, kind: 'accident', at: at([220, 300]) }] };
  t.until(() => !!t.world.orders?.receipts.length, 30, 0.1);
  t.acts = undefined;
  const one = () => (t.world.crash as unknown as Inside).called[0];
  const [life] = t.lives();
  const bodyOf = (car: Car, street: CrashStreet): Body => {
    const { x, y } = street.inTile(car.stand),
      nose = street.bumper(car.stand, 2);
    return { x, y, hx: nose.x - x, hy: nose.y - y, length: car.long, width: car.wide };
  };
  /** Somebody stands so far before one's bumper. */
  const before = (car: Car, street: CrashStreet, far: number) => {
    const g = standerAt(...pointOf(street.bumper(car.stand, car.long + 2 * far)));
    life!.gatherers.push(g);
    return g;
  };
  const hits = (car: Car, street: CrashStreet, g: Gatherer) =>
    bodiesOverlap(bodyOf(car, street), life!.groundBodies(g)[0]!, 0);
  return { t, one, life: life!, before, hits };
}
const pointOf = ({ x, y }: { x: number; y: number }) => [x, y] as const;

it('stops for whoever stands before it as it comes out of a garage, and goes on after them', () => {
  const { t, one, life, before, hits } = called();
  const { pair } = one()!,
    [car] = pair!.cars;
  t.until(() => false, 0.5, 0.1);
  const g = before(car!, pair!.street, 3);
  const from = { ...car!.stand };
  let ran = false;
  t.until(
    () => false,
    12,
    0.1,
    () => void (ran ||= hits(car!, pair!.street, g)),
  );
  expect(ran).toBe(false);
  expect(pair!.cars).toContain(car);
  const gone = Math.hypot(car!.stand.along - from.along, car!.stand.right - from.right);
  expect(gone).toBeGreaterThan(1);
  expect(gone).toBeLessThan(3);
  life.gatherers.length = 0;
  expect(t.until(() => !pair!.cars.includes(car!), 20, 0.1)).toBeLessThan(15);
  expect(t.until(() => !!one()?.scene, 90, 0.1)).toBeLessThan(90);
});

it.each([
  ['to the curb', false],
  ['off again without a tow truck', true],
])('stops for whoever stands before the car that was hit as it rolls %s', (_, off) => {
  const { t, one, life, before, hits } = called();
  const { service } = t.world,
    send = service.send.bind(service);
  if (off)
    service.send = (order, from) =>
      order.craft === 'towtruck'
        ? { order, id: order.id, made: 0, over: 'no-way' }
        : send(order, from);
  t.until(() => !!one()?.scene, 110, 0.1);
  const scene = one()!.scene!,
    { street } = scene,
    [lead] = scene.cars;
  const rolls = () => !!lead!.drive;
  t.until(rolls, 120, 0.1);
  if (off) {
    t.until(() => !rolls(), 30, 0.1);
    t.until(rolls, 200, 0.1);
  }
  expect(rolls()).toBe(true);
  const g = before(lead!, street, 3);
  let ran = false;
  const from = lead!.stand.along;
  t.until(
    () => false,
    10,
    0.1,
    () => void (ran ||= hits(lead!, street, g)),
  );
  expect(ran).toBe(false);
  expect(rolls()).toBe(true);
  expect(lead!.stand.along - from).toBeLessThan(3);
  life.gatherers.splice(life.gatherers.indexOf(g), 1);
  expect(t.until(() => !rolls(), 20, 0.1)).toBeLessThan(20);
});

it.each([
  [2, 0],
  [4, 0.9],
  [5, 0],
  [6, 0.9],
])(
  'has whoever only stands about %d m along its way step aside, but never into the car',
  (far, rank) => {
    const { t, one, life, before, hits } = called();
    const pair = one()!.pair!,
      [car] = pair.cars,
      { street } = pair;
    // On its way out into its lane, and to one side of that for some and to the other for others.
    const [{ out }] = (pair as unknown as { gates: [{ out: Emerging }] }).gates;
    const on = street.bumper(
      (out as unknown as { stand(more: number): Stand }).stand(far),
      car!.long,
    );
    const g = Object.assign(before(car!, street, far), { rank });
    [g.x, g.y] = [g.tx, g.ty] = [on.x * life.perMeter, on.y * life.perMeter];
    delete g.buys;
    let ran = false;
    const isOut = () => !pair.cars.includes(car!);
    const each = () => void (ran ||= !isOut() && hits(car!, street, g));
    expect(t.until(isOut, 40, 0.1, each)).toBeLessThan(30);
    expect(ran).toBe(false);
  },
);

it.each(['lead', 'rear'] as const)(
  'stops for people in the traffic too, as the %s of the two',
  (which) => {
    const { t, one, life } = called();
    const { pair } = one()!,
      { street } = pair!;
    const paces = t.world.crash!.paces;
    /** The first is out first, and is held to a pace once it is under way. */
    const found = () => {
      const all = life.movers.filter((m) => paces.has(m) && street.along(m) !== undefined);
      return all.sort((a, b) => street.along(b)! - street.along(a)!)[which === 'lead' ? 0 : 1];
    };
    t.until(() => (found()?.v ?? 0) > 2 * life.perMeter, 40, 0.05);
    const m = found()!;
    expect(m).toBeDefined();
    const [body] = life.groundBodies(m),
      ahead = body!.length / 2 + 6;
    const g = standerAt(body!.x + body!.hx * ahead, body!.y + body!.hy * ahead);
    life.gatherers.push(g);
    let least = Infinity;
    const gap = () => {
      const [car, person] = [life.groundBodies(m)[0]!, life.groundBodies(g)[0]!];
      const far = (person.x - car.x) * car.hx + (person.y - car.y) * car.hy;
      return far - (car.length + person.length) / 2;
    };
    t.until(
      () => false,
      10,
      0.05,
      () => void (least = Math.min(least, gap())),
    );
    // As far off as any other stays: it brakes, and isn't just stopped by them.
    expect(least).toBeGreaterThan(0.8);
    expect(street.along(m)).toBeDefined();
  },
);
