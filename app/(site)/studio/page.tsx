"use client";

import { useState } from "react";
import { ModeTabs, type Mode } from "@/components/lab/ModeTabs";
import { TransmitLab } from "@/components/lab/TransmitLab";
import { ReceiveLab } from "@/components/lab/ReceiveLab";

export default function StudioPage() {
  const [mode, setMode] = useState<Mode>("transmit");

  return (
    <div className="container">
      <div className="studio-head">
        <span className="eyebrow mono">
          <span className="dot" />
          {mode === "transmit" ? "encode → tones" : "tones → file"}
        </span>
        <h1 className="studio-title">
          The{" "}
          <span className="spectrum-text">
            {mode === "transmit" ? "transmit" : "receive"}
          </span>{" "}
          bench
        </h1>
        <p className="studio-sub">
          {mode === "transmit"
            ? "Turn a file into sound: compress, encrypt, frame, and modulate it into a tone sequence you can play out loud."
            : "Turn sound back into a file: capture it live or upload a recording, then sync, detect, and repair your way back to the bytes."}
        </p>
      </div>

      <ModeTabs mode={mode} onChange={setMode} />

      {mode === "transmit" ? <TransmitLab /> : <ReceiveLab />}
    </div>
  );
}
