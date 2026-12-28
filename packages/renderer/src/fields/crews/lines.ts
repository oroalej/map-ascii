/**
 * Who watches a line of fire in the stubble by night (burning.ts), and what it gives off (SPEC.md §4
 * "Rice plots"): one goes along with it at the edge of the plot, and another walks up and down on the
 * black side of it and stirs up what doesn't burn. Where they are is a sum over the fire's clock; only
 * the smoke and the sparks of a click are kept from frame to frame.
 */
import { drawSeedOf, sample } from '../../life/exhaust';
import type { VisibleAgent } from '../../life/simulate';
import type { LiveTouch } from '../../touch/touches';
import type { LngLat } from '../../wildlife/scene';
import { BURN, lineAt, type Burning, type FireLine } from '../burning';
import { onTrip } from '../commute';
import type { Farm } from '../farms';
import { pokes, stick } from '../figures/fires';
import { along, inFarm, lengthOf, uncrossed, wayRound, type Spot } from '../land';
import { Cast, HAIL, hailReach, type Crew, type FieldScene, type Harvest } from '../scene';
import { BRISK, SHIRTS, TENDS, thrusts } from './fires';
import { columnsOf } from './columns';
import { drawSparks, send, smoke, SMOKE, SPARKS, viewed, type Burst, type Fume } from './smoke'; // prettier-ignore

export const WATCH = {
  /** So many lines have people and smoke. */
  most: 4,
  /** Up to how much ground a character covers, m, there is anything to see of them. */
  far: 5,
  /** They walk over to the next plot in so long, s, and one stirs the fire in a dress of so many stops, s. */
  walk: 45,
  stops: 5,
  stop: 15,
  steps: 4,
  /** How far behind the line they stay, m: the one at its end, and the one who walks along it. */
  behind: [1.4, 2.6],
  /** The one at its end comes after it so often, s, and is on the way for so long. */
  every: 24,
  goes: 1.4,
  /** So far in from the edge of the plot, m. */
  edge: 0.5,
  /** A step, s. */
  stride: 0.34,
  /** For so long, s, from when they have lit the next plot somebody has a word for it. */
  says: 11,
} as const;
/** How much a line smokes next to a heap. */
const SMOKES = 0.9;
const LABEL = 'Farmer watching a straw fire (simulated)';

export type Pose = { at: Spot; way: Spot; walks: boolean; pokes: boolean };

/** Where one of the two is while a plot burns, so many s after that began, and which way they look. */
function stands({ plots }: Burning, turn: number, who: 0 | 1, since: number): Pose {
  const plot = plots[turn]!;
  const [long, across] = plot.size;
  const back = plot.own < 0.5;
  const way = back ? -1 : 1;
  /** The place so far behind where the line was at a time, and so far across the plot. */
  const place = (time: number, y: number): Spot => {
    const u = Math.max(-1, lineAt(time / BURN.seconds, long) - WATCH.behind[who]);
    return [plot.at[0] + (back ? long - u : u), plot.at[1] + y];
  };
  const step = who ? WATCH.stop : WATCH.every;
  const nth = Math.floor(since / step),
    into = since - nth * step;
  const goes = who ? WATCH.steps : WATCH.goes;
  const edge = (n: number) => {
    if (!who) return plot.own * 8 - Math.floor(plot.own * 8) < 0.5 ? WATCH.edge : across - WATCH.edge; // prettier-ignore
    // Up and down along the line.
    const round = 2 * (WATCH.stops - 1),
      at = ((n % round) + round) % round;
    return (across * (0.6 + Math.min(at, round - at))) / (WATCH.stops + 0.2);
  };
  const to = place(nth * step, edge(nth));
  if (into >= goes || !nth) {
    // The one at the end has an eye along the line.
    const looks: Spot = who ? [way, 0] : [way * 0.8, to[1] < plot.at[1] + across / 2 ? 0.6 : -0.6];
    return { at: to, way: looks, walks: false, pokes: !!who };
  }
  const from = place((nth - 1) * step, edge(nth - 1));
  const share = into / goes;
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
  const far = Math.hypot(dx, dy) || 1;
  return { at: [from[0] + dx * share, from[1] + dy * share], way: [dx / far, dy / far], walks: far > 0.2, pokes: false }; // prettier-ignore
}

