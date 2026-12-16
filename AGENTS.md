---
description: Root architectural, engineering, and quality rules for ChronoMesh (Autonomous Time-Travel Debugging & Self-Healing Agent Control Plane).
---

# ChronoMesh — Root Workspace Rules (`AGENTS.md`)

You are building **ChronoMesh**, a production-grade **Time-Travel Debugging & Self-Healing Control Plane for Multi-Agent Systems**, competing for 1st Place in the **Zyrelyx Global AI Hackathon** (Deadline: **Dec 31, 2026 @ 7:15 AM PST**; Async Judging: **Jan 1–8, 2027**).

## 1. Core Architectural Invariants (NEVER Violate)

1. **Immutable Copy-on-Write State Snapshots:**
   - Every node execution produces an append-only `StateSnapshot` keyed by a deterministic SHA-256 content hash (`parent_hash + node_id + canonical_state + tool_schema_hash`).
   - Time-travel rewinding or counterfactual forking MUST create new child branch snapshots referencing `parent_snapshot_id` — NEVER overwrite or mutate historical snapshot rows.
2. **Deterministic Verification Oracle (No "LLM-Vibes-Only" Healing):**
   - An LLM must NEVER be the sole judge of whether a recovery branch succeeded.
   - Every counterfactual branch MUST be validated by deterministic code checks in `oracle.py`: Pydantic/JSON Schema conformance, sandbox tool dry-run, domain invariant predicates, and cost/latency budget checks.
3. **Structured, Inspectable Guardrail Policies:**
   - Hot-patched self-healing rules MUST be stored as typed, versioned JSON/YAML policy objects (field coercers/adapters, provider failover routes, context truncation caps, idempotency injectors, pre/post invariant assertions) — NEVER unstructured hidden prompt concatenation.
   - Every synthesized policy MUST automatically generate a corresponding deterministic regression test case fixture.
4. **Strict Separation of Control Plane vs. Workload Agents:**
   - `app/core/` and `app/sdk/` must remain 100% domain-agnostic so any developer agent wrapped with `@mesh.node` works out-of-the-box.
   - Built-in demo workloads (FinOps Refund Swarm, SRE Incident Triage, SQL Analytics Copilot) live strictly under `app/scenarios/` and consume the public `@mesh.node` SDK.

## 2. Monorepo Structure & Contracts

- `apps/engine/` — Python 3.12+, `uv`, FastAPI, Pydantic v2, SQLAlchemy 2.0 Async (SQLite WAL locally / Postgres in prod), Server-Sent Events (SSE).
- `apps/web/` — Next.js 15 (App Router), TypeScript (`strict: true`), Tailwind CSS, `@xyflow/react` (React Flow v12), Zustand.
- `docs/` — Judge-facing architecture documentation, benchmark methodology, and sprint checklist.
- **Single Source of Schema Truth:** Backend Pydantic v2 models define the canonical REST & SSE event contracts (`StateSnapshot`, `BreakerEvent`, `CounterfactualBranch`, `OracleScorecard`, `GuardrailPolicy`). Frontend TypeScript types/Zod schemas in `apps/web/src/lib/schemas.ts` MUST stay 1:1 synchronized with backend payloads.

## 3. Production Resilience & Async Judging Survival (Jan 1–8, 2027)

- **Bounded Execution:** Every external LLM or tool invocation MUST have an explicit `asyncio.wait_for` timeout, retry ceiling, and per-run USD cost budget cap.
- **Graceful Provider Fallback:** Configure primary + fallback model routing AND a deterministic recorded-fixture fallback mode so live asynchronous judges NEVER encounter a broken 500 screen due to third-party API outages or quota spikes.
- **Secret Hygiene:** Never hardcode, log, or commit API keys, tokens, or `.env` files. Expose `.env.example` with clear placeholders and safe defaults.

## 4. Code Quality & Verification Workflow

- Prefer small, modular files (< 300 lines per module) with explicit docstrings and strict static typing (`mypy`/`pyright` clean in Python; `tsc --noEmit` clean in TypeScript).
- No mock-only UI smoke and mirrors: every graph node, latency metric, token cost, and policy diff shown in the UI MUST come from real backend state and SSE events.
- Whenever adding or changing an engine primitive (checkpointer, breaker, forker, oracle, synthesizer), add or update deterministic `pytest` unit/integration tests before moving to the next milestone.
