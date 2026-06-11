"use client";

import { useEffect, useRef } from "react";
import { goertzelPower } from "@/lib/acoustic/goertzel";

type Mode = "idle" | "signal" | "live";

/**
 * The app's signature visual. Two render paths:
 *
 *  - real:  given `samples`, it computes an actual STFT waterfall (Goertzel per
 *           frequency band per time column) — you're literally looking at the
 *           tones the modulator produced. A position line tracks `progress`.
 *  - synth: with no samples it animates a believable scrolling waterfall, used
 *           for the idle state and the (not-yet-wired) live mic capture.
 */
export function Spectrogram({
  mode = "idle",
  bands = 48,
  samples,
  sampleRate = 48000,
  fLow = 700,
  fHigh = 4400,
  progress,
}: {
  mode?: Mode;
  bands?: number;
  samples?: Float32Array | null;
  sampleRate?: number;
  fLow?: number;
  fHigh?: number;
  progress?: number;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const gridRef = useRef<{
    grid: Float32Array;
    cols: number;
    gmax: number;
  } | null>(null);

  // --- compute the real STFT heatmap once per signal ---
  useEffect(() => {
    if (!samples || samples.length === 0) {
      gridRef.current = null;
      return;
    }
    const canvas = ref.current;
    if (!canvas) return;
    const cols = Math.min(420, Math.max(120, Math.floor(canvas.clientWidth)));
    const win = 1024;
    const freqs: number[] = [];
    for (let b = 0; b < bands; b++)
      freqs.push(fLow + ((fHigh - fLow) * b) / (bands - 1));

    const grid = new Float32Array(cols * bands);
    let gmax = 1e-9;
    for (let c = 0; c < cols; c++) {
      const center = Math.floor((c / cols) * samples.length);
      let start = center - win / 2;
      if (start < 0) start = 0;
      if (start + win > samples.length) start = Math.max(0, samples.length - win);
      const len = Math.min(win, samples.length - start);
      for (let b = 0; b < bands; b++) {
        const v = Math.sqrt(goertzelPower(samples, start, len, freqs[b], sampleRate));
        grid[c * bands + b] = v;
        if (v > gmax) gmax = v;
      }
    }
    gridRef.current = { grid, cols, gmax };
  }, [samples, sampleRate, bands, fLow, fHigh]);

  // --- paint the heatmap, revealing up to `progress` (full when idle) ---
  useEffect(() => {
    if (!samples || samples.length === 0) return;
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    const g = gridRef.current;
    if (!canvas || !ctx || !g) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = canvas.clientWidth;
    const H = canvas.clientHeight;
    if (canvas.width !== W * dpr || canvas.height !== H * dpr) {
      canvas.width = W * dpr;
      canvas.height = H * dpr;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    const { grid, cols, gmax } = g;
    const colW = W / cols;
    const bandH = H / bands;
    const reveal = progress && progress > 0 ? progress : 1;
    const revealCols = Math.ceil(cols * reveal);
    for (let c = 0; c < revealCols; c++)
      for (let b = 0; b < bands; b++) {
        const e = Math.min(1, (grid[c * bands + b] / gmax) ** 0.55);
        if (e < 0.04) continue;
        const hue = 190 + (b / bands) * 130;
        ctx.fillStyle = `hsla(${hue}, 92%, ${12 + e * 56}%, ${0.12 + e * 0.88})`;
        ctx.fillRect(c * colW, H - (b + 1) * bandH, colW + 0.6, bandH + 0.6);
      }
    if (progress !== undefined && progress > 0 && progress < 1) {
      ctx.fillStyle = "rgba(255,255,255,0.85)";
      ctx.fillRect(revealCols * colW - 1, 0, 2, H);
    }
  }, [samples, progress, bands]);

  // --- synthesized scrolling waterfall (no real samples) ---
  useEffect(() => {
    if (samples && samples.length) return;
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = canvas.clientWidth * dpr;
      canvas.height = canvas.clientHeight * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
    };
    resize();
    window.addEventListener("resize", resize);

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const colW = 4;
    let frame = 0;

    const energyAt = (band: number, f: number): number => {
      if (mode === "idle") return 0.03 + 0.03 * Math.random();
      const active = Math.floor((Math.sin(f * 0.12) * 0.5 + 0.5) * (bands - 1));
      const d = Math.abs(band - active);
      let e = 0.05 + 0.05 * Math.random() + Math.max(0, 1 - d * 0.5);
      if (band === (active + 4) % bands) e += 0.3;
      return Math.min(1, e);
    };

    const draw = () => {
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      const shift = Math.round(colW * dpr);
      const img = ctx.getImageData(shift, 0, canvas.width - shift, canvas.height);
      ctx.putImageData(img, 0, 0);
      ctx.clearRect(w - colW, 0, colW, h);
      const bandH = h / bands;
      for (let b = 0; b < bands; b++) {
        const e = energyAt(b, frame);
        const hue = 190 + ((bands - 1 - b) / bands) * 130;
        ctx.fillStyle = `hsla(${hue}, 92%, ${12 + e * 56}%, ${0.14 + e * 0.85})`;
        ctx.fillRect(w - colW, b * bandH, colW, bandH + 0.6);
      }
      frame++;
      if (!reduce) raf = requestAnimationFrame(draw);
    };
    draw();
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, [mode, bands, samples]);

  return <canvas ref={ref} className="stage-canvas" />;
}
