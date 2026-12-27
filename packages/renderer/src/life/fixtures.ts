import { FixtureSight } from './fixture-sight';
import { RoadAccess, carriageways } from './terrain';
import type { BuntingProjection } from './bunting-junctions';
/** Static street hardware, independent of the life population and lighting texture. */
import { clipUtilityLine, utilityOpacity, type UtilityFixture } from './utilities';
import { lampSupportKey, bandVisibility, PALAY_ZOOM } from '@atlas/shared';
import type { Gathered, Raked } from './gather';
import { DRYING_STRIDE, PALAY_STRIP } from './palay';
import { MAX_GLYPHS, packGlyph } from '../glyphs/select';
import {
  EXTENT,
  MERCATOR_METERS,
  metersPerUnit,
  tileToLngLat,
  lngLatToTile,
} from '../raster/tile-space';
import type { TileId } from '../tiles';
import { LAMP_STYLES, SIGNAL_STRIDE, type LampStyle, type LifeGeometry } from './geometry';
import { LAMP_STRIDE, LampState, lightByte, placeSeed, SIDE_CELLS, type LightGrid } from './lights';
import { signalLight, signalState, type SignalOffsets } from './signals';
import { boundsOf } from './occupancy';
import {
  packSeasonalFixtures,
  isSeasonalFixture,
  SeasonalPart,
  type SeasonalFixture,
  type SeasonalVisibility,
} from './seasonal';
import { COVERED, edgeOf } from './sweep';

type Point = [number, number];
type FixtureBody = { base: Point; tip: Point; forward: Point; right: Point; seed: number };
export type LegacyStreetFixture = FixtureBody &
  (
    | {
        kind: 'streetlight';
        supportKey?: string;
        state: LampState;
        /** Switched off, without power (power.ts), or not on yet (power/wave.ts). */
        out?: true;
        /** While it comes on, how bright its head is, 0-1, and in which color (lights.ts `lampTint`). */
        glow?: number;
        tint?: number;
        /** Of a lone lamp that comes on or goes out: how much of its light is on the ground, 0-1. */
        rising?: { readonly pool: number; readonly tint: number };
        roadCenter: Point;
        site?: boolean;
        style?: LampStyle;
      }
    | { kind: 'signal'; group: 'a' | 'b'; midBlock: boolean }
    | {
        kind: 'pedestrian-signal';
        group: 'a' | 'b';
        midBlock: boolean;
        crossing: string;
        side: number;
      }
    /** `school`: it stands in that one's yard, where pupils line up before it (festive/assembly.ts). */
    | { kind: 'flagpole'; flag: 'PH'; school?: string }
  );
/** A strip palay can dry on (life/palay.ts): whether it does depends on the harvest's stage. */
export type PalayFixture = {
  kind: 'palay';
  from: Point;
  to: Point;
  /** A meter across the strip from `from`, away from the road. */
  across: Point;
  /** From one end to the other, m. */
  length: number;
  hash: number;
  /**
   * How its palay lies in this frame and where somebody rakes it (life/gather.ts `Gathering`), which
   * the ground and the people at it go by; or nothing while the strip is not in use.
   */
  now?: Gathered | undefined;
  raked?: Raked | undefined;
};
/** The strips' palay, as far as the wash under it goes by it: packed again when that changes. */
export type PalayState = { key: string };
/** What it is like now, from strips whose `now` is this frame's. */
export const palayStateOf = (strips: readonly PalayFixture[]): PalayState => ({
  key: strips.map(({ now }) => (now ? Math.round(now.share * PALAY_STEPS) : '')).join(),
});
/** One of the lanterns in the rows of a promenade (raster/promenades.ts), and not of a plaza. */
export const inRow = (fixture: StreetFixture) =>
  fixture.kind === 'streetlight' && fixture.style === 'lantern' && !fixture.site;

