import { TopBar } from "@/components/TopBar";

export default function SiteLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="shell">
      <TopBar />
      <main style={{ flex: 1 }}>{children}</main>
      <footer className="footer">
        <div className="container footer-inner">
          <span className="mono">why-stop-at-56k</span>
          <span>
            the real ceiling: <strong>time × bandwidth × SNR</strong>
          </span>
        </div>
      </footer>
    </div>
  );
}
