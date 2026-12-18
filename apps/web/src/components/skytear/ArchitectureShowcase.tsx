"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { SKY_TEAR_ASSETS } from "@/components/skytear/assets";

interface FeatureItem {
  title: string;
  subtitle: string;
  icon: "hash" | "diff" | "fork" | "stream" | "drift" | "storm" | "shield" | "lock" | "check" | "gate" | "scale" | "award" | "yaml" | "patch" | "test" | "sdk";
}

interface TabSpec {
  id: string;
  label: string;
  heading: string;
  paragraph: string;
  items: readonly [FeatureItem, FeatureItem, FeatureItem, FeatureItem];
  chartTag: string;
  bars: readonly [number, number, number, number, number, number, number];
  highlightDayIdx: number; // 0 = Mon .. 6 = Sun
  guidePct: number; // % from bottom for dashed line
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
const CYCLE_MS = 4200;

const TABS: readonly TabSpec[] = [
  {
    id: "time-travel",
    label: "Time-Travel",
    heading: "Rewind any agent to its exact failure state",
    paragraph:
      "ChronoMesh writes content-addressed SHA-256 checkpoints at every node so memory, tool arguments, and prompt context fork cleanly.",
    items: [
      {
        title: "SHA-256 Snapshots",
        subtitle: "Immutable copy-on-write state ledger",
        icon: "hash",
      },
      {
        title: "Memory Diffs",
        subtitle: "Key-level mutation audit per step",
        icon: "diff",
      },
      {
        title: "Manual Forking",
        subtitle: "Edit JSON state and replay forward",
        icon: "fork",
      },
      {
        title: "Live SSE Stream",
        subtitle: "Real-time swimlane DAG telemetry",
        icon: "stream",
      },
    ],
    chartTag: "Snapshots",
    bars: [14, 56, 74, 100, 74, 56, 56],
    highlightDayIdx: 2, // Wed
    guidePct: 60,
  },
  {
    id: "chaos-forks",
    label: "Chaos & Forks",
    heading: "Race counterfactual fixes in parallel",
    paragraph:
      "Deterministic circuit breakers catch schema drift, 429 storms, and write races, spawning 3 isolated recovery forks simultaneously.",
    items: [
      {
        title: "Schema Drift",
        subtitle: "Field alias remapping and coercion",
        icon: "drift",
      },
      {
        title: "HTTP 429 Storms",
        subtitle: "Provider failover with bounded backoff",
        icon: "storm",
      },
      {
        title: "Context Poisoning",
        subtitle: "Prompt sanitization and compaction",
        icon: "shield",
      },
      {
        title: "Idempotency Races",
        subtitle: "Deterministic write-safety lock guards",
        icon: "lock",
      },
    ],
    chartTag: "Retries saved",
    bars: [40, 48, 62, 70, 96, 30, 22],
    highlightDayIdx: 4, // Fri
    guidePct: 38,
  },
  {
    id: "oracle",
    label: "Oracle",
    heading: "Verify every branch without LLM bias",
    paragraph:
      "Our deterministic verification oracle checks schema contracts, domain invariants, dry-run safety, latency, and token cost.",
    items: [
      {
        title: "Schema Contracts",
        subtitle: "Strict Pydantic v2 payload assertions",
        icon: "check",
      },
      {
        title: "Safety Gates",
        subtitle: "Deterministic invariants, zero eval",
        icon: "gate",
      },
      {
        title: "Pareto Ranking",
        subtitle: "Joint cost and latency frontier",
        icon: "scale",
      },
      {
        title: "Auto Promotion",
        subtitle: "Winning fork merges to main lane",
        icon: "award",
      },
    ],
    chartTag: "Oracle score",
    bars: [30, 44, 58, 88, 72, 90, 64],
    highlightDayIdx: 3, // Thu
    guidePct: 50,
  },
  {
    id: "guardrails",
    label: "Guardrails",
    heading: "Synthesize hot-patches that stick",
    paragraph:
      "Every promoted counterfactual compiles into a versioned YAML guardrail and pytest regression fixture for zero-retry reruns.",
    items: [
      {
        title: "Policy YAML",
        subtitle: "Inspectable declarative diff registry",
        icon: "yaml",
      },
      {
        title: "Live Hot-Patch",
        subtitle: "Toggle active policies without restarts",
        icon: "patch",
      },
      {
        title: "Pytest Export",
        subtitle: "One-click regression suite download",
        icon: "test",
      },
      {
        title: "@mesh.node SDK",
        subtitle: "Drop-in Python decorator wrapper",
        icon: "sdk",
      },
    ],
    chartTag: "0-Retry rate",
    bars: [52, 92, 66, 60, 78, 36, 44],
    highlightDayIdx: 1, // Tue
    guidePct: 30,
  },
];

function FeatureLineIcon({ kind }: { kind: FeatureItem["icon"] }) {
  switch (kind) {
    case "hash":
    case "yaml":
      return (
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M5.5 2.5L4 13.5M12 2.5L10.5 13.5M2.5 6H13.5M2 10H13" stroke="currentColor" strokeWidth="1.4" strokeLinecap="square" />
        </svg>
      );
    case "diff":
    case "patch":
      return (
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M8 3V9M5 6H11M5 12H11" stroke="currentColor" strokeWidth="1.4" strokeLinecap="square" />
        </svg>
      );
    case "fork":
    case "sdk":
      return (
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <circle cx="4.5" cy="3.5" r="1.7" stroke="currentColor" strokeWidth="1.35" />
          <circle cx="11.5" cy="3.5" r="1.7" stroke="currentColor" strokeWidth="1.35" />
          <circle cx="8" cy="12.5" r="1.7" stroke="currentColor" strokeWidth="1.35" />
          <path d="M4.5 5.2V7.2C4.5 8.4 8 8.4 8 10.8M11.5 5.2V7.2C11.5 8.4 8 8.4 8 10.8" stroke="currentColor" strokeWidth="1.35" />
        </svg>
      );
    case "stream":
    case "storm":
      return (
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M2 8H4.8L6.6 3.5L9.4 12.5L11.2 8H14" stroke="currentColor" strokeWidth="1.4" strokeLinecap="square" strokeLinejoin="miter" />
        </svg>
      );
    case "drift":
    case "scale":
      return (
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M2.5 11.5L6 7.5L9 9.5L13.5 4.5M10.5 4.5H13.5V7.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="square" />
        </svg>
      );
    case "shield":
    case "gate":
      return (
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M8 2L13 4V8.2C13 11.1 10.8 13.1 8 14C5.2 13.1 3 11.1 3 8.2V4L8 2Z" stroke="currentColor" strokeWidth="1.35" />
        </svg>
      );
    case "lock":
      return (
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <rect x="3.2" y="7" width="9.6" height="6.5" stroke="currentColor" strokeWidth="1.35" />
          <path d="M5.5 7V5.2C5.5 3.8 6.6 2.7 8 2.7C9.4 2.7 10.5 3.8 10.5 5.2V7" stroke="currentColor" strokeWidth="1.35" />
        </svg>
      );
    case "check":
    case "award":
    case "test":
    default:
      return (
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M3 8.5L6.5 12L13 4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square" />
        </svg>
      );
  }
}

export function ArchitectureShowcase() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const artRef = useRef<HTMLDivElement | null>(null);

