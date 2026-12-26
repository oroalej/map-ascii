/**
 * What those who build something on one of the grounds have in common (roadwork/, rebuilt/): each of
 * them and of their things has a place, some have a word to say now and then, and whoever is clicked
 * waves back.
 */
import type { EmojiMood } from '@atlas/shared';
import type { Ground, Spot } from '../fields/land';
import { plus, type Pose } from '../fields/way';
import { drawSeedOf, sample } from '../life/exhaust';
import type { VisibleAgent } from '../life/simulate';
import type { StreetWork, WorksThing } from '../life/street-works';
import { Paint } from '../life/vehicles';
import { apart } from '../math';
import { inside } from '../wildlife/plane';
import type { LngLat, WildScene } from '../wildlife/scene';

export const CREW = {
  /** Up to how much ground a character covers, m, things and people are there; and how far out of view, m. */
  far: 3,
  outside: 12,
  /** How long whoever was clicked waves, s, and how near to them that has to be, m and characters. */
  waves: 2.8,
  near: [1.4, 2.5],
  /** Everybody but who writes things down leans on their tool for so long, s, once in so many. */
  rests: { every: 34, lasts: 9 },
} as const;

/** Somebody at work: where, which way they face, what they do, and how long one stroke of it takes, s. */
export type Hand = {
  pose: Pose;
  work: StreetWork;
  seconds: number;
  throws?: Spot | undefined;
  label: string;
};
type More = Partial<VisibleAgent> & Pick<VisibleAgent, 'kind'>;

export class Crew {
  private poked: LngLat | undefined;
  private readonly waved = new Map<number, number>();
  private serial = 0;
  private hands = 0;
  private scene!: WildScene;
  private at: Spot | undefined;
  /** All there is of them in this frame. */
  added: VisibleAgent[] = [];

  constructor(
    private readonly ground: Ground,
    /** No two crews have the same. */
    private readonly tag: number,
  ) {}

  /** A frame begins, in which some of them may be in view or none. */
  begin(scene: WildScene, near: boolean) {
    this.added = [];
    this.scene = scene;
    this.at = near && this.poked ? this.ground.meters(this.poked) : undefined;
    this.poked = undefined;
    this.serial = this.hands = 0;
  }

  /** Something or somebody at a place, facing a way, if that is in view. */
  place({ at, way }: Pose, more: More, name: string): VisibleAgent | undefined {
    const { ground } = this;
    const own = drawSeedOf(this.tag, this.serial++);
    const [lng, lat] = ground.lngLat(at);
    if (!inside(this.scene.bounds, [lng, lat], CREW.outside)) return undefined;
    const one: VisibleAgent = {
      ...{ lng, lat, flap: 0, drawSeed: own, fieldLabel: `${name} (simulated)` },
      ahead: ground.lngLat(plus(at, way)),
      side: ground.lngLat(plus(at, [-way[1], way[0]])),
      ...more,
    };
    this.added.push(one);
    return one;
  }

  thing(pose: Pose, works: WorksThing, name: string) {
    return this.place(pose, { kind: 'person', prop: 'works', works }, name);
  }

  hand({ pose, work, seconds, throws, label }: Hand) {
    const { time } = this.scene;
    const i = this.hands++;
    const leans = work !== 'note' && (time + 11.3 * i) % CREW.rests.every < CREW.rests.lasts;
    const one = this.place(pose, {
      ...{ kind: 'person', stays: true, drawSeed: drawSeedOf(this.tag + 1, i) },
      people: [{ figure: 'adult', kind: 'crew', paint: Paint.orange, lateral: 0, back: 0, flap: 0 }],
      ...(leans ? { work: 'lean' } : { work, worked: time / seconds }),
      ...(throws && !leans && { throws: { to: this.ground.lngLat(throws), what: 'gravel' } }),
    }, label); // prettier-ignore
    if (one) this.answers(one, pose.at);
  }

  /** Whoever was clicked waves back. */
  answers(agent: VisibleAgent, at: Spot) {
    const { wide, time } = this.scene;
    const id = agent.drawSeed!;
    const [least, characters] = CREW.near;
    if (this.at && apart(this.at, at) < Math.max(least, characters * wide)) this.waved.set(id, time); // prettier-ignore
    const since = this.waved.get(id);
    if (since === undefined) return;
    if (time - since > CREW.waves || time < since) this.waved.delete(id);
    else agent.emoji = { id: `road/${id}/${since}`, subject: 'person', mood: 'wave', poke: true };
  }

  /** One of `all` shows how it is, once every so many s and for so long. */
  speaks(
    all: readonly VisibleAgent[],
    { every, lasts }: { every: number; lasts: number },
    moods: readonly EmojiMood[],
  ) {
    const { time } = this.scene;
    const turn = Math.floor(time / every);
    if (!all.length || time - turn * every > lasts) return;
    // By who they are and not by how many there are, or it would jump as one comes into view.
    const rank = (one: VisibleAgent) => sample(one.drawSeed!, turn, 31);
    const one = all.reduce((best, each) => (rank(each) < rank(best) ? each : best));
    if (one.emoji) return;
    const mood = moods[turn % moods.length]!;
    one.emoji = { id: `road/${one.drawSeed}/${turn}`, subject: one.kind === 'vehicle' ? 'driver' : 'person', mood }; // prettier-ignore
  }

  poke(at: LngLat) {
    this.poked = at;
  }
  clear() {
    this.poked = undefined;
    this.waved.clear();
  }
}

/** A way that is so far along another and so far to its right. */
export const turnedInto = (way: Spot, [along, aside]: Spot): Spot => {
  const far = Math.hypot(along, aside);
  return [(way[0] * along - way[1] * aside) / far, (way[1] * along + way[0] * aside) / far];
};
