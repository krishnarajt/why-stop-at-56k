/**
 * Reed–Solomon over GF(256) — vendored, dependency-free.
 *
 * Field: primitive polynomial 0x11D, generator α=2, first-consonant-root 0
 * (the classic QR setting). BCH-view codec (syndromes → Berlekamp–Massey →
 * Chien search → Forney), correcting up to floor(nsym/2) byte-errors per block.
 *
 * This is the same core that why-stop-at-2953 uses for its screenshot channel;
 * here it protects the acoustic frame. On top of the per-block codec we add a
 * cross-block interleaver so a short noise burst in the recording spreads its
 * damage thinly across many blocks instead of destroying one outright.
 */

const PRIM = 0x11d;
const GENERATOR = 2;
export const BLOCK_TOTAL = 255;

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
(function initTables() {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= PRIM;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
})();

function mul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return EXP[LOG[a] + LOG[b]];
}
function div(a: number, b: number): number {
  if (b === 0) throw new Error("GF divide by zero");
  if (a === 0) return 0;
  return EXP[(LOG[a] + 255 - LOG[b]) % 255];
}
function pow(a: number, n: number): number {
  const e = (((LOG[a] * n) % 255) + 255) % 255;
  return EXP[e];
}
function inverse(a: number): number {
  return EXP[255 - LOG[a]];
}

function polyMul(p: number[], q: number[]): number[] {
  const r = new Array(p.length + q.length - 1).fill(0);
  for (let j = 0; j < q.length; j++)
    for (let i = 0; i < p.length; i++) r[i + j] ^= mul(p[i], q[j]);
  return r;
}
function polyScale(p: number[], x: number): number[] {
  return p.map((c) => mul(c, x));
}
function polyAdd(p: number[], q: number[]): number[] {
  const r = new Array(Math.max(p.length, q.length)).fill(0);
  for (let i = 0; i < p.length; i++) r[i + r.length - p.length] = p[i];
  for (let i = 0; i < q.length; i++) r[i + r.length - q.length] ^= q[i];
  return r;
}
function polyEval(p: number[], x: number): number {
  let y = p[0];
  for (let i = 1; i < p.length; i++) y = mul(y, x) ^ p[i];
  return y;
}
function generatorPoly(nsym: number): number[] {
  let g = [1];
  for (let i = 0; i < nsym; i++) g = polyMul(g, [1, pow(GENERATOR, i)]);
  return g;
}

/** Append `nsym` parity bytes to `data`. Returns data.length + nsym bytes. */
export function rsEncode(data: Uint8Array, nsym: number): Uint8Array {
  const gen = generatorPoly(nsym);
  const out = new Uint8Array(data.length + nsym);
  out.set(data, 0);
  for (let i = 0; i < data.length; i++) {
    const coef = out[i];
    if (coef !== 0)
      for (let j = 1; j < gen.length; j++) out[i + j] ^= mul(gen[j], coef);
  }
  out.set(data, 0); // division clobbered the message head; restore it
  return out;
}

function calcSyndromes(msg: Uint8Array, nsym: number): number[] {
  const m = Array.from(msg);
  const synd = new Array(nsym + 1).fill(0);
  for (let i = 0; i < nsym; i++) synd[i + 1] = polyEval(m, pow(GENERATOR, i));
  return synd;
}

function errorLocator(synd: number[], nsym: number): number[] {
  let errLoc = [1];
  let oldLoc = [1];
  for (let i = 0; i < nsym; i++) {
    const K = i + 1;
    let delta = synd[K];
    for (let j = 1; j < errLoc.length; j++)
      delta ^= mul(errLoc[errLoc.length - 1 - j], synd[K - j]);
    oldLoc = oldLoc.concat([0]);
    if (delta !== 0) {
      if (oldLoc.length > errLoc.length) {
        const newLoc = polyScale(oldLoc, delta);
        oldLoc = polyScale(errLoc, inverse(delta));
        errLoc = newLoc;
      }
      errLoc = polyAdd(errLoc, polyScale(oldLoc, delta));
    }
  }
  while (errLoc.length && errLoc[0] === 0) errLoc.shift();
  return errLoc;
}

