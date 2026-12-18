"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { SKY_TEAR_ASSETS } from "@/components/skytear/assets";
import { useRunStore } from "@/store/useRunStore";

interface MarqueeItem {
  id: string;
  render: () => ReactNode;
}

const AVATAR_POSITIONS = [
  "0% 0%",
  "100% 0%",
  "0% 100%",
  "100% 100%",
] as const;

const MARQUEE_ITEMS: readonly MarqueeItem[] = [
  {
    id: "snapshot-dag",
    render: () => (
      <span className="inline-flex items-center gap-2 text-[19px] font-normal tracking-[-0.02em]">
        <svg
          width="18"
          height="18"
          viewBox="0 0 18 18"
          fill="none"
          aria-hidden="true"
        >
          <circle
            cx="9"
            cy="9"
            r="6.5"
            stroke="currentColor"
            strokeWidth="1.4"
          />
          <circle cx="9" cy="9" r="2.2" fill="currentColor" />
        </svg>
        <span>SnapshotDAG</span>
      </span>
    ),
  },
  {
    id: "circuit-breaker",
    render: () => (
      <span className="inline-flex items-center gap-2 text-[18px] font-semibold tracking-[-0.025em]">
        <svg
          width="18"
          height="18"
          viewBox="0 0 18 18"
          fill="none"
          aria-hidden="true"
        >
          <circle cx="9" cy="9" r="7" fill="currentColor" />
          <path
            d="M6.2 11.8L8.1 7.6L11.8 6.2L9.9 10.4L6.2 11.8Z"
            fill="#ffffff"
          />
        </svg>
        <span>CircuitBreaker</span>
      </span>
    ),
  },
  {
    id: "chaos-proxy",
    render: () => (
      <span className="inline-flex items-center gap-2 text-[18px] font-medium tracking-[-0.02em]">
        <svg
          width="18"
          height="18"
          viewBox="0 0 18 18"
          fill="none"
          aria-hidden="true"
        >
          <circle
            cx="9"
            cy="9"
            r="6.5"
            stroke="currentColor"
            strokeWidth="1.4"
          />
          <path
            d="M5.2 11.5L12.6 6.2"
            stroke="currentColor"
            strokeWidth="1.5"
          />
        </svg>
        <span>ChaosProxy</span>
      </span>
    ),
  },
  {
    id: "oracle",
    render: () => (
      <span className="st-serif text-[25px] leading-none tracking-[-0.03em]">
        oracle
      </span>
    ),
  },
  {
    id: "counterfactual",
    render: () => (
      <span className="text-[14px] font-semibold uppercase tracking-[0.14em]">
        COUNTERFACTUAL
      </span>
    ),
  },
  {
    id: "policy-yaml",
    render: () => (
      <span className="inline-flex items-center gap-2 text-[12px] font-medium uppercase tracking-[0.2em]">
        <svg
          width="14"
          height="14"
          viewBox="0 0 14 14"
          fill="none"
          aria-hidden="true"
        >
          <rect x="1" y="2" width="1.6" height="10" fill="currentColor" />
          <rect x="4" y="2" width="1" height="10" fill="currentColor" />
          <rect x="6.5" y="2" width="2.2" height="10" fill="currentColor" />
          <rect x="10.2" y="2" width="1.2" height="10" fill="currentColor" />
          <rect x="12.2" y="2" width="0.8" height="10" fill="currentColor" />
        </svg>
        <span>POLICY·YAML</span>
      </span>
    ),
  },
  {
    id: "mesh-node",
    render: () => (
      <span className="inline-flex items-center gap-2 text-[18px] font-medium tracking-[-0.02em]">
        <svg
          width="18"
          height="18"
          viewBox="0 0 18 18"
          fill="none"
          aria-hidden="true"
        >
          <rect
            x="2.5"
            y="6.2"
            width="7.2"
            height="5.6"
            rx="2.8"
            stroke="currentColor"
            strokeWidth="1.4"
          />
          <rect
            x="8.3"
            y="6.2"
            width="7.2"
            height="5.6"
            rx="2.8"
            stroke="currentColor"
            strokeWidth="1.4"
          />
        </svg>
        <span>mesh.node</span>
      </span>
    ),
  },
];

