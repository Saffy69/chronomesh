"use client";

import { useEffect, useRef, useState } from "react";
import { SKY_TEAR_ASSETS } from "@/components/skytear/assets";
import { SkyTearCanvas } from "@/components/skytear/SkyTearCanvas";

interface SkyTearHeroProps {
  onOpenSdk: () => void;
  onJumpToControlPlane: () => void;
  onStartJudgeTour: () => void;
}

export function SkyTearHero({
  onOpenSdk,
  onJumpToControlPlane,
  onStartJudgeTour,
}: SkyTearHeroProps) {
  const [hasMoved, setHasMoved] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  const scrollToId = (id: string) => {
    setMenuOpen(false);
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <section
      id="top"
      aria-label="ChronoMesh interactive torn-sky hero"
      className="relative w-full overflow-hidden bg-[#3c8be0] bg-cover bg-center"
      style={{
        height: "clamp(440px, 46.6vw, calc(100svh - 12px))",
        minHeight: "440px",
        backgroundImage: `url("${SKY_TEAR_ASSETS.skyPlaceholder}")`,
      }}
    >
      {/* Full-bleed WebGL cursor-torn sky canvas */}
      <SkyTearCanvas
        mode="hero"
        topSrc={SKY_TEAR_ASSETS.skyFull}
        bottomSrc={SKY_TEAR_ASSETS.painting}
        handSrc={SKY_TEAR_ASSETS.hand}
        tearLifeMs={2800}
        onFirstMove={() => setHasMoved(true)}
        className="absolute inset-0"
      />

      {/* Floating Top Navigation */}
      <nav
        aria-label="Primary navigation"
        className="pointer-events-none absolute top-[16px] right-[14px] left-[14px] z-20 flex items-center justify-between gap-3"
      >
        {/* Left: Crisp white sharp-cornered brand bar + blue menu square */}
        <div ref={menuRef} className="pointer-events-auto relative">
          <div
            className="flex h-[46px] items-center justify-between bg-white pr-[3px] pl-[18px] min-[860px]:h-[52px]"
            style={{
              width: "min(344px, 56vw)",
              boxShadow: "0 10px 30px -18px rgba(10, 40, 90, 0.6)",
            }}
          >
            <a
              href="#top"
              className="flex items-center gap-2.5 text-[#14161c] no-underline"
            >
              {/* Signature quarter-arc Sky Tear logo glyph */}
              <svg
                width="17"
                height="17"
                viewBox="0 0 18 18"
                fill="none"
                aria-hidden="true"
                className="shrink-0 text-[#14161c]"
              >
                <path
                  d="M3 15V9.5C3 5.91 5.91 3 9.5 3H15"
                  stroke="currentColor"
                  strokeWidth="3.4"
                  strokeLinecap="square"
                />
              </svg>
              <span className="text-[20px] font-medium tracking-[-0.03em] text-[#14161c] min-[860px]:text-[22px]">
                ChronoMesh
              </span>
            </a>

            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-expanded={menuOpen}
              aria-label="Toggle navigation menu"
              className="st-menu-btn flex h-[40px] w-[40px] shrink-0 cursor-pointer items-center justify-center bg-[#2b8bf2] transition-colors duration-200 hover:bg-[#1f78dc] min-[860px]:h-[46px] min-[860px]:w-[46px]"
            >
              <span className="st-menu-lines" aria-hidden="true" />
            </button>
          </div>

          {/* Crisp sharp-cornered dropdown menu */}
          {menuOpen && (
            <div
              role="menu"
              className="absolute top-[calc(100%+6px)] left-0 w-full border border-[#e6e7ea] bg-white shadow-[0_24px_48px_-20px_rgba(10,30,65,0.32)]"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => scrollToId("architecture")}
                className="flex w-full items-center justify-between border-b border-[#e6e7ea] px-[18px] py-3 text-left text-[14px] font-medium text-[#14161c] transition-colors hover:bg-[#f6f7f9]"
              >
                <span>Architecture &amp; Primitives</span>
                <span className="font-mono text-[10px] uppercase tracking-wider text-[#7b7f8a]">
                  01
                </span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onJumpToControlPlane();
                }}
                className="flex w-full items-center justify-between border-b border-[#e6e7ea] px-[18px] py-3 text-left text-[14px] font-medium text-[#14161c] transition-colors hover:bg-[#f6f7f9]"
              >
                <span>Live Time-Travel Control Plane</span>
                <span className="font-mono text-[10px] uppercase tracking-wider text-[#2b8bf2]">
                  LIVE
                </span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onStartJudgeTour();
                }}
                className="flex w-full items-center justify-between border-b border-[#e6e7ea] px-[18px] py-3 text-left text-[14px] font-medium text-[#14161c] transition-colors hover:bg-[#f6f7f9]"
              >
                <span>60-Second Judge Walkthrough</span>
                <span className="font-mono text-[10px] uppercase tracking-wider text-[#7b7f8a]">
                  TOUR
                </span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenSdk();
                }}
                className="flex w-full items-center justify-between px-[18px] py-3 text-left text-[14px] font-medium text-[#14161c] transition-colors hover:bg-[#f6f7f9]"
              >
                <span>Inspect @mesh.node Python SDK</span>
                <span className="font-mono text-[10px] uppercase tracking-wider text-[#7b7f8a]">
                  PY
                </span>
              </button>
            </div>
          )}
        </div>

        {/* Right: White text link + solid blue sharp-cornered CTA */}
        <div className="pointer-events-auto flex items-center gap-[32px]">
          <button
            type="button"
            onClick={onOpenSdk}
            className="hidden cursor-pointer text-[16px] font-medium tracking-[-0.01em] text-white transition-opacity duration-200 hover:opacity-80 min-[860px]:inline-block"
            style={{ textShadow: "0 2px 12px rgba(10, 45, 95, 0.35)" }}
          >
            View SDK
          </button>

          <button
            type="button"
            onClick={onJumpToControlPlane}
            className="flex h-[46px] cursor-pointer items-center bg-[#2b8bf2] px-[22px] text-[15px] font-medium tracking-[-0.01em] text-white transition-colors duration-200 hover:bg-[#1f78dc] min-[860px]:h-[52px] min-[860px]:px-[32px] min-[860px]:text-[16px]"
          >
            Control Plane
          </button>
        </div>
      </nav>

      {/* Bottom-center subtle cue that fades out on first pointer move */}
      <div
        aria-hidden={hasMoved}
        className={`pointer-events-none absolute right-0 bottom-[18px] left-0 z-10 flex justify-center transition-opacity duration-600 ${
          hasMoved ? "opacity-0" : "opacity-90"
        }`}
      >
        <span
          className="text-[11px] font-medium uppercase tracking-[0.14em] text-white"
          style={{ textShadow: "0 1px 10px rgba(8, 30, 70, 0.45)" }}
        >
          Move to tear the sky
        </span>
      </div>
    </section>
  );
}
