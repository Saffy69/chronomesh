# ChronoMesh — Devpost Submission Package & 2m 45s Demo Script

> **Hackathon:** Zyrelyx Global AI Hackathon  
> **Rubric Alignment:** Technical Architecture & Engineering Depth (**35%**) · Innovation & Originality (**25%**) · Real-World Utility & Scalability (**25%**) · Execution & Demo Clarity (**15%**)

---

## 1. Tagline (One-Liner)

> **Autonomous Time-Travel Debugging & Self-Healing Control Plane for Multi-Agent Systems — freeze runaway agents, fork counterfactual timelines in parallel, verify deterministically, and hot-patch YAML guardrails so the same failure never burns tokens twice.**

---

## 2. Inspiration

Every team deploying multi-agent AI into production hits the same painful wall: an upstream API silently renames `amount` to `amount_cents`, an LLM provider enters an HTTP 429 storm, a tool returns 40,000 tokens of poisoned logs, or a SQL copilot hallucinates a destructive `DROP TABLE` statement.

Today's agent observability tools (LangSmith, Arize Phoenix, Helicone) are **passive black boxes** — they show you a trace of the crash *after* your agent burned retries, latency, and budget. We asked a different question:

**What if an agent runtime behaved like Git + a deterministic CI oracle + a live kernel hot-patcher?**

---

## 3. What ChronoMesh Does

ChronoMesh wraps any async Python agent workflow via a lightweight `@mesh.node` decorator and provides a full-stack active control plane:

1. **Content-Addressed SHA-256 Checkpoints:** Every step persists an immutable, canonical-JSON `StateSnapshot` with copy-on-write branching.
2. **Deterministic Circuit Breakers:** Enforces Pydantic tool contracts, semantic retry-loop detection, token/cost/latency ceilings, and domain invariants on every step.
3. **Parallel Counterfactual Fork Runner:** When a breaker trips, Root-Cause Triage computes the optimal rewind point $S_{t-k}$ and executes up to 3 isolated `asyncio` recovery branches concurrently (`SchemaAndPayloadAdapter`, `ModelAndProviderFailover`, `ContextSurgeon`).
4. **Deterministic Verification Oracle (Never LLM-as-Sole-Judge):** Evaluates every branch against hard programmatic gates (schema validity, dry-run completion, invariants, budgets) and ranks passing branches by a transparent 0–100 cost/latency Pareto score.
5. **Structured Guardrail Policy Synthesis & `pytest` Regression Export:** Compiles the winning strategy into a versioned, human-inspectable YAML policy (`zero eval()/exec()`) toggled live at runtime, plus a downloadable runnable `pytest` regression suite.
6. **Interactive Time-Travel Studio UI:** Edge-to-edge Fullscreen Studio Mode with a React Flow swimlane DAG, draggable 3-Tab Inspector (*State Time-Machine & Diff*, *Oracle Scorecard*, *Guardrail Policy Diff & Regression*), live *"Edit State JSON & Fork From Here"* developer time-travel, 1-click 4-mode Chaos Fault Injection, `@mesh.node` SDK code viewer, and Light/Dark editorial themes.

---

## 4. Rubric-Mapped Highlights for Judges

### Technical Architecture & Engineering Depth (35%)
- **Zero-Mutation Copy-on-Write DAG (`apps/engine/app/core/snapshot.py`):** Deterministic canonical-JSON SHA-256 hashing across immutable checkpoints stored in SQLite-WAL locally / `asyncpg` PostgreSQL in production.
- **Deterministic Pareto Oracle (`apps/engine/app/core/oracle.py`):** Hard correctness gates (`schema_valid ∧ invariants_passed ∧ dry_run_passed`) strictly required before cost/latency Pareto ranking — eliminating hallucinated self-approval.
- **Strict End-to-End Type Safety:** `mypy --strict` across all 41 Python modules, 55 passing `pytest` unit/E2E/SSE/safeguard tests, strict TypeScript (`noUncheckedIndexedAccess`) with 1:1 Zod wire validation in `apps/web/src/lib/schemas.ts`.
- **Unattended Async-Judging Safeguards (`apps/engine/app/core/safeguards.py`):** Per-IP sliding-window rate limiter on mutations (`HTTP 429` + `Retry-After`), UTC daily USD spend cap with automatic deterministic fixture fallback so judge demos never fail, and 15-second SSE keepalives with `X-Accel-Buffering: no`.