export type StreetFixture = UtilityFixture | LegacyStreetFixture | PalayFixture | SeasonalFixture;
// Fixture inputs are replaced when tiles/config change. Retain the seasonal slice so
// whole-row priority sorting is cached across camera repacks as well.
const seasonalInputs = new WeakMap<readonly StreetFixture[], readonly SeasonalFixture[]>();
function seasonalSlice(fixtures: readonly StreetFixture[]): readonly SeasonalFixture[] {
  let seasonal = seasonalInputs.get(fixtures);
  if (!seasonal) {
    seasonal = fixtures.filter(isSeasonalFixture);
    seasonalInputs.set(fixtures, seasonal);
  }
  return seasonal;
}
export type FixtureVisibility = {
  streetlights: boolean;
  trafficSignals: boolean;
  pedestrianSignals?: boolean;
  utilities: boolean;
  seasonal?: SeasonalVisibility;
  /** Set only while the harvest has palay out. */
  palay?: boolean;
};
export type FixturePackingScratch = { owners: Int32Array };
export const createFixturePackingScratch = (): FixturePackingScratch => ({
  owners: new Int32Array(0),
});
export { FixtureSight } from './fixture-sight';

export type FixtureGrid = LightGrid & {
  buntingProjection?: BuntingProjection;
  cellWidth: number;
  cellHeight: number;
  /**
   * Only the viewport, excluding the render grid's offscreen margin. `sight` says what a cell
   * written there would report (`FixtureSight`).
   */
  visible?: (col: number, row: number, sight?: number) => boolean;
};

/** Low six bits of G; the high two bits retain the glyph's ten-bit index. */
export const FixturePart = {
  ...SeasonalPart,
  lamp: 4,
  signal: 8,
  /** The wash under the palay (shaders/glyph.ts), whose characters are marks of their own. */
  palay: 50,
  palayCover: 51,
} as const;

/** `dark`: between two blinks of a controller that has broken down. */
const signalColor = { red: 0, amber: 1, green: 2, dark: 3 } as const;

/** Compact screen-space rays; cars retain their separate metric headlight settings. */
export const SIGNAL_LIGHT = {
  dayLength: 4,
  nightLength: 14,
  dayStrength: 0.04,
  nightStrength: 0.35,
  halfWidth: 1.2,
  spread: 0.15,
  haloRadius: 6,
  haloStrength: 0.35,
} as const;

/**
 * How far a light colors the ground by night, m, from a line that long ahead of it, toward whoever
 * waits; and at least so many characters, or nobody would see it from afar.
 */
export const SIGNAL_POOL = { radius: 6, ahead: 3, characters: 7 } as const;

/** Every strip of a tile, in use or not: which are is worked out in each frame (life/gather.ts). */
export function palayFixtures(tile: TileId, geo: LifeGeometry): PalayFixture[] {
  const out: PalayFixture[] = [];
  const perMeter = 1 / metersPerUnit(tile);
  const drying = geo.drying ?? [];
  for (let i = 0; i < drying.length; i += DRYING_STRIDE) {
    const ends = [
      { x: drying[i]!, y: drying[i + 1]! },
      { x: drying[i + 2]!, y: drying[i + 3]! },
    ] as const;
    // Its left is always away from the road.
    const [a, b] = drying[i + 4]! < 0 ? [ends[1], ends[0]] : ends;
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    out.push({
      kind: 'palay',
      from: tileToLngLat(tile, a),
      to: tileToLngLat(tile, b),
      across: tileToLngLat(tile, {
        x: a.x - ((b.y - a.y) / length) * perMeter,
        y: a.y + ((b.x - a.x) / length) * perMeter,
      }),
      length: length / perMeter,
      hash: drying[i + 5]!,
    });
  }
  return out;
}

