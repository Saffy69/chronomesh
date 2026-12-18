"use client";

import {
  Activity,
  Cpu,
  FileCode2,
  GitBranch,
  History,
  Layers,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
  Zap,
} from "lucide-react";
import { useEffect, useRef, useState, type ComponentType } from "react";
import { CHRONOMESH_MEDIA } from "@/lib/mediaSlots";

interface FeatureItem {
  label: string;
  description: string;
  icon: ComponentType<{ className?: string }>;
}

interface PillarTab {
  id: string;
  label: string;
  heading: string;
  paragraph: string;
  items: readonly [FeatureItem, FeatureItem, FeatureItem, FeatureItem];
  chartTag: string;
  bars: readonly [number, number, number, number, number, number, number];
  highlightIndex: number;
  guideHeightPct: number;
  blueprintTag: string;
  pipelineSteps: readonly [string, string, string];
}

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
const AUTO_ADVANCE_MS = 4800;

const TABS: readonly PillarTab[] = [
  {
    id: "timetravel",
    label: "Time-Travel",
    heading: "Rewind any agent state to the exact millisecond",
    paragraph:
      "Every node execution emits an immutable SHA-256 checkpoint with copy-on-write branching, letting engineers inspect diffs and replay clean state instantly.",
    items: [
      {
        label: "SHA-256 Snapshots",
        description: "Content-addressed immutable DAG state",
        icon: History,
      },
      {
        label: "Copy-on-Write",
        description: "Zero-mutation parallel timeline forks",
        icon: GitBranch,
      },
      {
        label: "Live State Diffs",
        description: "Key-level JSON mutation inspection",
        icon: Layers,
      },
      {
        label: "Manual Re-Fork",
        description: "Edit state JSON and branch live",
        icon: Terminal,
      },
    ],
    chartTag: "Snapshots / s",
    bars: [22, 54, 72, 100, 76, 58, 62],
    highlightIndex: 3,
    guideHeightPct: 60,
    blueprintTag: "CHECKPOINT_GRAPH // SHA-256",
    pipelineSteps: ["Capture", "Hash", "Rewind"],
  },
  {
    id: "chaos",
    label: "Chaos & Forks",
    heading: "Race counterfactual fixes before users notice",
    paragraph:
      "Deterministic Circuit Breakers halt schema drift, 429 storms, and idempotency races mid-flight, launching parallel asyncio recovery branches automatically.",
    items: [
      {
        label: "Circuit Breakers",
        description: "Catch invariant failures deterministically",
        icon: ShieldAlert,
      },
      {
        label: "4-Mode Chaos Proxy",
        description: "Schema, 429, poison, and race faults",
        icon: Zap,
      },
      {
        label: "Parallel Forks",
        description: "3 recovery strategies raced concurrently",
        icon: Cpu,
      },
      {
        label: "SSE Live Stream",
        description: "Real-time DAG telemetry over HTTP",
        icon: Activity,
      },
    ],
    chartTag: "Forks healed",
    bars: [40, 50, 64, 74, 96, 36, 28],
    highlightIndex: 4,
    guideHeightPct: 40,
    blueprintTag: "CHAOS_PROXY // 4-FAULT ENGINE",
    pipelineSteps: ["Intercept", "Branch ×3", "Race"],
  },
  {
    id: "oracle",
    label: "Oracle",
    heading: "Score every branch with deterministic rigor",
    paragraph:
      "Never trust LLM-as-sole-judge. Our Verification Oracle evaluates schema contracts, tool invariants, and Pareto latency-cost frontiers before promoting a winner.",
    items: [
      {
        label: "Pareto Scoring",
        description: "Jointly optimize validity, latency, cost",
        icon: Scale,
      },
      {
        label: "Hard Invariants",
        description: "Strict Pydantic schema & unit checks",
        icon: ShieldCheck,
      },
      {
        label: "Branch Pruning",
        description: "Auto-discard sub-optimal candidates",
        icon: Sparkles,
      },
      {
        label: "Audit Scorecards",
        description: "Full reproducible scoring breakdown",
        icon: FileCode2,
      },
    ],
    chartTag: "Pareto score",
    bars: [34, 48, 60, 88, 74, 94, 68],
    highlightIndex: 5,
    guideHeightPct: 52,
    blueprintTag: "VERIFICATION_ORACLE // PARETO",
    pipelineSteps: ["Validate", "Rank", "Promote"],
  },
  {
    id: "guardrails",
    label: "Guardrails",
    heading: "Promote winning fixes into permanent immunity",
    paragraph:
      "Once a counterfactual fork wins, ChronoMesh synthesizes a structured YAML guardrail policy and pytest fixture so Run #2 completes with zero retries.",
    items: [
      {
        label: "YAML Policy AST",
        description: "Zero eval/exec inspectable rules",
        icon: FileCode2,
      },
      {
        label: "Hot-Patch Toggle",
        description: "Enable or disable policies live",
        icon: ShieldCheck,
      },
      {
        label: "Pytest Export",
        description: "1-click CI regression test fixtures",
        icon: Terminal,
      },
      {
        label: "0-Retry Proof",
        description: "Verified latency & token savings",
        icon: Sparkles,
      },
    ],
    chartTag: "Retries saved",
    bars: [52, 94, 66, 60, 78, 42, 48],
    highlightIndex: 1,
    guideHeightPct: 32,
    blueprintTag: "GUARDRAIL_SYNTH // ZERO-RETRY",
    pipelineSteps: ["Synthesize", "Hot-Patch", "Verify"],
  },
] as const;

