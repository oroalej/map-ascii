/**
 * What light and boats do to the rivers and ponds (SPEC.md §4 "Water"): the lamps and windows along
 * the banks lie in the water by night, and boats leave waves that go on to the banks, rock what floats
 * there and break up the light. Loaded by itself after the drawings (index.ts); without it the water
 * is the ground's own.
 */
import type { Drawing } from '../drawings/frame';
import type { LngLatBounds } from '../life/procession';
import type { LifeTile } from '../life/simulate';
import type { Heave, LngLat, WildCue, WildScene } from '../wildlife/scene';
import { inside } from '../wildlife/plane';
import { Shore } from '../wildlife/shore';
import type { TideConfig, TideNow } from '@atlas/shared';
import { crestsApart, drawRiver, RIVER, waterLit } from './draw';
import { Glints } from './glints';
import { WAKES } from './current';
import { Currents } from './tide';
import { Trails } from './trails';
import { Ways } from './ways';

/** Waves are heard at a bank from this height on, 0-1, and those of one boat there only so often, s. */
const LAPS = { from: 0.12, apart: 4.2 } as const;

export class River {
  private readonly shore = new Shore();
  private readonly trails = new Trails(this.shore);
  private readonly glints = new Glints(this.shore);
  private readonly currents: Currents;
  private readonly ways: Ways;
  private readonly heard = new Map<number, number>();
  private bounds: LngLatBounds = [0, 0, 0, 0];
  private clock = 0;
  /** How much ground a character covers down the screen, m: the waves' crests go by it. */
  private tall = 1;
  /** What was heard of the waves in the last `update`. */
  cues: readonly WildCue[] = [];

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
    this.ways.update(tiles, this.shore);
  }

  /** The boats of a frame, before those that their waves rock (wildlife/). */
  update(scene: WildScene, still = false) {
    const { clock, bounds, tall } = scene;
    const passed = Math.min(1, Math.max(0, clock - this.clock));
    this.currents.update(scene, still);
    for (const post of this.ways.posts)
      post.went += Math.abs(this.currents.speed(post.share)) * WAKES.pace * passed;
    this.clock = clock;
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
    this.cues = cues;
  }

  /** `WildScene.heaves` */
  readonly heaves = (at: LngLat): Heave | undefined => this.trails.heaveAt(at, this.apart);
  private readonly apart = (speed: number) => crestsApart(speed, this.tall);

  /** `WildScene.current` */
  get current(): (at: LngLat) => number {
    return this.currents.at;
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
    drawRiver(gl, programs, targets, frame, {
      glints: () =>
        this.glints.of({ fixtures, agents, lampDay, bounds: this.bounds, time, clock }, RIVER.most),
      trails: this.trails,
      clock: this.clock,
      flowing: { ways: this.ways.ways, posts: this.ways.posts, speed: this.currents.speed },
      water: this.shore.around(this.bounds),
    });
  };

  clear() {
    this.trails.clear();
    this.heard.clear();
    this.cues = [];
  }
}
