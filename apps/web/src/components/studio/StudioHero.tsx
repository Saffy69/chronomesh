"use client";

import {
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Compass,
  GitBranch,
  Maximize2,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { ThemeToggle, useTheme } from "@/components/ThemeProvider";
import { TemporalRiftCanvas } from "@/components/studio/TemporalRiftCanvas";
import { CHRONOMESH_MEDIA } from "@/lib/mediaSlots";

interface StudioHeroProps {
  onOpenSdk: () => void;
  onJumpToControlPlane: () => void;
  onEnterFullscreenPlane: () => void;
  onStartJudgeTour: () => void;
}

interface CounterfactualCard {
  id: string;
  tag: string;
  title: string;
  score: string;
  latency: string;
  status: "promoted" | "pruned" | "shadow";
  angle: number;
  offsetY: number;
}

const FANNED_BRANCHES: readonly CounterfactualCard[] = [
  {
    id: "branch-a",
    tag: "FORK A · CONTEXT COMPACT",
    title: "Prune bloated memory",
    score: "P = 0.68",
    latency: "410ms",
    status: "pruned",
    angle: -9,
    offsetY: 16,
  },
  {
    id: "branch-b",
    tag: "FORK B · SCHEMA ADAPTER",
    title: "Normalize cents → USD",
    score: "P = 0.94",
    latency: "218ms",
    status: "promoted",
    angle: 0,
    offsetY: -6,
  },
  {
    id: "branch-c",
    tag: "FORK C · PROVIDER FAILOVER",
    title: "Reroute w/ backoff",
    score: "P = 0.79",
    latency: "340ms",
    status: "shadow",
    angle: 9,
    offsetY: 18,
  },
] as const;

export function StudioHero({
  onOpenSdk,
  onJumpToControlPlane,
  onEnterFullscreenPlane,
  onStartJudgeTour,
}: StudioHeroProps) {
  const { theme } = useTheme();
  const [hintHidden, setHintHidden] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [deckHovered, setDeckHovered] = useState(false);
  const [tilt, setTilt] = useState<{ rx: number; ry: number }>({
    rx: 0,
    ry: 0,
  });
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => setRevealed(true));
    return () => window.cancelAnimationFrame(id);
  }, []);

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

  const handleFirstMove = useCallback(() => {
    setHintHidden(true);
  }, []);

  const handleHeroPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / Math.max(rect.width, 1) - 0.5;
    const ny = (e.clientY - rect.top) / Math.max(rect.height, 1) - 0.5;
    setTilt({ rx: -ny * 6.5, ry: nx * 7.5 });
  };

  return (
    <section
      aria-label="ChronoMesh Autonomous Time-Travel Hero"
      onPointerMove={handleHeroPointerMove}
      onPointerLeave={() => setTilt({ rx: 0, ry: 0 })}
      className={`relative w-full overflow-hidden border border-[var(--line)] bg-[var(--surface)] select-none ${
        revealed ? "cm-in" : ""
      }`}
      style={{
        minHeight: "clamp(580px, 76vh, 780px)",
      }}
    >
      {/* Interactive WebGL Temporal Rift Layer */}
      <div className="absolute inset-0">
        <TemporalRiftCanvas
          mode="hero"
          theme={theme}
          topSlot={CHRONOMESH_MEDIA.heroSurface}
          bottomSlot={CHRONOMESH_MEDIA.heroUnderworld}
          foregroundSlot={CHRONOMESH_MEDIA.heroForeground}
          tearLifeMs={2900}
          onFirstMove={handleFirstMove}
        />
      </div>

      {/* Subtle readability gradient strictly behind left editorial typography so right rift + armillary ring shine */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            theme === "dark"
              ? "linear-gradient(95deg, rgba(8,12,24,0.84) 0%, rgba(8,12,24,0.52) 38%, rgba(8,12,24,0.0) 62%, rgba(8,12,24,0.0) 100%)"
              : "linear-gradient(95deg, rgba(250,252,255,0.88) 0%, rgba(246,249,255,0.56) 38%, rgba(244,247,255,0.0) 62%, rgba(244,247,255,0.0) 100%)",
        }}
      />

      {/* Top Editorial Masthead (Onair hairline rule + Praeto floating pill controls) */}
      <header className="relative z-20 flex items-center justify-between gap-3 border-b border-[var(--line)]/80 bg-[var(--paper)]/72 px-4 py-3 backdrop-blur-md md:px-6">
        {/* Left: Brand Emblem + Mobile Menu */}
        <div ref={menuRef} className="relative flex items-center gap-3">
          <a
            href="#top"
            className="flex items-center gap-2.5 text-[var(--ink)] no-underline"
          >
            <span className="flex h-8 w-8 items-center justify-center bg-[var(--cobalt)] text-white">
              <svg
                width="16"
                height="16"
                viewBox="0 0 18 18"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M3 15V9.5C3 5.91 5.91 3 9.5 3H15"
                  stroke="currentColor"
                  strokeWidth="2.8"
                  strokeLinecap="square"
                />
                <circle cx="13.5" cy="13.5" r="2.2" fill="currentColor" />
              </svg>
            </span>
            <span className="text-[19px] font-semibold tracking-[-0.03em] text-[var(--ink)]">
              ChronoMesh
            </span>
          </a>

          <span className="hidden border border-[var(--line)] bg-[var(--surface)] px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-[var(--mute)] lg:inline-block">
            Control Plane v1
          </span>

          {/* Mobile Menu Trigger */}
          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-expanded={menuOpen}
            aria-label="Open ChronoMesh navigation menu"
            className="cm-menu-btn flex h-9 w-9 cursor-pointer items-center justify-center border border-[var(--line)] bg-[var(--paper)] text-[var(--ink)] transition-colors hover:border-[var(--cobalt)] md:hidden"
          >
            <span className="cm-menu-lines" aria-hidden="true" />
          </button>

          {menuOpen && (
            <div className="absolute top-[calc(100%+10px)] left-0 z-30 w-64 border border-[var(--line)] bg-[var(--paper)] p-1.5 shadow-[var(--shadow-card)] md:hidden">
              {[
                {
                  label: "Architecture & Blueprint",
                  action: () => {
                    setMenuOpen(false);
                    document
                      .getElementById("architecture")
                      ?.scrollIntoView({ behavior: "smooth" });
                  },
                },
                {
                  label: "Live Control Plane",
                  action: () => {
                    setMenuOpen(false);
                    onJumpToControlPlane();
                  },
                },
                {
                  label: "Fullscreen Studio Mode",
                  action: () => {
                    setMenuOpen(false);
                    onEnterFullscreenPlane();
                  },
                },
                {
                  label: "60s Judge Guided Tour",
                  action: () => {
                    setMenuOpen(false);
                    onStartJudgeTour();
                  },
                },
                {
                  label: "@mesh.node Python SDK",
                  action: () => {
                    setMenuOpen(false);
                    onOpenSdk();
                  },
                },
              ].map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={item.action}
                  className="flex w-full cursor-pointer items-center justify-between px-3 py-2 text-left text-[13px] font-medium text-[var(--ink)] transition-colors hover:bg-[var(--surface)]"
                >
                  <span>{item.label}</span>
                  <ArrowUpRight className="h-3.5 w-3.5 text-[var(--cobalt)]" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Center: Tracked Editorial Navigation Links (Flowmead-inspired) */}
        <nav
          aria-label="Primary navigation"
          className="hidden items-center gap-6 md:flex"
        >
          <a
            href="#architecture"
            className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--body)] transition-colors hover:text-[var(--cobalt)]"
          >
            Architecture
          </a>
          <button
            type="button"
            onClick={onJumpToControlPlane}
            className="cursor-pointer font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--body)] transition-colors hover:text-[var(--cobalt)]"
          >
            Control Plane
          </button>
          <button
            type="button"
            onClick={onStartJudgeTour}
            className="cursor-pointer font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--body)] transition-colors hover:text-[var(--cobalt)]"
          >
            60s Tour
          </button>
          <button
            type="button"
            onClick={onOpenSdk}
            className="cursor-pointer font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--body)] transition-colors hover:text-[var(--cobalt)]"
          >
            @mesh.node SDK
          </button>
        </nav>

        {/* Right: Theme Toggle + Sharp Architectural Actions */}
        <div className="flex items-center gap-2.5">
          <ThemeToggle variant="nav" />

          <button
            type="button"
            onClick={onOpenSdk}
            className="hidden h-[38px] cursor-pointer items-center gap-1.5 border border-[var(--line-strong)] bg-[var(--paper)]/85 px-3.5 text-[13px] font-medium text-[var(--ink)] backdrop-blur-sm transition-all hover:border-[var(--cobalt)] hover:text-[var(--cobalt)] sm:inline-flex"
          >
            <span>SDK</span>
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onEnterFullscreenPlane}
            className="inline-flex h-[38px] cursor-pointer items-center gap-2 bg-[var(--cobalt)] px-4 text-[13px] font-medium text-white transition-colors hover:bg-[var(--cobalt-hover)]"
          >
            <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Launch Studio</span>
          </button>
        </div>
      </header>

      {/* Main Split Editorial Stage */}
      <div className="pointer-events-none relative z-10 grid min-h-[510px] grid-cols-1 items-end gap-10 px-5 pt-10 pb-14 md:px-10 lg:grid-cols-12 lg:items-center lg:py-14">
        {/* Left Column: Staggered Editorial Headline + Actions */}
        <div className="pointer-events-auto lg:col-span-7">
          {/* Praeto-inspired Pill Eyebrow Badge */}
          <div className="inline-flex items-center gap-2 rounded-full border border-[var(--cobalt-border)] bg-[var(--paper)]/90 px-3.5 py-1.5 backdrop-blur-md">
            <span className="relative flex h-2 w-2">
              <span className="cm-breaker-pulse absolute inline-flex h-full w-full rounded-full bg-[var(--emerald)]" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-[var(--emerald)]" />
            </span>
            <span className="font-mono text-[10.5px] font-medium uppercase tracking-[0.14em] text-[var(--ink)]">
              Autonomous Multi-Agent Self-Healing
            </span>
          </div>

          {/* Onair-inspired Indented Staggered Serif + Editorial Headline */}
          <h1
            className="cm-serif mt-6 text-[var(--ink)]"
            style={{
              fontSize: "clamp(44px, 5.4vw, 80px)",
              lineHeight: 0.94,
            }}
          >
            <span className="cm-line-mask">
              <span className="cm-line-inner">Rewind Failures.</span>
            </span>
            <span className="cm-line-mask pl-[0.45em]">
              <span className="cm-line-inner cm-line-delay">
                Fork{" "}
                <em className="italic text-[var(--cobalt)]">Realities.</em>
              </span>
            </span>
            <span className="cm-line-mask">
              <span className="cm-line-inner cm-line-delay-2">
                Ship Zero-Retry Agents.
              </span>
            </span>
          </h1>

          <p className="mt-5 max-w-[34em] text-[16.5px] leading-[1.55] text-[var(--body)]">
            ChronoMesh intercepts multi-agent faults mid-flight with content-addressed{" "}
            <span className="font-mono text-[14px] text-[var(--ink)]">
              SHA-256
            </span>{" "}
            checkpoints, races parallel counterfactual branches against a
            deterministic Pareto Oracle, and hot-patches inspectable YAML
            guardrails automatically.
          </p>

          {/* Primary Sharp Architectural Buttons (Flowmead geometry) */}
          <div className="mt-7 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onJumpToControlPlane}
              className="group inline-flex h-[48px] cursor-pointer items-center gap-2.5 bg-[var(--cobalt)] px-6 text-[14.5px] font-medium text-white shadow-[0_14px_30px_-14px_rgba(30,86,245,0.6)] transition-all hover:bg-[var(--cobalt-hover)]"
            >
              <span>Inspect Live Control Plane</span>
              <ArrowRight
                className="h-4 w-4 transition-transform group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </button>

            <button
              type="button"
              onClick={onEnterFullscreenPlane}
              className="inline-flex h-[48px] cursor-pointer items-center gap-2 border border-[var(--line-strong)] bg-[var(--paper)]/92 px-5 text-[14px] font-medium text-[var(--ink)] backdrop-blur-md transition-colors hover:border-[var(--cobalt)] hover:text-[var(--cobalt)]"
            >
              <Maximize2 className="h-4 w-4 text-[var(--cobalt)]" />
              <span>Fullscreen Plane</span>
            </button>

            <button
              type="button"
              onClick={onStartJudgeTour}
              className="inline-flex h-[48px] cursor-pointer items-center gap-2 border border-transparent px-3 text-[13.5px] font-medium text-[var(--body)] transition-colors hover:text-[var(--ink)]"
            >
              <Compass className="h-4 w-4 text-[var(--cobalt)]" />
              <span>60s Judge Tour</span>
            </button>
          </div>

          {/* Inline Trust / Engineering Proof Micro-Row */}
          <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-[var(--line)]/80 pt-4 font-mono text-[11px] text-[var(--mute)]">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-[var(--emerald)]" />
              Zero eval/exec policy AST
            </span>
            <span className="inline-flex items-center gap-1.5">
              <GitBranch className="h-3.5 w-3.5 text-[var(--cobalt)]" />
              Copy-on-write branching
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-[var(--amber)]" />
              4-mode live Chaos Proxy
            </span>
          </div>
        </div>

        {/* Right Column: Compact Bottom-Right Fanned Counterfactual Deck so central WebGL rift & armillary shine */}
        <div className="pointer-events-none relative hidden lg:col-span-5 lg:flex lg:h-full lg:flex-col lg:items-end lg:justify-end lg:pb-2">
          <div
            onMouseEnter={() => setDeckHovered(true)}
            onMouseLeave={() => setDeckHovered(false)}
            onClick={onJumpToControlPlane}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") onJumpToControlPlane();
            }}
            aria-label="Inspect parallel counterfactual branch results in the live Control Plane"
            className="pointer-events-auto relative h-[185px] w-full max-w-[360px] cursor-pointer"
            style={{
              perspective: "1100px",
            }}
          >
            <div
              className="relative h-full w-full transition-transform duration-300 ease-out"
              style={{
                transform: `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
                transformStyle: "preserve-3d",
              }}
            >
              {FANNED_BRANCHES.map((card, idx) => {
                const spreadAngle = deckHovered ? card.angle * 1.45 : card.angle * 0.85;
                const spreadX =
                  (idx - 1) * (deckHovered ? 92 : 64);
                const isWinner = card.status === "promoted";

                return (
                  <div
                    key={card.id}
                    className={`absolute top-1/2 left-1/2 w-[186px] border p-3 transition-all duration-500 ${
                      isWinner
                        ? "z-20 border-[var(--emerald-border)] bg-[var(--paper)]/94 shadow-[0_24px_50px_-20px_rgba(13,138,94,0.45)] backdrop-blur-md"
                        : "z-10 border-[var(--line-strong)] bg-[var(--paper)]/84 shadow-[var(--shadow-card)] backdrop-blur-md"
                    }`}
                    style={{
                      transform: `translate(-50%, -50%) translateX(${spreadX}px) translateY(${
                        deckHovered && isWinner ? -14 : card.offsetY * 0.7
                      }px) rotate(${spreadAngle}deg)`,
                      transitionTimingFunction: "var(--ease)",
                    }}
                  >
                    <div
                      className={`h-[2px] w-full mb-2 ${
                        isWinner
                          ? "bg-[var(--emerald)]"
                          : card.status === "shadow"
                            ? "bg-[var(--cobalt)]"
                            : "bg-[var(--mute)]"
                      }`}
                    />
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="truncate font-mono text-[8.5px] font-semibold uppercase tracking-[0.1em] text-[var(--mute)]">
                        {card.tag}
                      </span>
                      {isWinner && (
                        <CheckCircle2 className="h-3 w-3 shrink-0 text-[var(--emerald)]" />
                      )}
                    </div>

                    <p className="mt-1.5 text-[12.5px] font-semibold tracking-[-0.015em] text-[var(--ink)]">
                      {card.title}
                    </p>

                    <div className="mt-2 flex items-center justify-between border-t border-[var(--line)] pt-2 font-mono text-[10px] tabular-nums">
                      <span
                        className={
                          isWinner
                            ? "font-semibold text-[var(--emerald)]"
                            : "text-[var(--body)]"
                        }
                      >
                        {card.score}
                      </span>
                      <span className="text-[var(--mute)]">{card.latency}</span>
                    </div>

                    <div className="mt-1.5">
                      <span
                        className={`inline-block border px-1.5 py-0.5 font-mono text-[8.5px] font-medium uppercase tracking-wider ${
                          isWinner
                            ? "border-[var(--emerald-border)] bg-[var(--emerald-soft)] text-[var(--emerald)]"
                            : card.status === "shadow"
                              ? "border-[var(--cobalt-border)] bg-[var(--cobalt-soft)] text-[var(--cobalt)]"
                              : "border-[var(--line)] bg-[var(--surface)] text-[var(--mute)]"
                        }`}
                      >
                        {isWinner
                          ? "PROMOTED · WINNER"
                          : card.status === "shadow"
                            ? "RANK #2"
                            : "PRUNED"}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <span className="pointer-events-auto mt-1.5 border border-[var(--line)] bg-[var(--paper)]/78 px-2.5 py-0.5 font-mono text-[9.5px] uppercase tracking-[0.14em] text-[var(--body)] backdrop-blur-md">
            Hover to fan forks · Click to inspect
          </span>
        </div>
      </div>

      {/* Bottom Center Interactive Shader Hint */}
      <div
        aria-hidden={hintHidden}
        className={`pointer-events-none absolute right-0 bottom-3.5 left-0 z-10 flex justify-center transition-opacity duration-700 ${
          hintHidden ? "opacity-0" : "opacity-90"
        }`}
      >
        <span className="border border-[var(--line)] bg-[var(--paper)]/80 px-3 py-1 font-mono text-[10px] font-medium uppercase tracking-[0.16em] text-[var(--body)] backdrop-blur-md">
          Move or click canvas to tear the timeline
        </span>
      </div>
    </section>
  );
}