/** Retain tile ownership and the existing curb positions, directions, and phase seeds. */
export function tileFixtures(tile: TileId, geo: LifeGeometry): LegacyStreetFixture[] {
  const out: LegacyStreetFixture[] = [];
  const perMeter = 1 / metersPerUnit(tile);
  const vehicleBases: { x: number; y: number }[] | undefined = geo.controlledCrossings?.some(
    (c) => c.sides,
  )
    ? []
    : undefined;
  const scale = MERCATOR_METERS / (EXTENT * 2 ** tile.z);
  const body = (x: number, y: number, dx: number, dy: number, reach: number): FixtureBody => {
    const length = Math.hypot(dx, dy) || 1;
    const hx = dx / length;
    const hy = dy / length;
    return {
      base: tileToLngLat(tile, { x, y }),
      tip: tileToLngLat(tile, { x: x + hx * reach, y: y + hy * reach }),
      forward: tileToLngLat(tile, { x: x + hx * perMeter, y: y + hy * perMeter }),
      right: tileToLngLat(tile, { x: x - hy * perMeter, y: y + hx * perMeter }),
      seed: placeSeed((tile.x * EXTENT + x) * scale, (tile.y * EXTENT + y) * scale),
    };
  };
  for (let i = 0; i < geo.lamps.length; i += LAMP_STRIDE) {
    const x = geo.lamps[i]!,
      y = geo.lamps[i + 1]!;
    if (x < 0 || y < 0 || x >= EXTENT || y >= EXTENT) continue;
    const dx = geo.lamps[i + 4]! - x,
      dy = geo.lamps[i + 5]! - y;
    const fixture = body(x, y, dx || dy ? dx : 0, dx || dy ? dy : -1, Math.hypot(dx, dy));
    const style = LAMP_STYLES[geo.lampStyles?.[i / LAMP_STRIDE] ?? 0]!;
    // Lamp flicker uses the original five-bit seed.
    out.push({
      ...fixture,
      kind: 'streetlight',
      ...(geo.lampSites?.[i / LAMP_STRIDE] !== 1 && style !== 'bulb'
        ? { supportKey: lampSupportKey(tile, x, y) }
        : {}),
      site: geo.lampSites?.[i / LAMP_STRIDE] === 1,
      style,
      state: geo.lamps[i + 2]! as LampState,
      seed: geo.lamps[i + 3]!,
      roadCenter: tileToLngLat(tile, { x: geo.lamps[i + 6]!, y: geo.lamps[i + 7]! }),
    });
  }
  const poles = geo.flagpoles ?? [];
  for (let i = 0; i < poles.length; i += 3) {
    const x = poles[i]!,
      y = poles[i + 1]!;
    if (x < 0 || y < 0 || x >= EXTENT || y >= EXTENT || poles[i + 2] !== 1) continue;
    out.push({ ...body(x, y, 0, -1, perMeter), kind: 'flagpole', flag: 'PH' });
  }
  const signals = geo.signals ?? [];
  for (let i = 0; i < signals.length; i += SIGNAL_STRIDE) {
    const x = signals[i]!,
      y = signals[i + 1]!,
      radius = signals[i + 2]!;
    const owned = x >= 0 && y >= 0 && x < EXTENT && y < EXTENT;
    if (!owned && !vehicleBases) continue;
    const seed =
      geo.signalSeeds?.[i / SIGNAL_STRIDE] ??
      placeSeed((tile.x * EXTENT + x) * scale, (tile.y * EXTENT + y) * scale);
    const midBlock = signals[i + 3]! < 0;
    const layout = geo.signalLayouts?.[i / SIGNAL_STRIDE];
    if (layout) {
      for (const arm of layout.arms) {
        if (!arm.inbound || !arm.stop) continue;
        const junction = lngLatToTile(tile, ...arm.junction);
        // Outward bearing: the housing and its ray face the approaching driver.
        const theta = ((arm.bearing + 180) * Math.PI) / 180;
        const hx = Math.sin(theta),
          hy = -Math.cos(theta);
        const lateral = arm.width / 2 + 0.5;
        const bx = junction.x + (hx * radius - hy * lateral) * perMeter;
        const by = junction.y + (hy * radius + hx * lateral) * perMeter;
        vehicleBases?.push({ x: bx, y: by });
        if (owned)
          out.push({
            ...body(bx, by, hy, -hx, perMeter),
            kind: 'signal',
            group: arm.group,
            midBlock,
            seed,
          });
      }
      continue;
    }
    for (const [bearing, group] of [
      [midBlock ? 0 : signals[i + 3]!, 'a'],
      [signals[i + 4]!, 'b'],
    ] as const) {
      const theta = (bearing * Math.PI) / 180;
      const hx = Math.sin(theta),
        hy = -Math.cos(theta);
      for (const sign of [-1, 1]) {
        const bx = x + sign * (hx * radius - hy * (radius - 1.5)) * perMeter;
        const by = y + sign * (hy * radius + hx * (radius - 1.5)) * perMeter;
        vehicleBases?.push({ x: bx, y: by });
        // A short bracket projects from the existing curb anchor toward the road.
        if (owned)
          out.push({
            ...body(bx, by, sign * hy, -sign * hx, perMeter),
            kind: 'signal',
            group,
            midBlock,
            seed,
          });
      }
    }
  }
  if (!vehicleBases) return out;
  // Only roads a pole may be tried on matter: indexing a whole tile's holds the frame up.
  const reach = 14 * perMeter;
  const centres = (geo.controlledCrossings ?? []).flatMap((c) => c.sides ?? []);
  const access = RoadAccess.fromPrepared(
    carriageways(geo, perMeter).filter((road) => {
      const [x0, y0, x1, y1] = boundsOf(road[0]!);
      return centres.some(
        ({ centre: c }) =>
          x0 <= c.x + reach && x1 >= c.x - reach && y0 <= c.y + reach && y1 >= c.y - reach,
      );
    }),
    [],
  );
  for (const crossing of geo.controlledCrossings ?? []) {
    if (!crossing.sides) continue;
    const control = lngLatToTile(tile, ...crossing.controller.at);
    const theta = (crossing.bearing * Math.PI) / 180,
      along = { x: Math.sin(theta), y: -Math.cos(theta) };
    const projection =
      (crossing.anchor.x - control.x) * along.x + (crossing.anchor.y - control.y) * along.y;
    const preferred =
      Math.abs(projection) > 0.01 ? Math.sign(projection) : crossing.controller.seed & 1 ? 1 : -1;
    for (const [sideIndex, side] of crossing.sides.entries()) {
      let anchor: { x: number; y: number } | undefined;
      for (let depth = 0; depth < 10 && !anchor; depth++)
        for (let extra = 0; extra < 12 && !anchor; extra++)
          for (const direction of [preferred, -preferred]) {
            const p = {
              x:
                side.centre.x +
                along.x * direction * (1.8 + extra * 0.5) * perMeter -
                side.inward.x * (0.3 + depth * 0.5) * perMeter,
              y:
                side.centre.y +
                along.y * direction * (1.8 + extra * 0.5) * perMeter -
                side.inward.y * (0.3 + depth * 0.5) * perMeter,
            };
            if (
              access.allows(
                [
                  {
                    ...p,
                    hx: side.inward.x,
                    hy: side.inward.y,
                    length: 0.2 * perMeter,
                    width: 0.2 * perMeter,
                  },
                ],
                false,
              ) &&
              vehicleBases.every((v) => Math.hypot(v.x - p.x, v.y - p.y) >= 1.5 * perMeter)
            ) {
              anchor = p;
              break;
            }
          }
      if (!anchor || anchor.x < 0 || anchor.y < 0 || anchor.x >= EXTENT || anchor.y >= EXTENT)
        continue;
      out.push({
        ...body(anchor.x, anchor.y, side.inward.x, side.inward.y, 1.2 * perMeter),
        kind: 'pedestrian-signal',
        crossing: crossing.id,
        side: sideIndex,
        group: crossing.controller.walk,
        midBlock: crossing.controller.midBlock,
        seed: crossing.controller.seed,
      });
    }
  }
  return out;
}

