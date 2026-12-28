/**
 * Today's events and seasons as they are to be seen from above (SPEC.md §4): what the simulation has
 * no agents for, drawn on a stage of characters (scenes/stage.ts) that lies on the streets and the
 * water, under the trees and whoever walks there. The city's pack says what it has and where; each
 * part (festive/) finds what it needs in a frame. Loaded with the first event or season.
 */
import type { DialogueChoice } from '@atlas/shared';
import type { DrawingFrame, StageLight } from './drawings/frame';
import { assembly } from './festive/assembly';
import { linesByTopic, tellBubbles, type ToldBubble } from './festive/bubbles';
import { christmas } from './festive/christmas';
import { climb } from './festive/climb';
import { fiesta } from './festive/fiesta';
import { meet } from './festive/meet';
import { newYear } from './festive/new-year';
import { parade } from './festive/parade';
import { practice } from './festive/practice';
import { river } from './festive/river';
import { street } from './festive/street';
import type {
  FestiveClick,
  FestiveFrame,
  FestiveSeen,
  FestiveSound,
  FestiveTapKind,
  MainsTap,
  Festivity,
  Parted,
} from './festive/types';
import { undas } from './festive/undas';
import {
  coverAt,
  fireworksIn,
  rainSounds,
  weathered,
  type FestiveWeather,
} from './festive/weather';
import type { FestiveStand } from './festive/stand';
import type { CellTargets, GL } from './gpu';
import type { Programs } from './gpu-context';
import type { StreetFixture } from './life/fixtures';
import type { VisibleAgent } from './life/simulate';
import { Stage, type StageView } from './scenes/stage';
import { Walkers } from './scenes/walkers';
import { glidesIn, layStage, lightOf, stageReady, stageView } from './stage-pass';

/** Pictures a second: characters step, so more would only cost. A view that moves gets them all. */
export const FESTIVE = { rate: 12 } as const;

/** From how large a character on all are flat, m, as whoever moves is (drawings/stand). */
const LEANS_TO = 1.6;

/** In the order they lie over each other. */
const PARTS: readonly (() => Festivity)[] = [
  assembly,
  meet,
  practice,
  climb,
  undas,
  fiesta,
  christmas,
  newYear,
  river,
  parade,
  street,
];

/** What the map tells of a frame: how far people have taken cover from the weather is worked out here. */
export type ToldFrame = Omit<FestiveFrame, 'weather'> & {
  weather: Omit<FestiveWeather, 'cover' | 'gale'>;
};

export class Festive {
  private readonly parts: readonly Festivity[];
  private readonly stage = new Stage();
  private readonly walkers = new Walkers();
  private frame: FestiveFrame | undefined;
  private on: readonly Festivity[] = [];
  private drawn = '';
  /** The characters it was drawn in. */
  private view: StageView | undefined;
  /** Whether a new picture is due though its clock stands still, as while somebody is looked at closely. */
  private stale = false;
  /** What gives it height on a map that leans (festive/stand), once somebody has tilted one. */
  private up: FestiveStand | undefined;
  private upAsked = false;
  /** Whether its picture lies on the map by now: the shaders for it take a moment. */
  private laid = false;
  /** For whoever has to wait for that. */
  fetched: Promise<void> | undefined;
  /** `others`, for as long as it is asked for the same ones: what is drawn of them is kept (drawings/streets.ts). */
  private left:
    { of: readonly StreetFixture[]; by: number[]; others: readonly StreetFixture[] } | undefined;
  private choices: readonly DialogueChoice[] | undefined;
  private lines: ReturnType<typeof linesByTopic> | undefined;
  /** Which event, and which season. */
  private what: string | undefined;

  /** `ready`: another picture is due, though nothing on the map has changed. */
  constructor(
    parts = PARTS,
    private readonly ready = () => {},
  ) {
    this.parts = parts.map((part) => part());
  }

  /** What this frame shows, or nothing at all: then all of it is over. */
  update(told: ToldFrame | undefined) {
    const was = this.frame;
    // While its clock stands still nobody opens an umbrella; far ahead or back they have long done so.
    const dt = told && was ? told.time - was.time : NaN;
    const cover = told && coverAt(dt >= 0 && dt < 5 ? was!.weather : undefined, told.weather, dt);
    const frame = told && {
      ...told,
      weather: { ...told.weather, ...cover! },
      stands: !!this.stage.stand,
    };
    const what = frame && [frame.event?.route.id, frame.season?.id].join();
    if (what !== this.what) {
      for (const part of this.parts) part.clear?.();
      this.stale = true;
    }
    this.what = what;
    const on = frame ? this.parts.filter((part) => part.on(frame)) : [];
    if (on.length !== this.on.length || on.some((part, i) => part !== this.on[i]))
      this.stale = true;
    this.on = on;
    this.frame = frame;
  }

