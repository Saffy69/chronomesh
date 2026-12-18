"use client";

import { useEffect, useRef, useState } from "react";
import { SKY_TEAR_ASSETS } from "@/components/skytear/assets";
import { SkyTearCanvas } from "@/components/skytear/SkyTearCanvas";

interface NightTearBandProps {
  onStartJudgeTour: () => void;
  onOpenSdk: () => void;
  onJumpToControlPlane: () => void;
}

export function NightTearBand({
  onStartJudgeTour,
  onOpenSdk,
  onJumpToControlPlane,
}: NightTearBandProps) {
  const bandRef = useRef<HTMLElement | null>(null);
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    const el = bandRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setRevealed(true);
          observer.disconnect();
        }
      },
      { threshold: 0.2 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="pt-[clamp(48px,6vw,84px)]">
      {/* Starry Night Torn-Paper CTA Band */}
      <section
        ref={bandRef}
        aria-label="Self-healing guardrails call to action"
        className={`relative mx-[var(--pad)] mb-[14px] overflow-hidden bg-[#0a1020] ${
          revealed ? "st-in" : ""
        }`}
        style={{
          height: "clamp(300px, 31vw, 460px)",
        }}
      >
        <SkyTearCanvas
          mode="split"
          topSrc={SKY_TEAR_ASSETS.skyFull}
          bottomSrc={SKY_TEAR_ASSETS.starryNight}
          split={0.6}
          tearLifeMs={3600}
          className="absolute inset-0"
        />

        {/* Subtle legibility gradient along bottom & left edges */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "linear-gradient(180deg, rgba(8,14,28,0.22) 0%, rgba(8,14,28,0.08) 45%, rgba(8,14,28,0.42) 100%)",
          }}
        />

        {/* Overlay Editorial Content */}
        <div className="pointer-events-none relative z-10 flex h-full flex-col justify-between px-[clamp(20px,2.2vw,32px)] py-[clamp(22px,3.4vw,52px)]">
          <h2
            className="st-serif text-white"
            style={{
              fontSize: "clamp(36px, 4.4vw, 64px)",
              lineHeight: 0.98,
              textShadow: "0 4px 28px rgba(6, 12, 26, 0.32)",
            }}
          >
            <span className="st-line-mask">
              <span className="st-line-inner">Turn Failures Into</span>
            </span>
            <span className="st-line-mask">
              <span className="st-line-inner st-line-delay">Guardrails</span>
            </span>
          </h2>

          <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-end">
            <p
              className="max-w-[26em] text-[16px] leading-[1.5] text-white/95 sm:text-[17px]"
              style={{ textShadow: "0 2px 16px rgba(6, 12, 26, 0.4)" }}
            >
              Every snapshot, counterfactual fork, and verified policy in one
              place, so agent failures heal themselves.
            </p>

            <button
              type="button"
              onClick={onStartJudgeTour}
              className="pointer-events-auto flex h-[48px] shrink-0 cursor-pointer items-center bg-white px-[28px] text-[15px] font-medium tracking-[-0.01em] text-[#14161c] transition-colors duration-200 hover:bg-[#2b8bf2] hover:text-white min-[860px]:h-[52px] min-[860px]:px-[32px] min-[860px]:text-[16px]"
            >
              Run 60s Judge Tour
            </button>
          </div>
        </div>
      </section>

      {/* Footer Row */}
      <footer className="flex flex-wrap items-center justify-between gap-3 px-[var(--pad)] pt-[14px] pb-[12px] text-[13.5px] text-[#7b7f8a]">
        <span>© 2026 ChronoMesh Labs</span>
        <div className="flex items-center gap-2">
          <a
            href="#architecture"
            className="text-[#7b7f8a] transition-colors hover:text-[#14161c]"
          >
            Architecture
          </a>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={onJumpToControlPlane}
            className="cursor-pointer text-[#7b7f8a] transition-colors hover:text-[#14161c]"
          >
            Control Plane
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={onOpenSdk}
            className="cursor-pointer text-[#7b7f8a] transition-colors hover:text-[#14161c]"
          >
            SDK Source
          </button>
        </div>
      </footer>
    </div>
  );
}
