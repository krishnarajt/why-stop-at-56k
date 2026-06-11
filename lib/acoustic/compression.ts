import {
  init as zstdInit,
  compress as zstdCompress,
  decompress as zstdDecompress,
} from "@bokuweb/zstd-wasm";

/**
 * Zstandard compression via WASM, lazy-initialised. In the browser the .wasm is
 * served from /public/zstd.wasm; under Node the package loads its own bundled
 * binary (the path arg is ignored there). Same module the why-stop-at-2953/-64
 * pipelines use, so payloads compress identically across the series.
 *
 * Compression runs before encryption — encrypted bytes are random and won't
 * compress — and the FLAGS byte records that it happened so the decoder can
 * decompress on the way out.
 */

let initialized = false;

async function ensureInit() {
  if (!initialized) {
    await (zstdInit as (path?: string) => Promise<void>)("/zstd.wasm");
    initialized = true;
  }
}

const MB = 1024 * 1024;

/** Trade ratio for speed as inputs grow (the WASM call blocks the thread). */
export function levelFor(bytes: number): number {
  if (bytes < 5 * MB) return 19;
  if (bytes < 50 * MB) return 12;
  if (bytes < 250 * MB) return 7;
  return 3;
}

export async function compress(
  data: Uint8Array,
  level?: number
): Promise<Uint8Array> {
  await ensureInit();
  return zstdCompress(data, level ?? levelFor(data.length));
}

export async function decompress(data: Uint8Array): Promise<Uint8Array> {
  await ensureInit();
  return zstdDecompress(data);
}
