"use client";

import { useEffect, useRef, useState } from "react";
import { useRunStore } from "@/store/useRunStore";

interface PrimitiveWordmark {
  id: string;
  render: () => React.ReactNode;
}

const PRIMITIVE_MARKS: readonly PrimitiveWordmark[] = [
  {
    id: "snapshot-dag",
    render: () => (
      <span className="inline-flex items-center gap-2.5 text-[18px] font-light tracking-[-0.02em]">
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <circle cx="10" cy="10" r="7.5" stroke="currentColor" strokeWidth="1.5" />
          <circle cx="10" cy="10" r="2.4" fill="currentColor" />
        </svg>
        <span>SnapshotDAG</span>
      </span>
    ),
  },
  {
    id: "circuit-breaker",
    render: () => (
      <span className="inline-flex items-center gap-2 text-[17.5px] font-semibold tracking-[-0.02em]">
        <svg width="19" height="19" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="1.6" />
          <path d="M10 4.5L12.6 10L10 15.5L7.4 10L10 4.5Z" fill="currentColor" />
        </svg>
        <span>CircuitBreaker</span>
      </span>
    ),
  },
  {
    id: "chaos-proxy",
    render: () => (
      <span className="inline-flex items-center gap-2.5 text-[17.5px] font-medium tracking-[-0.015em]">
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <circle cx="10" cy="10" r="7.5" stroke="currentColor" strokeWidth="1.5" />
          <path d="M5.5 13.5L14.5 6.5" stroke="currentColor" strokeWidth="1.6" />
        </svg>
        <span>ChaosProxy</span>
      </span>
    ),
  },
  {
    id: "oracle",
    render: () => (
      <span className="cm-serif text-[23px] lowercase tracking-[-0.03em]">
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
      <span className="inline-flex items-center gap-2 text-[12px] font-semibold uppercase tracking-[0.2em]">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <rect x="1" y="1" width="14" height="14" stroke="currentColor" strokeWidth="1.4" />
          <path
            d="M4.5 4.2V11.8M7 4.2V11.8M9.5 4.2V11.8M11.8 4.2V11.8"
            stroke="currentColor"
            strokeWidth="1.2"
          />
        </svg>
        <span>POLICY·YAML</span>
      </span>
    ),
  },
  {
    id: "mesh-node",
    render: () => (
      <span className="inline-flex items-center gap-2 text-[18px] font-medium tracking-[-0.02em]">
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <rect
            x="2.5"
            y="6.5"
            width="9"
            height="7"
            rx="3.5"
            stroke="currentColor"
            strokeWidth="1.5"
          />
          <rect
            x="8.5"
            y="6.5"
            width="9"
            height="7"
            rx="3.5"
            stroke="currentColor"
            strokeWidth="1.5"
          />
        </svg>
        <span>@mesh.node</span>
      </span>
    ),
  },
];

export function PrimitivesBand() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const [visible, setVisible] = useState(false);
  const scenariosCount = useRunStore((s) => s.scenarios.length);
  const runsCount = useRunStore((s) => s.runs.length);
  const policiesCount = useRunStore(
    (s) => s.policies.filter((p) => p.policy.enabled).length,
  );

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
      { threshold: 0.15 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const telemetryCells = [
    {
      label: "WORKFLOWS",
      value: `${Math.max(scenariosCount, 3)}`,
      sub: "FinOps · SRE · SQL",
    },
    {
      label: "ACTIVE GUARDRAILS",
      value: `${policiesCount}`,
      sub: "Declarative YAML AST",
    },
    {
      label: "RECORDED TRACES",
      value: `${runsCount}`,
      sub: "SHA-256 immutable",
    },
    {
      label: "ORACLE DETERMINISM",
      value: "100%",
      sub: "Pareto cost/latency",
    },
  ];

  return (
    <section
      ref={sectionRef}
      aria-label="ChronoMesh Runtime Primitives"
      className={`pt-[clamp(48px,6vw,84px)] ${visible ? "cm-in" : ""}`}
    >
      {/* Editorial 4-Cell Engineering Telemetry Strip */}
      <div className="cm-rise mx-auto grid max-w-[1260px] grid-cols-2 border border-[var(--line)] bg-[var(--paper)] md:grid-cols-4">
        {telemetryCells.map((cell, idx) => (
          <div
            key={cell.label}
            className={`px-5 py-5 ${
              idx < telemetryCells.length - 1
                ? "border-b border-[var(--line)] md:border-r md:border-b-0"
                : ""
            } ${idx % 2 === 0 ? "border-r border-[var(--line)] md:border-r" : ""}`}
          >
            <div className="font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-[var(--mute)]">
              {cell.label}
            </div>
            <div className="cm-serif mt-1.5 text-[34px] leading-none text-[var(--ink)] tabular-nums">
              {cell.value}
            </div>
            <div className="mt-1.5 font-mono text-[11px] text-[var(--body)]">
              {cell.sub}
            </div>
          </div>
        ))}
      </div>

      {/* Full-bleed Monochrome Architectural Primitives Marquee */}
      <div className="cm-marquee-wrap mt-[clamp(36px,4.5vw,56px)] -mx-[6px] overflow-hidden border-y border-[var(--line)] bg-[var(--paper)]">
        <div className="cm-marquee-track">
          {[0, 1, 2].map((copyIdx) => (
            <div key={copyIdx} className="flex shrink-0" aria-hidden={copyIdx > 0}>
              {PRIMITIVE_MARKS.map((mark) => (
                <div
                  key={`${copyIdx}-${mark.id}`}
                  className="flex h-[64px] w-[178px] shrink-0 items-center justify-center border-r border-[var(--line)] text-[var(--mute)] transition-colors duration-300 hover:bg-[var(--surface)] hover:text-[var(--ink)] md:w-[224px]"
                >
                  {mark.render()}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
