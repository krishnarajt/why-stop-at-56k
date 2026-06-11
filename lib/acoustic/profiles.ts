/**
 * Tone tables + symbol timing per profile. These are the real MFSK parameters
 * the modulator/demodulator will use; the UI reads them so its estimates and
 * labels stay honest. See PLAN.md §5.3.
 */
export type ProfileId = "robust" | "balanced" | "fast";

export interface Profile {
  id: ProfileId;
  name: string;
  tones: number; // M = 2^bitsPerSymbol
  bitsPerSymbol: number;
  symbolMs: number; // T
  bytesPerSec: number; // approximate raw rate, pre-FEC
  blurb: string;
  fLow: number;
  fHigh: number;
}

export const PROFILES: Record<ProfileId, Profile> = {
  robust: {
    id: "robust",
    name: "Robust",
    tones: 16,
    bitsPerSymbol: 4,
    symbolMs: 80,
    bytesPerSec: 6,
    blurb: "Bad recordings · the demo default",
    fLow: 1000,
    fHigh: 4000,
  },
  balanced: {
    id: "balanced",
    name: "Balanced",
    tones: 32,
    bitsPerSymbol: 5,
    symbolMs: 50,
    bytesPerSec: 12,
    blurb: "A decent room",
    fLow: 1000,
    fHigh: 4000,
  },
  fast: {
    id: "fast",
    name: "Fast",
    tones: 64,
    bitsPerSymbol: 6,
    symbolMs: 40,
    bytesPerSec: 19,
    blurb: "Clean / wired-ish",
    fLow: 1000,
    fHigh: 4000,
  },
};

export const PROFILE_ORDER: ProfileId[] = ["robust", "balanced", "fast"];

export const PROFILE_INDEX: ProfileId[] = ["robust", "balanced", "fast"];

/* ---------- on-air constants (the physical layer) ---------- */

export const SAMPLE_RATE = 48000;
export const PREAMBLE_MS = 150; // linear 1→4 kHz sync chirp
export const GAP_MS = 30; // guard silence after the chirp
export const BEACON_SYMBOLS = 6; // profile id, sent at Robust timing, majority-voted
export const HEADER_DATA_BYTES = 8; // magic(2) version(1) flags(1) payloadLen(4)
export const HEADER_ECC = 8; // → 16-byte header block, corrects 4 byte-errors

/** Per-profile payload parity (bytes per 255 RS block). Robust spends more. */
export const PAYLOAD_ECC: Record<ProfileId, number> = {
  robust: 64,
  balanced: 48,
  fast: 32,
};

/** Evenly spaced tone table across the profile's clean band. */
export function toneFreqs(p: Profile): number[] {
  const f: number[] = [];
  const step = (p.fHigh - p.fLow) / (p.tones - 1);
  for (let i = 0; i < p.tones; i++) f.push(p.fLow + i * step);
  return f;
}

export function samplesPerSymbol(p: Profile, sr = SAMPLE_RATE): number {
  return Math.round((sr * p.symbolMs) / 1000);
}

export function profileFromIndex(i: number): Profile {
  return PROFILES[PROFILE_INDEX[i] ?? "robust"];
}

/** Rough transmission-time estimate for a payload, in seconds (pre-overhead). */
export function estimateSeconds(bytes: number, profile: Profile): number {
  const overheadSec = 0.4; // preamble + calibration + header + tail
  return overheadSec + bytes / profile.bytesPerSec;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatDuration(sec: number): string {
  if (sec < 60) return `${sec.toFixed(1)}s`;
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}m ${s}s`;
}
