# ChronoMesh — 7-Day (1-Week) × 8-Phases-Per-Day Sprint Roadmap

> **Total Build Window:** 7 Days (1 Week Max)  
> **Daily Structure:** Every day has **8 focused micro-phases** (`Phase 1` → `Phase 8`).  
> **`/compact` Rule:** Run `/compact` **twice every day**:  
> 1. **After Phase 4** (Mid-Day Checkpoint — clears morning scaffolding/plumbing noise)  
> 2. **After Phase 8** (End-of-Day Reset — starts the next day at 0% context bloat)  
> *(Always tick `[x]` in this file right before running `/compact` so Antigravity picks up your exact place immediately.)*

---

## Day 1: Monorepo Bootstrap, Canonical Contracts & Durable Snapshot DB
- [x] **Day 1 — Phase 1:** Git init, monorepo structure (`apps/engine`, `apps/web`, `docs`), `.gitignore`, `.env.example`.
- [x] **Day 1 — Phase 2:** Bootstrap Python 3.12 + `uv` + FastAPI (`apps/engine`), async lifespan, CORS, `/healthz`.
- [x] **Day 1 — Phase 3:** Canonical Pydantic v2 domain & SSE schemas (`StateSnapshot`, `ExecutionNode`, `ChaosFaultConfig`, `OracleScorecard`, `GuardrailPolicy`, `StreamEvent`).
- [x] **Day 1 — Phase 4:** SQLAlchemy 2.0 async + SQLite-WAL persistence models, DB session manager, and schema `pytest` unit tests.
  - 🔴 **`/compact` CHECKPOINT (Run `/compact` after Day 1 — Phase 4)**
- [x] **Day 1 — Phase 5:** Bootstrap Next.js 15 (`apps/web`) with strict TypeScript, Tailwind CSS, `@xyflow/react`, Zustand, Lucide icons.
- [x] **Day 1 — Phase 6:** 1:1 synchronized TypeScript/Zod schemas (`src/lib/schemas.ts`) & typed API client (`src/lib/api.ts`).
- [x] **Day 1 — Phase 7:** Dark enterprise observability shell layout (Top Telemetry Bar, Center DAG Canvas slot, Right Inspector Drawer).
- [x] **Day 1 — Phase 8:** Day 1 Exit Gate — verify Web ↔ Engine `/healthz`, `pytest` green, `tsc --noEmit` clean, commit progress.
  - 🔴 **`/compact` CHECKPOINT (Run `/compact` after Day 1 — Phase 8)**

---

## Day 2: Immutable Checkpointer, `@mesh.node` SDK, Breakers & Live SSE
- [x] **Day 2 — Phase 1:** Deterministic SHA-256 content-addressed `StateSnapshot` hasher & deep copy-on-write state cloner (`core/snapshot.py`).
- [x] **Day 2 — Phase 2:** Sequential & branching DAG execution runner (`core/dag_runner.py`) with automatic checkpoint writes.
- [x] **Day 2 — Phase 3:** Developer-facing `@mesh.node` & `ChronoMeshWorkflow` Python SDK (`sdk/decorators.py`) recording latency, tokens, and USD cost.
- [x] **Day 2 — Phase 4:** `pytest` unit suite for snapshot hash determinism, SDK decorator telemetry, and ancestor state loading.
  - 🔴 **`/compact` CHECKPOINT (Run `/compact` after Day 2 — Phase 4)**
- [x] **Day 2 — Phase 5:** Deterministic Circuit Breakers (`core/breaker.py`: Pydantic schema check, semantic retry-loop detector, cost/latency budget ceiling, domain invariants).
- [x] **Day 2 — Phase 6:** Toggleable Chaos Fault Proxy (`core/chaos.py`: *Schema Drift*, *HTTP 429 Storm*, *40K Context Poisoning*, *Idempotency Race*).
- [x] **Day 2 — Phase 7:** Typed SSE pub/sub event bus & `/api/v1/runs/{run_id}/stream` route with 15-second keepalive heartbeats.
- [x] **Day 2 — Phase 8:** Day 2 Exit Gate — `pytest` integration test proving Chaos fault → Breaker halt → Immutable snapshot → SSE event stream.
  - 🔴 **`/compact` CHECKPOINT (Run `/compact` after Day 2 — Phase 8)**

---

