"use client";

import { useRef, useState } from "react";
import { formatBytes } from "@/lib/acoustic/profiles";

export interface PickedFile {
  id: string;
  name: string;
  size: number;
}

export function FileDrop({
  files,
  onAdd,
  onRemove,
}: {
  files: PickedFile[];
  onAdd: (files: File[]) => void;
  onRemove: (id: string) => void;
}) {
  const [drag, setDrag] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const has = files.length > 0;

  return (
    <div>
      <div
        className={`filedrop${drag ? " drag" : ""}${has ? " has" : ""}`}
        onClick={() => !has && inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          onAdd(Array.from(e.dataTransfer.files));
        }}
      >
        {has ? (
          <div className="filelist">
            {files.map((f) => (
              <div key={f.id} className="filerow">
                <span className="filerow-dot" />
                <span className="filerow-name">{f.name}</span>
                <span className="filerow-size mono">{formatBytes(f.size)}</span>
                <button
                  className="filerow-x"
                  onClick={() => onRemove(f.id)}
                  aria-label={`Remove ${f.name}`}
                >
                  ×
                </button>
              </div>
            ))}
            <button
              className="btn ghost sm"
              style={{ alignSelf: "flex-start", marginTop: 4 }}
              onClick={() => inputRef.current?.click()}
            >
              + Add more
            </button>
          </div>
        ) : (
          <>
            <svg className="filedrop-icon" viewBox="0 0 24 24" fill="none">
              <path
                d="M12 16V4m0 0L7 9m5-5l5 5"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            </svg>
            <div className="filedrop-main">
              Drop files here or <b>browse</b>
            </div>
            <div className="filedrop-hint">
              Small files, text, keys — anything you can fit in a few seconds of
              sound.
            </div>
          </>
        )}
      </div>
      <input
        ref={inputRef}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files) onAdd(Array.from(e.target.files));
          e.target.value = "";
        }}
      />
    </div>
  );
}
