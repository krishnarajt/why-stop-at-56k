/**
 * Bytes ↔ k-bit symbols, MSB-first. An MFSK symbol carries `bits` bits, so a
 * byte stream is repacked into values in [0, 2^bits). The final symbol is
 * zero-padded in the low bits; the decoder knows the true byte length and drops
 * the slack.
 */

export function bytesToSymbols(bytes: Uint8Array, bits: number): Uint8Array {
  const totalBits = bytes.length * 8;
  const count = Math.ceil(totalBits / bits);
  const out = new Uint8Array(count);
  for (let s = 0; s < count; s++) {
    let v = 0;
    for (let k = 0; k < bits; k++) {
      const bit = s * bits + k;
      let val = 0;
      if (bit < totalBits) val = (bytes[bit >> 3] >> (7 - (bit & 7))) & 1;
      v = (v << 1) | val;
    }
    out[s] = v;
  }
  return out;
}

export function symbolsToBytes(
  symbols: Uint8Array | number[],
  bits: number,
  byteLen: number
): Uint8Array {
  const out = new Uint8Array(byteLen);
  const totalBits = byteLen * 8;
  for (let s = 0; s < symbols.length; s++) {
    const v = symbols[s];
    for (let k = 0; k < bits; k++) {
      const bit = s * bits + k;
      if (bit >= totalBits) break;
      if ((v >> (bits - 1 - k)) & 1) out[bit >> 3] |= 1 << (7 - (bit & 7));
    }
  }
  return out;
}

/** Symbols needed to carry `byteLen` bytes at `bits` bits/symbol. */
export function symbolCount(byteLen: number, bits: number): number {
  return Math.ceil((byteLen * 8) / bits);
}