## Day 3: Counterfactual Fork Runner, Deterministic Oracle & Policy Hot-Patcher
- [x] **Day 3 — Phase 1:** Multi-model LLM adapter (primary live model + failover provider + deterministic recorded-fixture resilience mode).
- [x] **Day 3 — Phase 2:** Root-Cause Triage analyzer mapping breaker fault signals to optimal rewind depth $S_{t-k}$ and candidate strategies.
- [x] **Day 3 — Phase 3:** Parallel `asyncio` Counterfactual Fork Runner (`core/forker.py`) with isolated copy-on-write branch state.
- [x] **Day 3 — Phase 4:** Implement Recovery Strategies **A** (`SchemaAndPayloadAdapter`), **B** (`ModelAndProviderFailover`), and **C** (`ContextSurgeon`).
  - 🔴 **`/compact` CHECKPOINT (Run `/compact` after Day 3 — Phase 4)**
- [x] **Day 3 — Phase 5:** Deterministic Verification Oracle (`core/oracle.py`: schema check + sandbox dry-run + domain invariants + Pareto cost/latency score).
- [x] **Day 3 — Phase 6:** Guardrail Policy Synthesizer & versioned Policy Registry (`core/synthesizer.py` — typed JSON/YAML rules with live toggle).
- [x] **Day 3 — Phase 7:** Auto-generated `pytest`/JSON Regression Fixture Exporter for every healed incident.
- [x] **Day 3 — Phase 8:** Day 3 Exit Gate — E2E `pytest` proving Fault → 3 Parallel Forks → Oracle Pareto Winner → Hot-Patched Policy + Regression Fixture.
  - 🔴 **`/compact` CHECKPOINT (Run `/compact` after Day 3 — Phase 8)**

---

