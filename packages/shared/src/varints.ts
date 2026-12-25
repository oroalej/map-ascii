/** Whole numbers as text: signed varints in base64. No schema or Node dependency. */
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const MAX_VALUES = 1_000_000;

export function packVarints(values: readonly number[]): string {
  const bytes: number[] = [];
  for (const value of values) {
    if (!Number.isSafeInteger(value)) throw new Error('non-integer varint value');
    let n = value >= 0 ? value * 2 : -value * 2 - 1;
    do {
      const low = n % 128;
      n = Math.floor(n / 128);
      bytes.push(low + (n ? 128 : 0));
    } while (n);
  }
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!,
      b = bytes[i + 1] ?? 0,
      c = bytes[i + 2] ?? 0;
    out += alphabet[a >> 2]! + alphabet[((a & 3) << 4) | (b >> 4)]!;
    out += i + 1 < bytes.length ? alphabet[((b & 15) << 2) | (c >> 6)]! : '=';
    out += i + 2 < bytes.length ? alphabet[c & 63]! : '=';
  }
  return out;
}

/** Throws on anything that isn't such a text. */
export function unpackVarints(text: string): number[] {
  if (
    text.length > 2_000_000 ||
    text.length % 4 ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(text)
  )
    throw new Error('invalid varint base64');
  const values: number[] = [];
  let n = 0,
    multiplier = 1;
  const byte = (b: number) => {
    n += (b & 127) * multiplier;
    if (!Number.isSafeInteger(n) || multiplier > 2 ** 49) throw new Error('invalid varint');
    if (b & 128) multiplier *= 128;
    else {
      values.push(n % 2 ? -(n + 1) / 2 : n / 2);
      if (values.length > MAX_VALUES) throw new Error('too many varints');
      n = 0;
      multiplier = 1;
    }
  };
  for (let i = 0; i < text.length; i += 4) {
    const a = alphabet.indexOf(text[i]!),
      b = alphabet.indexOf(text[i + 1]!);
    const c = alphabet.indexOf(text[i + 2]!),
      d = alphabet.indexOf(text[i + 3]!);
    byte((a << 2) | (b >> 4));
    if (c >= 0) byte(((b & 15) << 4) | (c >> 2));
    if (d >= 0) byte(((c & 3) << 6) | d);
  }
  if (multiplier !== 1) throw new Error('truncated varint');
  return values;
}