export function BlueprintBento() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const [visible, setVisible] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [displayIndex, setDisplayIndex] = useState(0);
  const [swapping, setSwapping] = useState(false);
  const [autoAdvance, setAutoAdvance] = useState(true);
  const [barHovered, setBarHovered] = useState(false);
  const [progress, setProgress] = useState(0);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, dx: 0, dy: 0 });

  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.12 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (activeIndex === displayIndex) return;
    setSwapping(true);
    const swapTimer = window.setTimeout(() => {
      setDisplayIndex(activeIndex);
      setSwapping(false);
    }, 180);
    return () => window.clearTimeout(swapTimer);
  }, [activeIndex, displayIndex]);

  useEffect(() => {
    if (!visible || !autoAdvance || barHovered) return;
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    if (reduced) return;

    let rafId = 0;
    let lastNow = performance.now();
    let elapsed = progress * AUTO_ADVANCE_MS;

    const tick = (now: number) => {
      elapsed += now - lastNow;
      lastNow = now;
      if (elapsed >= AUTO_ADVANCE_MS) {
        setProgress(0);
        setActiveIndex((prev) => (prev + 1) % TABS.length);
        return;
      }
      setProgress(elapsed / AUTO_ADVANCE_MS);
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [visible, autoAdvance, barHovered, activeIndex, progress]);

  const handleSelectTab = (idx: number) => {
    setAutoAdvance(false);
    setProgress(0);
    setActiveIndex(idx);
  };

  const handleStageMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / Math.max(rect.width, 1) - 0.5;
    const ny = (e.clientY - rect.top) / Math.max(rect.height, 1) - 0.5;
    setTilt({
      rx: -ny * 7,
      ry: nx * 8,
      dx: nx * 14,
      dy: ny * 10,
    });
  };

  const tab = (TABS[displayIndex] ?? TABS[0]) as PillarTab;
  const chartTab = (TABS[activeIndex] ?? TABS[0]) as PillarTab;
  const media = CHRONOMESH_MEDIA.architectureEditorial;

  return (
    <section
      id="architecture"
      ref={sectionRef}
      aria-label="ChronoMesh Architecture Blueprint"
      className={`px-[var(--pad)] pt-[clamp(64px,8.5vw,124px)] pb-[clamp(56px,7vw,96px)] ${
        visible ? "cm-in" : ""
      }`}
    >
      <div className="mx-auto grid max-w-[1380px] grid-cols-1 gap-10 lg:grid-cols-[1.15fr_0.95fr] lg:items-stretch lg:gap-12">
        {/* Left Column: Tab Bar + Editorial Copy + 2x2 Architectural Grid */}
        <div className="flex flex-col justify-between">
          <div>
            {/* Solid Cobalt 4-Tab Bar with Sliding Slab + Progress Bar */}
            <div
              role="tablist"
              aria-label="ChronoMesh core architecture pillars"
              onMouseEnter={() => setBarHovered(true)}
              onMouseLeave={() => setBarHovered(false)}
              className="cm-rise relative grid h-[52px] w-full max-w-[580px] grid-cols-4 bg-[var(--cobalt)] p-[5px]"
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-[5px] bottom-[5px] left-[5px] bg-[var(--paper)] transition-transform duration-[550ms]"
                style={{
                  width: "calc((100% - 10px) / 4)",
                  transform: `translateX(${activeIndex * 100}%)`,
                  transitionTimingFunction: "var(--ease)",
                }}
              />
              {TABS.map((item, idx) => {
                const isActive = idx === activeIndex;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => handleSelectTab(idx)}
                    className={`relative z-10 flex cursor-pointer items-center justify-center px-1 text-[13.5px] font-medium transition-colors duration-300 ${
                      isActive
                        ? "text-[var(--ink)]"
                        : "text-white/92 hover:text-white"
                    }`}
                  >
                    <span className="truncate">{item.label}</span>
                    {isActive && autoAdvance && (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute right-[8px] bottom-[3px] left-[8px] h-[2px] origin-left bg-[var(--cobalt)]/35"
                      >
                        <span
                          className="block h-full bg-[var(--cobalt)]"
                          style={{
                            transform: `scaleX(${Math.max(0.02, Math.min(1, progress))})`,
                            transformOrigin: "left",
                          }}
                        />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Swapping Editorial Serif Heading + Paragraph */}
            <div
              className="cm-rise mt-[clamp(30px,3.6vw,48px)]"
              style={{ transitionDelay: "70ms" }}
            >
              <div
                className="transition-all duration-300"
                style={{
                  transitionTimingFunction: "var(--ease)",
                  opacity: swapping ? 0 : 1,
                  transform: swapping ? "translateY(12px)" : "translateY(0)",
                  filter: swapping ? "blur(5px)" : "blur(0px)",
                }}
              >
                <h2
                  className="cm-serif max-w-[11em] text-[var(--ink)]"
                  style={{
                    fontSize: "clamp(34px, 3.6vw, 54px)",
                    lineHeight: 1.01,
                  }}
                >
                  {tab.heading}
                </h2>
                <p className="mt-4 max-w-[30em] text-[16.5px] leading-[1.55] text-[var(--body)]">
                  {tab.paragraph}
                </p>
              </div>
            </div>
          </div>

          {/* 2x2 Feature Items */}
          <div
            className="cm-rise mt-10 grid grid-cols-1 gap-x-8 gap-y-6 border-t border-[var(--line)] pt-7 sm:grid-cols-2"
            style={{ transitionDelay: "130ms" }}
          >
            {tab.items.map((feat) => {
              const Icon = feat.icon;
              return (
                <div
                  key={feat.label}
                  className="flex items-start gap-3 transition-opacity duration-300"
                  style={{ opacity: swapping ? 0 : 1 }}
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center border border-[var(--cobalt-border)] bg-[var(--cobalt-soft)] text-[var(--cobalt)]">
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[15.5px] font-medium tracking-[-0.01em] text-[var(--ink)]">
                      {feat.label}
                    </div>
                    <div className="mt-0.5 text-[13.5px] text-[var(--mute)]">
                      {feat.description}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right Column: Flowmead Deep-Blueprint Orbital Card + Floating 3D Glass Telemetry Chart */}
        <div
          className="cm-rise relative min-h-[420px] overflow-hidden border border-[var(--line)] bg-[var(--blueprint)] text-white lg:min-h-[540px]"
          style={{ transitionDelay: "120ms" }}
          onPointerMove={handleStageMove}
          onPointerLeave={() => setTilt({ rx: 0, ry: 0, dx: 0, dy: 0 })}
        >
          {/* Custom Generated Looping Video / Image Slot */}
          {media.enabled && media.videoSrc ? (
            <video
              src={media.videoSrc}
              poster={media.imageSrc}
              autoPlay
              muted
              loop
              playsInline
              className="absolute inset-0 h-full w-full object-cover opacity-92 transition-transform duration-500 ease-out"
              style={{
                transform: `scale(1.04) translate3d(${-tilt.dx * 0.35}px, ${-tilt.dy * 0.35}px, 0)`,
              }}
            />
          ) : media.enabled ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={media.imageSrc}
              alt={media.alt}
              className="absolute inset-0 h-full w-full object-cover opacity-90"
            />
          ) : null}

          {/* Subtle vignette for crisp foreground legibility over video */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                "linear-gradient(180deg, rgba(9,23,77,0.32) 0%, rgba(9,23,77,0.12) 48%, rgba(9,23,77,0.78) 100%)",
            }}
          />

          {/* Flowmead Blueprint Dot Grid */}
          <div className="cm-dot-grid pointer-events-none absolute inset-0 opacity-45" />

          {/* Subtle Radial Cobalt Glow */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                "radial-gradient(circle at 28% 72%, rgba(56, 189, 248, 0.24), transparent 55%), radial-gradient(circle at 80% 22%, rgba(30, 86, 245, 0.42), transparent 60%)",
            }}
          />

          {/* Blueprint Orbital Arcs + Interactive 3-Step Pipeline Diagram (Bottom-Left) */}
          <svg
            aria-hidden="true"
            viewBox="0 0 600 540"
            className="pointer-events-none absolute inset-0 h-full w-full opacity-45 transition-transform duration-300 ease-out"
            style={{
              transform: `translate3d(${-tilt.dx * 0.45}px, ${-tilt.dy * 0.45}px, 0)`,
            }}
          >
            <circle
              cx="140"
              cy="430"
              r="220"
              fill="none"
              stroke="rgba(255,255,255,0.22)"
              strokeWidth="1"
            />
            <circle
              cx="140"
              cy="430"
              r="320"
              fill="none"
              stroke="rgba(255,255,255,0.16)"
              strokeWidth="1"
              strokeDasharray="5 7"
            />
            <path
              d="M 40 390 C 160 360, 220 460, 360 410 C 440 380, 500 320, 580 330"
              fill="none"
              stroke="#34d399"
              strokeWidth="2"
              strokeDasharray="6 5"
              className="cm-edge-dash"
            />
          </svg>

          {/* Top-Left Blueprint Eyebrow Tag */}
          <div className="relative z-10 flex items-center justify-between px-5 pt-5">
            <span className="inline-flex items-center gap-2 border border-white/25 bg-white/10 px-2.5 py-1 font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-white backdrop-blur-sm">
              <span className="h-1.5 w-1.5 rounded-full bg-[#34d399]" />
              {chartTab.blueprintTag}
            </span>
          </div>

          {/* Floating Frosted-Glass 3D Telemetry Chart Card (Top-Right) */}
          <div
            className="relative z-20 mx-5 mt-5 ml-auto w-[min(86%,336px)] rounded-[10px] border border-white/35 bg-white/16 p-2.5 shadow-[0_28px_56px_-22px_rgba(0,0,0,0.55)] backdrop-blur-md transition-transform duration-300 ease-out md:mr-5"
            style={{
              transform: `perspective(900px) translate3d(${tilt.dx}px, ${tilt.dy}px, 0) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
            }}
          >
            <div className="rounded-[6px] bg-[var(--paper)] px-3.5 pt-3 pb-3 text-[var(--ink)]">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-[var(--mute)]">
                  {chartTab.chartTag}
                </span>
                <span className="font-mono text-[10px] font-semibold text-[var(--cobalt)] tabular-nums">
                  {DAYS[chartTab.highlightIndex]} Peak
                </span>
              </div>

              <div className="relative h-[142px] w-full pt-3">
                {/* Dashed Guide Line + Blue Pill Tag */}
                <div
                  className="pointer-events-none absolute right-0 left-0 z-10 flex items-center transition-all duration-700"
                  style={{
                    bottom: `${chartTab.guideHeightPct}%`,
                    transitionTimingFunction: "var(--ease)",
                  }}
                >
                  <span className="shrink-0 rounded-full bg-[var(--cobalt)] px-2 py-[2px] font-mono text-[9.5px] font-medium text-white shadow-xs">
                    {chartTab.chartTag}
                  </span>
                  <span className="ml-1.5 h-px flex-1 border-t border-dashed border-[var(--cobalt)]/50" />
                </div>

                {/* 7 Animated Bars */}
                <div className="grid h-full grid-cols-7 items-end gap-[7px]">
                  {chartTab.bars.map((heightPct, idx) => {
                    const isHi = idx === chartTab.highlightIndex;
                    return (
                      <div
                        key={DAYS[idx]}
                        className="flex h-full items-end justify-center"
                      >
                        <div
                          className={`relative w-full rounded-[5px] transition-all duration-[850ms] ${
                            isHi
                              ? "bg-[var(--cobalt)]"
                              : "bg-[var(--surface-2)]"
                          }`}
                          style={{
                            height: visible ? `${heightPct}%` : "12%",
                            transitionDelay: `${idx * 42}ms`,
                            transitionTimingFunction: "var(--ease)",
                          }}
                        >
                          {isHi && (
                            <div className="flex flex-col items-center pt-1.5">
                              <span className="h-[4px] w-[4px] rounded-full bg-white" />
                              <span className="mt-[3px] h-[10px] w-[1.5px] bg-white/80" />
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Weekday Labels */}
              <div className="mt-2 grid grid-cols-7 gap-[7px] text-center font-mono text-[9.5px] text-[var(--mute)]">
                {DAYS.map((day, idx) => (
                  <span
                    key={day}
                    className={
                      idx === chartTab.highlightIndex
                        ? "font-semibold text-[var(--ink)]"
                        : ""
                    }
                  >
                    {day}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* Bottom Flowmead-Style 3-Step Pipeline Strip inside Blueprint Card */}
          <div className="relative z-10 mt-8 px-5 pb-6">
            <div className="grid grid-cols-3 gap-2">
              {chartTab.pipelineSteps.map((step, i) => (
                <div
                  key={step}
                  className="border border-white/20 bg-white/10 px-3 py-2.5 backdrop-blur-sm"
                >
                  <div className="font-mono text-[9px] text-white/60">
                    0{i + 1}
                  </div>
                  <div className="mt-0.5 text-[13px] font-medium text-white">
                    {step}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
