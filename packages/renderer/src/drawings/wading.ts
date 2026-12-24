/**
 * What whoever goes through a flooded street does to the water (SPEC.md §4 "Storms"), seen from
 * straight above. A vehicle pushes a wave ahead of itself, which goes along with it. All else is
 * stirred up at a place and stays there: the crests that go out to both sides of where it has just
 * been, and so make its wake, and those round the legs of people and animals. Each is a single
 * character that moves out from there, slows down and wears off, whatever becomes of whoever made it.
 */
import { FLOOD, FOAM, WADE } from '../life/flood';
import { ramp } from '../life/sky';
import type { Stamp } from './stamps';

export type Ripple = { glyph: string; across: number; down: number; color: number };
/** Columns to the right and rows down, or meters east and south. */
type Way = readonly [number, number];
type LngLat = { lng: number; lat: number };

export const WADING = {
  /** Up to which of the drawings' sizes (agents.ts `SIZES`) there is room for all of it, and for a mark or two. */
  whole: 2,
  hint: 3,
  /** The most crests at a time: past that whoever comes next goes through quietly. */
  most: 600,
  /** Slower than this a vehicle pushes no wave, and from the other on its whole one, m/s; it takes so long to change, s. */
  push: [0.3, 1.3],
  eases: 0.45,
  /** How long a crest of a wake lasts in the shallowest water, and how much longer for each m of it, s. */
  wake: { lasts: 1.3, deeper: 3.4 },
  /** How far behind it the last of them are at most, m, and how many to a side. */
  trail: 8,
  arm: 7,
  /** How fast they go out: a share of the vehicle's pace, but no slower and no faster than this, m/s. */
  out: { share: 0.4, least: 0.25, most: 0.8 },
  /** Those from a foot that comes down, turns round from the way ahead; and the ring round whoever stands, every so many s. */
  step: { lasts: 1.4, out: 0.75, arc: [0.14, 0.25, 0.36] },
  ring: { lasts: 2.2, out: 0.5, every: 4.2 },
  /** How many times a second lamps on the water flicker (hazards.ts). */
  crests: 3,
} as const;

/** The color `at` 0-1 of the way from fresh foam to the water it settles into. */
const settled = (at: number) => {
  const part = (by: number) =>
    Math.round(((FOAM.crest >> by) & 255) * (1 - at) + ((FOAM.water >> by) & 255) * at) << by;
  return part(16) + part(8) + part(0);
};
/** Whole steps, so that a mark doesn't shimmer through a hundred colors. */
const FADES = [0, 0.2, 0.38, 0.55, 0.75].map(settled);
const fade = (at: number) =>
  FADES[Math.max(0, Math.min(FADES.length - 1, Math.floor(at * FADES.length)))]!;

/** What a crest looks like so far from the middle of what made it: an arc of a ring round that. */
export function crestAt(across: number, down: number): string {
  const [x, y] = [Math.abs(across), Math.abs(down) * 1.8];
  if (y < 0.5 * x) return across < 0 ? '(' : ')';
  return x < 0.6 * y ? '~' : across * down < 0 ? '\\' : '/';
}

/** How deep somebody is in it, m, where it stands `depth` deep on the street: sidewalks are higher. */
export const deepIn = (depth: number, street: boolean) => (street ? depth : depth - FLOOD.kerb);
export const wades = (deep: number) => deep > WADE.wet;

/** Where it was stirred up and when, how fast it goes out from there, m/s, for how long, and how much foam it starts with. */
type Crest = LngLat & { out: Way; glyph: string; born: number; lasts: number; worn: number };
/** Who has been in the water: where they were last, and when; where a vehicle last left a crest, and how fast it goes. */
type Wader = LngLat & { time: number; frame: number; left: LngLat; count: number; pace: number };
/** The scale of the map: degrees in a meter east and south, and meters in a character, across and down. */
export type Scale = { degrees: Way; cell: Way };
/** Whoever is in it, how deep, m, and which way they look, a meter long. */
type Being = LngLat & { id: number; deep: number; ahead: Way };

