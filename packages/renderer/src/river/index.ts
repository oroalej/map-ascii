/**
 * What light and boats do to the rivers and ponds (SPEC.md §4 "Water"): the lamps and windows along
 * the banks lie in the water by night, and boats leave waves that go on to the banks, rock what floats
 * there and break up the light. Loaded by itself after the drawings (atlas/wild.ts); without it the water
 * is the ground's own.
 */
import type { Drawing } from '../drawings/frame';
import type { LngLatBounds } from '../life/procession';
import type { LifeTile } from '../life/simulate';
import type { Heave, LngLat, Riverway, WildCue, WildScene } from '../wildlife/scene';
import { inside } from '../wildlife/plane';
import { Shore } from '../wildlife/shore';
import type { SoundingPlace } from '../surroundings';
import type { LiveTouch } from '../touch/touches';
import type { TideConfig, TideNow } from '@atlas/shared';
import { crestsApart, drawRiver, RIVER, waterLit } from './draw';
import { Glints } from './glints';
import { WAKES } from './current';
import { Creeks, type MudAt } from './creeks';
import { DANGER, dangerAt } from './danger';
import { driftwood } from './driftwood';
import { Jams } from './jams';
import { holding } from './mats';
import { Currents } from './tide';
import { Trails } from './trails';
import { Ways } from './ways';
import { WEEDS, weedy } from './weeds';

/** Waves are heard at a bank from this height on, 0-1, and those of one boat there only so often, s. */
const LAPS = { from: 0.12, apart: 4.2 } as const;

/** At so many m/s the water is loudest at a bridge's post; less than this share of it is not heard. */
const EDDIES = { full: 1.6, from: 0.1, near: 40 } as const;
/** Water that rushes is heard from one place every so many steps of its way. */
const RUSHES = 4;
/** How long the ways of the water may take of a frame, ms. */
const LAYS = 3;

const NONE: readonly LiveTouch[] = [];

export class River {
  private readonly shore = new Shore();
  private readonly trails = new Trails(this.shore);
  private readonly glints = new Glints(this.shore);
  private readonly currents: Currents;
  private readonly ways: Ways;
  private readonly creeks = new Creeks();
  private readonly jams = new Jams();
  /** What grows in the rivers, and how much of it (`Flowing`). */
  private plants = { weeds: 0, holds: 0, bloom: 0 };
  private readonly heard = new Map<number, number>();
  private bounds: LngLatBounds = [0, 0, 0, 0];
  private clock = 0;
  /** How much ground a character covers down the screen, m: the waves' crests go by it. */
  private tall = 1;
  /** What was heard of the waves in the last `update`. */
  cues: readonly WildCue[] = [];
  /** What a wild river carries with it in this frame (driftwood.ts), and how far the water has run, m. */
  touches: readonly LiveTouch[] = [];
  private went = 0;
  /** When somebody by the water was last looked for, and how often that was. */
  private looked = 0;
  private looks = 0;

  /** `tide` is the city's, if the sea gets to its rivers. */
  constructor(tide?: TideConfig) {
    this.currents = new Currents(tide);
    this.ways = new Ways(this.currents.share);
  }

  /** The water in the view, also where nobody lives, and how high the rivers stand (`WildScene.river`). */
  settle(tiles: readonly LifeTile[], river: number, bounds: LngLatBounds) {
    this.bounds = bounds;
    if (!this.shore.update(tiles, river)) return;
    this.glints.clear();
    this.ways.update(tiles, river);
    this.creeks.update(tiles);
  }

  /**
   * The current of a frame, also where nobody lives and nothing moves: then it is `still`, and what
   * would turn it does so at once.
   */
  flow(
    scene: Pick<WildScene, 'clock' | 'moment' | 'rush' | 'swell' | 'year'> & {
      wide?: number;
      /** How much mud from the mountain is at a place, 0-1, while any is about. */
      mud?: MudAt | undefined;
      /** Whether crews are out on the river, and whether an event has it to itself. */
      works?: boolean;
      cleared?: boolean;
    },
    still = false,
  ) {
    const passed = Math.min(1, Math.max(0, scene.clock - this.clock));
    this.clock = scene.clock;
    this.currents.update(scene, still);
    for (const post of this.ways.posts)
      post.went += Math.abs(this.currents.speed(post.share)) * WAKES.pace * passed;
    if (still) this.creeks.clear();
    else this.creeks.step(this.clock, passed, scene.swell ?? 0, scene.mud);
    const { wild } = this.currents;
    const { year, rush, works = false, cleared = false } = scene;
    const grows = !cleared && year?.bloom !== undefined;
    this.plants = {
      weeds: weedy(year?.weeds, wild, rush),
      holds: grows ? holding(wild, rush) : 0,
      bloom: year?.bloom ?? 0,
    };
    // Nobody works on a wild river, or while nothing moves.
    this.jams.update(
      this.ways.bridges,
      still ? 0 : passed,
      grows ? (year.jams ?? 0) : 0,
      works && !wild,
    );
    this.went = wild ? this.went + this.currents.speed(0) * passed : 0;
    const { wide = Infinity } = scene;
    const seen = { bounds: this.bounds, wide, time: this.clock };
    this.touches =
      wild && !still
        ? driftwood({ ways: this.ways.ways, posts: this.ways.posts, wild }, this.went, seen)
        : NONE;
  }

