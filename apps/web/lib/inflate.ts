/**
 * Unpacks gzip at once, for what a page carries inside it (inline-runtime.ts): the browser's own
 * unpacking (`DecompressionStream`) only answers later, and a library brings packing along.
 */

/** How many bits more a length or distance code has, and what the first of each stands for. */
const steps = (first: number, extra: readonly number[]) => {
  let at = first;
  return extra.map((bits) => {
    const from = at;
    at += 1 << bits;
    return [from, bits] as const;
  });
};
const repeated = (times: number, each: number, from = 0) =>
  Array.from({ length: times * each }, (_, i) => from + Math.floor(i / each));
/** The last length, 258, has a code of its own without more bits. */
const LENGTHS = [...steps(3, [0, 0, 0, 0, ...repeated(6, 4)]).slice(0, 28), [258, 0] as const];
const DISTANCES = steps(1, [0, 0, ...repeated(14, 2)]);
/** The order in which a block gives the lengths of the codes for its codes. */
const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

type Codes = { most: number; table: Uint16Array };

/** What each run of `most` bits starts with: a symbol, and in its low four bits how long its code is. */
function codesOf(sizes: ArrayLike<number>): Codes {
  let most = 1;
  for (let i = 0; i < sizes.length; i++) most = Math.max(most, sizes[i]!);
  const table = new Uint16Array(1 << most);
  let code = 0;
  for (let size = 1; size <= most; size++, code <<= 1)
    for (let symbol = 0; symbol < sizes.length; symbol++) {
      if (sizes[symbol] !== size) continue;
      // Codes are written from their highest bit on, and everything else from the lowest.
      let turned = 0;
      for (let bit = 0; bit < size; bit++) turned |= ((code >> bit) & 1) << (size - 1 - bit);
      for (let i = turned; i < table.length; i += 1 << size) table[i] = (symbol << 4) | size;
      code++;
    }
  return { most, table };
}

/** Where the packed bytes start, behind the header (RFC 1952). */
function bodyOf(bytes: Uint8Array): number {
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b || bytes[2] !== 8) throw new Error('not gzip');
  // Its writer gives it no name, comment or fields (inline-runtime-server.ts).
  if (bytes[3]) throw new Error('unexpected gzip header');
  return 10;
}

export function gunzip(bytes: Uint8Array): Uint8Array {
  let at = bodyOf(bytes);
  const end = bytes.length - 8;
  // Its last four bytes say how long it is unpacked.
  const out = new Uint8Array(new DataView(bytes.buffer, bytes.byteOffset).getUint32(end + 4, true));
  let filled = 0,
    held = 0,
    count = 0;
  const need = (bits: number) => {
    for (; count < bits; count += 8) {
      held |= (at < end ? bytes[at]! : 0) << count;
      at++;
    }
    if (at > end + 4) throw new Error('gzip ends early');
  };
  const take = (bits: number) => {
    need(bits);
    const value = held & ((1 << bits) - 1);
    held >>>= bits;
    count -= bits;
    return value;
  };
  const read = ({ most, table }: Codes) => {
    need(most);
    const entry = table[held & (table.length - 1)]!;
    if (!entry) throw new Error('damaged gzip');
    held >>>= entry & 15;
    count -= entry & 15;
    return entry >> 4;
  };

  for (let last = 0; !last;) {
    last = take(1);
    const kind = take(2);
    if (kind === 0) {
      take(count & 7);
      const size = take(16);
      take(16);
      // Whole bytes that were read ahead go back.
      at -= count >> 3;
      held = count = 0;
      if (at + size > end) throw new Error('gzip ends early');
      out.set(bytes.subarray(at, (at += size)), filled);
      filled += size;
      continue;
    }
    if (kind === 3) throw new Error('damaged gzip');
    let literals: Codes, distances: Codes;
    if (kind === 1) {
      literals = codesOf(Array.from({ length: 288 }, (_, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8))); // prettier-ignore
      distances = codesOf(new Uint8Array(30).fill(5));
    } else {
      const lits = take(5) + 257,
        dists = take(5) + 1,
        given = take(4) + 4;
      const sizes = new Uint8Array(19);
      for (let i = 0; i < given; i++) sizes[ORDER[i]!] = take(3);
      const codes = codesOf(sizes);
      const all = new Uint8Array(lits + dists);
      for (let i = 0; i < all.length;) {
        const symbol = read(codes);
        if (symbol < 16) all[i++] = symbol;
        else {
          const value = symbol === 16 ? all[i - 1]! : 0;
          const times = symbol === 16 ? 3 + take(2) : symbol === 17 ? 3 + take(3) : 11 + take(7);
          all.fill(value, i, (i += times));
        }
      }
      literals = codesOf(all.subarray(0, lits));
      distances = codesOf(all.subarray(lits));
    }
    for (let symbol = read(literals); symbol !== 256; symbol = read(literals)) {
      if (symbol < 256) {
        out[filled++] = symbol;
        continue;
      }
      const [size, more] = LENGTHS[symbol - 257]!;
      const length = size + take(more);
      const [far, bits] = DISTANCES[read(distances)]!;
      let from = filled - far - take(bits);
      if (from < 0) throw new Error('damaged gzip');
      // Byte by byte: it may repeat what it is just writing.
      for (const until = filled + length; filled < until;) out[filled++] = out[from++]!;
    }
    if (filled > out.length) throw new Error('damaged gzip');
  }
  if (filled !== out.length) throw new Error('gzip ends early');
  return out;
}
