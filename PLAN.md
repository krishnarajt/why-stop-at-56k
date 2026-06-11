# Why Stop at 56k? — Handover Plan

Data-over-sound POC. Third in the series after **why-stop-at-64** (Base64 → text)
and **why-stop-at-2953** (QR → images). This one moves bytes through the air as
**audio**: the encoder turns a file into a tone sequence you can play out a
speaker; the decoder listens (mic or uploaded recording) and reconstructs the
file — even when the recording is bad.

We build the modulation/demodulation (the DSP) **from scratch**. That's the
interesting part and the whole point. Compression, encryption, and Reed–Solomon
are reused from the existing pipeline pattern.

---

## 1. The premise (the "why stop" hook)

Each project takes an established standard's ceiling and blows past it:

- **64** — Base64's alphabet. The limit is *symbols a text channel won't mangle*.
- **2953** — QR v40-L byte mode. The limit is *area a camera can resolve*.ls
- **56k** — the dial-up modem (and the iconic handshake screech). The limit
  people remember for "data as sound." The honest, deeper limit for *our*
  channel is **Shannon: capacity = bandwidth × log₂(1 + SNR)** — time and a
  noisy mic, not an alphabet or a grid.

So the punchline of the series: each medium has a different thing that "stops"
you, and in all three cases the standard's number is a convention, not a wall.
(Alternative name if 56k feels off: **why-stop-at-16**, after DTMF touch-tone's
16 symbols. 56k is the recommendation.)

---

## 2. Goals / non-goals

**Goals**
- Browser-only POC, no backend. Everything runs client-side like the other two.
- **Encode (Transmit):** upload file(s) → zstd compress → optional AES-256-GCM
  encrypt → frame + Reed–Solomon → modulate to tones → play live and/or download
  a `.wav`.
- **Decode (Receive):** record via mic *or* upload a `.wav`/recording →
  demodulate → de-FEC → decrypt → decompress → download the original file.
- Survive a **bad recording**: phone speaker → laptop mic across a room, with
  noise, volume drift, and mild reverb.
- A spectrogram visualizer that's both pretty and a real debugging tool.

**Non-goals (for the POC)**
- Not a robust real-world protocol; no claims of beating ggwave/modems.
- No ultrasonic/near-ultrasonic mode in v1 (audible 1–4 kHz only — see §5).
- No huge payloads. The data rate is slow by design; this is for small files /
  text / keys, not videos.
- Not implementing zstd or AES by hand — those are reused (see §4).

---

## 3. Tech stack (match the existing two)

- **Next.js 16** (App Router) + **React 19** + **TypeScript** + **Tailwind v4**.
- **Web Audio API** for playback (`AudioContext`, `OscillatorNode`/buffer
  sources) and capture (`getUserMedia` + `AnalyserNode` / `ScriptProcessor` or
  an `AudioWorklet` for sample access).
- **Web Crypto API** for AES-256-GCM (no dependency, same as the others).
- **@bokuweb/zstd-wasm** for compression, lazy-loaded (same as the others).
- Dark theme, zinc-950 background, to stay visually in the family.

Dev server on its own port (2953 uses 9440) — propose `-p 5656` to match the name.

---

## 4. Reused pipeline (parity with why-stop-at-2953)

Mirror `lib/pipeline/` from 2953 so encode/decode share the front half:

- `lib/pipeline/compression.ts` — zstd level 19 via WASM, lazy-loaded.
- `lib/pipeline/encryption.ts` — AES-256-GCM, PBKDF2 key derivation from
  password + random salt.
- `lib/pipeline/container.ts` — multi-file bundling into one binary blob.
- `lib/pipeline/index.ts` — orchestration + a **FLAGS byte** (bit: compressed,
  bit: encrypted, bit: multi-file container) carried in the frame header so the
  decoder knows what to undo.

The acoustic codec is just a new "transport" that takes the pipeline's output
bytes and turns them into sound (and back), exactly like `lib/qr/` and
`lib/screenshot/` are transports in 2953.

---

## 5. The acoustic codec — the part we build

### 5.1 Channel reality (drives every choice)
- Cheap mic/speaker usable band ≈ **300 Hz – 8 kHz**, *clean* band ≈ **1–4 kHz**.
- Below ~150 Hz: mains hum (50/60 Hz + harmonics), rumble. Avoid.
- Above ~15 kHz: cheap hardware rolls off. Avoid for v1.
- Amplitude drifts with distance/echo → **encode in *which* frequency is
  present, not how loud** (this is why we use FSK, not amplitude keying).