  /** The boats of a frame, before those that their waves rock (wildlife/). */
  update(scene: WildScene) {
    const { clock, bounds, tall } = scene;
    this.tall = tall;
    this.trails.update(scene);
    const cues: WildCue[] = [];
    for (const { key, x, y, size } of this.trails.landings) {
      const last = this.heard.get(key);
      if (size < LAPS.from || (last !== undefined && Math.abs(clock - last) < LAPS.apart)) continue;
      const [lng, lat] = this.trails.from({ x, y });
      if (!inside(bounds, [lng, lat])) continue;
      this.heard.set(key, clock);
      cues.push({ kind: 'lap', id: key, lng, lat });
    }
    if (this.heard.size > 256) this.heard.clear();
    const { wild } = this.currents;
    if (
      tall < DANGER.far &&
      (wild || this.creeks.high) &&
      Math.abs(clock - this.looked) >= DANGER.every
    ) {
      this.looked = clock;
      const { creeks } = this;
      const { agents } = scene;
      const at = dangerAt({ agents, bounds, creeks, ways: this.ways.ways, wild }, ++this.looks);
      if (at) cues.push({ kind: 'torrent', id: this.looks, lng: at[0], lat: at[1] });
    }
    this.cues = cues;
  }

  /** `WildScene.heaves` */
  readonly heaves = (at: LngLat): Heave | undefined => this.trails.heaveAt(at, this.apart);
  private readonly apart = (speed: number) => crestsApart(speed, this.tall);

  /** `WildScene.rivers` */
  get rivers(): Riverway {
    const { ways, posts, bridges } = this.ways;
    return { ways, posts, bridges, jams: this.jams.all };
  }
  /** Whether weeds are to be seen in the view, where a character covers so many m. */
  hasWeeds(wide: number): boolean {
    if (this.plants.weeds < WEEDS.seen || wide > WEEDS.far[0]) return false;
    return this.ways.ways.some(({ steps }) => steps.some(({ at }) => inside(this.bounds, at)));
  }
  /** `WildScene.current` */
  get current(): (at: LngLat) => number {
    return this.currents.at;
  }
  /**
   * What the water in view or close to it sounds like: where it curls behind the posts of the bridges,
   * and where it rushes, down a creek in flood and a wild river.
   */
  get places(): SoundingPlace[] {
    const { wild } = this.currents;
    const rushes = this.creeks.places(this.bounds);
    if (wild)
      for (const { steps } of this.ways.ways)
        for (let i = 0; i < steps.length; i += RUSHES)
          if (inside(this.bounds, steps[i]!.at, EDDIES.near))
            rushes.push({ at: steps[i]!.at, risen: wild });
    return [...this.eddies(), ...rushes.map(({ at: [lng, lat], risen }) => ({ kind: 'torrent' as const, lng, lat, force: risen }))]; // prettier-ignore
  }
  private eddies(): SoundingPlace[] {
    return this.ways.posts.flatMap(({ at, share }) => {
      const force = Math.min(1, Math.abs(this.currents.speed(share)) / EDDIES.full);
      if (force < EDDIES.from || !inside(this.bounds, at, EDDIES.near)) return [];
      return [{ kind: 'eddy', lng: at[0], lat: at[1], force }];
    });
  }
  /** The river's place closest to the middle of the view, of those in it that the tide gets to. */
  get tidal(): LngLat | undefined {
    const [west, south, east, north] = this.bounds;
    const wide = Math.cos((south * Math.PI) / 180);
    let [nearest, found]: [number, LngLat | undefined] = [Infinity, undefined];
    for (const { steps } of this.ways.ways)
      for (const { at, share } of steps) {
        if (share < 0.5 || !inside(this.bounds, at)) continue;
        const far = Math.hypot((at[0] - (west + east) / 2) * wide, at[1] - (south + north) / 2);
        if (far < nearest) [nearest, found] = [far, at];
      }
    return found;
  }
  /** What the tide does just now, in a city that has one; and the visitor turns it. */
  get tide(): TideNow | undefined {
    return this.currents.tide;
  }
  turnTide() {
    this.currents.turn();
  }

  /** `DrawingFrame.waterLit`: 0 where there is no water in the view, too. */
  readonly lit = (frame: Parameters<typeof waterLit>[0]) =>
    this.shore.around(this.bounds) ? waterLit(frame) : 0;
  readonly draw: Drawing = (gl, programs, targets, frame) => {
    const { fixtures, agents, daylight, weather, time, clock } = frame;
    const lampDay = weather.lampDay ?? daylight;
    // A little with each frame, or the map would halt whenever a tile comes; all of it on one at rest.
    if (waterLit(frame)) this.ways.lay(this.shore, time ? LAYS : undefined);
    drawRiver(gl, programs, targets, frame, {
      glints: () =>
        this.glints.of({ fixtures, agents, lampDay, bounds: this.bounds, time, clock }, RIVER.most),
      trails: this.trails,
      clock: this.clock,
      flowing: {
        ...{ ways: this.ways.ways, posts: this.ways.posts },
        ...{ speed: this.currents.speed, wild: this.currents.wild },
        ...{ ...this.plants, jams: this.jams.all },
      },
      water: this.shore.around(this.bounds),
    });
    this.creeks.draw(gl, programs, targets, frame, this.bounds, waterLit(frame));
  };

  clear() {
    this.trails.clear();
    this.heard.clear();
    this.cues = [];
    this.touches = NONE;
  }
}