export class Wash {
  /** The newest last. */
  crests: Crest[] = [];
  private readonly waders = new Map<number, Wader>();
  private time = 0;
  private frame = 0;
  private scale: Scale = { degrees: [0, 0], cell: [1, 1] };

  /** On to the next frame. */
  begin(time: number, scale: Scale) {
    // A clock that was set, or a map that comes back after a while.
    if (time < this.time || time > this.time + 2) this.clear();
    this.time = time;
    this.scale = scale;
    this.frame++;
    if (this.crests.length) this.crests = this.crests.filter(({ born, lasts }) => time < born + lasts); // prettier-ignore
    if (this.frame % 256 === 0)
      for (const [id, { frame }] of this.waders) if (frame < this.frame - 2) this.waders.delete(id);
  }
  clear() {
    this.crests = [];
    this.waders.clear();
  }

  /** Who it is, if they were there in the last frame too; or else they are from now on. */
  private known({ id, lng, lat }: Being): Wader | undefined {
    const wader = this.waders.get(id);
    if (wader && wader.frame >= this.frame - 1) {
      wader.frame = this.frame;
      return wader;
    }
    const { time, frame } = this;
    this.waders.set(id, { ...{ lng, lat, time, frame, left: { lng, lat }, count: -1, pace: 0 } });
    return undefined;
  }
  private meters(from: LngLat, to: LngLat): Way {
    const { degrees } = this.scale;
    return [(to.lng - from.lng) / degrees[0], (to.lat - from.lat) / degrees[1]];
  }
  private stir({ lng, lat }: LngLat, at: Way, out: Way, lasts: number, worn = 0, glyph?: string) {
    if (this.crests.length >= WADING.most) return;
    const { degrees, cell } = this.scale;
    this.crests.push({
      ...{ lng: lng + at[0] * degrees[0], lat: lat + at[1] * degrees[1], out },
      glyph: glyph ?? crestAt(out[0] / cell[0], out[1] / cell[1]),
      ...{ born: this.time, lasts, worn },
    });
  }

  /**
   * A vehicle, so large, m: it leaves its wake, of which only the churned water behind it shows where
   * its drawing is `small`. Returns the wave that it pushes ahead, in characters from its middle.
   */
  drives(one: Being, { length, width }: { length: number; width: number }, small: boolean) {
    const was = this.known(one);
    if (!was) return [];
    const { ahead, deep } = one;
    const { cell } = this.scale;
    const right: Way = [-ahead[1], ahead[0]];
    const at = (along: number, out: number): Way => [ahead[0] * along + right[0] * out, ahead[1] * along + right[1] * out]; // prettier-ignore
    const dt = this.time - was.time;
    if (dt > 0) {
      const [east, south] = this.meters(was, one);
      const pace = (east * ahead[0] + south * ahead[1]) / dt;
      was.pace += (pace - was.pace) * Math.min(1, dt / WADING.eases);
    }
    Object.assign(was, { lng: one.lng, lat: one.lat, time: this.time });
    // A character along it, and across it, m.
    const [step, aside] = [ahead, right].map(
      (way) => 1 / Math.max(Math.abs(way[0]) / cell[0], Math.abs(way[1]) / cell[1]),
    ) as [number, number];
    const { wake, trail, arm, out } = WADING;
    const pace = Math.max(0, was.pace);
    const lasts = Math.min(wake.lasts + wake.deeper * deep, trail / Math.max(pace, 0.1));
    const gone = Math.hypot(...this.meters(was.left, one));
    if (gone >= Math.max(step, (pace * lasts) / arm)) {
      was.left = { lng: one.lng, lat: one.lat };
      const n = ++was.count;
      const aft = -length / 2 - 0.5 * step;
      // Farther than that it did not drive, it was moved.
      if (gone < length + 4 * step) {
        this.stir(one, at(aft, small ? 0 : (n & 1 ? 0.22 : -0.22) * width), [0, 0], 0.55 * lasts, 0.3, n & 1 ? '~' : '-'); // prettier-ignore
        const go = Math.min(out.most, Math.max(out.least, out.share * pace));
        for (const side of small ? [] : [-1, 1])
          // Every fourth is a trough.
          if ((n + side) & 3)
            this.stir(one, at(-0.42 * length, side * (width / 2 + 0.4 * aside)), at(0, side * go), lasts); // prettier-ignore
      }
    }
    const push = ramp(pace, ...WADING.push);
    if (small || push <= 0) return [];
    // Right across it, and a little round its corners.
    const broad = Math.max(1, Math.round((width + 0.6 * aside) / aside));
    return Array.from({ length: broad }, (_, i): Ripple => {
      const bent = broad > 2 && (!i || i === broad - 1);
      const [x, y] = at(
        length / 2 + (0.35 + (bent ? 0 : 0.5 * push)) * step,
        (i - (broad - 1) / 2) * aside,
      );
      const [across, down] = [x / cell[0], y / cell[1]];
      return { glyph: bowAt(across, down), across, down, color: fade(0.8 * (1 - push)) };
    });
  }

