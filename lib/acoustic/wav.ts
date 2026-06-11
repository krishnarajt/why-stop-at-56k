/**
 * Minimal mono WAV (PCM-16) read/write. Works in the browser and in Node — the
 * codec never touches the Web Audio API directly so it can be unit-tested
 * headlessly. The studio still uses Web Audio for live playback/capture, but
 * file download and decode go through here.
 */

export function encodeWav(samples: Float32Array, sampleRate: number): Uint8Array {
  const out = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const w = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) out.setUint8(off + i, s.charCodeAt(i));
  };
  w(0, "RIFF");
  out.setUint32(4, 36 + samples.length * 2, true);
  w(8, "WAVE");
  w(12, "fmt ");
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true); // PCM
  out.setUint16(22, 1, true); // mono
  out.setUint32(24, sampleRate, true);
  out.setUint32(28, sampleRate * 2, true);
  out.setUint16(32, 2, true);
  out.setUint16(34, 16, true);
  w(36, "data");
  out.setUint32(40, samples.length * 2, true);
  let off = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    out.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    off += 2;
  }
  return new Uint8Array(out.buffer);
}

export interface DecodedWav {
  samples: Float32Array;
  sampleRate: number;
}

/**
 * Parse a PCM WAV (8/16/24/32-bit int or 32-bit float), mixing any channels
 * down to mono. Tolerant of extra chunks before `data`.
 */
export function decodeWav(buf: ArrayBuffer): DecodedWav {
  const dv = new DataView(buf);
  const tag = (off: number) =>
    String.fromCharCode(
      dv.getUint8(off),
      dv.getUint8(off + 1),
      dv.getUint8(off + 2),
      dv.getUint8(off + 3)
    );
  if (tag(0) !== "RIFF" || tag(8) !== "WAVE") throw new Error("not a WAV file");

  let p = 12;
  let fmt = 1;
  let channels = 1;
  let sampleRate = 48000;
  let bits = 16;
  let dataOff = -1;
  let dataLen = 0;

  while (p + 8 <= dv.byteLength) {
    const id = tag(p);
    const size = dv.getUint32(p + 4, true);
    const body = p + 8;
    if (id === "fmt ") {
      fmt = dv.getUint16(body, true);
      channels = dv.getUint16(body + 2, true);
      sampleRate = dv.getUint32(body + 4, true);
      bits = dv.getUint16(body + 14, true);
    } else if (id === "data") {
      dataOff = body;
      dataLen = size;
    }
    p = body + size + (size & 1); // chunks are word-aligned
  }
  if (dataOff < 0) throw new Error("WAV has no data chunk");

  const bytesPerSample = bits >> 3;
  const frameBytes = bytesPerSample * channels;
  const frames = Math.floor(dataLen / frameBytes);
  const samples = new Float32Array(frames);

  for (let i = 0; i < frames; i++) {
    let acc = 0;
    for (let c = 0; c < channels; c++) {
      const off = dataOff + i * frameBytes + c * bytesPerSample;
      let v = 0;
      if (fmt === 3 && bits === 32) v = dv.getFloat32(off, true);
      else if (bits === 16) v = dv.getInt16(off, true) / 0x8000;
      else if (bits === 8) v = (dv.getUint8(off) - 128) / 128;
      else if (bits === 24) {
        const b0 = dv.getUint8(off);
        const b1 = dv.getUint8(off + 1);
        const b2 = dv.getUint8(off + 2);
        let s = b0 | (b1 << 8) | (b2 << 16);
        if (s & 0x800000) s -= 0x1000000;
        v = s / 0x800000;
      } else if (bits === 32) v = dv.getInt32(off, true) / 0x80000000;
      acc += v;
    }
    samples[i] = acc / channels;
  }
  return { samples, sampleRate };
}
