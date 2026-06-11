/**
 * Public acoustic-codec API.
 *
 *   encodeToAudio(files, profile, password?)  →  Float32 samples + a WAV
 *   decodeFromAudio(samples)                  →  recovered files (or an unlock())
 *
 * Full front-of-pipeline now: bundle → zstd compress → AES-256-GCM encrypt →
 * channel-code → modulate. Each transform is recorded in the frame's FLAGS
 * byte so the decoder undoes exactly what was done. Compression is skipped when
 * it wouldn't shrink the payload (already-compressed inputs), so air time never
 * grows; encryption only runs when a password is supplied.
 */
import {
  buildContainer,
  parseContainer,
  type BundledFile,
} from "./container";
import { compress, decompress } from "./compression";
import { FLAG_COMPRESSED, FLAG_CONTAINER, FLAG_ENCRYPTED } from "./frame";
import { demodulate, DemodulateError } from "./demodulate";
import { decrypt, encrypt } from "./encryption";
import { modulate } from "./modulate";
import {
  PROFILES,
  SAMPLE_RATE,
  estimateSeconds,
  type ProfileId,
} from "./profiles";
import { encodeWav, decodeWav } from "./wav";

export { DemodulateError };
export type { BundledFile };

/** Wrong password / tampered ciphertext — distinct from a demod failure. */
export class UnlockError extends Error {}

export interface EncodeResult {
  samples: Float32Array;
  sampleRate: number;
  durationSec: number;
  symbols: number;
  rawBytes: number; // bundled size before compression/encryption
  payloadBytes: number; // on-air size after the pipeline
  compressed: boolean;
  encrypted: boolean;
  wav: () => Uint8Array;
}

export async function encodeToAudio(
  files: BundledFile[],
  profileId: ProfileId,
  password = "",
  sr = SAMPLE_RATE
): Promise<EncodeResult> {
  let payload = buildContainer(files);
  const rawBytes = payload.length;
  let flags = FLAG_CONTAINER;

  const squeezed = await compress(payload);
  const compressed = squeezed.length < payload.length;
  if (compressed) {
    payload = squeezed;
    flags |= FLAG_COMPRESSED;
  }

  const encrypted = password.length > 0;
  if (encrypted) {
    payload = await encrypt(payload, password);
    flags |= FLAG_ENCRYPTED;
  }

  const out = modulate(payload, profileId, { flags }, sr);
  return {
    samples: out.samples,
    sampleRate: out.sampleRate,
    durationSec: out.durationSec,
    symbols: out.symbols,
    rawBytes,
    payloadBytes: payload.length,
    compressed,
    encrypted,
    wav: () => encodeWav(out.samples, out.sampleRate),
  };
}

async function filesFromPayload(
  bytes: Uint8Array,
  flags: number
): Promise<BundledFile[]> {
  let b = bytes;
  if (flags & FLAG_COMPRESSED) b = await decompress(b);
  return flags & FLAG_CONTAINER
    ? parseContainer(b)
    : [{ name: "recovered.bin", bytes: b }];
}

export interface DecodeResult {
  profileId: ProfileId;
  flags: number;
  syncScore: number;
  encrypted: boolean;
  /** The recovered files, or null when the frame is encrypted and still locked. */
  files: BundledFile[] | null;
  /** Present iff `encrypted`: decrypt and parse without re-demodulating. */
  unlock?: (password: string) => Promise<BundledFile[]>;
}

export async function decodeFromAudio(
  samples: Float32Array,
  sr = SAMPLE_RATE
): Promise<DecodeResult> {
  const { payload, header, profile, syncScore } = demodulate(samples, sr);
  const encrypted = (header.flags & FLAG_ENCRYPTED) !== 0;

  if (!encrypted) {
    return {
      profileId: profile.id,
      flags: header.flags,
      syncScore,
      encrypted: false,
      files: await filesFromPayload(payload, header.flags),
    };
  }

  return {
    profileId: profile.id,
    flags: header.flags,
    syncScore,
    encrypted: true,
    files: null,
    unlock: async (password: string) => {
      let plain: Uint8Array;
      try {
        plain = await decrypt(payload, password);
      } catch {
        // GCM auth failure is indistinguishable from a wrong password.
        throw new UnlockError("Wrong password, or the recording was altered.");
      }
      return filesFromPayload(plain, header.flags);
    },
  };
}

export function decodeFromWav(buf: ArrayBuffer): Promise<DecodeResult> {
  const { samples, sampleRate } = decodeWav(buf);
  return decodeFromAudio(samples, sampleRate);
}

/** Pre-flight estimate the studio shows before generating. */
export function estimateTransmission(payloadBytes: number, profileId: ProfileId) {
  const p = PROFILES[profileId];
  return { seconds: estimateSeconds(payloadBytes, p), profile: p };
}