export function IntroAndStrip() {
  const sectionRef = useRef<HTMLDivElement | null>(null);
  const [revealed, setRevealed] = useState(false);

  const runsCount = useRunStore((s) => s.runs.length);
  const activePoliciesCount = useRunStore(
    (s) => s.policies.filter((p) => p.policy.enabled).length,
  );

  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setRevealed(true);
          observer.disconnect();
        }
      },
      { threshold: 0.15 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const trustLine =
    activePoliciesCount > 0
      ? `3 live multi-agent workflows · ${activePoliciesCount} hot-patched ${activePoliciesCount === 1 ? "guardrail" : "guardrails"} active`
      : runsCount > 0
        ? `3 live multi-agent workflows · ${runsCount} checkpointed execution ${runsCount === 1 ? "trace" : "traces"}`
        : "Autonomous recovery for multi-agent workflows";

  return (
    <div ref={sectionRef} className={revealed ? "st-in" : ""}>
      {/* Centred Editorial Intro */}
      <section
        aria-label="ChronoMesh value proposition"
        className="flex flex-col items-center px-[var(--pad)] pt-[46px] pb-[26px] text-center"
      >
        {/* Social Proof / Trust Row flanked by fading hairlines */}
        <div className="flex max-w-full items-center justify-center gap-3.5">
          <span
            aria-hidden="true"
            className="hidden h-px w-[78px] shrink-0 sm:block"
            style={{
              background: "linear-gradient(90deg, transparent, #e6e7ea)",
            }}
          />

          <div className="flex flex-wrap items-center justify-center gap-3">
            {/* 4 overlapping circular 22px avatars from the 2x2 sprite sheet */}
            <div
              className="flex items-center pl-[7px]"
              aria-hidden="true"
            >
              {AVATAR_POSITIONS.map((pos, index) => (
                <span
                  key={pos}
                  className="st-avatar -ml-[7px] inline-block h-[22px] w-[22px] rounded-full border-[1.5px] border-white bg-[#d9dde4] bg-no-repeat"
                  style={{
                    backgroundImage: `url("${SKY_TEAR_ASSETS.avatarSheet}")`,
                    backgroundSize: "200% 200%",
                    backgroundPosition: pos,
                    transitionDelay: `${index * 70}ms`,
                  }}
                />
              ))}
            </div>

            <span
              className="h-[16px] w-px bg-[#cfd1d6]"
              aria-hidden="true"
            />

            <span className="text-[16px] text-[#555963] min-[860px]:text-[17px]">
              {trustLine}
            </span>
          </div>

          <span
            aria-hidden="true"
            className="hidden h-px w-[78px] shrink-0 sm:block"
            style={{
              background: "linear-gradient(270deg, transparent, #e6e7ea)",
            }}
          />
        </div>

        {/* Two-line masked Newsreader headline */}
        <h1
          className="st-serif mt-[22px] text-[#14161c]"
          style={{
            fontSize: "clamp(40px, 4.7vw, 68px)",
            lineHeight: 0.92,
          }}
        >
          <span className="st-line-mask">
            <span className="st-line-inner">Time-Travel Control</span>
          </span>
          <span className="st-line-mask">
            <span className="st-line-inner st-line-delay">
              for Multi-Agent Systems
            </span>
          </span>
        </h1>
      </section>

      {/* Full-bleed Infinite Marquee Strip */}
      <div
        aria-label="ChronoMesh core architecture primitives"
        className="st-marquee-wrap -mx-[6px] mt-[24px] overflow-hidden border-y border-[#e6e7ea] bg-white"
      >
        <div className="st-marquee-track">
          {[0, 1, 2].map((copyIdx) => (
            <div
              key={copyIdx}
              aria-hidden={copyIdx > 0}
              className="flex shrink-0"
            >
              {MARQUEE_ITEMS.map((item) => (
                <div
                  key={`${copyIdx}-${item.id}`}
                  className="flex h-[67px] w-[170px] shrink-0 items-center justify-center border-r border-[#e6e7ea] text-[#8d9097] transition-colors duration-200 hover:bg-[#f6f7f9] hover:text-[#14161c] min-[860px]:w-[224.5px]"
                >
                  {item.render()}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
