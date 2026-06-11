/**
 * Demodulation — recover framed bytes from an audio buffer.
 *
 * Steps (PLAN.md §5.6):
 *   1. sync   — cross-correlate against the known chirp to find the start and
 *               survive leading silence/noise in a recording
 *   2. beacon — read the profile id at Robust timing (majority vote)
 *   3. header — Goertzel-detect the RS-protected header, parse it
 *   4. payload— detect the codeword symbols, de-interleave, RS-decode
 *
 * Detection is gain-agnostic: per symbol we pick the strongest tone among the
 * known set, so amplitude drift (distance, AGC) doesn't matter — only which
 * frequency is loudest.
 */
import { symbolsToBytes, symbolCount } from "./bits";
import { parseHeader, type Header } from "./frame";
import { goertzelBank } from "./goertzel";
import { synthChirp } from "./modulate";
import {
  BEACON_SYMBOLS,
  GAP_MS,
  HEADER_DATA_BYTES,
  HEADER_ECC,
  PAYLOAD_ECC,
  PREAMBLE_MS,
  PROFILES,
  PROFILE_INDEX,
  SAMPLE_RATE,
  profileFromIndex,
  samplesPerSymbol,
  toneFreqs,
  type Profile,
} from "./profiles";
import { BLOCK_TOTAL, blockCount, decodeBlocks, rsDecode } from "./reed-solomon";

const ROBUST = PROFILES.robust;
const DETECT_GUARD = 0.2; // ignore this fraction of each symbol edge when detecting

export class DemodulateError extends Error {}

/**
 * Locate the sync chirp via a strided matched filter, refined to the sample.
 * Returns the chirp's start offset (samples).
 */
export function findChirp(
  samples: Float32Array,
  ref: Float32Array,
  step = 16
): { offset: number; score: number } {
  const lim = samples.length - ref.length;
  if (lim <= 0) return { offset: 0, score: 0 };

  let stridedRefEnergy = 0;
  let fullRefEnergy = 0;
  for (let i = 0; i < ref.length; i++) {
    fullRefEnergy += ref[i] * ref[i];
    if (i % step === 0) stridedRefEnergy += ref[i] * ref[i];
  }

  const corr = (o: number, st: number) => {
    let dot = 0;
    let sig = 0;
    for (let i = 0; i < ref.length; i += st) {
      const s = samples[o + i];
      dot += s * ref[i];
      sig += s * s;
    }
    const denom = Math.sqrt(sig * (st === step ? stridedRefEnergy : fullRefEnergy));
    return denom > 0 ? dot / denom : 0;
  };

  // coarse
  let best = 0;
  let bestScore = -Infinity;
  for (let o = 0; o <= lim; o += step) {
    const c = corr(o, step);
    if (c > bestScore) {
      bestScore = c;
      best = o;
    }
  }
  // fine: ±step at full resolution
  let fineBest = best;
  let fineScore = -Infinity;
  const lo = Math.max(0, best - step);
  const hi = Math.min(lim, best + step);
  for (let o = lo; o <= hi; o++) {
    const c = corr(o, 1);
    if (c > fineScore) {
      fineScore = c;
      fineBest = o;
    }
  }
  return { offset: fineBest, score: fineScore };
}

/** Detect `count` symbols starting at `start`, one per `sps`-sample window. */
function detectSymbols(
  samples: Float32Array,
  start: number,
  count: number,
  freqs: number[],
  sps: number,
  sr: number
): Uint8Array {
  const out = new Uint8Array(count);
  const guard = Math.floor(sps * DETECT_GUARD);
  const winLen = sps - 2 * guard;
  for (let s = 0; s < count; s++) {
    const ws = start + s * sps + guard;
    const powers = goertzelBank(samples, ws, winLen, freqs, sr);
    let max = -Infinity;
    let arg = 0;
    for (let i = 0; i < powers.length; i++)
      if (powers[i] > max) {
        max = powers[i];
        arg = i;
      }
    out[s] = arg;
  }
  return out;
}

export interface DemodulateResult {
  payload: Uint8Array;
  header: Header;
  profile: Profile;
  syncScore: number;
}

export function demodulate(
  samples: Float32Array,
  sr = SAMPLE_RATE
): DemodulateResult {
  // 1. sync
  const ref = synthChirp(ROBUST.fLow, ROBUST.fHigh, PREAMBLE_MS, sr);
  const { offset, score } = findChirp(samples, ref);
  const gap = Math.round((sr * GAP_MS) / 1000);
  let cursor = offset + ref.length + gap;

  // 2. beacon → profile
  const robustSps = samplesPerSymbol(ROBUST, sr);
  const beacon = detectSymbols(
    samples,
    cursor,
    BEACON_SYMBOLS,
    toneFreqs(ROBUST),
    robustSps,
    sr
  );
  cursor += BEACON_SYMBOLS * robustSps;
  const counts = new Map<number, number>();
  for (const v of beacon) counts.set(v, (counts.get(v) ?? 0) + 1);
  let profileIdx = 0;
  let bestN = -1;
  for (const [v, n] of counts)
    if (n > bestN && v < PROFILE_INDEX.length) {
      bestN = n;
      profileIdx = v;
    }
  const profile = profileFromIndex(profileIdx);
  const bits = profile.bitsPerSymbol;
  const sps = samplesPerSymbol(profile, sr);
  const freqs = toneFreqs(profile);
  const ecc = PAYLOAD_ECC[profile.id];

  // 3. header
  const headerBlockLen = HEADER_DATA_BYTES + HEADER_ECC;
  const headerSymCount = symbolCount(headerBlockLen, bits);
  const headerSyms = detectSymbols(samples, cursor, headerSymCount, freqs, sps, sr);
  cursor += headerSymCount * sps;
  const headerBlock = symbolsToBytes(headerSyms, bits, headerBlockLen);
  let headerData: Uint8Array;
  try {
    headerData = rsDecode(headerBlock, HEADER_ECC);
  } catch {
    throw new DemodulateError(
      "Couldn't read the frame header — no clean signal found."
    );
  }
  const header = parseHeader(headerData);
  if (!header)
    throw new DemodulateError("Header magic mismatch — this isn't a 56k signal.");

  // 4. payload
  const nBlocks = blockCount(header.payloadLen, ecc);
  const codewordLen = nBlocks * BLOCK_TOTAL;
  const paySymCount = symbolCount(codewordLen, bits);
  const paySyms = detectSymbols(samples, cursor, paySymCount, freqs, sps, sr);
  const codewords = symbolsToBytes(paySyms, bits, codewordLen);
  let payload: Uint8Array;
  try {
    payload = decodeBlocks(codewords, nBlocks, ecc, header.payloadLen);
  } catch {
    throw new DemodulateError(
      "Too many errors — Reed–Solomon couldn't repair the payload."
    );
  }

  return { payload, header, profile, syncScore: score };
}
