import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ARES SWARM | Emergency Response & Supply Chain Command Center",
  description:
    "6-agent disaster logistics command center with freshness guardrails, polygon hazard detouring, HITL safety gating, RBAC redaction, and SHA-256 audit ledger.",
};

export const viewport: Viewport = {
  colorScheme: "dark",
  themeColor: "#050912",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased dark">
      <body className="min-h-full flex flex-col bg-[#050912] text-slate-50 font-sans">
        {children}
      </body>
    </html>
  );
}
