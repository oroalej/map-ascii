/**
 * What the repair crews do to the asphalt (SPEC.md §4 "Aging asphalt"): where one has been it is
 * new, and black; it fades to gray, and cracks before the next one is due, where the potholes open
 * too (pothole-sites.ts). It goes by the same visits, so any day can be told without those before it.
 */
import { tileToLngLat, type RepairsConfig } from '@atlas/shared';
import { GRAY, PAVEMENT, type CrewAsphalt } from '../pavement';
import { visitsOf } from './pothole-sites';
import { PIT, spotIn, type RepairWorld, type RoadRepair } from './road-repair';
import {
  lookedAround,
  REPAIR_SITES,
  sectionsIn,
  type KeptClear,
  type Rules,
  type Section,
} from './road-repair-sites';
import type { TileLife } from './simulate';
import type { WorksEnv } from './street-works';

/** In how many steps it wears: so neighbors are alike, and a day changes little. */
const STEPS = 12;
/** They lay the whole of their lane anew, but for so much at the center line and the curb, m. */
const SEAM = 0.1;

/** How worn a section is, 0-1: `last` and `next` are the days a crew was there and comes again. */
export function crewWear(day: number, last = -Infinity, next = Infinity): number {
  const faded = GRAY * Math.min(1, (day - last) / PAVEMENT.fades);
  const due = 1 - (next - day) / Math.min(PAVEMENT.fades, next - last);
  return Math.round(Math.max(faded, due) * STEPS) / STEPS;
}

/** What the crew of the day is at: `finished` for the day, or where it digs, and if that is closed. */
export type CrewNow = { finished: boolean; digs?: Section | undefined; surfaced?: boolean };

/** The asphalt of a tile's crews on a day, as in `CrewAsphalt.patches`. */
export function crewPatches(life: TileLife, day: number, now: CrewNow, rules: Rules): number[] {
  const out: number[] = [];
  const visits = visitsOf(life, day, rules);
  let run: { first: Section; last: Section; wear: number } | undefined;
  const lay = () => {
    if (!run || run.wear === GRAY) return;
    const { first, last, wear } = run,
      width = first.width / 2 - 2 * SEAM;
    const end = (section: Section, by: number) => {
      const spot = [PIT + (by * REPAIR_SITES.section) / 2, SEAM + width / 2] as const;
      return tileToLngLat(life.tile, spotIn(section, life, spot));
    };
    out.push(...end(first, -1), ...end(last, 1), width, wear);
  };
  for (const section of sectionsIn(life)) {
    const days = visits.get(section) ?? [];
    const comes = days.findIndex((visit) => visit > day || (visit === day && !now.finished));
    const [last, next] = comes < 0 ? [days.at(-1)] : [days[comes - 1], days[comes]];
    const wear = now.digs === section ? Number(!now.surfaced) : crewWear(day, last, next);
    if (run?.wear === wear && run.last.row === section.row) run.last = section;
    else {
      lay();
      run = { first: section, last: section, wear };
    }
  }
  lay();
  return out;
}

type Settled = { key: string; kept: KeptClear; patches: readonly number[] };

/** The asphalt of their streets in all tiles that show where those are. */
export class CrewStreets {
  /** The same object for as long as nothing of it changes; none in an earlier year. */
  asphalt?: CrewAsphalt | undefined;
  private tiles = new Map<TileLife, Settled>();
  /** Their streets are known for good, so that none turns another gray when a tile goes. */
  private readonly streets = new Set<number>();

  constructor(
    private readonly config: Pick<RepairsConfig, 'share'>,
    private readonly world: Pick<RepairWorld, 'tiles' | 'eventRoutes' | 'emergencyRouter'>,
    private readonly repairs: Pick<RoadRepair, 'finished' | 'surfaced' | 'digging'>,
  ) {}

  step({ today }: WorksEnv) {
    if (today === undefined) return this.clear();
    const { config, world, repairs, tiles } = this,
      { finished, surfaced } = repairs;
    const kept = { routes: world.eventRoutes, targets: world.emergencyRouter?.targets };
    const now = new Map<TileLife, Settled>();
    let same = true;
    for (const life of world.tiles.values()) {
      if (!lookedAround(life)) continue;
      const digs = repairs.digging(life),
        key = `${today}/${finished}/${!!digs}/${surfaced}`;
      let own = tiles.get(life);
      if (!own) this.know(life);
      if (
        own?.key !== key ||
        own.kept.routes !== kept.routes ||
        own.kept.targets !== kept.targets
      ) {
        const rules = { share: config.share, kept };
        own = { key, kept, patches: crewPatches(life, today, { finished, digs, surfaced }, rules) };
        same = false;
      }
      now.set(life, own);
    }
    if (same && this.asphalt && now.size === tiles.size) return;
    this.tiles = now;
    this.asphalt = {
      streets: [...this.streets],
      patches: Float64Array.from([...now.values()].flatMap(({ patches }) => patches)),
    };
  }
  private know(life: TileLife) {
    for (const { line } of sectionsIn(life)) this.streets.add(life.geo.lineIds?.[line] ?? 0);
  }

  clear() {
    this.tiles.clear();
    this.asphalt = undefined;
  }
}
