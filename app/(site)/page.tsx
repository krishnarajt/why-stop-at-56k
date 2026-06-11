import Link from "next/link";
import { HeroWave } from "@/components/HeroWave";

const STATS = [
  { v: "1–4 kHz", k: "clean audio band" },
  { v: "16–64", k: "tones per symbol" },
  { v: "48 kHz", k: "sample rate" },
  { v: "∞", k: "real byte ceiling" },
];

const FEATURES = [
  {
    no: "01",
    t: "Modulate from scratch",
    d: "Your file is compressed, optionally encrypted, framed, and turned into a sequence of pure tones — MFSK built by hand, not a library.",
  },
  {
    no: "02",
    t: "Survives a bad recording",
    d: "A preamble chirp locks timing, calibration tones fight gain drift, and Reed–Solomon repairs the damage a room full of noise inflicts.",
  },
  {
    no: "03",
    t: "Watch the bytes climb",
    d: "A live spectrogram turns the whole transfer into something you can see — pretty enough to demo, honest enough to debug.",
  },
];

export default function Home() {
  return (
    <div className="container">
      <section className="hero">
        <div className="hero-copy">
          <span className="eyebrow mono">
            <span className="dot" />
            data-over-sound · poc
          </span>
          <h1 className="hero-title">
            Send a file across the room
            <br />
            as <span className="spectrum-text">pure sound.</span>
          </h1>
          <p className="hero-lede">
            56k was the dial-up modem&rsquo;s famous ceiling. It was never a wall
            — just a convention. Here a file becomes a tone sequence you play out
            a speaker, and a mic on the other side rebuilds it. The only real
            limit is the channel itself.
          </p>
          <div className="hero-actions">
            <Link href="/studio" className="btn">
              Open the studio <span>→</span>
            </Link>
            <a href="#how" className="btn ghost">
              How it works
            </a>
          </div>
        </div>
        <div className="hero-art" aria-hidden="true">
          <HeroWave />
        </div>
      </section>

      <section className="stats">
        {STATS.map((s) => (
          <div key={s.k} className="stat">
            <div className="stat-v mono">{s.v}</div>
            <div className="stat-k">{s.k}</div>
          </div>
        ))}
      </section>

      <section id="how" className="features">
        {FEATURES.map((f) => (
          <article key={f.t} className="feature">
            <span className="feature-no mono">{f.no}</span>
            <h3 className="feature-t">{f.t}</h3>
            <p className="feature-d">{f.d}</p>
          </article>
        ))}
      </section>
    </div>
  );
}
