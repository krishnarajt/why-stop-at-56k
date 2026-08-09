"use client";

import { useMemo, useRef, useState } from "react";
import {
  PROFILES,
  estimateSeconds,
  formatBytes,
  formatDuration,
  type ProfileId,
} from "@/lib/acoustic/profiles";
import { encodeToAudio, type EncodeResult } from "@/lib/acoustic";
import { FileDrop, type PickedFile } from "./FileDrop";
import { PasswordField } from "./PasswordField";
import { ProfilePicker } from "./ProfilePicker";
import { Spectrogram } from "./Spectrogram";

let uid = 0;

/**
 * Transmit side: file intake + options on the left, the live signal stage +
 * transport on the right. "Generate" runs the real codec (container → RS →
 * MFSK modulate) and the spectrogram shows the actual tones; Play streams the
 * exact buffer out the speaker and Download saves it as a WAV.
 *
 * Compression/encryption aren't in the pipeline yet, so those chips show as
 * pending — the codec already carries a FLAGS byte for them.
 */
export function TransmitLab() {
  const [files, setFiles] = useState<PickedFile[]>([]);
  const rawFiles = useRef<Map<string, File>>(new Map());
  const [password, setPassword] = useState("");
  const [profileId, setProfileId] = useState<ProfileId>("robust");
  const [signal, setSignal] = useState<EncodeResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);

  const audioRef = useRef<AudioContext | null>(null);
  const srcRef = useRef<AudioBufferSourceNode | null>(null);
  const rafRef = useRef<number>(0);
  const startedAt = useRef(0);

  const profile = PROFILES[profileId];
  const totalBytes = files.reduce((n, f) => n + f.size, 0);
  const estSeconds = useMemo(
    () => (totalBytes ? estimateSeconds(totalBytes, profile) : 0),
    [totalBytes, profile]
  );

  const addFiles = (fs: File[]) => {
    const picked: PickedFile[] = fs.map((f) => {
      const id = `f${uid++}`;
      rawFiles.current.set(id, f);
      return { id, name: f.name, size: f.size };
    });
    setFiles((prev) => [...prev, ...picked]);
    invalidate();
  };

  const removeFile = (id: string) => {
    rawFiles.current.delete(id);
    setFiles((prev) => prev.filter((f) => f.id !== id));
    invalidate();
  };

  const invalidate = () => {
    stop();
    setSignal(null);
  };

  const generate = async () => {
    if (!files.length) return;
    setBusy(true);
    stop();
    try {
      const bundled = await Promise.all(
        files.map(async (f) => {
          const raw = rawFiles.current.get(f.id)!;
          return { name: f.name, bytes: new Uint8Array(await raw.arrayBuffer()) };
        })
      );
      // let the spinner paint before the synchronous DSP burst
      await new Promise((r) => setTimeout(r, 0));
      try {
        setSignal(await encodeToAudio(bundled, profileId, password));
      } catch (e: any) {
        console.error("Failed to generate signal:", e);
        alert(e?.message ?? String(e));
      }
    } finally {
      setBusy(false);
    }
  };

  const stop = () => {
    if (srcRef.current) {
      try {
        srcRef.current.onended = null;
        srcRef.current.stop();
      } catch {
        /* already stopped */
      }
      srcRef.current = null;
    }
    cancelAnimationFrame(rafRef.current);
    setPlaying(false);
    setProgress(0);
  };

  const play = () => {
    if (playing) {
      stop();
      return;
    }
    if (!signal) return;
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    const ctx = (audioRef.current ??= new Ctx());
    ctx.resume();

    const buf = ctx.createBuffer(1, signal.samples.length, signal.sampleRate);
    buf.getChannelData(0).set(signal.samples);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.onended = () => stop();
    src.start();
    srcRef.current = src;
    startedAt.current = ctx.currentTime;
    setPlaying(true);

    const tick = () => {
      const p = Math.min(1, (ctx.currentTime - startedAt.current) / signal.durationSec);
      setProgress(p);
      if (p < 1) rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  const download = () => {
    if (!signal) return;
    const blob = new Blob([signal.wav() as BlobPart], { type: "audio/wav" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "why-stop-at-56k.wav";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="lab">
      <div className="panel">
        <div className="panel-head">
          <span className="panel-title">Transmit · encode</span>
        </div>
        <div className="panel-stack">
          <FileDrop files={files} onAdd={addFiles} onRemove={removeFile} />
          <PasswordField
            value={password}
            onChange={(v) => {
              setPassword(v);
              invalidate();
            }}
          />
          <ProfilePicker
            value={profileId}
            onChange={(id) => {
              setProfileId(id);
              invalidate();
            }}
          />

          {totalBytes > 0 && (
            <div className="estimate">
              <div className="estimate-cell">
                <div className="estimate-v mono">
                  {formatBytes(signal ? signal.payloadBytes : totalBytes)}
                </div>
                <div className="estimate-k">
                  {signal ? "on-air payload" : "payload"}
                </div>
              </div>
              <div className="estimate-cell">
                <div className="estimate-v mono">
                  {formatDuration(signal ? signal.durationSec : estSeconds)}
                </div>
                <div className="estimate-k">air time</div>
              </div>
              <div className="estimate-cell">
                <div className="estimate-v mono">
                  {(signal ? signal.symbols : 0).toLocaleString() || "—"}
                </div>
                <div className="estimate-k">symbols</div>
              </div>
            </div>
          )}

          <div className="chips">
            <span className={`chip${signal?.compressed ? " on" : ""}`}>
              <span className="chip-dot" /> zstd
            </span>
            <span className={`chip${password ? " on" : ""}`}>
              <span className="chip-dot" /> AES-256
            </span>
            <span className={`chip${files.length > 1 ? " on" : ""}`}>
              <span className="chip-dot" /> container
            </span>
            <span className="chip on">
              <span className="chip-dot" /> Reed–Solomon
            </span>
          </div>

          <button
            className="btn wide"
            onClick={generate}
            disabled={!files.length || busy}
          >
            {busy ? "Modulating…" : signal ? "Regenerate signal" : "Generate signal"}
          </button>
        </div>
      </div>

      <div className="panel">
        <div className="panel-head">
          <span className="panel-title">Signal</span>
          {signal && (
            <span className="mono" style={{ fontSize: 12, color: "var(--c1)" }}>
              {profile.name} · {profile.tones} tones
            </span>
          )}
        </div>

        <div className="stage">
          <span className="stage-tag">
            <span className="live" /> spectrogram
          </span>
          <Spectrogram
            samples={signal?.samples ?? null}
            sampleRate={signal?.sampleRate}
            progress={playing ? progress : 0}
          />
          {!signal && (
            <div className="stage-empty">
              <div className="stage-empty-title">No signal yet</div>
              <div className="stage-empty-sub">
                Drop a file and hit Generate to watch your bytes climb the
                frequency ladder.
              </div>
            </div>
          )}
        </div>

        {signal && (
          <div className="transport" style={{ marginTop: 18 }}>
            <button className="transport-btn" onClick={play}>
              {playing ? (
                <svg viewBox="0 0 24 24" fill="currentColor">
                  <rect x="6" y="5" width="4" height="14" rx="1" />
                  <rect x="14" y="5" width="4" height="14" rx="1" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" fill="currentColor">
                  <path d="M7 5l12 7-12 7V5z" />
                </svg>
              )}
            </button>
            <div className="transport-meta">
              <div className="transport-title">
                {playing ? "Playing…" : "Play out loud"}
              </div>
              <div className="transport-sub">
                Hold a phone near the other device&rsquo;s mic.
              </div>
              <div className="transport-track">
                <div
                  className="transport-fill"
                  style={{ width: `${progress * 100}%` }}
                />
              </div>
            </div>
            <button className="btn ghost sm" onClick={download}>
              ↓ WAV
            </button>
          </div>
        )}

        <p className="note" style={{ marginTop: 14 }}>
          This is the real signal: container → Reed–Solomon → MFSK tones for the{" "}
          {profile.name} profile. Record this playback on another device and the
          Receive tab will rebuild your file.
        </p>
      </div>
    </div>
  );
}