  /**
   * Somebody on foot, drawn so large. A crest goes out on the side of the foot that has just come
   * down (`flap`, life/people.ts `walkFlap`), and one behind it; round whoever stands, whose `flap` is
   * undefined, a ring opens now and then, each at a time of their `own`, 0-1.
   */
  treads(one: Being, drawing: Pick<Stamp, 'cols' | 'rows'>, flap: number | undefined, own: number) {
    const was = this.known(one);
    const { step, ring } = WADING;
    const count = flap ?? 4 + Math.floor(this.time / ring.every + own);
    const before = was?.count;
    this.waders.get(one.id)!.count = count;
    // The other foot only passes, and who has just stopped is not in the middle of a ring at once.
    if (before === undefined || before === count || (flap === undefined ? before < 4 : flap > 1))
      return;
    const { cell } = this.scale;
    const round = (turn: number, out: number, lasts: number, worn: number) => {
      const way: Way = [Math.cos(turn), Math.sin(turn)];
      // Its margin counts as part of it, so the ring comes out from under that.
      const [wide, tall] = [((drawing.cols - 1) / 2) * cell[0], ((drawing.rows - 1) / 2) * cell[1]];
      const far = 1 / Math.hypot(way[0] / wide, way[1] / tall);
      this.stir(one, [way[0] * far, way[1] * far], [way[0] * out, way[1] * out], lasts, worn);
    };
    const heading = Math.atan2(one.ahead[1], one.ahead[0]);
    if (flap === undefined)
      for (let i = 0; i < 8; i++) round((i * Math.PI) / 4, ring.out, ring.lasts, 0.25);
    else
      for (const turn of step.arc)
        round(heading + (flap ? 1 : -1) * turn * 2 * Math.PI, step.out, step.lasts, 0.1);
  }

  /** What each crest looks like now, and where. */
  each(draw: (glyph: string, lng: number, lat: number, color: number) => void) {
    const { degrees } = this.scale;
    for (const { lng, lat, glyph, out, born, lasts, worn } of this.crests) {
      const age = this.time - born,
        at = age / lasts;
      // It is as fast as it was at first, and then slower and slower.
      const far = age * (1 - 0.4 * at);
      // It gets smaller before it is gone.
      const now = at > 0.75 ? (out[1] < 0 ? "'" : '.') : glyph === '~' && at > 0.45 ? '-' : glyph;
      draw(now, lng + out[0] * far * degrees[0], lat + out[1] * far * degrees[1], fade(worn + (1 - worn) * at)); // prettier-ignore
    }
  }
}

/** What a wave looks like that is pushed there from the middle: an arc round that. */
function bowAt(across: number, down: number): string {
  const [x, y] = [Math.abs(across), Math.abs(down) * 1.8];
  if (y < 0.5 * x) return across < 0 ? '(' : ')';
  return x < 0.6 * y ? '~' : down < 0 ? '.' : "'";
}
