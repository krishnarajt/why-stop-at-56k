/**
 * Headless codec verification — no Web Audio, no microphone.
 *
 *   1. bit-perfect: bytes → modulate → demodulate → bytes, exact, per profile
 *   2. leading noise/silence prepended → sync still locks
 *   3. Gaussian noise + a burst → Reed–Solomon repairs within budget
 *
 * Run with: npx tsx scripts/roundtrip.mts
 */
import { encodeToAudio, decodeFromAudio } from "../lib/acoustic/index.ts";
import { decodeWav, encodeWav } from "../lib/acoustic/wav.ts";
import { PROFILE_ORDER } from "../lib/acoustic/profiles.ts";

let pass = 0;
let fail = 0;
const ok = (name: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "  ✓" : "  ✗"} ${name}${extra ? ` — ${extra}` : ""}`);
  cond ? pass++ : fail++;
};
const bytesEqual = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((v, i) => v === b[i]);

function randomBytes(n: number): Uint8Array {
  const a = new Uint8Array(n);
  for (let i = 0; i < n; i++) a[i] = Math.floor(Math.random() * 256);
  return a;
}

// deterministic gaussian-ish noise
let seed = 1234567;
function rng() {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed / 0x7fffffff;
}
function gauss() {
  return (rng() + rng() + rng() + rng() - 2) / 2;
}

console.log("\n— 1. bit-perfect round-trip (no acoustic gap) —");
for (const profile of PROFILE_ORDER) {
  const payload = new TextEncoder().encode(
    `hello from why-stop-at-56k · profile=${profile} · ` + "x".repeat(120)
  );
  const enc = await encodeToAudio([{ name: "msg.txt", bytes: payload }], profile);
  const dec = await decodeFromAudio(enc.samples, enc.sampleRate);
  ok(
    `${profile.padEnd(8)} round-trips`,
    !!dec.files && bytesEqual(dec.files[0].bytes, payload) && dec.profileId === profile,
    `${enc.durationSec.toFixed(2)}s · ${enc.symbols} symbols · sync=${dec.syncScore.toFixed(2)}`
  );
}

console.log("\n— 2. WAV encode → decode + leading silence/noise —");
{
  const payload = randomBytes(64);
  const enc = await encodeToAudio([{ name: "blob.bin", bytes: payload }], "balanced");
  // round-trip through actual WAV bytes
  const wav = enc.wav();
  const { samples } = decodeWav(
    wav.buffer.slice(wav.byteOffset, wav.byteOffset + wav.byteLength)
  );
  const decWav = await decodeFromAudio(samples);
  ok("survives WAV PCM-16 quantisation", !!decWav.files && bytesEqual(decWav.files[0].bytes, payload));

  // prepend 0.4s of silence + noise, sync must still find the chirp
  const lead = Math.floor(enc.sampleRate * 0.4);
  const padded = new Float32Array(lead + enc.samples.length);
  for (let i = 0; i < lead; i++) padded[i] = gauss() * 0.05;
  padded.set(enc.samples, lead);
  const decPad = await decodeFromAudio(padded, enc.sampleRate);
  ok(
    "locks onto chirp after leading noise",
    !!decPad.files && bytesEqual(decPad.files[0].bytes, payload),
    `sync=${decPad.syncScore.toFixed(2)}`
  );
}

console.log("\n— 3. additive noise + burst, Reed–Solomon repair —");
for (const profile of PROFILE_ORDER) {
  const payload = randomBytes(96);
  const enc = await encodeToAudio([{ name: "x", bytes: payload }], profile);
  const noisy = Float32Array.from(enc.samples, (s) => s + gauss() * 0.08);
  // a short loud burst somewhere in the payload region
  const burstAt = Math.floor(noisy.length * 0.55);
  for (let i = 0; i < enc.sampleRate * 0.05; i++)
    if (burstAt + i < noisy.length) noisy[burstAt + i] += gauss() * 0.6;
  try {
    const dec = await decodeFromAudio(noisy, enc.sampleRate);
    ok(`${profile.padEnd(8)} recovers through noise+burst`, !!dec.files && bytesEqual(dec.files[0].bytes, payload));
  } catch (e) {
    ok(`${profile.padEnd(8)} recovers through noise+burst`, false, String(e));
  }
}

console.log("\n— 4. multi-file container —");
{
  const files = [
    { name: "a.txt", bytes: new TextEncoder().encode("first file") },
    { name: "key.pem", bytes: randomBytes(40) },
  ];
  const enc = await encodeToAudio(files, "robust");
  const dec = await decodeFromAudio(enc.samples, enc.sampleRate);
  ok(
    "two files round-trip with names",
    !!dec.files &&
      dec.files.length === 2 &&
      dec.files[0].name === "a.txt" &&
      bytesEqual(dec.files[1].bytes, files[1].bytes)
  );
}

console.log("\n— 5. AES-256-GCM encryption —");
{
  const secret = new TextEncoder().encode("top secret payload · " + "z".repeat(60));
  const enc = await encodeToAudio(
    [{ name: "secret.txt", bytes: secret }],
    "balanced",
    "correct horse battery staple"
  );
  const dec = await decodeFromAudio(enc.samples, enc.sampleRate);
  ok("encrypted frame comes back locked", enc.encrypted && dec.encrypted && dec.files === null);

  const unlocked = await dec.unlock!("correct horse battery staple");
  ok("right password unlocks the file", bytesEqual(unlocked[0].bytes, secret));

  let rejected = false;
  try {
    const locked = await decodeFromAudio(enc.samples, enc.sampleRate);
    await locked.unlock!("wrong password");
  } catch {
    rejected = true;
  }
  ok("wrong password is rejected", rejected);
}

console.log("\n— 6. zstd compression —");
{
  // highly compressible payload
  const text = new TextEncoder().encode("the same line\n".repeat(400));
  const enc = await encodeToAudio([{ name: "log.txt", bytes: text }], "fast");
  ok(
    "compressible payload shrinks on air",
    enc.compressed && enc.payloadBytes < enc.rawBytes,
    `${enc.rawBytes} → ${enc.payloadBytes} bytes`
  );
  const dec = await decodeFromAudio(enc.samples, enc.sampleRate);
  ok("decompresses back to the original", !!dec.files && bytesEqual(dec.files[0].bytes, text));

  // compression + encryption together
  const enc2 = await encodeToAudio([{ name: "log.txt", bytes: text }], "fast", "pw");
  const dec2 = await decodeFromAudio(enc2.samples, enc2.sampleRate);
  const out2 = await dec2.unlock!("pw");
  ok("compress + encrypt round-trips", bytesEqual(out2[0].bytes, text));
}

console.log(`\n${fail === 0 ? "✅ all" : "❌"} ${pass} passed, ${fail} failed\n`);
process.exit(fail === 0 ? 0 : 1);
