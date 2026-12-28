/**
 * Open country (SPEC.md §4 "Open country"): large fields that look different from month to month, the
 * gullies between them, which run brown in hard rain, dirt tracks, and the cattle and egrets out there.
 */
import { bedOf, MOST_BENDS, type OpenCountry, type OpenField, type OpenLook } from '@atlas/shared';
import { drawingUniforms, type Drawing } from '../../drawings/frame';
import { soilUniforms } from '../../drawings/quarters';
import { sunshine } from '../../drawings/shade';
import { meet, type Box, type Ground, type Spot } from '../../fields/land';
import { standUp } from '../../fields/stand/drawing';
import { tallOf } from '../../fields/stand/heights';
import { drawSeedOf } from '../../life/random';
import type { Flow } from '../../life/runoff';
import { VEHICLES } from '../../life/vehicles';
import { smoothstep } from '../../math';
import {
  FARMED,
  OPEN_LOOK,
  openFragment,
  openTallFragment,
  openVertex,
  ROOM,
  Shows,
} from '../../shaders/grounds/open';
import type { SoundingPlace } from '../../surroundings';
import type { LngLat, Troop, Wild, WildScene } from '../../wildlife/scene';
import { drawSheets, seenOf, type Laid, type Painted } from '../drawing';
import { Drivers, type Machine } from '../drivers';
import { onGround, wayOn } from '../lanes';
import { PondLife } from '../pond-life';
import { around, insideOf, Sheet } from '../sheet';
import { lengthsOf } from '../ways';
import { cutUniforms, harvestClock, harvestersAt, layHarvest, type Harvest } from './harvest';
import { herdsOf, Herds, type Herd } from './herd';
import { isCut, isGrazed, lookOn, numberOf } from './year';

const GRAIN = 1.6;
/** How much brighter its sides are in full sun. */
const STANDING_SUN = 0.7;
const CORN: ReadonlySet<OpenLook> = new Set(['corn', 'tassels']);
/** How brightly dust rises behind a harvester, beside a car on a dirt road: chaff more than earth. */
const CHAFF = 1.2;
const OPEN: Laid = {
  name: 'ink-open',
  vertex: openVertex,
  fragment: openFragment,
  far: OPEN_LOOK.far,
  afar: true,
};
/** How high its crops stand, where the map leans (fields/stand/). */
const TALL: Laid = { ...OPEN, name: 'ink-open-tall', fragment: openTallFragment };
const NONE: OpenCountry = { fields: [], gullies: [], tracks: [] };

/**
 * The day that the map shows, zero-based, how wet the streets are, 0-1, how much rain runs off
 * (life/runoff.ts), and the time of day that machines work by (`harvestClock`).
 */
export type OpenDay = {
  day: number;
  wet?: number | undefined;
  flow?: Flow | undefined;
  clock?: Parameters<typeof harvestClock>[0];
};
/** How full the gullies run, 0-1: on wet ground a little, and all of them once a hard rain has run together. */
const runsBy = ({ wet = 0, flow }: OpenDay) => Math.max(flow?.large ?? 0, 0.45 * smoothstep(0.55, 0.95, wet)); // prettier-ignore

export class Open implements Troop {
  /** The sheets of its fields and tracks, and those of the beds of its gullies over them. */
  private readonly sheets: readonly Painted[];
  /** Those of the fields that have a crop which stands on some day of the year, and that machines harvest. */
  private readonly tall: readonly Plot[];
  private readonly cut: readonly Plot[];
  /** Those with cattle, whose herds are put on them once they are in view and graze. */
  private readonly grazed: readonly { field: OpenField; box: Box; herds: () => Herd[] }[];
  private readonly herds: Herds;
  private readonly drivers: Drivers;
  private readonly egrets: PondLife;
  private readonly beds: readonly LngLat[];
  now: OpenDay = { day: 0 };
  /** How long the harvesters have been at it today, s: also while Life is off, as the ground shows it. */
  private get clock() {
    return this.now.clock ? harvestClock(this.now.clock) : 0;
  }

