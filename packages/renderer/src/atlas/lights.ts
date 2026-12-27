import {
  bandVisibility,
  localMetricProjection,
  quarterAt,
  shopHours,
  type ShopHours,
  shopOpen,
} from '@atlas/shared';
import { sameReferenceMembers } from '../cache-inputs';
import type { Homes } from '../drawings/homes';
import { late } from '../late-loader';
import { FLOOD, LIFE_TILE_MIN_ZOOM, rainedOn, STREETLIGHT } from '../life/config';
import { HEADS, POOLS } from '../life/light-sources';
import {
  FLOOD_STRIDE,
  LAMP_STRIDE,
  LAMP_STYLES,
  LampState,
  type LampState as LampStateValue,
  placeSeed,
  SHOP_STRIDE,
  type VisibleLamp,
} from '../life/lights';
import { effectClockPass, lightPass } from '../passes';
import { EXTENT, metersPerUnit, tileToLngLat } from '../raster/tile-space';
import { shopTint } from '../shaders/drawings/lamplight';
import type { LoadedTile } from '../tile-cache';
import type { TileId } from '../tiles';
import type { Homecoming } from '../touch/homecoming';
import type { LightsOut } from '../touch/lights-out';
import { lampsDay, sharedTime } from './day';
import { currentOutage } from './mains';
import type { AtlasState } from './state';
import { inPast } from './timeline';
import { view } from './view';

/** What burns by night: streetlights, shops, headlights and the windows of homes. */
export class LightsState {
  /** What the houses have on in the evening, in a city that says how its evenings go. */
  homes: Homes | undefined;
  homecoming: Homecoming | undefined;
  lightsOut: LightsOut | undefined;

  // Streetlights (life/lights.ts): the lamps of the tiles on screen, lit from dusk. They are
  // lighting, like windows, so they show with the life layer off and with reduced motion too.
  lamps: VisibleLamp[] = [];
  festiveLamps: VisibleLamp[] = [];
  festiveLightVersion = 0;

  /** The season's rides, and its candles on the graves, of which the rain puts some out. */
  rideLamps: readonly VisibleLamp[] = [];
  graveLamps: readonly VisibleLamp[] = [];

  /** How hard it rains on them and on whoever visits them, in steps, so that little is worked out anew. */
  soaking = 0;

  /** The shops on screen, each with its own hours, and which of them are open (by index). */
  shops: { lamp: VisibleLamp; hours: ShopHours }[] = [];
  shopsKey = '';

  /**
   * The lamps lit now (street and flood lamps, and the open shops) and which shops are open, as
   * a key; worked out again only when the lamps or the city's minute change.
   */
  lit: {
    lamps: VisibleLamp[];
    shops: { lamp: VisibleLamp; hours: ShopHours }[];
    festiveLamps: VisibleLamp[];
    minutes: number;
    switches: string;
    all: readonly VisibleLamp[];
    key: string;
  };

  /** Whether the light texture holds lamps (so it is cleared once when they go). */
  lampsShown = false;

  /** Each loaded tile's shops and lamps, placed once (by its life data, dropped with it). */
  readonly tileLights = new WeakMap<
    LoadedTile['life'],
    { shops: { lamp: VisibleLamp; hours: ShopHours }[]; lamps: VisibleLamp[] }
  >();

  /** The tiles' lamp inputs as last gathered, so an unchanged set keeps its arrays. */
  lampInputs: readonly LoadedTile['life'][] | undefined;

  /** Whether the light texture holds headlight beams (so they are cleared once they go). */
  beamsShown = false;

  constructor() {
    this.lit = {
      lamps: this.lamps,
      shops: this.shops,
      festiveLamps: this.festiveLamps,
      minutes: NaN,
      switches: '',
      all: [] as readonly VisibleLamp[],
      key: '',
    };
  }
}

