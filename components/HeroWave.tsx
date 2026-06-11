"use client";

import { useEffect, useRef } from "react";

/**
 * The landing-page centerpiece: a living waveform + frequency-ladder card.
 * Pure canvas, no audio — it animates a synthesized MFSK-looking signal so the
 * page feels alive without touching the mic. Mirrors the real spectrogram a
 * transmission produces in the studio.
 */
export function HeroWave() {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduce = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    let raf = 0;
    let t = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    const draw = () => {
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      ctx.clearRect(0, 0, w, h);

      // frequency-ladder gridlines
      ctx.strokeStyle = "rgba(255,255,255,0.05)";
      ctx.lineWidth = 1;
      const rows = 7;
      for (let i = 1; i < rows; i++) {
        const y = (h / rows) * i;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }

      // climbing tone "symbols" — dots that hop between frequency rows
      const cols = 18;
      for (let c = 0; c < cols; c++) {
        const phase = t * 0.04 + c * 0.55;
        const row = Math.floor((Math.sin(phase) * 0.5 + 0.5) * (rows - 1));
        const x = (w / cols) * (c + 0.5);
        const y = (h / rows) * (row + 0.5);
        const hue = 190 + (row / rows) * 130; // cyan→magenta up the ladder
        ctx.fillStyle = `hsla(${hue}, 90%, 62%, 0.9)`;
        ctx.shadowColor = `hsla(${hue}, 90%, 62%, 0.9)`;
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.arc(x, y, 3.4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.shadowBlur = 0;

      // the waveform itself, spectrum-stroked
      const grad = ctx.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0, "#22d3ee");
      grad.addColorStop(0.4, "#6366f1");
      grad.addColorStop(0.7, "#a855f7");
      grad.addColorStop(1, "#ec4899");
      ctx.strokeStyle = grad;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      const mid = h / 2;
      for (let x = 0; x <= w; x += 2) {
        const k = x / w;
        const env = 0.5 + 0.5 * Math.sin(k * Math.PI); // fade at edges
        const y =
          mid +
          env *
            (Math.sin(k * 26 + t * 0.08) * 22 +
              Math.sin(k * 61 - t * 0.05) * 12 +
              Math.sin(k * 9 + t * 0.03) * 16);
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      if (!reduce) {
        t += 1;
        raf = requestAnimationFrame(draw);
      }
    };
    draw();

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return (
    <div
      style={{
        width: "min(100%, 460px)",
        border: "1px solid var(--line)",
        borderRadius: "var(--radius)",
        background: "linear-gradient(180deg, #05060c, #090b15)",
        overflow: "hidden",
        boxShadow: "0 30px 80px rgba(99, 102, 241, 0.22)",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "12px 16px",
          borderBottom: "1px solid var(--line)",
          fontSize: 11,
          letterSpacing: "0.12em",
          textTransform: "uppercase",
          color: "var(--text-faint)",
        }}
      >
        <span className="mono">live signal · 1–4 kHz</span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
          <span
            style={{
              width: 7,
              height: 7,
              borderRadius: 999,
              background: "var(--signal)",
              boxShadow: "0 0 9px var(--signal)",
            }}
          />
          MFSK
        </span>
      </div>
      <canvas ref={ref} style={{ display: "block", width: "100%", height: 260 }} />
    </div>
  );
}
