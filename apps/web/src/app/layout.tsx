import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ChronoMesh — Time-Travel Control Plane for Multi-Agent Systems",
  description:
    "Deterministic time-travel debugging, parallel counterfactual forking, verification oracles, and automated guardrail synthesis for multi-agent workflows.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Inter+Tight:wght@400;500;600&family=JetBrains+Mono:wght@400;500;600&family=Newsreader:ital,opsz,wght@0,6..72,300..500;1,6..72,300..500&display=swap"
        />
      </head>
      <body className="min-h-screen bg-[#bdbdbd] text-[#14161c] antialiased selection:bg-[#2b8bf2]/15 selection:text-[#14161c]">
        {children}
      </body>
    </html>
  );
}