### Innovation & Originality (25%)
- Shifts multi-agent engineering from **passive observability** to **active counterfactual self-healing**: agents rewind in time, race competing recovery hypotheses in parallel, prove correctness deterministically, and permanently immunize themselves against future recurrences via inspectable YAML policies + auto-generated `pytest` fixtures.
- Interactive **"Edit State JSON & Fork From Here"** lets engineers branch directly off any historical node on the live DAG canvas without corrupting the original trace.

### Real-World Utility & Scalability (25%)
- Demonstrated across **3 enterprise production workloads** built purely on the public `@mesh.node` SDK:
  1. **FinOps Refund Swarm** (Stripe schema drift `amount` → `amount_cents` + double-refund idempotency guard)
  2. **SRE Incident Triage Swarm** (HTTP 429 provider failover + 40K-token poisoned log compaction)
  3. **Read-Only SQL Analytics Copilot** (`DROP TABLE` interception + deprecated column alias rewrite)
- **Measured 40-Trial Benchmark (`scripts/benchmark_healing.py`, 80 full DAG executions in 7.94s):**
  - **100.0% (40/40)** Autonomous Recovery Rate on Run #1
  - **100.0% (40/40)** YAML Policy Synthesis + AST-valid `pytest` Export
  - **100.0% (40/40)** Run #2 Zero-Retry Immunity under the exact same active chaos faults
  - **5.00 → 0.00** Mean Retries Saved | **-90.0%** Mean Latency | **-93.8%** Mean Token Cost

### Execution & Demo Clarity (15%)
- **Zero-Friction Judge Experience:** Opens immediately onto a pre-seeded branching showcase DAG with a built-in **60-Second Guided Judge Tour** (*Fault → Fork → Hot-Patch → 0-Retry Re-Run*), Fullscreen Studio Mode (`F` fit / `I` inspector / `?` shortcuts), Light & Dark themes, and zero login or API-key gates.

---

## 5. Challenges We Ran Into & What We Learned

- **Preventing Speculative Branch Contamination:** Early parallel fork prototypes risked mutating shared Python dicts or canceling sibling branches when one hypothesis failed. Enforcing deep copy-on-write state cloning per branch, isolated async DB sessions, and `asyncio.gather(..., return_exceptions=True)` solved branch isolation completely.
- **Avoiding LLM-as-Sole-Judge False Positives:** Letting an LLM grade its own recovery patch silently passed malformed SQL and missing idempotency keys. Moving to a hard-gated Deterministic Verification Oracle with a 0–100 Pareto score turned speculative recovery into an auditable engineering guarantee.
- **Proxy-Proof Real-Time SSE Streaming:** Reverse proxies aggressively buffer or drop idle SSE connections. Adding `X-Accel-Buffering: no`, `Last-Event-ID` cursor replay, 15s `: ping` heartbeats, and REST hydration fallback keeps the live DAG rock-solid across reloads and cloud hosts.

---

## 6. 2m 45s Hackathon Walkthrough Video Script

> **Target Resolution:** 1080p / 1440p @ 60fps · **Total Duration:** `2:45` (165 seconds) · **Setup:** Fresh browser tab at the live ChronoMesh URL (or `http://localhost:3000`), Light Mode to start, toggle Dark Mode during Studio showcase.

### `[0:00 – 0:20]` Hook & Visual Identity (20s)
- **Screen:** Start on the ChronoMesh landing hero. Gently move the cursor across the WebGL Temporal Rift so the blueprint tears open to reveal the rotating emerald astronomical clockwork underneath. Click the theme toggle once if desired, then click **"Enter Studio"** / scroll smoothly to the Control Plane.
- **Narration:** *"Passive observability tools tell you why your AI agent crashed at 3 AM — after it already burned your budget. Meet **ChronoMesh**: an autonomous time-travel debugging and self-healing control plane for multi-agent systems."*