  /** How many of the season's fireworks the weather leaves, 0-1 (fireworks-pass.ts draws them). */
  get fireworks() {
    return this.frame ? fireworksIn(this.frame.weather) : 1;
  }

  /** Whether there is anything to draw. */
  get busy() {
    return this.on.length > 0;
  }

  /** Whether the season's bunting and its rides are drawn here (types.ts `Festivity.decks`). */
  get decks() {
    return this.laid && this.on.some(({ decks }) => decks);
  }

  /** The fixtures that are left to the map: not those that a part has on its stage already. */
  others(fixtures: readonly StreetFixture[]): readonly StreetFixture[] {
    const by = this.drawn ? this.on.filter((part) => 'hangs' in part) : [];
    if (!by.length) return fixtures;
    const { left } = this;
    if (
      left?.of !== fixtures ||
      left.by.join() !== by.map((part) => this.parts.indexOf(part)).join()
    )
      this.left = {
        of: fixtures,
        by: by.map((part) => this.parts.indexOf(part)),
        others: fixtures.filter((fixture) => !by.some((part) => part.hangs!(fixture))),
      };
    return this.left!.others;
  }

  /** Works out the picture where it is due; whether it is another one than the last. */
  compose(view: StageView): boolean {
    const { frame, stage } = this;
    if (!frame) return false;
    const { cols, rows, wide, tall, base, project, tilt } = view;
    const [west, , , north] = frame.bounds;
    const turn = Math.floor(frame.time * FESTIVE.rate);
    const drawn = [
      cols,
      rows,
      wide,
      tall,
      ...base,
      ...project(west, north),
      tilt?.each,
      frame.parted?.map(({ at, share, wood }) => (wood ? '' : [at, share])),
      turn,
      Math.floor(frame.minutes),
    ].join();
    if (drawn === this.drawn && !this.stale) return false;
    this.drawn = drawn;
    this.stale = false;
    // The map has made its own night already.
    stage.open(view, frame.time);
    stage.stand = this.standing(view);
    for (const part of this.on) {
      part.draw(stage, frame);
      stage.aloft = false;
    }
    stage.stand?.relief.lay();
    stage.walkers?.close(stage);
    this.view = view;
    return true;
  }

  /** What stands up in a view that leans, and is near enough; fetched for the first of them. */
  private standing({ tilt, wide }: StageView): Stage['stand'] {
    if (!tilt || wide >= LEANS_TO || !this.on.some(({ stands }) => stands)) return undefined;
    if (!this.upAsked) {
      this.upAsked = true;
      this.fetched = import('./festive/stand').then(
        (of) => {
          this.up = { ...of, relief: new of.Relief() };
          this.stale = true;
          this.ready();
        },
        // They are drawn from straight above.
        () => {},
      );
    }
    const { up, stage } = this;
    up?.relief.open(stage, tilt);
    return up;
  }

  /** Draws it into the picks, which are bound, over the ground and under whoever moves. */
  draw(gl: GL, programs: Programs, targets: CellTargets, frame: DrawingFrame) {
    this.laid = this.busy && stageReady(gl, programs);
    if (!this.busy) this.drawn = '';
    if (!this.laid) return this.walkers.clear();
    this.stage.walkers = glidesIn(programs) ? this.walkers : undefined;
    const changed = this.compose(stageView(frame));
    layStage(gl, programs, targets, frame, this.stage, { same: !changed });
  }

  /** Whoever walks there, for the map to draw with all who move. */
  get walking(): readonly VisibleAgent[] {
    const { frame, laid } = this;
    return laid && frame ? this.walkers.agents(frame.time) : [];
  }

  /**
   * The light of its lanterns as they were last drawn, for the shadows by night (drawings/light-field.ts),
   * and how many characters the map has moved since.
   */
  readonly light = (programs: Programs, { slots, base }: DrawingFrame): StageLight | undefined => {
    const { laid, view } = this;
    const texture = laid && view && lightOf(programs, this.stage, slots);
    if (!texture) return undefined;
    const { lamps } = this.stage;
    return { texture, lamps, moved: [base[0]! - view.base[0], base[1]! - view.base[1]] };
  };