  constructor({ fields, gullies, tracks }: OpenCountry = NONE, ground: Ground) {
    const now = () => this.now;
    const rings = fields.map(({ ring }) => ring.map((at) => ground.meters(at)));
    const lines = <Line extends { line: LngLat[] }>(all: readonly Line[]) => all.map((one) => ({ ...one, line: one.line.map((at) => ground.meters(at)) })); // prettier-ignore
    const plots = fields.map((field, i) => fieldSheet(field, rings[i]!, now, () => this.clock));
    this.tall = plots.filter(({ field }) => field.year.some(([, look]) => look in FARMED));
    this.cut = plots.filter(({ field }) => isCut(field));
    this.sheets = [
      ...plots,
      ...lines(tracks).map(({ line, wide }) => lineSheet(line, wide, { u_shows: Shows.track, u_half: wide / 2 }, ROOM)), // prettier-ignore
      ...lines(gullies).map(({ line, wide }) => {
        const bed = lineSheet(line, wide, bendsOf(line));
        // The water comes down them once it has run together in the streets, too.
        return { ...bed, get uniforms() { return { ...bed.uniforms, u_shows: Shows.gully, u_half: wide / 2, u_bed: bedOf(wide) / 2, u_runs: runsBy(now()) }; } }; // prettier-ignore
      }),
    ];
    this.grazed = fields.flatMap((field, i) => {
      let herds: Herd[] | undefined;
      const { cattle } = field;
      return cattle ? [{ field, box: plots[i]!.box, herds: () => (herds ??= herdsOf(rings[i]!, cattle, 0x0c0f + i)) }] : []; // prettier-ignore
    });
    this.herds = new Herds(ground);
    this.drivers = new Drivers(ground);
    const flocks = fields.filter(({ egrets }) => egrets);
    this.egrets = new PondLife(flocks.map(({ ring }) => ring), ground, flocks.map(({ egrets }) => egrets!)); // prettier-ignore
    this.beds = gullies.flatMap(({ line }) => line.slice(1));
    this.ground = ground;
  }
  private readonly ground: Ground;

  draw: Drawing = (gl, programs, targets, frame) => {
    if (!this.sheets.length) return;
    const own: Laid['own'] = (info) => ({
      ...soilUniforms(gl, info, frame),
      u_wet: frame.weather.wet ?? 0,
      u_day: frame.daylight,
    });
    drawSheets({ ...OPEN, own }, this.ground, this.sheets, gl, programs, targets, frame);
    // On a map that leans the crops stand up.
    if (!frame.shown || !this.tall.length) return;
    const tall = seenOf(this.tall, this.ground, frame);
    const top = Math.max(0, ...tall.map(({ field }) => highOn(field, this.now.day)));
    if (!top) return;
    // Over the sunshine, which has gone over the farms' only after they stood up.
    const lit = { ...drawingUniforms(targets, frame), u_lit: 1 + STANDING_SUN * sunshine(frame) };
    standUp(gl, programs, targets, frame, top, lit, () =>
      drawSheets(TALL, this.ground, tall, gl, programs, targets, frame),
    );
  };

  /** Whether corn is up in a box, m, on the day that the map shows. */
  cornIn(view: Box): boolean {
    return this.tall.some(
      ({ box, field }) => meet(box, view) && highOn(field, this.now.day, CORN) > 0,
    );
  }

  /** How high a crop stands at a place, m, as long as no gust lays it over. */
  tallAt(at: LngLat): number {
    if (!this.tall.length) return 0;
    const [x, y] = this.ground.meters(at);
    const there = this.tall.find(({ ring }) => insideOf(ring, x, y) > 0);
    return there ? highOn(there.field, this.now.day) : 0;
  }

  /** What is heard of its gullies while they run. */
  get places(): readonly SoundingPlace[] {
    const force = runsBy(this.now);
    return force > 0.05 ? this.beds.map(([lng, lat]) => ({ kind: 'torrent', lng, lat, force: 0.6 * force })) : []; // prettier-ignore
  }