### `[0:20 – 0:45]` Fullscreen Studio & The Pre-Seeded Branching DAG (25s)
- **Screen:** Click **Fullscreen** on the Control Plane to enter edge-to-edge Studio Mode. Briefly toggle Dark Mode (`Obsidian Observatory`) to showcase both themes, drag the Inspector resize handle slightly, and click the crimson `Breaker Tripped` node on the FinOps showcase trace.
- **Narration:** *"Every `@mesh.node` step writes an immutable SHA-256 content-addressed checkpoint. Here in our FinOps Refund Swarm, an upstream Stripe schema drift broke `amount` into `amount_cents`. Instead of blindly retrying, ChronoMesh's deterministic circuit breaker halted execution, rewound to the last clean checkpoint, and launched three parallel counterfactual forks concurrently."*

### `[0:45 – 1:15]` Deterministic Verification Oracle & YAML Hot-Patch (30s)
- **Screen:** Click the **Oracle Scorecard** tab in the right Inspector to show the check-by-check pass/fail matrix and `97.7` Pareto score for `SchemaAndPayloadAdapter` vs rejected sibling branches. Then click the **Guardrail Policy** tab to show the synthesized YAML diff, live toggle switch, and standalone `pytest` regression fixture.
- **Narration:** *"ChronoMesh never trusts an LLM as sole judge. Our Deterministic Verification Oracle runs hard Pydantic contracts, dry-run execution, and domain invariants before ranking survivors by cost and latency Pareto score. The winning branch automatically compiles into a structured YAML guardrail — zero `eval()`, zero `exec()` — plus a downloadable `pytest` regression test."*

### `[1:15 – 1:50]` Live Run #1 → Run #2 Self-Healing Proof (35s)
- **Screen:** Switch scenario to **SRE Incident Triage Swarm**, toggle **40K Context Poisoning** (or **HTTP 429 Storm**) on the Chaos Bar, and click **Execute Run**. Watch the live SSE DAG animate: Breaker trips → Parallel forks spawn → Oracle promotes `ContextSurgeon` / `ModelAndProviderFailover` → Policy hot-patches. Now click **Re-Run (Verify Self-Healing)** with the exact same chaos fault still active. Point to the **Top Telemetry ROI Bar** showing `0 retries`, `~90%` latency drop, and `~93%` cost drop.
- **Narration:** *"Watch it happen live on our SRE Incident Triage swarm under active chaos injection. Run #1 catches the fault, forks three strategies in parallel, promotes the Pareto winner, and hot-patches a live guardrail. Now we re-run with the exact same chaos fault active: Run #2 sails straight through in zero retries, cutting latency by 90% and token cost by over 93%."*

### `[1:50 – 2:15]` Interactive Developer Time-Travel & `@mesh.node` SDK (25s)
- **Screen:** Click an earlier healthy node on the DAG, open **State Time-Machine & Diff**, click **"Edit State JSON & Fork From Here"**, tweak a memory field, and submit to watch a new `manual_fork` lane branch off without mutating the original SHA-256 snapshot. Then click **Inspect `@mesh.node` SDK** to briefly show the real Python decorator code.
- **Narration:** *"Engineers can also click any historical node, patch its JSON state or swap models, and fork a brand-new timeline forward without ever mutating the original SHA-256 snapshot. And adopting ChronoMesh takes one Python decorator: `@mesh.node`."*

### `[2:15 – 2:45]` 40-Trial Benchmark Proof & Closing (30s)
- **Screen:** Show `docs/BENCHMARK_RESULTS.md` (or quick terminal replay of `scripts/benchmark_healing.py` completing 40 isolated trials in ~8 seconds with 100% healing, 100% Run #2 immunity, `-90.0%` latency, `-93.8%` cost), then return briefly to the Studio / Closing Rift.
- **Narration:** *"Across 40 isolated fault-injected trials covering FinOps, SRE Triage, and Read-Only SQL Analytics, ChronoMesh achieved 100% autonomous recovery, 100% zero-retry immunity on Run #2, 90% lower latency, and 93.8% lower token cost — all backed by 55 automated tests, strict static typing, and zero-key deterministic resilience. ChronoMesh turns fragile multi-agent demos into self-healing production systems. Thank you."*

---

## 7. Built With

`Python 3.12` · `FastAPI` · `Pydantic v2` · `SQLAlchemy 2.0 Async` · `SQLite WAL` · `PostgreSQL` · `Server-Sent Events` · `Next.js 15` · `React 19` · `TypeScript` · `Tailwind CSS v4` · `React Flow (@xyflow/react)` · `Zustand` · `Zod` · `WebGL (GLSL)` · `Docker`
