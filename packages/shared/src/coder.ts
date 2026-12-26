/**
 * Whole numbers as text in as few characters as they need (an adaptive binary range coder): each bit
 * is written by how often the ones like it were set so far, and takes the less room the more of them
 * were alike. Whoever writes or reads says with a number what a bit is like, its `kind`. Nothing is
 * rounded. No schema or Node dependency.
 */
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
/** Chances count in 4096ths; so soon they follow what they see, at first and later on. */
const FULL = 12,
  SOON = 1,
  LATE = 5;
const TOP = 2 ** 24,
  WORD = 2 ** 32;
/** A number is no longer than so many bits, and the first few of it are kept apart by all before them. */
const LONGEST = 30,
  APART = 5;
/** At the end, so that a text that was cut off or changed is found out. */
const END = 0x5a5;

type Chance = { zero: number; seen: number };
/** What the writer and the reader have learned so far, the same at the same place. */
class Learned {
  private readonly all = new Map<number, Chance>();
  of(kind: number): Chance {
    let one = this.all.get(kind);
    if (!one) this.all.set(kind, (one = { zero: 1 << (FULL - 1), seen: 0 }));
    return one;
  }
  saw(one: Chance, bit: number) {
    const by = Math.min(LATE, SOON + one.seen++);
    one.zero += bit ? -(one.zero >> by) : ((1 << FULL) - one.zero) >> by;
    // Neither may ever be ruled out.
    one.zero = Math.min((1 << FULL) - 32, Math.max(32, one.zero));
  }
}
/** What the parts of a number are to `Learned`: kinds of numbers are 1024 of those apart. */
const partOf = (kind: number, part: number) => kind * 1024 + part;
const Part = { sign: 1, long: 2, first: 64 } as const;

export class RangeWriter {
  private readonly learned = new Learned();
  private low = 0;
  private range = WORD - 1;
  /** Bytes that a carry may still change. */
  private held = 0;
  private waiting = 0;
  private readonly bytes: number[] = [];

  /** A bit: 0 or 1. */
  bit(value: number, kind: number) {
    const chance = this.learned.of(partOf(kind, 0));
    this.put(value, chance);
  }
  private put(bit: number, chance: Chance) {
    const bound = Math.floor(this.range / (1 << FULL)) * chance.zero;
    if (bit) {
      this.low += bound;
      this.range -= bound;
    } else this.range = bound;
    this.learned.saw(chance, bit);
    while (this.range < TOP) this.shift();
  }
  private shift() {
    const carry = this.low >= WORD ? 1 : 0;
    if (carry || this.low < 0xff * TOP) {
      if (this.waiting) this.bytes.push((this.held + carry) & 255);
      for (; this.waiting > 1; this.waiting--) this.bytes.push((255 + carry) & 255);
      this.held = Math.floor(this.low / TOP) & 255;
      this.waiting = 0;
    }
    this.waiting++;
    this.low = (this.low % TOP) * 256;
    this.range *= 256;
  }

  /** 0 or more. */
  count(value: number, kind: number) {
    const more = value + 1;
    if (!(Number.isInteger(value) && value >= 0 && more < 2 ** LONGEST))
      throw new Error('no number for a range coder');
    const long = 31 - Math.clz32(more);
    for (let i = 0; i <= long; i++)
      this.put(+(i < long), this.learned.of(partOf(kind, Part.long + i)));
    for (let i = long - 1, before = 1; i >= 0; i--) {
      const bit = (more >> i) & 1;
      this.put(bit, chanceOf(this.learned, kind, long, i, before));
      before = before * 2 + bit;
    }
  }
  /** One of either sign. */
  number(value: number, kind: number) {
    this.count(Math.abs(value), kind);
    if (value) this.put(+(value < 0), this.learned.of(partOf(kind, Part.sign)));
  }

  text(): string {
    this.count(END, 0);
    for (let i = 0; i < 5; i++) this.shift();
    const { bytes } = this;
    // What is nothing at the end is read as nothing all the same.
    while (bytes.at(-1) === 0) bytes.pop();
    let out = '';
    for (let i = 0; i < bytes.length; i += 3) {
      const [a, b = 0, c = 0] = bytes.slice(i, i + 3) as [number, number?, number?];
      const all = [a >> 2, ((a & 3) << 4) | (b >> 4), ((b & 15) << 2) | (c >> 6), c & 63];
      for (const letter of all.slice(0, bytes.length - i + 1)) out += LETTERS[letter]!;
    }
    return out;
  }
}
/** The digits of a number after its first: the first few by those before them, the others by how far on they are. */
const chanceOf = (learned: Learned, kind: number, long: number, i: number, before: number) =>
  learned.of(partOf(kind, long <= APART || before < 1 << APART ? Part.first + (Math.min(long, 15) << 5) + Math.min(31, before) : 32 + i)); // prettier-ignore

export class RangeReader {
  private readonly learned = new Learned();
  private readonly bytes: number[] = [];
  private at = 0;
  private code = 0;
  private range = WORD - 1;

  constructor(text: string) {
    let held = 0;
    for (let i = 0; i < text.length; i++) {
      const letter = LETTERS.indexOf(text[i]!);
      if (letter < 0) throw new Error('a letter that no range coder writes');
      held = (held * 64 + letter) % 2 ** 12;
      if (i % 4) this.bytes.push((held >> (6 - 2 * (i % 4))) & 255);
    }
    for (let i = 0; i < 4; i++) this.code = this.code * 256 + this.next();
  }
  private next() {
    // The last bytes may be missing, but no more than that.
    if (this.at > this.bytes.length + 5) throw new Error('a text that ends early');
    return this.bytes[this.at++] ?? 0;
  }
  bit(kind: number) {
    return this.take(this.learned.of(partOf(kind, 0)));
  }
  private take(chance: Chance): number {
    const bound = Math.floor(this.range / (1 << FULL)) * chance.zero;
    const bit = +(this.code >= bound);
    if (bit) {
      this.code -= bound;
      this.range -= bound;
    } else this.range = bound;
    this.learned.saw(chance, bit);
    while (this.range < TOP) {
      this.code = this.code * 256 + this.next();
      this.range *= 256;
    }
    return bit;
  }
  count(kind: number): number {
    let long = 0;
    while (this.take(this.learned.of(partOf(kind, Part.long + long))))
      if (++long >= LONGEST) throw new Error('a number that is too long');
    let more = 1;
    for (let i = long - 1; i >= 0; i--)
      more = more * 2 + this.take(chanceOf(this.learned, kind, long, i, more));
    return more - 1;
  }
  number(kind: number): number {
    const value = this.count(kind);
    return value && this.take(this.learned.of(partOf(kind, Part.sign))) ? -value : value;
  }
  /** Throws unless that was all of it. */
  done() {
    if (this.count(0) !== END) throw new Error('a text that was cut off or changed');
  }
}
