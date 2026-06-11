"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BrandMark } from "./BrandMark";

export function TopBar() {
  const pathname = usePathname();
  const onStudio = pathname.startsWith("/studio");

  return (
    <header className="topbar">
      <div className="container topbar-inner">
        <Link href="/" className="brand" aria-label="why-stop-at-56k home">
          <BrandMark className="brand-mark" />
          <span>
            <span className="brand-name mono">why-stop-at-56k</span>
            <br />
            <span className="brand-sub">Acoustic Studio</span>
          </span>
        </Link>

        <nav className="tabs">
          <Link href="/" className={`tab${onStudio ? "" : " active"}`}>
            Overview
          </Link>
          <Link href="/studio" className={onStudio ? "tab active" : "tab cta"}>
            Open studio
            {!onStudio && <span className="arr">→</span>}
          </Link>
        </nav>
      </div>
    </header>
  );
}
