---
description: Frontend UI/UX, React Flow DAG visualization, and real-time SSE streaming rules for ChronoMesh Next.js Control Plane.
---

# ChronoMesh Web Control Plane Rules (`apps/web/AGENTS.md`)

## 1. Visual Identity & UX Philosophy

- **Aesthetic:** Mission-critical systems observability & time-travel debugger (inspired by Linear, Vercel Observability, and Temporal UI). Dark-first high-contrast slate palette (`#090D16` canvas, crisp `1px` subtle borders, monospace hashes/metrics/JSON).
- **Zero Clutter / Instant Comprehension:** A first-time judge must immediately read the visual language of the graph without reading a manual:
  - **Emerald (`#10B981`):** Healthy checkpointed node / Oracle-promoted winning branch.
  - **Crimson Pulse (`#EF4444`):** Circuit breaker tripped / deterministic invariant violation.
  - **Amber / Violet Parallel Lanes (`#F59E0B` / `#8B5CF6`):** Active counterfactual time-travel recovery branches (`Fork A`, `Fork B`, `Fork C`).
  - **Muted Slate (`#475569`):** Historical pruned/rejected counterfactual branch (still clickable to inspect why the Oracle rejected it!).

## 2. React Flow (`@xyflow/react`) & SSE State Rules

- **Deterministic Auto-Layout:** Compute clean hierarchical node coordinates (`dagre` or deterministic `(step_index * X_GAP, branch_lane * Y_GAP)`) so spawning 3 parallel counterfactual forks never overlaps nodes or causes jarring layout jumps.
- **Incremental Stream Hydration:** Manage run graph state in a typed Zustand store fed by `EventSource` (SSE). Support reconnecting or loading completed historical runs via REST snapshot fetch so refreshing the page never loses the graph.
- **Interactive Time-Travel Controls on Every Node:** Selecting any node opens the Inspector Drawer with:
  1. **State & Diff View:** Exact input/output JSON delta + content hash badge + **"Edit State & Fork From Here"** action.
  2. **Oracle Scorecard:** Pass/fail badges for Schema, Invariants, Dry-Run, Latency (ms), and Token Cost ($).
  3. **Active / Synthesized Guardrail Policy:** Clean YAML/JSON rule view with live Enable/Disable toggle.

## 3. Judge Experience & Reliability Rules

- **No Auth Gate:** Land directly inside the interactive Control Plane with a dismissible **4-Step Guided Judge Walkthrough Bar** at the top.
- **Chaos Injection Bar Always Accessible:** Provide instant 1-click fault toggles (*Schema Drift*, *HTTP 429 Storm*, *Context Poisoning*, *Idempotency Race*) next to the **Run Scenario** and **Re-Run (Verify Self-Healing)** buttons.
- **TypeScript Strictness:** No `any` types on API payloads or SSE events; handle loading, empty, disconnected-stream, and error states explicitly.
