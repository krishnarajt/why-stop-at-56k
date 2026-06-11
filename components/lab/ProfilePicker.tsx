"use client";

import { PROFILE_ORDER, PROFILES, type ProfileId } from "@/lib/acoustic/profiles";

export function ProfilePicker({
  value,
  onChange,
}: {
  value: ProfileId;
  onChange: (id: ProfileId) => void;
}) {
  return (
    <div>
      <label className="field-label">
        <span>Profile</span>
        <span style={{ color: "var(--text-faint)", letterSpacing: 0 }}>
          tones vs. robustness
        </span>
      </label>
      <div className="profiles">
        {PROFILE_ORDER.map((id) => {
          const p = PROFILES[id];
          return (
            <button
              key={id}
              className={`profile${value === id ? " on" : ""}`}
              onClick={() => onChange(id)}
            >
              <div className="profile-name">{p.name}</div>
              <div className="profile-rate mono">
                {p.tones} tones · ~{p.bytesPerSec} B/s
              </div>
              <div className="profile-meta">{p.blurb}</div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
