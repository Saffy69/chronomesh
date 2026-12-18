"use client";

import { ArrowRight, Maximize2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTheme } from "@/components/ThemeProvider";
import { TemporalRiftCanvas } from "@/components/studio/TemporalRiftCanvas";
import { CHRONOMESH_MEDIA } from "@/lib/mediaSlots";

interface TemporalRiftFooterProps {
  onStartJudgeTour: () => void;
  onEnterFullscreenPlane: () => void;
  onOpenSdk: () => void;
  onJumpToControlPlane: () => void;
}

export function TemporalRiftFooter({
  onStartJudgeTour,
  onEnterFullscreenPlane,
  onOpenSdk,
  onJumpToControlPlane,
}: TemporalRiftFooterProps) {
  const { theme } = useTheme();
  const bandRef = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = bandRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.18 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="mt-[clamp(44px,5.5vw,76px)]">
      {/* Slanted Temporal Rift Split Band */}
      <div
        ref={bandRef}
        className={`relative w-full overflow-hidden border border-[var(--line)] bg-[#070d24] select-none ${
          visible ? "cm-in" : ""
        }`}
        style={{ height: "clamp(310px, 31vw, 450px)" }}
      >
        <div className="absolute inset-0">
          <TemporalRiftCanvas
            mode="split"
            theme={theme}
            topSlot={CHRONOMESH_MEDIA.riftBefore}
            bottomSlot={CHRONOMESH_MEDIA.riftAfter}
            split={0.56}
            tearLifeMs={3600}
          />
        </div>

        {/* Contrast scrim for crisp legibility in both Light and Dark */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "linear-gradient(105deg, rgba(6,11,28,0.74) 0%, rgba(6,11,28,0.44) 48%, rgba(6,11,28,0.58) 100%)",
          }}
        />

        {/* Overlay Content */}
        <div className="pointer-events-none relative z-10 flex h-full flex-col justify-between p-[clamp(22px,3.2vw,48px)]">
          <div className="flex items-start justify-between gap-4">
            <h2
              className="cm-serif text-white"
              style={{
                fontSize: "clamp(34px, 4.3vw, 62px)",
                lineHeight: 0.96,
              }}
            >
              <span className="cm-line-mask">
                <span className="cm-line-inner">Turn Failures Into</span>
              </span>
              <span className="cm-line-mask">
                <span className="cm-line-inner cm-line-delay">
                  Permanent Guardrails
                </span>
              </span>
            </h2>

            <span className="hidden border border-white/25 bg-white/10 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-white/90 backdrop-blur-sm md:inline-block">
              Move cursor to tear chaos → immunity
            </span>
          </div>

          <div className="flex flex-col items-start justify-between gap-5 sm:flex-row sm:items-end">
            <p className="max-w-[28em] text-[15.5px] leading-[1.5] text-white/88">
              Every snapshot, circuit-breaker trip, counterfactual fork, and
              synthesized YAML guardrail in one deterministic control plane.
            </p>

            <div className="pointer-events-auto flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={onEnterFullscreenPlane}
                className="inline-flex h-[48px] cursor-pointer items-center gap-2 border border-white/35 bg-white/12 px-5 text-[14px] font-medium text-white backdrop-blur-md transition-colors hover:bg-white hover:text-[#0b101e]"
              >
                <Maximize2 className="h-4 w-4" aria-hidden="true" />
                <span>Fullscreen Plane</span>
              </button>

              <button
                type="button"
                onClick={onStartJudgeTour}
                className="inline-flex h-[48px] cursor-pointer items-center gap-2 bg-white px-6 text-[14.5px] font-medium text-[#0b101e] transition-colors hover:bg-[var(--cobalt)] hover:text-white"
              >
                <span>Run 60s Judge Tour</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Minimal Architectural Footer */}
      <footer className="flex flex-wrap items-center justify-between gap-3 px-[var(--pad)] pt-5 pb-4 text-[13px] text-[var(--mute)]">
        <span className="font-mono text-[12px]">
          © 2026 ChronoMesh Labs · Autonomous Time-Travel Control Plane
        </span>
        <div className="flex items-center gap-2.5 font-mono text-[12px]">
          <button
            type="button"
            onClick={onJumpToControlPlane}
            className="cursor-pointer transition-colors hover:text-[var(--ink)]"
          >
            Control Plane
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={onOpenSdk}
            className="cursor-pointer transition-colors hover:text-[var(--ink)]"
          >
            @mesh.node SDK
          </button>
          <span aria-hidden="true">·</span>
          <a
            href="#architecture"
            className="transition-colors hover:text-[var(--ink)]"
          >
            Architecture
          </a>
        </div>
      </footer>
    </div>
  );
}