type SignalCell = {
  seed: number;
  group: 'a' | 'b';
  midBlock: boolean;
  /** Where its texel starts. */
  at: number;
  color: number;
  /** Pixel-space approach direction, one turn quantized to a byte. */
  direction: number;
};
export type PackedFixtures = {
  /** Successful seasonal writes, including offscreen texture margins. */
  seasonalCells?: number;
  palayCells?: number;
  texels: Uint8Array;
  visibility: FixtureVisibility;
  signals: SignalCell[];
};

/** Change the signals' phase bytes alone, without projecting anything again. */
export function updateFixtureSignals(
  packed: PackedFixtures,
  clock: number,
  offsets?: SignalOffsets,
): boolean {
  let changed = false;
  for (const signal of packed.signals) {
    const color =
      signalColor[
        signalLight(signalState(signal.seed, clock, signal.midBlock, offsets), signal.group)
      ];
    if (color === signal.color) continue;
    packed.texels[signal.at + 2] = signal.color = color;
    changed = true;
  }
  return changed;
}

/** Metres beyond the drawn window a culled fixture may still reach (arms, pools, ornaments). */
export const FIXTURE_CULL_PAD_M = 60;
const fixtureBoxes = new WeakMap<object, readonly [number, number, number, number]>();
/** What of a fixture stays the same while its lamp or its line goes on and off: those are copies. */
const placeOf = (fixture: StreetFixture): object => {
  if (fixture.kind === 'streetlight') return fixture.tip;
  if (fixture.kind === 'utility-pole') return fixture.pole;
  return fixture.kind === 'utility-span' ? fixture.span : fixture;
};
/** [west, south, east, north] of a fixture's own points, for the kinds `cullFixtures` drops. */
function fixtureBox(fixture: StreetFixture): readonly [number, number, number, number] | undefined {
  const place = placeOf(fixture);
  let box = fixtureBoxes.get(place);
  if (box) return box;
  const points: readonly (readonly [number, number])[] =
    fixture.kind === 'streetlight'
      ? [fixture.base, fixture.tip, fixture.forward, fixture.right, fixture.roadCenter]
      : fixture.kind === 'utility-pole'
        ? [fixture.pole.at]
        : fixture.kind === 'utility-span'
          ? [fixture.span.from.at, fixture.span.to.at]
          : fixture.kind === 'palay'
            ? [fixture.from, fixture.to]
            : [];
  if (!points.length) return;
  box = [
    Math.min(...points.map((p) => p[0])),
    Math.min(...points.map((p) => p[1])),
    Math.max(...points.map((p) => p[0])),
    Math.max(...points.map((p) => p[1])),
  ];
  fixtureBoxes.set(place, box);
  return box;
}