### 5.2 Why 1–4 kHz, and "why not just add more frequencies for more bits?"
This is the core design question. Short answer: **you can add tones, but each
extra bit per symbol costs you symbol time or robustness — there's a sweet spot,
same flavor of limit as 64 and 2953.**

MFSK with M = 2^k tones encodes k bits per symbol. Two coupled constraints:

1. **Frequency resolution.** To tell tones apart, spacing Δf must be at least
   ~1/T where T is the symbol duration (the FFT/Goertzel bin width is 1/T). On a
   noisy, reverberant mic you want Δf comfortably larger — call it 2–3× that.
2. **Fixed clean bandwidth.** ~3000 Hz (1–4 kHz). Number of usable tone slots ≈
   B / Δf.

Worked example, T = 50 ms → bin ≈ 20 Hz, safe spacing ≈ 60 Hz →
3000 / 60 ≈ **50 slots**. So:
- 16 tones (4 bits) — very safe.
- 32 tones (5 bits) — fine.
- 64 tones (6 bits) — marginal; spacing gets tight and bad recordings smear
  adjacent tones together.

Going 16 → 64 tones is **+50% bits per symbol** but needs either 4× finer
spacing (fragile on a bad mic) **or** 4× longer symbols (which cancels the
speed gain). That trade — throughput rises slowly with M while error-robustness
drops fast — is the classic MFSK result and is *why you stop adding tones*.
We expose it as a user choice (profiles) instead of hard-coding it.

### 5.3 Profiles (analogous to QR error-correction levels)
| Profile  | Tones | bits/sym | T (sym) | ~raw rate | use |
|----------|-------|----------|---------|-----------|-----|
| Robust   | 16    | 4        | 80 ms   | ~6 B/s    | bad recordings, the demo default |
| Balanced | 32    | 5        | 50 ms   | ~12 B/s   | decent room |
| Fast     | 64    | 6        | 40 ms   | ~19 B/s   | clean / wired-ish |

Rates are pre-FEC and pre-overhead; tune empirically. Profile is stored in the
header so the decoder self-configures.

### 5.4 Frame format (on-air layout)
1. **Preamble chirp** — a linear sweep (e.g. 1→4 kHz over ~150 ms). The decoder
   cross-correlates against it to find the start and lock symbol timing. This is
   what makes leading silence/noise in a bad recording survivable.
2. **Calibration tones** — a couple of known tones so the decoder can measure
   per-frequency channel gain and set detection thresholds.
3. **Header** (FEC-protected, fixed size): magic bytes, format version, profile
   id, FLAGS byte (compressed/encrypted/container), payload length, and crypto
   params (salt + IV/nonce) when encrypted.
4. **Payload** — pipeline bytes, Reed–Solomon encoded + interleaved.
5. **Tail marker** — known end tone so the decoder knows it's done.

Tone generation uses a **raised-cosine envelope** on each symbol to avoid clicks
and spectral splatter between tones.

### 5.5 Modulation (encode)
- Sample rate 48 kHz. For each k-bit symbol, pick its tone from the profile's
  frequency table; synthesize T ms of that sine with ramped envelope.
- Concatenate preamble + calibration + header + payload + tail into a Float32
  buffer → render to a 16-bit PCM **WAV** for download, and feed the same buffer
  to an `AudioBufferSourceNode` for live playback.

### 5.6 Demodulation (decode)
- Get samples from an uploaded WAV (decode via `AudioContext.decodeAudioData`)
  or live mic (AudioWorklet capturing raw frames).
- **Sync:** sliding cross-correlation with the known preamble chirp → start
  offset + samples-per-symbol estimate.
- **Detect:** per symbol window, run **Goertzel** at each candidate frequency
  (cheaper than full FFT when the tone set is known) → pick the max-energy bin →
  recover k bits. Calibration gains normalize the bins.
- Reassemble bytes → de-interleave → Reed–Solomon decode (repairs bit flips and
  burst errors) → hand to the pipeline to decrypt/decompress/unbundle.

### 5.7 Forward error correction (from scratch)
- **Reed–Solomon over GF(256)**, reusing the `gf256.ts` approach already in
  2953's `lib/screenshot/`. Multi-block with configurable parity.
- **Interleaving** across symbols so a short noise burst spreads its damage
  across many RS blocks instead of destroying one — the audio analog of QR
  scattering its error-correction codewords.

---

## 6. UI / UX (in the family style)
Two tabs, like the others' Encode/Decode split:

- **Transmit:** drag-drop file(s) → options (password, profile) → "Generate" →
  shows estimated duration + a **spectrogram preview** of the signal → Play
  button (with a "hold phone near the other device" hint) + Download `.wav`.