  const [inView, setInView] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const [displayIdx, setDisplayIdx] = useState(0);
  const [swapping, setSwapping] = useState(false);
  const [autoAdvance, setAutoAdvance] = useState(true);
  const [barHovered, setBarHovered] = useState(false);
  const [progress, setProgress] = useState(0);

  // Parallax state for statue image + 3D frosted chart card
  const [artTilt, setArtTilt] = useState({ x: 0, y: 0 });

  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setInView(true);
        }
      },
      { threshold: 0.16 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const switchToTab = useCallback((nextIdx: number) => {
    setActiveIdx(nextIdx);
    setProgress(0);
    setSwapping(true);
  }, []);

  // Blur-drop-swap transition matching Sky Tear (260ms swap)
  useEffect(() => {
    if (!swapping) return;
    const timer = window.setTimeout(() => {
      setDisplayIdx(activeIdx);
      setSwapping(false);
    }, 240);
    return () => window.clearTimeout(timer);
  }, [swapping, activeIdx]);

  // 4.2s auto-cycle progress loop (pauses on hover, stops permanently on manual click)
  useEffect(() => {
    if (!inView || !autoAdvance || barHovered) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;

    let rafId = 0;
    let last = performance.now();
    let acc = progress * CYCLE_MS;

    const tick = (now: number) => {
      const dt = Math.min(100, now - last);
      last = now;
      acc += dt;
      if (acc >= CYCLE_MS) {
        acc = 0;
        setProgress(0);
        setActiveIdx((prev) => {
          const next = (prev + 1) % TABS.length;
          setSwapping(true);
          return next;
        });
        return;
      }
      setProgress(acc / CYCLE_MS);
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [inView, autoAdvance, barHovered, activeIdx, progress]);

  const handleManualTabClick = (idx: number) => {
    setAutoAdvance(false);
    setProgress(0);
    if (idx !== activeIdx) {
      switchToTab(idx);
    }
  };

  const handleArtPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = artRef.current?.getBoundingClientRect();
    if (!rect) return;
    const nx = ((e.clientX - rect.left) / Math.max(rect.width, 1) - 0.5) * 2;
    const ny = ((e.clientY - rect.top) / Math.max(rect.height, 1) - 0.5) * 2;
    setArtTilt({ x: nx, y: ny });
  };

  const handleArtPointerLeave = () => {
    setArtTilt({ x: 0, y: 0 });
  };

  const displayTab = TABS[displayIdx] ?? TABS[0]!;
  const chartTab = TABS[activeIdx] ?? TABS[0]!;

  return (
    <section
      id="architecture"
      ref={sectionRef}
      aria-label="ChronoMesh architecture capabilities"
      className={`grid grid-cols-1 gap-[clamp(28px,6vw,150px)] px-[var(--pad)] pt-[clamp(70px,10.4vw,150px)] pb-[clamp(60px,8vw,120px)] min-[860px]:grid-cols-[minmax(0,1fr)_minmax(0,43.5%)] ${
        inView ? "st-in" : ""
      }`}
    >
      {/* Left Column: Blue 4-Tab Bar + Swapping Copy + 2x2 Feature Grid */}
      <div className="flex flex-col">
        {/* Solid #2b8bf2 sharp-cornered segmented tab bar */}
        <div
          role="tablist"
          aria-label="Core self-healing stages"
          onMouseEnter={() => setBarHovered(true)}
          onMouseLeave={() => setBarHovered(false)}
          className="st-rise relative grid h-[52px] w-full max-w-[580px] grid-cols-4 bg-[#2b8bf2] p-[6px]"
          style={{ transitionDelay: "0ms" }}
        >
          {/* Sliding sharp white slab behind active tab */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-[6px] bottom-[6px] left-[6px] bg-white transition-transform duration-[550ms]"
            style={{
              width: "calc((100% - 12px) / 4)",
              transform: `translateX(${activeIdx * 100}%)`,
              transitionTimingFunction: "cubic-bezier(0.2, 0.8, 0.2, 1)",
            }}
          />

          {/* Thin 2px white progress bar under active tab */}
          {autoAdvance && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute bottom-0 left-[6px] h-[2px] origin-left bg-white/90"
              style={{
                width: "calc((100% - 12px) / 4)",
                transform: `translateX(${activeIdx * 100}%) scaleX(${progress})`,
              }}
            />
          )}

          {TABS.map((tab, idx) => {
            const isActive = idx === activeIdx;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => handleManualTabClick(idx)}
                className={`relative z-10 flex cursor-pointer items-center justify-center text-[13px] transition-colors duration-300 min-[480px]:text-[14px] ${
                  isActive
                    ? "font-medium text-[#14161c]"
                    : "font-normal text-white/95 hover:text-white"
                }`}
              >
                <span className="truncate px-1">{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Blurring & dropping Newsreader heading + lead copy */}
        <div
          className="st-rise mt-[44px] transition-all duration-[260ms]"
          style={{
            transitionDelay: swapping ? "0ms" : "70ms",
            opacity: swapping ? 0 : undefined,
            transform: swapping ? "translateY(14px)" : undefined,
            filter: swapping ? "blur(6px)" : "blur(0px)",
            transitionTimingFunction: "cubic-bezier(0.2, 0.8, 0.2, 1)",
          }}
        >
          <h2
            className="st-serif max-w-[8.7em] text-[#14161c]"
            style={{
              fontSize: "clamp(34px, 3.75vw, 54px)",
              lineHeight: 1.02,
            }}
          >
            {displayTab.heading}
          </h2>
          <p className="mt-[16px] max-w-[27.5em] text-[17.5px] leading-[1.55] text-[#555963]">
            {displayTab.paragraph}
          </p>
        </div>

        {/* 2x2 Feature Items pinned to bottom of column */}
        <div
          className="st-rise mt-auto grid grid-cols-1 gap-y-[26px] pt-[56px] transition-all duration-[260ms] min-[480px]:grid-cols-2"
          style={{
            transitionDelay: swapping ? "0ms" : "140ms",
            opacity: swapping ? 0 : undefined,
            transform: swapping ? "translateY(10px)" : undefined,
            filter: swapping ? "blur(4px)" : "blur(0px)",
            transitionTimingFunction: "cubic-bezier(0.2, 0.8, 0.2, 1)",
          }}
        >
          {displayTab.items.map((item) => (
            <div
              key={item.title}
              className="grid max-w-[300px] grid-cols-[32px_1fr] items-start"
            >
              <span className="mt-[4px] flex text-[#2b8bf2]">
                <FeatureLineIcon kind={item.icon} />
              </span>
              <div>
                <div className="text-[16.5px] font-medium leading-[1.3] text-[#14161c]">
                  {item.title}
                </div>
                <div className="mt-[3px] text-[15px] leading-[1.45] text-[#8b8e97]">
                  {item.subtitle}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Right Column: Classical Statues Collage + Floating Frosted-Glass Chart Card */}
      <div
        ref={artRef}
        onPointerMove={handleArtPointerMove}
        onPointerLeave={handleArtPointerLeave}
        className="st-rise order-first relative overflow-hidden bg-[#3c8be0] min-[860px]:order-none"
        style={{
          minHeight: "clamp(340px, 37.5vw, 540px)",
          perspective: "900px",
          transitionDelay: "120ms",
        }}
      >
        {/* Slightly oversized statues collage with inverse pointer parallax (-10px / -8px) */}
        <div
          aria-hidden="true"
          className="absolute -inset-[4%] bg-cover bg-center transition-transform duration-500"
          style={{
            backgroundImage: `url("${SKY_TEAR_ASSETS.statues}")`,
            transform: `translate3d(${(-artTilt.x * 10).toFixed(2)}px, ${(-artTilt.y * 8).toFixed(2)}px, 0)`,
            transitionTimingFunction: "cubic-bezier(0.2, 0.8, 0.2, 1)",
          }}
        />

        {/* Floating Frosted-Glass Chart Card (only rounded card on the page!) */}
        <div
          className="absolute top-[5.6%] right-[4.6%] w-[66%] max-w-[340px] rounded-[10px] border border-white/50 bg-white/[0.34] p-[11px] backdrop-blur-[14px] transition-transform duration-500 min-[480px]:w-[54%]"
          style={{
            boxShadow: "0 30px 50px -30px rgba(0, 30, 80, 0.6)",
            transform: `translate3d(${(artTilt.x * 14).toFixed(2)}px, ${(artTilt.y * 10).toFixed(2)}px, 0) rotateY(${(-artTilt.x * 5).toFixed(2)}deg) rotateX(${(artTilt.y * 4).toFixed(2)}deg)`,
            transitionTimingFunction: "cubic-bezier(0.2, 0.8, 0.2, 1)",
          }}
        >
          <div className="rounded-[5px] bg-white px-[14px] pt-[14px] pb-[12px]">
            {/* Chart Bars + Dashed Guide Line */}
            <div className="relative h-[124px]">
              {/* Dashed guide line + blue pill tag at left end */}
              <div
                className="pointer-events-none absolute right-0 left-0 z-10 flex items-center transition-all duration-[700ms]"
                style={{
                  bottom: `${chartTab.guidePct}%`,
                  transitionTimingFunction: "cubic-bezier(0.2, 0.8, 0.2, 1)",
                }}
              >
                <span className="shrink-0 rounded-[20px] bg-[#2b8bf2] px-[8px] py-[2px] text-[8.5px] font-medium tracking-[0.01em] text-white shadow-xs">
                  {chartTab.chartTag}
                </span>
                <span
                  aria-hidden="true"
                  className="ml-1.5 h-px flex-1 border-t border-dashed border-white/95"
                  style={{
                    boxShadow: "0 0 0 0.5px rgba(20, 22, 28, 0.08)",
                  }}
                />
              </div>

              {/* 7 Weekday Rounded Bars */}
              <div className="grid h-full grid-cols-7 items-end gap-[7px]">
                {chartTab.bars.map((pct, barIdx) => {
                  const isHighlighted = barIdx === chartTab.highlightDayIdx;
                  return (
                    <div
                      key={WEEKDAYS[barIdx]}
                      className="relative flex h-full items-end"
                    >
                      <div
                        className={`relative w-full rounded-[5px] transition-all duration-[900ms] ${
                          isHighlighted ? "bg-[#2b8bf2]" : "bg-[#e9e9eb]"
                        }`}
                        style={{
                          height: `${inView ? pct : 12}%`,
                          transitionDelay: `${barIdx * 45}ms`,
                          transitionTimingFunction:
                            "cubic-bezier(0.2, 0.8, 0.2, 1)",
                        }}
                      >
                        {isHighlighted && (
                          <div className="absolute top-[10px] right-0 left-0 flex flex-col items-center gap-[5px]">
                            <span className="h-[5px] w-[5px] rounded-full bg-white" />
                            <span className="h-[1.5px] w-[10px] rounded-full bg-white/80" />
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Weekday Labels */}
            <div className="mt-[8px] grid grid-cols-7 gap-[7px] text-center text-[10px] text-[#7b7f8a]">
              {WEEKDAYS.map((day, idx) => (
                <span
                  key={day}
                  className={
                    idx === chartTab.highlightDayIdx
                      ? "font-medium text-[#14161c]"
                      : ""
                  }
                >
                  {day}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