/**
 * The fixtures that can write into a window covering `bounds` ([west, south, east, north]):
 * streetlights, utility poles and spans wholly beyond it, padded by `FIXTURE_CULL_PAD_M`,
 * write nothing and are left out before packing, which projects every fixture it is given.
 * Signals, pedestrian signals, flagpoles and seasonal decorations are kept: their packing
 * pairs or ranks fixtures across the whole input.
 */
export function cullFixtures(
  fixtures: readonly StreetFixture[],
  [west, south, east, north]: readonly [number, number, number, number],
): StreetFixture[] {
  const lat = (FIXTURE_CULL_PAD_M / 111_320) * 1;
  const lng = FIXTURE_CULL_PAD_M / (111_320 * Math.cos((((south + north) / 2) * Math.PI) / 180));
  const kept = fixtures.filter((fixture) => {
    const box = fixtureBox(fixture);
    return (
      !box ||
      (box[2] >= west - lng &&
        box[0] <= east + lng &&
        box[3] >= south - lat &&
        box[1] <= north + lat)
    );
  });
  // Seasonal fixtures are never culled: keep the cached slice (and its sorted orders).
  seasonalInputs.set(kept, seasonalSlice(fixtures));
  return kept;
}

/**
 * What of the fixtures the scene still needs cell by cell: the streetlights and signals, a cell
 * each, what the season and the harvest lay out, and which kinds are in view, for the legend. The
 * rest of their hardware is drawn in characters from their records (drawings/streets.ts).
 *
 * R/G encode a ten-bit glyph and fixture part, B lamp condition/seed or signal phase, A opacity.
 */
