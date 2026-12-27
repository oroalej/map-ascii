/**
 * What stands up out of an event's picture on a map that leans (tilt.ts): characters with a height,
 * laid over the flat stage (scenes/stage.ts) once every part has drawn. Whatever is high up is seen
 * farther out from the middle of the screen than its foot, and the higher of two characters in one
 * place is nearer to the eye, so it is the one that shows. Each keeps where its foot is: trees, houses
 * and bridges hide it by that. None of it is loaded, or open, on a map that is flat.
 */
import { clamp, MIDDLE, NUMBERS, On, type Ink, type Stage } from '../../scenes/stage';
import { raisedOf, TILT } from '../../tilt';

/** Steps of a height to what counts as a meter, and heights are looked up by so many m. */
const FINE = 64,
  EACH = 0.05;

const ROUND = [[-1, 0], [1, 0], [0, -1], [0, 1]] as const; // prettier-ignore

export class Relief {
  stage!: Stage;
  private marks = new Uint8Array(0);
  private highs = new Uint16Array(0);
  private rules = new Uint8Array(0);
  private hearts = new Uint8Array(0);
  /** The middle of the screen, m, and how far out what is so high is seen: its share of the way there. */
  private middle: readonly [number, number] = [0, 0];
  private each = 0;
  private readonly outs: number[] = [];
  private readonly raised: number[] = [];

  /** The foot of what is drawn now: its character, and how far that is from the middle, m. */
  col = 0;
  row = 0;
  private fx = 0;
  private fy = 0;
  /** Where the last height asked for is seen, in characters from the foot. */
  dc = 0;
  dr = 0;

  /** Which characters were put since `trace`, or nothing while nobody asks. */
  private traced: Set<number> | undefined;
  private readonly tracing = new Set<number>();

  /** Clears it for another picture of a stage that leans. */
  open(stage: Stage, { middle, each }: { middle: readonly [number, number]; each: number }) {
    this.stage = stage;
    this.middle = middle;
    if (Math.abs(each - this.each) > 1e-9) this.outs.length = 0;
    this.each = each;
    const size = stage.cols * stage.rows;
    if (this.highs.length !== size) {
      this.marks = new Uint8Array(size * 4);
      this.highs = new Uint16Array(size);
      this.rules = new Uint8Array(size);
      this.hearts = new Uint8Array(size * 2);
    } else this.highs.fill(0);
    return this;
  }

  /** What so many m count as (tilt.ts), and by which share of its way from the middle it is seen farther out. */
  private outOf(high: number) {
    const at = Math.round(high / EACH);
    let out = this.outs[at];
    if (out === undefined) {
      const raised = (this.raised[at] = raisedOf(at * EACH));
      const share = Math.min(this.each * raised, TILT.most);
      this.outs[at] = out = share / (1 - share);
    }
    return out;
  }

  /** From here on it is about what stands in this character of the ground. */
  stand(col: number, row: number) {
    const { wide, tall } = this.stage;
    this.col = col;
    this.row = row;
    this.fx = (col + 0.5) * wide - this.middle[0];
    this.fy = (row + 0.5) * tall - this.middle[1];
    return this;
  }
  /** The same for a place, m. */
  at(x: number, y: number) {
    return this.stand(Math.floor(x / this.stage.wide), Math.floor(y / this.stage.tall));
  }
  /** Finds where so many m over the foot are seen. */
  look(high: number) {
    const out = this.outOf(high);
    this.dc = Math.round((this.fx * out) / this.stage.wide);
    this.dr = Math.round((this.fy * out) / this.stage.tall);
    return this;
  }
  /** Where a place on the stage is seen that is so high, m. */
  seen(x: number, y: number, high: number): readonly [number, number] {
    const out = this.outOf(high);
    return [x + (x - this.middle[0]) * out, y + (y - this.middle[1]) * out];
  }
  /** And the other way round: over which place on the ground something so high is that is seen there. */
  under(x: number, y: number, high: number): readonly [number, number] {
    const share = 1 / (1 + this.outOf(high));
    return [
      this.middle[0] + (x - this.middle[0]) * share,
      this.middle[1] + (y - this.middle[1]) * share,
    ];
  }
  /** How much of the front of whoever faces that way one sees, 1 to -1. */
  faces(x: number, y: number) {
    const long = Math.hypot(this.fx, this.fy) * Math.hypot(x, y);
    return long ? -(x * this.fx + y * this.fy) / long : 0;
  }

  /** Whether there is something higher already where a character so many from the foot would be. */
  hides(across: number, down: number, high: number) {
    const { cols, rows } = this.stage;
    const [col, row] = [this.col + across, this.row + down];
    if (col < 0 || row < 0 || col >= cols || row >= rows) return true;
    this.outOf(high);
    return (
      this.highs[row * cols + col]! > 1 + Math.round(this.raised[Math.round(high / EACH)]! * FINE)
    );
  }