function findErrors(errLoc: number[], nmess: number): number[] {
  const errs = errLoc.length - 1;
  const positions: number[] = [];
  for (let i = 0; i < 255; i++) {
    if (polyEval(errLoc, pow(GENERATOR, i)) === 0) {
      const deg = (255 - i) % 255;
      const pos = nmess - 1 - deg;
      if (pos >= 0 && pos < nmess) positions.push(pos);
    }
  }
  if (positions.length !== errs)
    throw new Error("error locations could not be resolved");
  return positions;
}

function correctErrata(
  msg: Uint8Array,
  synd: number[],
  positions: number[]
): void {
  const coefPos = positions.map((p) => msg.length - 1 - p);
  let errLoc = [1];
  for (const p of coefPos)
    errLoc = polyMul(errLoc, polyAdd([1], [pow(GENERATOR, p), 0]));
  const syndRev = synd.slice().reverse();
  const prod = polyMul(syndRev, errLoc);
  const errEval = prod.slice(prod.length - errLoc.length);
  const X = coefPos.map((p) => pow(GENERATOR, p));
  for (let i = 0; i < X.length; i++) {
    const Xi = X[i];
    const XiInv = inverse(Xi);
    let denom = 1;
    for (let j = 0; j < X.length; j++)
      if (j !== i) denom = mul(denom, 1 ^ mul(XiInv, X[j]));
    if (denom === 0) throw new Error("Forney denominator zero");
    let y = polyEval(errEval, XiInv);
    y = mul(Xi, y);
    msg[positions[i]] ^= div(y, denom);
  }
}

/** Correct one RS block (data+parity); return recovered data. Throws if hopeless. */
export function rsDecode(msg: Uint8Array, nsym: number): Uint8Array {
  const work = Uint8Array.from(msg);
  const synd = calcSyndromes(work, nsym);
  let clean = true;
  for (let i = 1; i < synd.length; i++) if (synd[i] !== 0) clean = false;
  if (!clean) {
    const errLoc = errorLocator(synd, nsym);
    if ((errLoc.length - 1) * 2 > nsym) throw new Error("too many errors");
    const positions = findErrors(errLoc, work.length);
    correctErrata(work, synd, positions);
    const check = calcSyndromes(work, nsym);
    for (let i = 1; i < check.length; i++)
      if (check[i] !== 0) throw new Error("decode failed verification");
  }
  return work.subarray(0, work.length - nsym);
}

/** Number of RS blocks needed to carry `dataLen` bytes at the given parity. */
export function blockCount(dataLen: number, ecc: number): number {
  return Math.max(1, Math.ceil(dataLen / (BLOCK_TOTAL - ecc)));
}

/**
 * RS-encode `data` into `nBlocks` interleaved codeword blocks. `data` is
 * zero-padded to fill the blocks; the caller stores the true length elsewhere
 * (the frame header) so the decoder can truncate. Returns nBlocks*255 bytes,
 * codeword-interleaved: out[j*nBlocks + b] = block b's codeword j.
 */
export function encodeBlocks(data: Uint8Array, ecc: number): Uint8Array {
  const blockData = BLOCK_TOTAL - ecc;
  const nBlocks = blockCount(data.length, ecc);
  const padded = new Uint8Array(nBlocks * blockData);
  padded.set(data, 0);
  const blocks: Uint8Array[] = [];
  for (let b = 0; b < nBlocks; b++)
    blocks.push(rsEncode(padded.subarray(b * blockData, (b + 1) * blockData), ecc));
  const out = new Uint8Array(nBlocks * BLOCK_TOTAL);
  for (let j = 0; j < BLOCK_TOTAL; j++)
    for (let b = 0; b < nBlocks; b++) out[j * nBlocks + b] = blocks[b][j];
  return out;
}

/** De-interleave + RS-decode `nBlocks*255` codewords back to `dataLen` bytes. */
export function decodeBlocks(
  codewords: Uint8Array,
  nBlocks: number,
  ecc: number,
  dataLen: number
): Uint8Array {
  const blockData = BLOCK_TOTAL - ecc;
  const out = new Uint8Array(nBlocks * blockData);
  for (let b = 0; b < nBlocks; b++) {
    const block = new Uint8Array(BLOCK_TOTAL);
    for (let j = 0; j < BLOCK_TOTAL; j++) block[j] = codewords[j * nBlocks + b];
    out.set(rsDecode(block, ecc), b * blockData);
  }
  return out.subarray(0, dataLen);
}

/** CRC-32 (IEEE) — end-to-end integrity check carried in the frame header. */
export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i];
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}
