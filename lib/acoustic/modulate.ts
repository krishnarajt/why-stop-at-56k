/**
 * Modulation — turn framed bytes into a Float32 audio buffer.
 *
 * Stream layout: sync chirp → profile beacon → header → payload.
 *   - chirp:   linear 1→4 kHz sweep the decoder cross-correlates to find start
 *   - beacon:  the profile id, sent at Robust timing, repeated and majority-voted
 *   - header:  16-byte RS-protected frame header, in the chosen profile
 *   - payload: RS-encoded + interleaved codewords, in the chosen profile
 *
 * Each tone gets a raised-cosine envelope so symbol edges don't click or
 * splatter energy into neighbouring tones.
 */
import { bytesToSymbols } from "./bits";
import { buildHeader, type Header } from "./frame";
import {
  BEACON_SYMBOLS,
  GAP_MS,
  HEADER_ECC,
  PAYLOAD_ECC,
  PREAMBLE_MS,
  PROFILES,
  PROFILE_INDEX,
  SAMPLE_RATE,
  samplesPerSymbol,
  toneFreqs,
  type Profile,
  type ProfileId,
} from "./profiles";
import { encodeBlocks, rsEncode } from "./reed-solomon";

const ROBUST = PROFILES.robust;
const RAMP_FRACTION = 0.18; // raised-cosine ramp on each symbol edge
const AMPLITUDE = 0.5;

/** Windowed linear chirp from fLow→fHigh. Doubles as the sync reference. */
export function synthChirp(
  fLow: number,
  fHigh: number,
  ms: number,
  sr = SAMPLE_RATE
): Float32Array {
  const n = Math.round((sr * ms) / 1000);
  const out = new Float32Array(n);
  const ramp = Math.floor(n * 0.1);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / n;
    const f = fLow + (fHigh - fLow) * t; // instantaneous frequency
    phase += (2 * Math.PI * f) / sr;
    let env = 1;
    if (i < ramp) env = 0.5 - 0.5 * Math.cos((Math.PI * i) / ramp);
    else if (i > n - ramp) env = 0.5 - 0.5 * Math.cos((Math.PI * (n - i)) / ramp);
    out[i] = AMPLITUDE * env * Math.sin(phase);
  }
  return out;
}

/** Render one symbol value as a windowed sine at its tone frequency. */
function synthSymbol(
  freq: number,
  nSamples: number,
  sr: number,
  buf: Float32Array,
  off: number
): void {
  const ramp = Math.max(1, Math.floor(nSamples * RAMP_FRACTION));
  for (let i = 0; i < nSamples; i++) {
    let env = 1;
    if (i < ramp) env = 0.5 - 0.5 * Math.cos((Math.PI * i) / ramp);
    else if (i >= nSamples - ramp)
      env = 0.5 - 0.5 * Math.cos((Math.PI * (nSamples - i)) / ramp);
    buf[off + i] = AMPLITUDE * env * Math.sin((2 * Math.PI * freq * i) / sr);
  }
}

function modulateSymbols(
  symbols: Uint8Array,
  freqs: number[],
  sps: number,
  sr: number,
  buf: Float32Array,
  off: number
): number {
  for (let s = 0; s < symbols.length; s++) {
    synthSymbol(freqs[symbols[s]], sps, sr, buf, off);
    off += sps;
  }
  return off;
}

export interface ModulateOptions {
  flags: number;
  compressed?: boolean;
}

export interface ModulateResult {
  samples: Float32Array;
  sampleRate: number;
  durationSec: number;
  symbols: number;
}

/**
 * Modulate a finished payload (post compression/encryption/container) into
 * audio for the chosen profile.
 */
export function modulate(
  payload: Uint8Array,
  profileId: ProfileId,
  opts: ModulateOptions,
  sr = SAMPLE_RATE
): ModulateResult {
  const profile: Profile = PROFILES[profileId];
  const ecc = PAYLOAD_ECC[profileId];
  const bits = profile.bitsPerSymbol;

  // --- channel-code the payload + header ---
  const codewords = encodeBlocks(payload, ecc);
  const header = buildHeader({
    version: 1,
    flags: opts.flags,
    payloadLen: payload.length,
  } satisfies Header);
  const headerBlock = rsEncode(header, HEADER_ECC); // fixed 16 bytes

  // --- bytes → symbols ---
  const headerSyms = bytesToSymbols(headerBlock, bits);
  const paySyms = bytesToSymbols(codewords, bits);
  const beaconSyms = new Uint8Array(BEACON_SYMBOLS).fill(
    PROFILE_INDEX.indexOf(profileId)
  );

  // --- size the buffer ---
  const chirp = synthChirp(profile.fLow, profile.fHigh, PREAMBLE_MS, sr);
  const gap = Math.round((sr * GAP_MS) / 1000);
  const robustSps = samplesPerSymbol(ROBUST, sr);
  const sps = samplesPerSymbol(profile, sr);
  const total =
    chirp.length +
    gap +
    beaconSyms.length * robustSps +
    headerSyms.length * sps +
    paySyms.length * sps;

  // Safety guard: prevent insane allocations (e.g. accidentally large files)
  // Rough threshold: ~20 million samples (~417s at 48kHz). Throw rather
  // than attempt allocation to avoid the RangeError seen in the browser.
  const MAX_SAMPLES = 20_000_000;
  if (!Number.isFinite(total) || total <= 0 || total > MAX_SAMPLES)
    throw new Error(
      `payload too large to modulate: ${total.toLocaleString()} samples (limit ${MAX_SAMPLES.toLocaleString()})`
    );

  const buf = new Float32Array(total);
  let off = 0;
  buf.set(chirp, off);
  off += chirp.length + gap;
  off = modulateSymbols(beaconSyms, toneFreqs(ROBUST), robustSps, sr, buf, off);
  off = modulateSymbols(headerSyms, toneFreqs(profile), sps, sr, buf, off);
  off = modulateSymbols(paySyms, toneFreqs(profile), sps, sr, buf, off);

  return {
    samples: buf,
    sampleRate: sr,
    durationSec: total / sr,
    symbols: headerSyms.length + paySyms.length,
  };
}
