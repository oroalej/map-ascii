/** A part of the picture that is worked out less often than the rest, and laid over it each time. */
import { Stage } from '../../scenes/stage';

export class Layer {
  private readonly stage = new Stage();
  private key = '';
  /** Which characters it has, and which it lights. */
  private set = new Int32Array(0);
  private lit = new Int32Array(0);

  /** `paint`s it anew `rate` times a second and whenever the view or `state` changes; lays it on `on`. */
  lay(on: Stage, rate: number, state: string, paint: (stage: Stage) => void) {
    const { cols, rows, wide, tall, corner, time } = on;
    const [x, y] = on.spot([0, 0]);
    const key = [cols, rows, wide, tall, ...corner, x.toFixed(2), y.toFixed(2), on.beat(rate), state].join(); // prettier-ignore
    if (key !== this.key) {
      this.key = key;
      this.stage.open({ cols, rows, wide, tall, base: corner, project: at(on) }, time, on.night, on.still); // prettier-ignore
      paint(this.stage);
      this.stage.aloft = false;
      const [marks, light] = [words(this.stage.marks), words(this.stage.light)];
      const dark = words(Uint8Array.of(0, 0, 0, 255 * (1 - 0.6 * on.night)))[0]!;
      const set: number[] = [],
        lit: number[] = [];
      for (let i = 0; i < cols * rows; i++) {
        if (marks[i]) set.push(i);
        // The last byte is how much of its own color what is there keeps.
        if (light[i]! !== dark) lit.push(i);
      }
      this.set = Int32Array.from(set);
      this.lit = Int32Array.from(lit);
    }
    const { rules, hearts, light } = this.stage;
    const [from, to] = [words(this.stage.marks), words(on.marks)];
    for (const i of this.set) {
      to[i] = from[i]!;
      on.rules[i] = rules[i]!;
      on.hearts[i * 2] = hearts[i * 2]!;
      on.hearts[i * 2 + 1] = hearts[i * 2 + 1]!;
    }
    for (const i of this.lit)
      for (let k = i * 4; k < i * 4 + 3; k++) on.light[k] = on.light[k]! + light[k]!;
  }
}

/** Four bytes at a time. */
const words = ({ buffer }: Uint8Array | Uint8ClampedArray) => new Uint32Array(buffer);
/** Where a place is on a stage, in characters. */
const at = (stage: Stage) => (lng: number, lat: number) => {
  const [x, y] = stage.spot([lng, lat]);
  return [x / stage.wide, y / stage.tall] as const;
};