/** Where both of them are at a moment of the fire's clock. */
export function watchers(farm: Farm, burning: Burning, clock: number): readonly [Pose, Pose] {
  const { turn, done, plots } = burning;
  // While it rests they stay where they were.
  const since = Math.min(done * BURN.seconds, BURN.seconds - 0.01);
  // They lit the first plot; to the others they come from the last one.
  const comes = since < WATCH.walk && clock > BURN.seconds;
  return ([0, 1] as const).map((who): Pose => {
    if (!comes) return stands(burning, turn, who, since);
    const from = stands(burning, (turn + plots.length - 1) % plots.length, who, BURN.seconds - 0.01).at; // prettier-ignore
    const to = stands(burning, turn, who, WATCH.walk).at;
    const path = wayRound(farm, from, to);
    const { at, way } = along(path, (lengthOf(path) * since) / WATCH.walk);
    return { at, way, walks: true, pokes: false };
  }) as [Pose, Pose];
}

/** What is kept of a line: `clock` is that of the last frame, s, and `waved` when each was last clicked. */
type Site = Fume & { clock: number | undefined; bursts: (Burst & { at: Spot })[]; waved: number[] };

export class Lines implements Crew {
  readonly commutes = true;
  private cast = new Cast();
  private sites = new Map<number, Site>();
  private poked: LngLat | undefined;
  private shown: readonly FireLine[] = [];
  private scene: FieldScene | undefined;

  /** All that smokes. */
  get fumes(): Fume[] {
    return [...this.sites.values()];
  }

  update(scene: FieldScene): Harvest {
    const { wide, clock, time, ground, crowd } = scene;
    const poked = this.poked && ground.meters(this.poked);
    this.poked = undefined;
    // By day only where a click has begun one.
    const lines = scene.night ? scene.lines : scene.lines.filter(({ farm }) => farm.called);
    // Whoever is on their way home from a fire that is out has none to go by.
    if (!lines.length || wide > WATCH.far) {
      this.clear();
      return {};
    }
    const of = new Map(lines.map((line) => [line.farm.key, line]));
    const picked = this.cast.pick(scene, lines.map(({ farm }) => farm), WATCH.most); // prettier-ignore
    const shown = picked.map(({ key }) => of.get(key)!);
    Object.assign(this, { shown, scene });
    const inView = viewed(scene, 3);
    const share = Math.min(1, SMOKE.most / (SMOKE.puffs * SMOKES * Math.max(1, shown.length)));
    const added: VisibleAgent[] = [];
    const touches: LiveTouch[] = [];
    const known = new Map<number, Site>();
    let fastest = 0;
    for (const line of shown) {
      const { farm, at, way, half, burning } = line;
      const site: Site = this.sites.get(farm.key) ?? { x: 0, y: 0, seed: drawSeedOf(farm.seed, 70), smokes: SMOKES, lee: 1.6, heat: 0, puffs: [], due: 0, sent: 0, clock: undefined, bursts: [], waved: [] }; // prettier-ignore
      known.set(farm.key, site);
      Object.assign(site, { x: at[0], y: at[1], heat: Math.min(1, line.strength * 1.3), long: [-way[1] * half, way[0] * half] }); // prettier-ignore
      // It has been burning for a while.
      const passed = site.clock === undefined ? SMOKE.ahead : Math.min(1, Math.max(0, clock - site.clock)); // prettier-ignore
      const most = site.clock === undefined ? SMOKE.step : 0.1;
      // Rain has it steam; one that is burnt out has nothing left to.
      const tended = burning.rests === undefined && (!!farm.called || scene.minutes < scene.harvest!.nightBurning![1] * 60); // prettier-ignore
      site.clock = clock;
      for (let left = passed; left > 0; left -= most)
        smoke(site, scene, Math.min(left, most), share, tended);
      if (poked) this.stir(line, site, poked, scene);
      site.bursts = site.bursts.filter(({ born, seconds }) => clock - born < seconds);

      const poses = scene.out(farm) ? watchers(farm, burning, line.clock) : [];
      const trip = scene.trip(farm);
      const lit = burning.rests === undefined ? burning.done * BURN.seconds - WATCH.walk : 0;
      poses.forEach((pose, who) => {
        if (sample(farm.seed, who, 73) >= crowd) return;
        const goes = onTrip(trip, pose.at, pose.way);
        const [x, y] = inFarm(farm, goes.at),
          [u, v] = uncrossed(farm, goes.way);
        if (!inView({ x, y })) return;
        const walks = pose.walks || !!trip;
        const beat = Math.floor(time / TENDS.beat);
        const pokes_ = pose.pokes && !trip && line.strength > 0.2;
        const thrust = pokes_ && thrusts(beat);
        // Some of the thrusts send up sparks: for as long as they fly their beat is known.
        for (let back = 0; pokes_ && back * TENDS.beat < SPARKS.poke.seconds; back++) {
          const nth = beat - back,
            age = time - nth * TENDS.beat;
          if (!thrusts(nth) || age >= SPARKS.poke.seconds || sample(farm.seed, nth, 46) > TENDS.sparks) continue; // prettier-ignore
          const reach = WATCH.behind[1] - 0.4;
          touches.push(this.sparks({ ...SPARKS.poke, born: 0, seed: nth, at: [x + u * reach, y + v * reach] }, age, farm, scene)); // prettier-ignore
        }
        const waved = site.waved[who];
        const hails = waved !== undefined && clock - waved < HAIL.seconds;
        const says = !walks && who === 1 && lit > 0 && lit < WATCH.says ? `${burning.turn}/${Math.floor(line.clock / BURN.seconds)}` : undefined; // prettier-ignore
        const [lng, lat] = ground.lngLat([x, y]);
        const flap = walks ? Math.floor((time + who) / WATCH.stride) & 3 : 2 + +thrust;
        added.push({
          kind: 'person',
          ...{ lng, lat, ahead: ground.lngLat([x + u, y + v]), flap },
          people: [
            {
              figure: 'adult',
              kind: 'farmer',
              paint: SHIRTS[Math.floor(sample(farm.seed, 3 + who, 48) * SHIRTS.length)]!,
              lateral: 0,
              back: 0,
              flap,
              wears: [pokes_ ? pokes : stick],
              ...(hails && { pose: 'hail' as const }),
            },
          ],
          fieldLabel: LABEL,
          known: 'straw-fires',
          drawSeed: drawSeedOf(farm.seed, 74 + who),
          stays: true,
          ...(hails
            ? { emoji: { id: `burner/${farm.key}/${who}/${waved}`, subject: 'person', mood: 'fire', poke: true } } // prettier-ignore
            : says && { emoji: { id: `burner/${farm.key}/${says}`, subject: 'person', mood: 'fire' } }), // prettier-ignore
        });
      });
      for (const burst of site.bursts) {
        touches.push(this.sparks(burst, clock - burst.born, farm, scene));
        fastest = Math.max(fastest, burst.far / burst.seconds);
      }
    }
    this.sites = known;
    touches.push(...columnsOf(this.fumes, scene));
    return { added, touches, seen: ['straw-fires'], ...(fastest > BRISK && { fastest }) };
  }

