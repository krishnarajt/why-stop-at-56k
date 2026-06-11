"use client";

import { useRef, useState } from "react";
import { Spectrogram } from "./Spectrogram";
import { PasswordField } from "./PasswordField";
import {
  decodeFromAudio,
  DemodulateError,
  UnlockError,
  type BundledFile,
} from "@/lib/acoustic";
import { decodeWav } from "@/lib/acoustic/wav";
import { formatBytes } from "@/lib/acoustic/profiles";

type Source = "listen" | "upload";
type Phase = "idle" | "capturing" | "decoding" | "needpw" | "done" | "error";
type Unlock = (password: string) => Promise<BundledFile[]>;

/**
 * Receive side. Capture live from the mic or upload a recording, then run the
 * real demodulator (chirp sync → profile beacon → header → Goertzel detect →
 * Reed–Solomon repair). On success the recovered files are offered for
 * download; the spectrogram shows the actual captured audio.
 */
export function ReceiveLab() {
  const [source, setSource] = useState<Source>("listen");
  const [phase, setPhase] = useState<Phase>("idle");
  const [files, setFiles] = useState<BundledFile[]>([]);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [captured, setCaptured] = useState<Float32Array | null>(null);
  const [password, setPassword] = useState("");
  const [unlocking, setUnlocking] = useState(false);
  const unlockRef = useRef<Unlock | null>(null);
  const capturedRate = useRef(48000);

  const ctxRef = useRef<AudioContext | null>(null);
  const procRef = useRef<ScriptProcessorNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Float32Array[]>([]);

  const reset = () => {
    setPhase("idle");
    setFiles([]);
    setError("");
    setInfo("");
    setCaptured(null);
    setPassword("");
    unlockRef.current = null;
  };

  const runDecode = (samples: Float32Array, sr: number) => {
    setCaptured(samples);
    capturedRate.current = sr;
    setPhase("decoding");
    setError("");
    // paint the spinner before the demod burst
    setTimeout(async () => {
      try {
        const res = await decodeFromAudio(samples, sr);
        setInfo(
          `${res.profileId} profile · sync ${(res.syncScore * 100).toFixed(0)}%`
        );
        if (res.encrypted && res.unlock) {
          unlockRef.current = res.unlock;
          setPhase("needpw");
        } else {
          setFiles(res.files ?? []);
          setPhase("done");
        }
      } catch (e) {
        setError(
          e instanceof DemodulateError
            ? e.message
            : "Decode failed — the recording may be too noisy or clipped."
        );
        setPhase("error");
      }
    }, 30);
  };

  const unlock = async () => {
    if (!unlockRef.current) return;
    setUnlocking(true);
    setError("");
    try {
      const recovered = await unlockRef.current(password);
      setFiles(recovered);
      setPhase("done");
    } catch (e) {
      setError(
        e instanceof UnlockError
          ? e.message
          : "Couldn't decrypt — try a different password."
      );
    } finally {
      setUnlocking(false);
    }
  };

  const startListen = async () => {
    reset();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
      streamRef.current = stream;
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      const ctx = new Ctx();
      ctxRef.current = ctx;
      capturedRate.current = ctx.sampleRate;
      chunksRef.current = [];

      const src = ctx.createMediaStreamSource(stream);
      const proc = ctx.createScriptProcessor(4096, 1, 1);
      proc.onaudioprocess = (e) => {
        chunksRef.current.push(new Float32Array(e.inputBuffer.getChannelData(0)));
      };
      // ScriptProcessor needs a sink to fire, but routing the mic to the
      // speakers would feed back — drain it through a silent gain node.
      const mute = ctx.createGain();
      mute.gain.value = 0;
      src.connect(proc);
      proc.connect(mute);
      mute.connect(ctx.destination);
      procRef.current = proc;
      setPhase("capturing");
    } catch {
      setError("Microphone access denied or unavailable.");
      setPhase("error");
    }
  };

  const stopListen = () => {
    procRef.current?.disconnect();
    procRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    const ctx = ctxRef.current;
    const sr = capturedRate.current;
    ctxRef.current = null;
    ctx?.close();

    const chunks = chunksRef.current;
    const total = chunks.reduce((n, c) => n + c.length, 0);
    const all = new Float32Array(total);
    let off = 0;
    for (const c of chunks) {
      all.set(c, off);
      off += c.length;
    }
    chunksRef.current = [];
    if (total < sr * 0.3) {
      setError("Too short — capture at least the chirp and a few tones.");
      setPhase("error");
      return;
    }
    runDecode(all, sr);
  };

  const onUpload = async (file?: File) => {
    if (!file) return;
    reset();
    try {
      const buf = await file.arrayBuffer();
      const { samples, sampleRate } = decodeWav(buf);
      runDecode(samples, sampleRate);
    } catch {
      setError("Couldn't read that file as a WAV recording.");
      setPhase("error");
    }
  };

  const downloadFile = (f: BundledFile) => {
    const blob = new Blob([f.bytes as BlobPart], {
      type: "application/octet-stream",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = f.name;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="lab">
      <div className="panel">
        <div className="panel-head">
          <span className="panel-title">Receive · decode</span>
        </div>
        <div className="panel-stack">
          <div className="rxswitch">
            <button
              className={`rxswitch-tab${source === "listen" ? " on" : ""}`}
              onClick={() => {
                setSource("listen");
                reset();
              }}
            >
              <svg viewBox="0 0 24 24" fill="none">
                <rect x="9" y="3" width="6" height="11" rx="3" stroke="currentColor" strokeWidth="1.8" />
                <path d="M5 11a7 7 0 0014 0M12 18v3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
              Listen (mic)
            </button>
            <button
              className={`rxswitch-tab${source === "upload" ? " on" : ""}`}
              onClick={() => {
                setSource("upload");
                reset();
              }}
            >
              <svg viewBox="0 0 24 24" fill="none">
                <path d="M12 16V4m0 0L7 9m5-5l5 5M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              Upload recording
            </button>
          </div>

          {source === "listen" ? (
            <div className="listen">
              <button
                className={`listen-orb${phase === "capturing" ? " on" : ""}`}
                onClick={phase === "capturing" ? stopListen : startListen}
                disabled={phase === "decoding"}
              >
                {phase === "capturing" ? (
                  <svg viewBox="0 0 24 24" fill="currentColor">
                    <rect x="6" y="6" width="12" height="12" rx="2" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 24 24" fill="none">
                    <rect x="9" y="3" width="6" height="11" rx="3" stroke="currentColor" strokeWidth="1.8" />
                    <path d="M5 11a7 7 0 0014 0M12 18v3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                  </svg>
                )}
              </button>
              <div className="listen-label">
                {phase === "capturing"
                  ? "Listening — tap to decode"
                  : "Tap to start listening"}
              </div>
              <div className="listen-hint">
                Point this device&rsquo;s mic at the speaker playing the signal.
                When the tone stops, tap again to decode what you caught.
              </div>
            </div>
          ) : (
            <label className="filedrop" style={{ cursor: "pointer" }}>
              <svg className="filedrop-icon" viewBox="0 0 24 24" fill="none">
                <path d="M12 16V4m0 0L7 9m5-5l5 5M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <div className="filedrop-main">
                Drop a <b>.wav</b> recording or browse
              </div>
              <div className="filedrop-hint">
                A clip captured on any device — even a noisy one.
              </div>
              <input
                type="file"
                accept="audio/*,.wav"
                hidden
                onChange={(e) => onUpload(e.target.files?.[0])}
              />
            </label>
          )}

          {phase === "decoding" && (
            <div className="decode-status">
              <span className="decode-spin" />
              <span style={{ flex: 1 }}>Demodulating · syncing · repairing…</span>
            </div>
          )}

          {phase === "needpw" && (
            <div className="result" style={{ borderColor: "var(--c3)", background: "rgba(168,85,247,0.06)" }}>
              <div className="result-head" style={{ color: "var(--c3)" }}>
                <span>🔒</span> Encrypted transmission
              </div>
              <PasswordField
                value={password}
                onChange={setPassword}
                label="Decrypt password"
                optional={false}
                placeholder="Enter the sender's password"
              />
              {error && (
                <div className="note" style={{ color: "var(--danger)" }}>
                  {error}
                </div>
              )}
              <button
                className="btn wide"
                onClick={unlock}
                disabled={!password || unlocking}
              >
                {unlocking ? "Decrypting…" : "Unlock & recover"}
              </button>
              <div className="note mono">{info}</div>
            </div>
          )}

          {phase === "error" && (
            <div className="decode-status" style={{ borderColor: "var(--danger)" }}>
              <span style={{ color: "var(--danger)" }}>✕</span>
              <span style={{ flex: 1 }}>{error}</span>
              <button className="btn ghost sm" onClick={reset}>
                Retry
              </button>
            </div>
          )}

          {phase === "done" && (
            <div className="result">
              <div className="result-head">
                <span>✓</span> {files.length === 1 ? "File recovered" : `${files.length} files recovered`}
              </div>
              <div className="filelist">
                {files.map((f, i) => (
                  <div key={i} className="filerow">
                    <span className="filerow-dot" />
                    <span className="filerow-name">{f.name}</span>
                    <span className="filerow-size mono">
                      {formatBytes(f.bytes.length)}
                    </span>
                    <button
                      className="filerow-x"
                      style={{ color: "var(--signal)" }}
                      onClick={() => downloadFile(f)}
                      aria-label={`Download ${f.name}`}
                    >
                      ↓
                    </button>
                  </div>
                ))}
              </div>
              <div className="note mono">{info}</div>
              <button
                className="btn ghost sm"
                style={{ alignSelf: "flex-start" }}
                onClick={reset}
              >
                Decode another
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="panel">
        <div className="panel-head">
          <span className="panel-title">Incoming</span>
          {phase === "capturing" && (
            <span className="mono" style={{ fontSize: 12, color: "var(--c4)" }}>
              capturing
            </span>
          )}
        </div>

        <div className="stage">
          <span className="stage-tag">
            <span className="live" />
            {phase === "capturing" ? "live" : captured ? "captured" : "waterfall"}
          </span>
          <Spectrogram
            mode={phase === "capturing" ? "live" : "idle"}
            samples={phase !== "capturing" ? captured : null}
            sampleRate={capturedRate.current}
          />
          {phase === "idle" && (
            <div className="stage-empty">
              <div className="stage-empty-title">Nothing on the air</div>
              <div className="stage-empty-sub">
                Start listening or upload a recording to see the incoming tones
                resolve.
              </div>
            </div>
          )}
        </div>

        <p className="note" style={{ marginTop: 14 }}>
          The waterfall scrolls newest-on-the-right; brighter, higher bands are
          higher-frequency tones. After decoding you&rsquo;re looking at the real
          audio that was captured.
        </p>
      </div>
    </div>
  );
}
