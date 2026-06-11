"use client";

import { useState } from "react";

export function PasswordField({
  value,
  onChange,
  label = "Password",
  optional = true,
  placeholder = "Leave blank to skip encryption",
}: {
  value: string;
  onChange: (v: string) => void;
  label?: string;
  optional?: boolean;
  placeholder?: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <div>
      <label className="field-label">
        <span>{label}</span>
        <span style={{ color: "var(--text-faint)", letterSpacing: 0 }}>
          {optional ? "optional · AES-256" : "required"}
        </span>
      </label>
      <div className="pw-box">
        <input
          className="pw-input"
          type={show ? "text" : "password"}
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
        />
        <button
          type="button"
          className="pw-toggle"
          onClick={() => setShow((s) => !s)}
        >
          {show ? "Hide" : "Show"}
        </button>
      </div>
    </div>
  );
}