- **Receive:** "Listen" (mic, live spectrogram + progress as symbols lock in) or
  upload a recording → decode → password prompt if the FLAGS byte says encrypted
  → download recovered file (auto-zip if multi-file, matching 2953).
- **Spectrogram canvas** is the signature visual: you literally watch the bytes
  climb the frequency ladder. Doubles as the debugging view.

---

## 7. Capacity — the series "limit" answer
There's no fixed byte cap like 2953. The ceiling is **time × clean bandwidth ×
SNR** (Shannon). Practically the POC caps payload by max transmission time
(e.g. refuse > ~60 s of audio) and shows the user "this file = N seconds at
profile X." That *is* the lesson: the wall isn't a magic number, it's the
channel — which is exactly why we didn't stop at 64, at 2953, or at 56k.

---

## 8. Proposed module layout
```
app/(site)/page.tsx            landing + the "why stop at 56k" writeup
app/(site)/studio/page.tsx     the transmit/receive lab
components/lab/                ModeTabs, FileDrop, PasswordField, ProfilePicker,
                               TransmitLab, ReceiveLab, Spectrogram
lib/pipeline/                  compression.ts, encryption.ts, container.ts,
                               index.ts   (ported from why-stop-at-2953)
lib/acoustic/
  profiles.ts                  tone tables + symbol timing per profile
  frame.ts                     header/preamble/tail layout + (de)serialization
  modulate.ts                  bits → Float32 audio (envelopes, WAV writer)
  demodulate.ts                audio → bits (preamble sync, Goertzel, slicing)
  goertzel.ts                  single-bin detector
  reed-solomon.ts              GF(256) RS encode/decode + interleaving
  wav.ts                       WAV read/write helpers
  index.ts                     encodeToAudio() / decodeFromAudio() public API
```

---

## 9. Build order (milestones)
1. Scaffold Next.js 16 app, port the `lib/pipeline/` trio, confirm
   compress→encrypt→decompress round-trips in a unit test.
2. `profiles.ts` + `modulate.ts`: bytes → WAV. Listen to it; eyeball the
   spectrogram.
3. `goertzel.ts` + `demodulate.ts`: **file → WAV → file** round-trip with *no
   acoustic gap* (decode the generated buffer directly). Must be bit-perfect
   before going near a microphone.
4. Add preamble sync + calibration; verify round-trip survives leading
   silence/noise prepended to the buffer.
5. Reed–Solomon + interleaving; verify recovery after injecting random bit flips
   and a burst.
6. **Real acoustic loop:** play from one device, record on another, decode.
   Tune Δf, T, RS parity, thresholds until the Robust profile is reliable.
7. UI polish: spectrogram, live mic decode with progress, profile picker,
   multi-file zip, password prompt.
8. README in the series' voice; CLAUDE.md/AGENTS.md.

Each milestone is independently demoable — stop-and-show friendly.

---

## 10. Open decisions (sensible defaults chosen; flag if you disagree)
- **Compression:** default **zstd-wasm** for parity with the other two. (Native
  `CompressionStream` gzip is the zero-dependency alternative if we want "truly
  no library," but it breaks parity.)
- **Mic sample access:** default **AudioWorklet** (ScriptProcessor is
  deprecated). Slightly more setup, future-proof.
- **Name/port:** `why-stop-at-56k`, dev port 5656.
- **Detector:** Goertzel per known tone (not full FFT) — chosen for speed and
  because our tone set is fixed.

## 11. Risks / things that will fight us
- **Mic/speaker AGC** (auto gain control) on phones distorts levels → lean on
  frequency-presence detection + calibration, not amplitude.
- **Reverb / multipath** smears symbol edges → guard time between symbols and
  generous Δf in the Robust profile.
- **Clock drift** between the two devices' sample clocks → re-estimate
  samples-per-symbol from the preamble; consider periodic re-sync tones for long
  payloads.
- **Browser autoplay/mic permission** gates → require a user gesture to start;
  handle permission denial gracefully.
- **Spectral splatter / clicks** from hard tone edges → raised-cosine envelopes
  (already planned).

---

## 12. Testing
- Unit: pipeline round-trip; RS corrects up to its parity; frame
  (de)serialization.
- Integration (no acoustics): bytes → modulate → demodulate → bytes, bit-exact.
- Robustness: inject Gaussian noise, gain drift, random offset, burst errors;
  assert recovery within RS budget.
- Manual acoustic matrix: phone↔laptop, laptop↔laptop, across-room, with
  background noise, per profile. Record pass/fail to pick the demo default.