export const tellHomes = (atlas: AtlasState, at: number) => {
  const { lights, day } = atlas;
  const evening = atlas.options.cityLife?.evening;
  if (evening && (lights.homes ??= new atlas.modules.drawings!.Homes(evening)))
    lights.homes.update({
      now: at,
      shared: sharedTime(atlas),
      minutes: day.cityMinutes,
      day: day.cityDay,
      fixed: day.midnight === undefined,
      still: atlas.reducedMotion,
      daylight: day.daylight,
      camera: atlas.camera,
      tiles: atlas.cells.roadLayers!.tiles,
      swarms: atlas.wild.wildlife?.lampSwarms,
    });
  return lights.homes;
};

export const lightFestive = (atlas: AtlasState) => {
  const { lights } = atlas;
  // There are none before late.ts is here.
  const burning = late()?.burningIn(lights.graveLamps, lights.soaking) ?? [];
  lights.festiveLamps = [...lights.rideLamps, ...burning];
  lights.festiveLightVersion++;
};

export const soak = (atlas: AtlasState) => {
  const { lights, day } = atlas;
  const now = Math.round((atlas.weather.wetness?.rain ?? 0) * 8) / 8;
  if (now === lights.soaking) return;
  lights.soaking = now;
  day.activity = rainedOn(day.fairActivity, lights.soaking);
  if (lights.graveLamps.length) lightFestive(atlas);
};

const litNow = (atlas: AtlasState) => {
  const { lights, day } = atlas;
  // The past has none to switch.
  const mains = inPast(atlas) ? undefined : atlas.mains.power;
  const switches = `${mains?.version}/${atlas.mains.wave?.version}`;
  if (
    lights.lit.lamps !== lights.lamps ||
    lights.lit.shops !== lights.shops ||
    lights.lit.minutes !== day.cityMinutes ||
    lights.lit.switches !== switches ||
    lights.lit.festiveLamps !== lights.festiveLamps
  ) {
    const open = lights.shops.map((s) => shopOpen(s.hours, day.cityMinutes));
    const all = [
      ...(atlas.mains.wave?.lit(lights.lamps) ?? lights.lamps),
      ...lights.festiveLamps,
      ...lights.shops.filter((_, i) => open[i]).map((s) => s.lamp),
    ];
    lights.lit = {
      lamps: lights.lamps,
      shops: lights.shops,
      minutes: day.cityMinutes,
      switches,
      festiveLamps: lights.festiveLamps,
      all: mains?.lit(all) ?? all,
      key:
        open.map((o) => (o ? '1' : '0')).join('') +
        `/festive:${lights.festiveLightVersion}/${switches}`,
    };
  }
  return lights.lit;
};

export const lampShow = (atlas: AtlasState) => bandVisibility(STREETLIGHT.zoom, atlas.camera.zoom);