export function packFixtures(
  out: Uint8Array,
  grid: FixtureGrid,
  fixtures: readonly StreetFixture[],
  zoom: number,
  glyphIndex: (glyph: string) => number,
  clock: number,
  scratch?: FixturePackingScratch,
  offsets?: SignalOffsets,
  palay?: PalayState,
): PackedFixtures {
  out.fill(0);
  const { cols, rows } = grid;
  if (scratch && scratch.owners.length !== cols * rows)
    scratch.owners = new Int32Array(cols * rows);
  const owners = (scratch?.owners ?? new Int32Array(cols * rows)).fill(-1);
  const packed: PackedFixtures = {
    seasonalCells: 0,
    texels: out,
    visibility: { streetlights: false, trafficSignals: false, utilities: false },
    signals: [],
  };
  const cellOf = ([x, y]: readonly [number, number]) => {
    const c = Math.floor(x),
      r = Math.floor(y);
    return c >= 0 && r >= 0 && c < cols && r < rows ? r * cols + c : -1;
  };
  const seen = (cell: number, sight: number) =>
    cell >= 0 && (!grid.visible || grid.visible(cell % cols, Math.floor(cell / cols), sight));
  const write = (at: Point, glyph: string, part: number, info: number, opacity: number) => {
    const cell = cellOf(at),
      code = glyphIndex(glyph);
    if (cell < 0 || owners[cell] !== -1 || code <= 0 || code > MAX_GLYPHS) return -1;
    owners[cell] = -2;
    [out[cell * 4], out[cell * 4 + 1]] = packGlyph(code, part);
    out[cell * 4 + 2] = info;
    out[cell * 4 + 3] = Math.round(opacity * 255);
    return cell;
  };
  const signalOpacity = zoom < 17 ? 0 : bandVisibility({ min: 17 }, zoom);
  // Signals first: a lamp beside one leaves it its cell.
  for (const fixture of fixtures) {
    if (fixture.kind !== 'signal' || signalOpacity <= 0) continue;
    const base = grid.toCell(...fixture.base),
      right = grid.toCell(...fixture.right);
    const { seed, group, midBlock } = fixture;
    const color = signalColor[signalLight(signalState(seed, clock, midBlock, offsets), group)];
    const cell = write(base, '•', FixturePart.signal, color, signalOpacity);
    if (cell < 0) continue;
    const turn = Math.atan2(
      (right[1] - base[1]) * grid.cellHeight,
      (right[0] - base[0]) * grid.cellWidth,
    );
    const direction = (Math.round((turn * 256) / (2 * Math.PI)) + 256) % 256;
    packed.signals.push({ seed, group, midBlock, at: cell * 4, color, direction });
    if (seen(cell, FixtureSight.trafficSignals)) packed.visibility.trafficSignals = true;
  }
  for (const fixture of fixtures) {
    if (fixture.kind !== 'streetlight') continue;
    const min = fixture.site ? 18 : fixture.style === 'bulb' ? 16 : 15;
    const opacity = zoom < min ? 0 : bandVisibility({ min }, zoom);
    if (opacity <= 0) continue;
    let [x, y] = grid.toCell(...fixture.base);
    // From afar a street is a cell wide, and its lamps stay out of it.
    const [mx, my] = grid.toCell(...fixture.roadCenter);
    const side = Math.hypot(x - mx, y - my);
    if (side > 0 && side < SIDE_CELLS) {
      x = mx + ((x - mx) / side) * SIDE_CELLS;
      y = my + ((y - my) / side) * SIDE_CELLS;
    }
    const info = lightByte(fixture.out ? LampState.dead : fixture.state, fixture.seed);
    const cell = write([x, y], '*', FixturePart.lamp, info, opacity);
    if (seen(cell, FixtureSight.streetlights)) packed.visibility.streetlights = true;
  }
  const utilities = utilityOpacity(zoom) > 0;
  for (const fixture of fixtures) {
    if (fixture.kind === 'pedestrian-signal') {
      if (zoom > 18 && seen(cellOf(grid.toCell(...fixture.base)), FixtureSight.pedestrianSignals))
        packed.visibility.pedestrianSignals = true;
    } else if (utilities && fixture.kind === 'utility-pole') {
      if (seen(cellOf(grid.toCell(...fixture.pole.at)), FixtureSight.utilities))
        packed.visibility.utilities = true;
    } else if (utilities && fixture.kind === 'utility-span') {
      // Its wires may cross the view with both poles outside it.
      const { from, to } = fixture.span;
      const line = clipUtilityLine(grid.toCell(...from.at), grid.toCell(...to.at), cols, rows);
      if (!line) continue;
      const [a, b] = line;
      const steps = Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])));
      for (let i = 0; i <= steps; i++) {
        const t = steps ? i / steps : 0;
        const at: Point = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        if (seen(cellOf(at), FixtureSight.utilities)) packed.visibility.utilities = true;
      }
    }
  }
  const seasonal = seasonalSlice(fixtures);
  if (seasonal.length)
    packed.visibility.seasonal = packSeasonalFixtures(
      out,
      grid,
      seasonal,
      zoom,
      glyphIndex,
      owners,
      () => {
        packed.seasonalCells = (packed.seasonalCells ?? 0) + 1;
      },
    );
  if (palay) {
    packed.visibility.palay = false;
    packPalay(out, grid, fixtures, zoom, glyphIndex, owners, packed);
  }
  return packed;
}