  /** Puts a character so many from the foot, as high as `high` m, unless there is something higher. */
  put(across: number, down: number, high: number, glyph: string, ink: Ink, on = 0) {
    const { cols, rows } = this.stage;
    const [col, row] = [this.col + across, this.row + down];
    if (col < 0 || row < 0 || col >= cols || row >= rows) return;
    const i = row * cols + col;
    this.outOf(high);
    const front = 1 + Math.round(this.raised[Math.round(high / EACH)]! * FINE);
    if (this.highs[i]! > front) return;
    this.highs[i] = front;
    this.traced?.add(i);
    const m = i * 4;
    this.marks[m] = ink >> 16;
    this.marks[m + 1] = (ink >> 8) & 255;
    this.marks[m + 2] = ink & 255;
    this.marks[m + 3] = NUMBERS[glyph.charCodeAt(0)]!;
    this.rules[i] = on | On.stands;
    this.hearts[i * 2] = MIDDLE - across;
    this.hearts[i * 2 + 1] = MIDDLE - down;
  }
  /** Puts one over the foot, as high as `high` m, or so many characters beside that. */
  dot(high: number, glyph: string, ink: Ink, on = 0, across = 0, down = 0) {
    this.look(high);
    this.put(this.dc + across, this.dr + down, high, glyph, ink, on);
  }
  /**
   * A piece of something flat that is held up over the ground, a character of it at a time: what is
   * farther out is a little larger too, so each fills the gap there may be between it and the next.
   */
  sheet(high: number, glyph: string, ink: Ink, on = 0) {
    this.look(high);
    const { dc, dr } = this;
    this.put(dc, dr, high, glyph, ink, on);
    if (dc) this.put(dc - Math.sign(dc), dr, high - 0.1, glyph, ink, on);
    if (dr) this.put(dc, dr - Math.sign(dr), high - 0.1, glyph, ink, on);
  }
  /** From here until `rim` it is all one thing. */
  trace() {
    this.tracing.clear();
    this.traced = this.tracing;
  }
  /** Keeps a dark edge of a character free all round that, or it is lost among those it stands in front of. */
  rim(on = 0) {
    const { cols, rows } = this.stage;
    const of = this.traced!;
    this.traced = undefined;
    const [col, row] = [this.col, this.row];
    for (const i of of) {
      const [c, r] = [i % cols, Math.floor(i / cols)];
      for (const [across, down] of ROUND) {
        const [a, b] = [c + across, r + down];
        if (a < 0 || b < 0 || a >= cols || b >= rows || of.has(b * cols + a)) continue;
        // As high as what it is the edge of, and hidden by the same.
        const j = b * cols + a;
        if (this.highs[j]! >= this.highs[i]!) continue;
        this.highs[j] = this.highs[i]!;
        this.marks[j * 4 + 3] = NUMBERS[32]!;
        this.rules[j] = on | On.stands;
        this.hearts[j * 2] = clamp(MIDDLE + col - a, 0, 255);
        this.hearts[j * 2 + 1] = clamp(MIDDLE + row - b, 0, 255);
      }
    }
  }
  /** Lays all of it over the stage, but not over what is up in the air there (light on the ground isn't). */
  lay() {
    const { marks, rules, hearts } = this.stage;
    const { highs } = this;
    for (let i = 0; i < highs.length; i++) {
      const m = i * 4;
      if (!highs[i] || (marks[m + 3] && (rules[i]! & (On.over | On.floor)) === On.over)) continue;
      marks[m] = this.marks[m]!;
      marks[m + 1] = this.marks[m + 1]!;
      marks[m + 2] = this.marks[m + 2]!;
      marks[m + 3] = this.marks[m + 3]!;
      rules[i] = this.rules[i]!;
      hearts[i * 2] = this.hearts[i * 2]!;
      hearts[i * 2 + 1] = this.hearts[i * 2 + 1]!;
    }
  }

  /** The foot of whatever stands in this character and counts as higher than `over`, or undefined: for a click on it. */
  footAt(col: number, row: number, over = 0): readonly [col: number, row: number] | undefined {
    const { cols, rows } = this.stage;
    if (col < 0 || row < 0 || col >= cols || row >= rows) return undefined;
    const i = row * cols + col;
    if (!this.highs[i] || this.highs[i] <= over * FINE) return undefined;
    return [col + this.hearts[i * 2]! - MIDDLE, row + this.hearts[i * 2 + 1]! - MIDDLE];
  }
}