const lightsOf = (atlas: AtlasState, tile: TileId, life: LoadedTile['life']) => {
  const cached = atlas.lights.tileLights.get(life);
  if (cached) return cached;
  const tileShops: { lamp: VisibleLamp; hours: ShopHours }[] = [];
  const tileLamps: VisibleLamp[] = [];
  // Shops and markets: lit while open, each by its own hours (shared rhythm.ts shopHours).
  const shopsHere = life.shops;
  const { quarters } = atlas.source;
  const tint = (at: readonly [number, number]) =>
    quarters && !inPast(atlas) ? shopTint(quarterAt(quarters, ...at).quarter) : 0;
  for (let i = 0; shopsHere && i < shopsHere.length; i += SHOP_STRIDE) {
    const x = shopsHere[i]!;
    const y = shopsHere[i + 1]!;
    const perMeter = 1 / metersPerUnit(tile);
    const at = tileToLngLat(tile, { x, y });
    const [bx, by, alongX, alongY, half] = [4, 5, 6, 7, 8].map((k) => shopsHere[i + k]!) as [number, number, number, number, number]; // prettier-ignore
    const long = Math.hypot(alongX, alongY);
    const reach = POOLS.shop.reach * perMeter;
    const seed = placeSeed((tile.x * EXTENT + x) / perMeter, (tile.y * EXTENT + y) / perMeter);
    tileShops.push({
      lamp: {
        lng: at[0],
        lat: at[1],
        center: at,
        pool: tileToLngLat(tile, { x: bx, y: by }),
        east: tileToLngLat(tile, { x: bx + reach, y: by }),
        north: tileToLngLat(tile, { x: bx, y: by - reach }),
        box: [-alongY / (long || 1), alongX / (long || 1), long / perMeter, half / perMeter],
        state: LampState.shop,
        // The upper two of its bits are the color of its light (shaders/drawings/lamplight.ts).
        seed: (seed & 7) | (tint(at) << 3),
      },
      hours: shopHours(seed, atlas.options.cityLife, shopsHere[i + 3] === 1),
    });
  }
  // Floodlit landmarks: a wash of light over each footprint, and a little past it.
  const floods = life.floods;
  for (let i = 0; floods && i < floods.length; i += FLOOD_STRIDE) {
    const x = floods[i]!;
    const y = floods[i + 1]!;
    const perMeter = 1 / metersPerUnit(tile);
    const reach = Math.min(floods[i + 2]!, FLOOD.maxRadius * perMeter) + FLOOD.spill * perMeter;
    const at = tileToLngLat(tile, { x, y });
    tileLamps.push({
      lng: at[0],
      lat: at[1],
      center: at,
      pool: at,
      east: tileToLngLat(tile, { x: x + reach, y }),
      north: tileToLngLat(tile, { x, y: y - reach }),
      state: LampState.flood,
      seed: 0,
    });
  }
  const found = life.lamps;
  for (let i = 0; i < found.length; i += LAMP_STRIDE) {
    const style = LAMP_STYLES[life.lampStyles?.[i / LAMP_STRIDE] ?? 0];
    const lone = style === 'bulb';
    const radius =
      POOLS[lone ? 'lone' : style === 'lantern' ? 'lantern' : 'streetlight'].reach /
      metersPerUnit(tile);
    const [lng, lat] = tileToLngLat(tile, { x: found[i]!, y: found[i + 1]! });
    // The pool, centered out over the road.
    const x = found[i + 4]!;
    const y = found[i + 5]!;
    tileLamps.push({
      lng,
      lat,
      center: tileToLngLat(tile, { x: found[i + 6]!, y: found[i + 7]! }),
      pool: tileToLngLat(tile, { x, y }),
      east: tileToLngLat(tile, { x: x + radius, y }),
      north: tileToLngLat(tile, { x, y: y - radius }),
      state: found[i + 2]! as LampStateValue,
      // The other bits of one that works are its tint (lights.ts `lampTint`).
      seed: found[i + 2] || lone ? found[i + 3]! : found[i + 3]! & 7,
      street: life.lampStreets?.[i / LAMP_STRIDE],
      ...(lone && { lone: true as const }),
      ...(style === 'lantern' && { low: true as const }),
    });
  }
  headsTogether(tileLamps);
  const placed = { shops: tileShops, lamps: tileLamps };
  atlas.lights.tileLights.set(life, placed);
  return placed;
};

/**
 * The heads of one lantern, which come one after the other, share its light (`SOURCES.lantern`), and
 * what they shine on lies round the middle of them.
 */
export function headsTogether(lamps: VisibleLamp[]) {
  for (let i = 0; i < lamps.length;) {
    const { low, pool } = lamps[i]!;
    let n = 1;
    if (low) {
      const { to } = localMetricProjection(pool);
      while (n < HEADS.each && lamps[i + n]?.low && Math.hypot(...to(lamps[i + n]!.pool)) < HEADS.apart) n++; // prettier-ignore
    }
    if (n > 1) {
      const heads = lamps.slice(i, i + n);
      const middle = [0, 1].map((k) => heads.reduce((sum, one) => sum + one.pool[k]!, 0) / n) as [number, number]; // prettier-ignore
      heads.forEach((one, k) => {
        const by = [middle[0] - one.pool[0], middle[1] - one.pool[1]] as const;
        const along = ([lng, lat]: readonly [number, number]) => [lng + by[0], lat + by[1]] as [number, number]; // prettier-ignore
        lamps[i + k] = { ...one, pool: middle, east: along(one.east), north: along(one.north), level: 1 / n }; // prettier-ignore
      });
    }
    i += n;
  }
}