/** In how many steps the wash follows the grain as it is drawn together. */
const PALAY_STEPS = 4;

/**
 * The wash of the strips in use, after every other fixture, whose ink keeps its cell. From close by
 * the grain is drawn over it (drawings/streets.ts); from afar it is all there is to see.
 */
function packPalay(
  out: Uint8Array,
  grid: FixtureGrid,
  fixtures: readonly StreetFixture[],
  zoom: number,
  glyphIndex: (glyph: string) => number,
  owners: Int32Array,
  packed: PackedFixtures,
) {
  const opacity = bandVisibility(PALAY_ZOOM, zoom);
  if (opacity <= 0) return;
  const alpha = Math.round(opacity * 255);
  for (const fixture of fixtures) {
    if (fixture.kind !== 'palay' || !fixture.now) continue;
    let [x0, y0] = grid.toCell(...fixture.from);
    let [x1, y1] = grid.toCell(...fixture.to);
    const [ax, ay] = grid.toCell(...fixture.across);
    const nx = ax - x0,
      ny = ay - y0;
    if (!Number.isFinite(x0 + y0 + x1 + y1 + nx + ny)) continue;
    const share = Math.round(fixture.now.share * PALAY_STEPS) / PALAY_STEPS;
    const left = (2 * edgeOf(fixture.length, share)) / fixture.length;
    const covered = share >= COVERED;
    const mx = (x0 + x1) / 2,
      my = (y0 + y1) / 2;
    x0 = mx + (x0 - mx) * left;
    y0 = my + (y0 - my) * left;
    x1 = mx + (x1 - mx) * left;
    y1 = my + (y1 - my) * left;
    // Half-cell steps never leave a gap, so a strip is at least a cell thick at any zoom.
    const steps = Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2);
    const half = PALAY_STRIP.width / 2;
    const wide = Math.ceil(Math.max(Math.abs(nx), Math.abs(ny)) * half * 2);
    if (steps < 1 || steps > 4096 || wide > 512) continue;
    const code = glyphIndex(covered ? '▓' : '▒');
    if (code <= 0 || code > MAX_GLYPHS) continue;
    const seed = Math.floor(fixture.hash * 0x100000000);
    for (let i = 0; i <= steps; i++)
      for (let j = -wide; j <= wide; j++) {
        const along = i / steps;
        const offset = wide ? (j / wide) * half : 0;
        const c = Math.floor(x0 + (x1 - x0) * along + nx * offset);
        const r = Math.floor(y0 + (y1 - y0) * along + ny * offset);
        if (c < 0 || r < 0 || c >= grid.cols || r >= grid.rows) continue;
        const cell = r * grid.cols + c,
          at = cell * 4;
        if (out[at + 3] !== 0 || owners[cell] !== -1) continue;
        packed.palayCells = (packed.palayCells ?? 0) + 1;
        [out[at], out[at + 1]] = packGlyph(
          code,
          covered ? FixturePart.palayCover : FixturePart.palay,
        );
        out[at + 2] = seed & 255;
        out[at + 3] = alpha;
        owners[cell] = -2;
        if (!grid.visible || grid.visible(c, r, FixtureSight.palay)) packed.visibility.palay = true;
      }
  }
}