  /** Whether the stage has somebody of the simulation already, once its picture is on the map (drawings/agents.ts). */
  readonly draws = (agent: VisibleAgent) => {
    const { frame, laid } = this;
    const ours = !!agent.event || !!agent.eventGround;
    return laid && !!frame && this.on.some((part) => (ours || part.anyone) && part.draws?.(agent, frame)); // prettier-ignore
  };

  /** Whether somebody has only made room for an event: nobody sees, hears or pokes them until it is over. */
  readonly conceals = (agent: VisibleAgent) => {
    const { frame, laid } = this;
    return laid && !!frame && this.on.some((part) => part.anyone && part.draws?.(agent, frame));
  };

  /** A click on something that stands up is for whatever has its foot there, not for the ground behind. */
  private stood(click: FestiveClick): FestiveClick {
    const { view } = this;
    const { stand } = this.stage;
    const { agent, placed, ground, lamp, at, seen } = click;
    if (!stand || !view || agent || placed || lamp) return click;
    if (seen?.leaves || (!seen && (ground === 'building' || ground === 'crown'))) return click;
    // It may be seen in front of a house, which is where the click has been taken to be.
    const from = seen?.at ?? at;
    const [col, row] = view.project(...from);
    const foot = stand.relief.footAt(Math.floor(col), Math.floor(row), seen?.high);
    if (!foot) return click;
    // A screen is small enough for places on it to be as far apart as its characters are.
    const [west, south, east, north] = this.frame!.bounds;
    const [left, top] = view.project(west, north);
    const [right, bottom] = view.project(east, south);
    const lng = from[0] + ((foot[0] + 0.5 - col) / (right - left)) * (east - west);
    const lat = from[1] - ((foot[1] + 0.5 - row) / (bottom - top)) * (north - south);
    return { ...click, at: [lng, lat], ground: undefined, stands: true };
  }

  /** What of theirs that a click answers again and again is there, if anything (types.ts `under`). */
  under(at: FestiveClick['at'], seen?: FestiveClick['seen']): number | string | undefined {
    if (!this.frame) return undefined;
    const click = this.stood({ at, seen });
    for (const part of this.on) {
      const under = part.under?.(click.at);
      if (under !== undefined) return under;
    }
    return undefined;
  }

  /** The one that answers a click, if any: whatever lies on top comes first. */
  tap(clicked: FestiveClick): FestiveTapKind | MainsTap | undefined {
    const { frame } = this;
    if (!frame) return undefined;
    const click = this.stood(clicked);
    const asked = [...this.on].reverse().sort((a, b) => +!!a.fills - +!!b.fills);
    for (const part of asked) {
      const of = part.tap?.(click, frame);
      if (!of) continue;
      this.stale = true;
      return of;
    }
    return undefined;
  }

  /** Heard from off the screen, and from farther up than it is drawn, so each part says for itself. */
  get sounds(): FestiveSound[] {
    const { frame } = this;
    if (!frame) return [];
    const sounds = this.parts.flatMap((part) => part.sounds?.(frame) ?? []);
    return sounds.concat(rainSounds(frame, this.seen));
  }

  /** What is said, in the lines the pack has, and felt on the screen. */
  bubbles(choices: readonly DialogueChoice[] | undefined): ToldBubble[] {
    const { frame } = this;
    if (!frame) return [];
    if (this.choices !== choices || !this.lines) {
      this.choices = choices;
      this.lines = linesByTopic(choices);
    }
    const all = this.on.flatMap((part) => {
      const own = part.bubbles?.(frame) ?? [];
      // Whoever is drawn flat has it right over them.
      return part.stands || !frame.stands ? own : own.map((bubble) => ({ ...bubble, high: 0 }));
    });
    return tellBubbles(weathered(all, frame.weather), this.lines, frame.bounds, frame.stands);
  }

  /** Where its people and lights part the wisps of cloud on a mountain. */
  get parted(): Parted[] {
    return this.laid ? this.on.flatMap((part) => part.parts?.() ?? []) : [];
  }

  get seen(): FestiveSeen[] {
    const { frame } = this;
    return frame ? this.on.flatMap((part) => part.seen?.(frame) ?? []) : [];
  }
}