export const syncLamps = (atlas: AtlasState, tiles: readonly TileId[]) => {
  const { tileCache, lights } = atlas;
  const shown = lampShow(atlas) > 0;
  const inputs: LoadedTile['life'][] = [];
  if (shown)
    for (const tile of tiles) {
      if (tile.z < LIFE_TILE_MIN_ZOOM) continue;
      const loaded = tileCache.get(tile);
      if (loaded) inputs.push(loaded.life);
    }
  if (lights.lampInputs && sameReferenceMembers(inputs, lights.lampInputs)) return;
  lights.lampInputs = inputs;
  lights.lamps = [];
  lights.shops = [];
  lights.shopsKey = '';
  if (!shown) return;
  for (const tile of tiles) {
    if (tile.z < LIFE_TILE_MIN_ZOOM) continue;
    const loaded = tileCache.get(tile);
    if (!loaded) continue;
    const placed = lightsOf(atlas, tile, loaded.life);
    for (const shop of placed.shops) lights.shops.push(shop);
    for (const lamp of placed.lamps) lights.lamps.push(lamp);
  }
};

/**
 * Put the lamps on the grid when it moves or they come on, and the moving vehicles' headlight
 * beams every frame they are out; clear them once they go. Tells the legend when the lamps
 * come on or go (`lightschange`).
 */
export const drawLights = (atlas: AtlasState, cellsDrawn: boolean) => {
  const { picture, people, mains, lights, gl } = atlas;
  if (!picture.targets || !atlas.cells.placement) return;
  // Lit from dusk (shaders/glyph.ts `lamps()`).
  const on = lampShow(atlas) > 0 && lampsDay(atlas) < 0.75;
  // A block that somebody has darkened shows by day too (shaders/drawings/blackout.ts).
  const veiled = lampShow(atlas) > 0 && !inPast(atlas) && !!mains.power?.veiled;
  const outage = on || veiled ? currentOutage(atlas) : undefined;
  // In a brownout candles, flashlights and an enforcer's wand are all there is to see by, and the
  // crew's light turns.
  const beams =
    on &&
    people.lifeAgents.length > 0 &&
    (atlas.knobs.beams ||
      mains.crowds.some(({ lights }) => lights) ||
      !!(on && outage?.beacon) ||
      people.lifeAgents.some(({ wand }) => wand));
  // A house that burns lights the street, whether there is power or not.
  const fires = (on && atlas.fire.fires?.lights) || [];
  const fire = fires.length > 0;
  atlas.fire.shining = fires.map((light) =>
    atlas.fire.firelight!.breathing(light, people.lifePause.time),
  );
  const changed = on !== lights.lampsShown;
  // A shop opening or closing packs the lamps again, and so does a lamp going on or off.
  const key = on || veiled ? litNow(atlas).key : '';
  const shopsChanged = key !== lights.shopsKey;
  lights.shopsKey = key;
  if (
    !changed &&
    !shopsChanged &&
    !((on || veiled) && cellsDrawn) &&
    !beams &&
    !fire &&
    !lights.beamsShown
  ) {
    effectClockPass(gl, picture.targets);
    return;
  }
  lightPass(
    gl,
    picture.targets,
    view(atlas),
    atlas.cells.placement,
    on ? litNow(atlas).all : [],
    beams ? people.lifeAgents : [],
    changed || shopsChanged || cellsDrawn,
    fire || outage
      ? (texels, cells) => {
          for (const light of atlas.fire.shining)
            atlas.fire.firelight!.packFire(texels, cells, light);
          if (outage) mains.power!.mark(texels, cells);
        }
      : undefined,
    atlas.knobs.beams,
    people.packedAgents,
  );
  lights.lampsShown = on;
  lights.beamsShown = beams || fire;
  if (changed) atlas.emit('lightschange', on);
};
