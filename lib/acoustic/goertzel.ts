/**
 * Goertzel single-bin power detector. For a fixed, known tone set this is much
 * cheaper than a full FFT: O(N) per frequency, no buffer allocation. Returns
 * the squared magnitude of the signal's energy at `freq` over the window
 * [start, start+len).
 */
export function goertzelPower(
  samples: Float32Array,
  start: number,
  len: number,
  freq: number,
  sampleRate: number
): number {
  const k = Math.round((len * freq) / sampleRate);
  const w = (2 * Math.PI * k) / len;
  const coeff = 2 * Math.cos(w);
  let s0 = 0;
  let s1 = 0;
  let s2 = 0;
  const end = start + len;
  for (let i = start; i < end; i++) {
    s0 = samples[i] + coeff * s1 - s2;
    s2 = s1;
    s1 = s0;
  }
  return s1 * s1 + s2 * s2 - coeff * s1 * s2;
}

/**
 * Powers at every candidate frequency over one window, returned as a Float64
 * array aligned with `freqs`. The caller picks the argmax to recover a symbol.
 */
export function goertzelBank(
  samples: Float32Array,
  start: number,
  len: number,
  freqs: number[],
  sampleRate: number
): Float64Array {
  const out = new Float64Array(freqs.length);
  for (let i = 0; i < freqs.length; i++)
    out[i] = goertzelPower(samples, start, len, freqs[i], sampleRate);
  return out;
}