export type SignalLightGrid = Pick<FixtureGrid, 'cols' | 'rows' | 'cellWidth' | 'cellHeight'> & {
  dpr: number;
  /** `SIGNAL_POOL` in px: its radius, and how far ahead. */
  pool?: readonly [radius: number, ahead: number];
};

/**
 * R/G point to the source cell (signed offsets biased by 128), B is direction, A occupancy.
 * Cache the maximum nighttime footprint, with the pool the drawings color (drawings/streets.ts); the shader varies length and strength with daylight.
 * One strongest active emitter owns each cell, avoiding a full-resolution neighborhood scan.
 */
export function packSignalLights(
  out: Uint8Array,
  packed: PackedFixtures,
  grid: SignalLightGrid,
  scores: Float32Array = new Float32Array(grid.cols * grid.rows),
): void {
  out.fill(0);
  scores.fill(0);
  const { cols, rows, cellWidth: cw, cellHeight: ch, dpr, pool: [wide, ahead] = [0, 0] } = grid;
  if (!Number.isFinite(cw + ch + dpr) || cw <= 0 || ch <= 0 || dpr <= 0) return;
  const length = SIGNAL_LIGHT.nightLength * dpr;
  const radius = SIGNAL_LIGHT.haloRadius * dpr;
  const half = SIGNAL_LIGHT.halfWidth * dpr;
  const reach = Math.max(
    radius,
    wide + ahead,
    Math.hypot(length, half + length * SIGNAL_LIGHT.spread),
  );
  const padding = Math.hypot(cw, ch) / 2;
  const smooth = (t: number) => {
    const v = Math.max(0, Math.min(1, t));
    return v * v * (3 - 2 * v);
  };
  for (const signal of packed.signals) {
    const angle = (signal.direction * Math.PI * 2) / 256;
    const hx = Math.cos(angle),
      hy = Math.sin(angle);
    const sc = (signal.at / 4) % cols,
      sr = Math.floor(signal.at / 4 / cols);
    const cx = (sc + 0.5) * cw,
      cy = (sr + 0.5) * ch;
    for (
      let r = Math.max(0, Math.floor((cy - reach) / ch));
      r <= Math.min(rows - 1, Math.floor((cy + reach) / ch));
      r++
    ) {
      for (
        let c = Math.max(0, Math.floor((cx - reach) / cw));
        c <= Math.min(cols - 1, Math.floor((cx + reach) / cw));
        c++
      ) {
        const dx = (c + 0.5) * cw - cx,
          dy = (r + 0.5) * ch - cy;
        const distance = Math.hypot(dx, dy);
        const forward = dx * hx + dy * hy,
          across = Math.abs(-dx * hy + dy * hx);
        const width = half + Math.max(0, Math.min(length, forward)) * SIGNAL_LIGHT.spread;
        // Include cells straddling the thin ray or halo; the shader clips each pixel exactly.
        const nearHalo = distance < radius + padding;
        const nearBeam =
          forward > -padding && forward < length + padding && across < width + padding;
        const off = Math.hypot(forward - Math.max(0, Math.min(ahead, forward)), across);
        if (!nearHalo && !nearBeam && off >= wide) continue;
        const halo = (1 - smooth(distance / radius)) ** 2 * SIGNAL_LIGHT.haloStrength;
        const beam =
          forward >= 0 && forward < length
            ? (1 - smooth(forward / length)) *
              (1 - smooth(across / width)) *
              SIGNAL_LIGHT.nightStrength
            : 0;
        // Its own ray and halo are its own; of two pools the nearer light has the ground.
        const pool = off < wide ? (1 - off / wide) * 1e-3 : 0;
        const score = Math.fround(
          ((halo + beam + pool + 1e-6) * packed.texels[signal.at + 3]!) / 255,
        );
        const cell = r * cols + c;
        if (score <= scores[cell]!) continue;
        const ox = sc - c,
          oy = sr - r;
        if (Math.abs(ox) > 127 || Math.abs(oy) > 127) continue;
        scores[cell] = score;
        const at = cell * 4;
        out[at] = ox + 128;
        out[at + 1] = oy + 128;
        out[at + 2] = signal.direction;
        out[at + 3] = 255;
      }
    }
  }
}