  update(scene: WildScene): Wild {
    const { day } = this.now;
    const view = this.ground.boxOf(scene.bounds);
    const herds = this.grazed.filter(({ field, box }) => meet(box, view) && isGrazed(lookOn(field, day).now)).flatMap(({ herds: all }) => all()); // prettier-ignore
    const [cattle, birds] = [this.herds.update(scene, herds), this.egrets.update(scene)];
    const cut = this.cut.filter(({ field }) => lookOn(field, day).cut);
    const crews = this.drivers.update(scene, () => cut.flatMap((plot) => this.harvesters(plot, scene)), Math.max(0, ...cut.map(({ harvest }) => harvest!.speed))); // prettier-ignore
    const fastest = Math.max(birds.fastest ?? 0, crews.fastest ?? 0);
    return { ...(fastest > 0 && { fastest }), added: [...(cattle.added ?? []), ...(birds.added ?? []), ...(crews.added ?? [])] }; // prettier-ignore
  }
  /** Those on a field on the day of its harvest. A storm stops them, and the clock too. */
  private harvesters({ harvest, seed }: Plot, { storm }: WildScene): Machine[] {
    return harvestersAt(harvest!, this.clock).map(({ at, way, goes }, i) => ({
      ...{ id: drawSeedOf(seed, i), at: onGround(harvest!, at), way: wayOn(harvest!, way) },
      look: { vehicle: 'harvester', paint: VEHICLES.harvester.paints[i % 2]! },
      ...{ busy: goes && !storm, label: goes && !storm ? 'Harvester cutting' : 'Harvester, resting' },
      dust: CHAFF,
    })); // prettier-ignore
  }
  poke(at: LngLat) {
    this.herds.poke(at);
    this.drivers.poke(at);
    this.egrets.poke(at);
  }
  clear() {
    this.herds.clear();
    this.drivers.clear();
    this.egrets.clear();
  }
}

/** How high the crop of a field stands at most on a day, m, if it is one of `looks`. */
function highOn(field: OpenField, day: number, looks?: ReadonlySet<OpenLook>): number {
  const { before, now, turned, aged } = lookOn(field, day);
  const high = (look: OpenLook, tone: number) => {
    const farmed = looks?.has(look) === false ? undefined : FARMED[look];
    return farmed ? tallOf(farmed, tone) : 0;
  };
  return Math.max(turned < 1 ? high(before, 1) : 0, high(now, aged));
}

type Plot = Painted & {
  field: OpenField;
  ring: readonly Spot[];
  /** How it is cut, if machines do that: laid out on the first day that somebody asks. */
  readonly harvest: Harvest | undefined;
  seed: number;
};
function fieldSheet(
  field: OpenField,
  ring: readonly Spot[],
  now: () => OpenDay,
  clock: () => number,
): Plot {
  const box = around(ring, 2);
  const middle: Spot = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
  const along: Spot = [Math.cos(field.way), Math.sin(field.way)];
  let laid: Harvest | undefined;
  const harvestOf = () => (isCut(field) ? (laid ??= layHarvest(ring, field.way)) : undefined);
  // From its middle to either end of it, the way its rows run.
  const reach = Math.max(...ring.map(([x, y]) => Math.abs((x - middle[0]) * along[0] + (y - middle[1]) * along[1]))); // prettier-ignore
  const paint = () => {
    const sheet = new Sheet(box, GRAIN);
    sheet.ring(0, ring);
    return sheet;
  };
  return {
    ...{ field, ring, box, paint },
    get harvest() { return harvestOf(); }, // prettier-ignore
    seed: 0x4a2f + Math.round(Math.abs(middle[0]) + Math.abs(middle[1])),
    get uniforms() {
      const { before, now: look, turned, aged, cut } = lookOn(field, now().day);
      const since = cut ? clock() : 0;
      const harvest = since ? harvestOf() : undefined;
      return {
        ...{ u_shows: Shows.field, u_middle: middle, u_along: along, u_reach: reach },
        u_look: [numberOf(before), numberOf(look), turned],
        u_aged: [1, aged],
        ...(harvest ? { u_cut: 1, ...cutUniforms(harvest, since) } : { u_cut: 0 }),
      };
    },
  };
}

function lineSheet(
  line: readonly Spot[],
  wide: number,
  uniforms: Painted['uniforms'],
  more = 2,
): Painted {
  const box = around(line, wide / 2 + more);
  const paint = () => {
    const sheet = new Sheet(box, GRAIN);
    sheet.line(0, line, wide / 2);
    return sheet;
  };
  return { box, paint, uniforms };
}

/** Where a gully bends, m, and how far down it that is. */
function bendsOf(line: readonly Spot[]) {
  const far = lengthsOf(line);
  const bends = Array.from({ length: MOST_BENDS }, (_, i) => Math.min(i, line.length - 1));
  return { u_bends: bends.flatMap((i) => [...line[i]!, far[i]!]), u_bent: line.length };
}
