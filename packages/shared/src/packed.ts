/**
 * JSON with its lists of numbers in as few characters as they need, for a file of outlines
 * (`<city>.grounds.json`). Every list of places, or of anything else with the same few numbers each, is
 * taken out and written down column by column: how far each number is from the one before it, in bits,
 * six to a letter. Nothing is rounded: a column has as many digits as its numbers do.
 */
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const LETTER = 6;
/** What is left in the place of a list. */
const HERE = '@';
/** Digits behind the point, bits that most steps of a column take, and columns of a list. */
const MOST = { digits: 7, usual: 15, columns: 6 };
/** So many bits say how long a list is, more or less, and each of those. */
const HEAD = { rows: 2, digits: 3, usual: 4, columns: 3 };

export type Packed = {
  /** All but the lists. */
  rest: unknown;
  /** The lists, in the order in which `rest` comes to them. */
  lists: string;
};

const bitsOf = (n: number) => n.toString(2).length;
/** Down and up take turns, so that a small step either way is a small number. */
const folded = (step: number) => (step < 0 ? -2 * step - 1 : 2 * step);
const unfolded = (n: number) => (n % 2 ? -(n + 1) / 2 : n / 2);
/** How many bits a number takes where most have `usual` of them (an exponential Golomb code). */
const cost = (n: number, usual: number) => 2 * bitsOf(n + 2 ** usual) - 1 - usual;

class Writer {
  private text = '';
  private letter = 0;
  private filled = 0;
  bits(n: number, count: number) {
    for (const bit of n.toString(2).padStart(count, '0')) {
      this.letter = this.letter * 2 + Number(bit);
      if (++this.filled < LETTER) continue;
      this.text += LETTERS[this.letter]!;
      this.letter = this.filled = 0;
    }
  }
  number(n: number, usual: number) {
    const more = n + 2 ** usual;
    this.bits(more, 2 * bitsOf(more) - 1 - usual);
  }
  done() {
    if (this.filled) this.bits(0, LETTER - this.filled);
    return this.text;
  }
}
class Reader {
  private at = 0;
  constructor(private readonly text: string) {}
  private bit() {
    const letter = LETTERS.indexOf(this.text.charAt(Math.floor(this.at / LETTER)) || ' ');
    if (letter < 0) throw new Error('a list is cut off');
    return (letter >> (LETTER - 1 - (this.at++ % LETTER))) & 1;
  }
  bits(count: number) {
    let n = 0;
    for (let i = 0; i < count; i++) n = n * 2 + this.bit();
    return n;
  }
  number(usual: number) {
    let more = 0;
    while (!this.bit()) more++;
    return 2 ** (usual + more) + this.bits(usual + more) - 2 ** usual;
  }
}

const isRow = (value: unknown): value is number[] =>
  Array.isArray(value) && value.length > 0 && value.every(Number.isFinite);
/** The rows of a list that is worth it: of two places or more, or of many numbers. */
function rowsOf(list: unknown[]): number[][] | undefined {
  if (isRow(list)) return list.length > MOST.columns ? list.map((n) => [n]) : undefined;
  if (list.length < 2 || !list.every(isRow)) return undefined;
  const wide = list[0]!.length;
  return wide > 1 && wide <= MOST.columns && list.every((row) => row.length === wide) ? list : undefined; // prettier-ignore
}

/** How a column is written best, going on from where the last list began. */
function columnOf(numbers: readonly number[], before: number) {
  const whole = (n: number, digits: number) => Math.round(n * 10 ** digits);
  let digits = 0;
  while (numbers.some((n) => whole(n, digits) / 10 ** digits !== n))
    if (++digits > MOST.digits) return undefined;
  const all = numbers.map((n) => whole(n, digits));
  const ways = [false, true].map((curve) => {
    let [last, pace] = [whole(before, digits), 0];
    const steps = all.map((n, i) => {
      const step = folded(n - last - pace);
      pace = curve && i ? n - last : 0;
      last = n;
      return step;
    });
    const [usual, bits] = Array.from({ length: MOST.usual + 1 }, (_, usual) => [usual, steps.reduce((sum, n) => sum + cost(n, usual), 0)] as const).reduce((a, b) => (b[1] < a[1] ? b : a)); // prettier-ignore
    return { digits, curve, usual, steps, bits };
  });
  return ways[1]!.bits < ways[0]!.bits ? ways[1]! : ways[0]!;
}

export function pack(value: unknown): Packed {
  const out = new Writer();
  const began: number[] = [];
  const put = (rows: readonly (readonly number[])[]) => {
    const columns = rows[0]!.map((_, c) => columnOf(rows.map((row) => row[c]!), began[c] ?? 0)); // prettier-ignore
    if (!columns.every((column) => column !== undefined)) return false;
    out.number(rows.length, HEAD.rows);
    out.bits(columns.length, HEAD.columns);
    columns.forEach(({ digits, curve, usual, steps }, c) => {
      out.bits(digits, HEAD.digits);
      out.bits(Number(curve), 1);
      out.bits(usual, HEAD.usual);
      for (const step of steps) out.number(step, usual);
      began[c] = rows[0]![c]!;
    });
    return true;
  };
  const walk = (one: unknown): unknown => {
    if (one === HERE) throw new Error(`"${HERE}" stands for a list`);
    if (Array.isArray(one)) {
      const rows = rowsOf(one);
      return rows && put(rows) ? HERE : one.map(walk);
    }
    if (!one || typeof one !== 'object') return one;
    return Object.fromEntries(Object.entries(one).map(([key, part]) => [key, walk(part)]));
  };
  const rest = walk(value);
  return { rest, lists: out.done() };
}

/** What was packed, to the last digit; throws where the lists are cut off. */
export function unpack({ rest, lists }: Packed): unknown {
  const from = new Reader(lists);
  const began: number[] = [];
  const take = () => {
    const length = from.number(HEAD.rows);
    const columns = Array.from({ length: from.bits(HEAD.columns) }, (_, c) => {
      const scale = 10 ** from.bits(HEAD.digits);
      const curve = from.bits(1) === 1;
      const usual = from.bits(HEAD.usual);
      let [last, pace] = [Math.round((began[c] ?? 0) * scale), 0];
      const numbers = Array.from({ length }, (_, i) => {
        const step = unfolded(from.number(usual)) + pace;
        last += step;
        pace = curve && i ? step : 0;
        return last / scale;
      });
      began[c] = numbers[0]!;
      return numbers;
    });
    const [only, ...more] = columns;
    return more.length ? only!.map((_, i) => columns.map((column) => column[i]!)) : only;
  };
  const walk = (one: unknown): unknown => {
    if (one === HERE) return take();
    if (Array.isArray(one)) return one.map(walk);
    if (!one || typeof one !== 'object') return one;
    return Object.fromEntries(Object.entries(one).map(([key, part]) => [key, walk(part)]));
  };
  return walk(rest);
}