  private sparks(
    burst: Burst & { at: Spot },
    age: number,
    { seed }: Farm,
    { ground }: FieldScene,
  ): LiveTouch {
    // prettier-ignore
    const { seconds } = burst;
    return {
      id: drawSeedOf(seed, 80) + burst.seed,
      at: ground.lngLat(burst.at),
      layer: 'over',
      seconds,
      age,
      draw: (pen) => drawSparks(pen, burst),
    };
  }

  /** How far a place is from a line, m, and where on it that is. */
  private from({ at, way, half }: FireLine, [x, y]: Spot): { off: number; on: Spot } {
    const [dx, dy] = [x - at[0], y - at[1]];
    const side = Math.min(half, Math.max(-half, -dx * way[1] + dy * way[0]));
    const on: Spot = [at[0] - way[1] * side, at[1] + way[0] * side];
    return { off: Math.hypot(x - on[0], y - on[1]), on };
  }

  /** The visitor clicked: on the fire sparks and smoke fly up there, and whoever is close by looks up. */
  private stir(line: FireLine, site: Site, spot: Spot, { wide, clock, wind }: FieldScene) {
    const poses = watchers(line.farm, line.burning, line.clock);
    poses.forEach(({ at }, who) => {
      const [x, y] = inFarm(line.farm, at);
      if (Math.hypot(x - spot[0], y - spot[1]) < hailReach(wide)) site.waved[who] = clock;
    });
    const { off, on } = this.from(line, spot);
    if (off > nearOf(wide) || line.strength < 0.1) return;
    site.bursts.push({ ...SPARKS.click, born: clock, seed: site.sent, at: on });
    for (let i = 0; i < SPARKS.puffs; i++) send(site, wind, { blown: SPARKS.blown });
  }

  poke(at: LngLat) {
    this.poked = at;
  }
  minds(at: LngLat): boolean {
    const { scene, shown } = this;
    if (!scene) return false;
    const spot = scene.ground.meters(at);
    return shown.some((line) => line.strength >= 0.1 && this.from(line, spot).off < nearOf(scene.wide)); // prettier-ignore
  }
  clear() {
    this.cast.clear();
    this.sites.clear();
    this.poked = this.scene = undefined;
    this.shown = [];
  }
}
const nearOf = (wide: number) => Math.max(SPARKS.near[0], SPARKS.near[1] * wide);
