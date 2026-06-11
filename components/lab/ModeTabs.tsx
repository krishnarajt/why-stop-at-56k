"use client";

export type Mode = "transmit" | "receive";

export function ModeTabs({
  mode,
  onChange,
}: {
  mode: Mode;
  onChange: (m: Mode) => void;
}) {
  return (
    <div className="modetabs">
      <button
        className={`modetab tx${mode === "transmit" ? " on" : ""}`}
        onClick={() => onChange("transmit")}
      >
        <svg viewBox="0 0 24 24" fill="none">
          <path
            d="M3 12h3l3-7 4 14 3-7h5"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        Transmit
      </button>
      <button
        className={`modetab rx${mode === "receive" ? " on" : ""}`}
        onClick={() => onChange("receive")}
      >
        <svg viewBox="0 0 24 24" fill="none">
          <rect
            x="9"
            y="3"
            width="6"
            height="11"
            rx="3"
            stroke="currentColor"
            strokeWidth="1.8"
          />
          <path
            d="M5 11a7 7 0 0014 0M12 18v3"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
        Receive
      </button>
    </div>
  );
}
