/**
 * Frame header — the fixed-size, RS-protected preamble of metadata the decoder
 * reads before it can interpret the payload. See PLAN.md §5.4.
 *
 * On air the order is: sync chirp → profile beacon → header → payload → tail.
 * The beacon carries the profile id (so the decoder knows the payload's tone
 * set and timing); this header carries everything else.
 *
 *   byte 0..1  magic 0x35 0x36 ("56")
 *   byte 2     format version
 *   byte 3     FLAGS (bit0 compressed, bit1 encrypted, bit2 container)
 *   byte 4..7  payload length, big-endian uint32  (bytes fed to the RS layer)
 */
import { HEADER_DATA_BYTES } from "./profiles";

export const MAGIC0 = 0x35;
export const MAGIC1 = 0x36;
export const FORMAT_VERSION = 1;

export const FLAG_COMPRESSED = 1 << 0;
export const FLAG_ENCRYPTED = 1 << 1;
export const FLAG_CONTAINER = 1 << 2;

export interface Header {
  version: number;
  flags: number;
  payloadLen: number;
}

export function buildHeader(h: Header): Uint8Array {
  const b = new Uint8Array(HEADER_DATA_BYTES);
  b[0] = MAGIC0;
  b[1] = MAGIC1;
  b[2] = h.version;
  b[3] = h.flags;
  b[4] = (h.payloadLen >>> 24) & 0xff;
  b[5] = (h.payloadLen >>> 16) & 0xff;
  b[6] = (h.payloadLen >>> 8) & 0xff;
  b[7] = h.payloadLen & 0xff;
  return b;
}

export function parseHeader(b: Uint8Array): Header | null {
  if (b.length < HEADER_DATA_BYTES) return null;
  if (b[0] !== MAGIC0 || b[1] !== MAGIC1) return null;
  return {
    version: b[2],
    flags: b[3],
    payloadLen: ((b[4] << 24) | (b[5] << 16) | (b[6] << 8) | b[7]) >>> 0,
  };
}