## Day 4: 3 Enterprise Multi-Agent Workloads & Developer Time-Travel API
- [x] **Day 4 — Phase 1:** Scenario #1 — **FinOps Refund Swarm** (`amount` vs `amount_cents` schema drift + double-refund idempotency guard).
- [x] **Day 4 — Phase 2:** Scenario #2 — **SRE Incident Triage Swarm** (HTTP 429 storm + 40K-token poisoned log context compaction).
- [x] **Day 4 — Phase 3:** Scenario #3 — **Read-Only SQL Analytics Copilot** (unsafe/hallucinated column interception + schema-alias guardrail).
- [x] **Day 4 — Phase 4:** `pytest` 2-Run Self-Healing Proof across all 3 scenarios (*Run #1 heals via fork; Run #2 passes in 0 retries & >80% lower cost*).
  - 🔴 **`/compact` CHECKPOINT (Run `/compact` after Day 4 — Phase 4)**
- [x] **Day 4 — Phase 5:** Scenarios & Runs REST API (`GET /scenarios`, `POST /runs`, `GET /runs/{id}` full DAG tree & telemetry summary).
- [x] **Day 4 — Phase 6:** Interactive Developer Time-Travel Endpoint (`POST /runs/{id}/fork` — edit historical snapshot JSON/model/prompt & replay forward).
- [x] **Day 4 — Phase 7:** Policy Registry & Regression API (`GET/PATCH /policies`, structured rule diff payload, regression fixture export).
- [x] **Day 4 — Phase 8:** Day 4 Exit Gate — Complete backend API E2E test suite + OpenAPI contract lock.
  - 🔴 **`/compact` CHECKPOINT (Run `/compact` after Day 4 — Phase 8 — Backend → Frontend Boundary)**

---

## Day 5: React Flow Time-Travel DAG Canvas & Inspector Drawer UI
- [x] **Day 5 — Phase 1:** Typed Zustand Run/DAG store + live `EventSource` SSE hook with REST hydration fallback on refresh.
- [x] **Day 5 — Phase 2:** Deterministic hierarchical DAG lane layout (main trunk + parallel `Fork A/B/C` lanes with zero node overlap).
- [x] **Day 5 — Phase 3:** Custom React Flow Node cards (`Healthy` emerald, `Breaker Tripped` crimson pulse, `Counterfactual Fork` amber, `Promoted`/`Rejected` badges).
- [x] **Day 5 — Phase 4:** Custom animated React Flow Edges (live stream pulse, dashed time-travel rewind arc, promoted merge line, muted pruned branch).
  - 🔴 **`/compact` CHECKPOINT (Run `/compact` after Day 5 — Phase 4)**
- [x] **Day 5 — Phase 5:** Inspector Tab 1 — **State Time-Machine & Side-by-Side JSON Diff Viewer** (with SHA-256 content hash badge).
- [x] **Day 5 — Phase 6:** Interactive **"Edit State JSON & Fork From Here"** editor wired live to `POST /runs/{id}/fork` + SSE replay.
- [x] **Day 5 — Phase 7:** Inspector Tab 2 — **Deterministic Oracle Scorecard** (check-by-check pass/fail matrix, latency ms, USD cost, Pareto score).
- [x] **Day 5 — Phase 8:** Inspector Tab 3 — **Hot-Patched Guardrail Policy Diff & Live Enable/Disable Switch** + regression test preview.
  - 🔴 **`/compact` CHECKPOINT (Run `/compact` after Day 5 — Phase 8)**

---

## Day 6: Chaos Control Bar, ROI Telemetry, Judge Tour & Production Build Gate
- [x] **Day 6 — Phase 1:** Scenario Selector + 1-Click **Chaos Fault Injection Bar** (*Schema Drift*, *HTTP 429 Storm*, *Context Poisoning*, *Idempotency Race*).
- [x] **Day 6 — Phase 2:** **Execute Run** + **Re-Run (Verify Self-Healing)** controls with automatic Run #1 vs Run #2 telemetry comparison.
- [x] **Day 6 — Phase 3:** **Top Telemetry ROI Bar** (live delta badges: *Retries Saved*, *Latency Reduction %*, *Token Cost Saved %*, *Active Policies*).
- [x] **Day 6 — Phase 4:** **"Inspect `@mesh.node` Python SDK"** slide-over source viewer showing the real Python decorator code behind each scenario.
  - 🔴 **`/compact` CHECKPOINT (Run `/compact` after Day 6 — Phase 4)**
- [x] **Day 6 — Phase 5:** **60-Second Interactive Judge Guided Tour** banner (4 clickable steps: *Fault → Fork → Hot-Patch → 0-Retry Re-Run*).
- [x] **Day 6 — Phase 6:** Run History selector + pre-seeded showcase trace so first-time visitors see a rich branching DAG immediately on page load.
- [x] **Day 6 — Phase 7:** Empty/loading states, SSE disconnect/reconnect badge, responsive polish, zero browser console warnings.
- [x] **Day 6 — Phase 8:** Day 6 Exit Gate — `next build` + `tsc --noEmit` + `pytest` 100% green in full-stack local E2E verification.
  - 🔴 **`/compact` CHECKPOINT (Run `/compact` after Day 6 — Phase 8)**

---

## Day 7: Cloud Deployment, 40-Trial Benchmark, Docs & Winning Submission
- [x] **Day 7 — Phase 1:** Jan 1–8 async-judging safeguards (per-IP rate limiter, daily USD token budget cap + seamless recorded-fixture fallback).
- [x] **Day 7 — Phase 2:** `Dockerfile`s & `docker-compose.yml` verified via clean multi-stage Docker builds and container smoke tests (`chronomesh-engine` `/healthz` + `chronomesh-web` standalone server).
- [x] **Day 7 — Phase 3:** Live Cloud Deployment manifests — `railway.toml`, `render.yaml`, `apps/web/vercel.json`, `.env.example`, and SSE `X-Accel-Buffering: no` verified (ready for 1-click Railway/Render + Vercel deploy).
- [x] **Day 7 — Phase 4:** Build & run `scripts/benchmark_healing.py` (40 fault-injected trials across all 4 fault modes) outputting Markdown metrics tables (`docs/BENCHMARK_RESULTS.md`).
  - 🔴 **`/compact` CHECKPOINT (Run `/compact` after Day 7 — Phase 4)**
- [x] **Day 7 — Phase 5:** Judge-grade `README.md` & `docs/ARCHITECTURE.md` (Mermaid diagrams, benchmark table, quickstart, open-source/AI disclosures).
- [x] **Day 7 — Phase 6:** Full-stack E2E stress audit on live local servers (all 3 scenarios, chaos toggles, Run #1→Run #2 immunity, manual state fork, SSE `X-Accel-Buffering: no`, Light/Dark & Fullscreen Studio preview live).
- [x] **Day 7 — Phase 7:** Finalize Devpost write-up aligned to the 35% / 25% / 25% / 15% rubric + rehearse 2m 45s demo walkthrough script (`docs/DEVPOST_SUBMISSION.md`).
- [ ] **Day 7 — Phase 8:** Record 2m 45s 1080p/1440p Walkthrough Video, double-check live & GitHub links, and **Submit on Devpost!**
