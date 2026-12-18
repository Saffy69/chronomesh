# ChronoMesh

**Autonomous Time-Travel Debugging & Self-Healing Control Plane for Multi-Agent Systems**

> *Passive observability tools tell you why your AI agent crashed at 3:00 AM. ChronoMesh freezes the graph, rewinds to a content-addressed SHA-256 checkpoint, runs parallel counterfactual recovery forks, promotes the Pareto-optimal branch via a Deterministic Verification Oracle, hot-patches a structured YAML guardrail policy, and exports a standalone `pytest` regression fixture — so the next identical fault completes in **0 retries**.*

---

## Why ChronoMesh?

Production multi-agent workflows fail silently and expensively: silent upstream API schema drift (`amount` → `amount_cents`), HTTP 429 provider storms, 40K-token poisoned tool logs, duplicate non-idempotent financial payouts, and hallucinated/destructive SQL queries. Traditional agent observability stacks (LangSmith, Arize Phoenix, Helicone) are **read-only post-mortems** — they log the fire without putting it out.

ChronoMesh introduces an **active execution control plane**:

1. **Content-Addressed SHA-256 State Checkpoints (`@mesh.node`)** — Every workflow step is persisted as an immutable, copy-on-write `StateSnapshot` with a deterministic canonical-JSON SHA-256 digest.
2. **Deterministic Circuit Breakers** — Enforces Pydantic tool contracts, semantic retry-loop detection, token/cost/latency ceilings, and domain invariants on every transition — halting runaway agents before damage occurs.
3. **Parallel `asyncio` Counterfactual Fork Runner** — On a breaker trip, Root-Cause Triage selects the optimal ancestor checkpoint $S_{t-k}$ and concurrently executes isolated recovery branches (`SchemaAndPayloadAdapter`, `ModelAndProviderFailover`, `ContextSurgeon`) with zero mutation to the original trunk.
4. **Deterministic Verification Oracle (Never LLM-as-Sole-Judge)** — Scores every branch against hard programmatic gates (schema validity, dry-run completion, domain invariants, budgets) and ranks passing branches by a transparent 0–100 cost/latency Pareto score.
5. **Structured Guardrail Policy Hot-Patcher & `pytest` Regression Exporter** — Compiles the winning strategy into a versioned, human-inspectable YAML policy (`zero eval()/exec()`) with live runtime toggle and an auto-generated standalone `pytest` regression suite.
6. **Interactive Time-Travel Studio UI** — Fullscreen-capable React Flow DAG canvas with draggable 3-Tab Inspector (*State Time-Machine & JSON Diff*, *Oracle Scorecard*, *Guardrail Policy Diff & Regression Export*), live *"Edit State JSON & Fork From Here"* developer time-travel, 1-click Chaos Fault Injection, `@mesh.node` SDK source viewer, and Light/Dark editorial themes.

---

## Architecture Overview

```mermaid
flowchart LR
    SDK["@mesh.node Python SDK"] --> DAG["Async DAG Runner"]
    CHAOS["4-Mode Chaos Proxy"] -.-> DAG
    DAG --> SNAP["Immutable SHA-256 Snapshots (SQLite WAL / Postgres)"]
    DAG --> BRK["Deterministic Circuit Breaker"]
    BRK -->|Healthy| NEXT["Next Node / Completed"]
    BRK -->|Breaker Tripped| TRIAGE["Root-Cause Triage (Rewind S_t-k)"]
    TRIAGE --> FORK["Parallel asyncio Counterfactual Forker (A / B / C)"]
    FORK --> ORACLE["Deterministic Verification Oracle (Pareto Score)"]
    ORACLE -->|Winner Promoted| SYNTH["YAML Policy Synthesizer + pytest Exporter"]
    ORACLE -->|All Failed| ESC["Safe Escalation"]
    SYNTH -->|Hot-Patched Live| REG["Versioned Policy Registry"]
    REG -.->|0-Retry Immunity on Run #2| DAG
    DAG --> SSE["Typed SSE Stream (15s Heartbeat)"]
    SSE --> UI["Next.js 15 Studio UI + React Flow DAG"]
```

For deep design specifications, data schemas, Pareto scoring equations, and security invariants, see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## Measured Benchmark Results (40 Isolated Trials)

Executed via `uv run --project apps/engine python scripts/benchmark_healing.py` — **40 isolated two-pass trials (80 full multi-agent DAG executions)** across all 3 enterprise scenarios and all 4 chaos fault modes + unsafe SQL/column drift, each booted on a fresh SQLite-WAL database with zero policy carry-over. Full per-trial data is recorded in [docs/BENCHMARK_RESULTS.md](docs/BENCHMARK_RESULTS.md) and [docs/benchmark_results.json](docs/benchmark_results.json).

| Metric | Measured Result |
| :--- | :---: |
| **Autonomous Recovery Rate (Run #1)** | **100.0%** (40 / 40) |
| **Structured Policy Synthesis & AST-Valid `pytest` Export** | **100.0%** (40 / 40) |
| **Run #2 Zero-Retry Immunity Rate (Same Active Fault)** | **100.0%** (40 / 40) |
| **Mean Retries Saved (Run #1 → Run #2)** | **5.00 → 0.00** (**-100%**) |
| **Mean Workflow Latency Reduction** | **-90.0%** (`1119.8 ms` → `111.8 ms`) |
| **Mean Token Cost Reduction** | **-93.8%** (`$0.004937` → `$0.000307`) |
| **Mean Promoted Oracle Pareto Score** | **97.73 / 100** |
| **Suite Wall-Clock Runtime (80 DAG Runs)** | **7.94 s** |

### Per-Cohort Breakdown (8 Trials × 5 Fault Cohorts)

| Enterprise Scenario & Fault Cohort | Healed | Run #2 Immunity | Promoted Strategy | Synthesized Guardrail | Retries (R1→R2) | Latency Delta | Cost Delta |
| :--- | :---: | :---: | :--- | :--- | :---: | :---: | :---: |
| **FinOps Refund** · Schema Drift (`amount` → `amount_cents`) | 100% | 100% | `SchemaAndPayloadAdapter` | `pre_tool_adapter` | 5.0 → 0.0 | **-88.7%** | **-93.4%** |
| **FinOps Refund** · Idempotency Race (Duplicate Payout) | 100% | 100% | `SchemaAndPayloadAdapter` | `idempotency_guard` | 5.0 → 0.0 | **-88.7%** | **-93.4%** |
| **SRE Triage** · Upstream HTTP 429 Storm | 100% | 100% | `ModelAndProviderFailover` | `provider_failover` | 6.0 → 0.0 | **-91.9%** | **-92.9%** |
| **SRE Triage** · 40K-Token Context Poisoning | 100% | 100% | `ContextSurgeon` | `context_compaction` | 4.0 → 0.0 | **-90.4%** | **-95.1%** |
| **SQL Analytics Copilot** · Unsafe DDL & Deprecated Column | 100% | 100% | `SchemaAndPayloadAdapter` | `sql_read_only_guard` | 5.0 → 0.0 | **-88.9%** | **-93.3%** |

---

## Developer SDK (`@mesh.node`)

Adding ChronoMesh time-travel checkpointing and autonomous self-healing requires decorating existing async Python agent nodes — zero proprietary graph DSL lock-in:

```python
from app.core.dag_runner import NodeContext, NodeOutput
from app.sdk.decorators import ChronoMeshWorkflow

mesh = ChronoMeshWorkflow(
    name="FinOps Refund Swarm",
    scenario_id="finops_refund",
    default_model_id="gemini-2.5-flash",
)

@mesh.node("validate_invoice", role="Invoice Auditor")
async def validate_invoice(ctx: NodeContext) -> NodeOutput:
    ctx.record_usage(input_tokens=180, output_tokens=64, latency_ms=22.0)
    return NodeOutput(memory_updates={"invoice_verified": True, "amount_usd": 49.95})
```

Every decorated node automatically records immutable SHA-256 `StateSnapshot` checkpoints, token/latency/USD telemetry, tool call payloads, and policy applications.

---

## Quickstart

### Option A: One-Command Docker Compose (Recommended)

```bash
cp .env.example .env
docker compose up --build
```

- **Studio UI:** `http://localhost:3000`
- **Engine API & OpenAPI Docs:** `http://localhost:8000/docs`
- **Engine Health & Budget Telemetry:** `http://localhost:8000/healthz`

> ChronoMesh runs cleanly out-of-the-box with **zero API keys required** thanks to its deterministic fixture resilience mode (`CHRONOMESH_DETERMINISTIC_FALLBACK_ENABLED=true`), and automatically upgrades to live Gemini / OpenAI routing when `CHRONOMESH_GEMINI_API_KEY` or `CHRONOMESH_OPENAI_API_KEY` is provided.

### Option B: Local Development (uv + Node 22)

```bash
# 1. Start FastAPI Control Plane Engine (Terminal 1)
cd apps/engine
uv sync
CHRONOMESH_CORS_ORIGINS='["http://localhost:3000","http://127.0.0.1:3000"]' \
  uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload

# 2. Start Next.js 15 Studio UI (Terminal 2)
cd apps/web
npm ci
NEXT_PUBLIC_ENGINE_URL=http://127.0.0.1:8000 npm run dev
```

---

## Production Cloud Deployment

Pre-configured deployment manifests are included at the repository root:

- **FastAPI Engine (`apps/engine/Dockerfile`):** Ready for **Railway** ([railway.toml](railway.toml)) or **Render** ([render.yaml](render.yaml)) with persistent `/app/data` SQLite-WAL volume (or `asyncpg` Postgres via `CHRONOMESH_DATABASE_URL`), `/healthz` probes, per-IP sliding-window rate limiting on mutations, and a UTC daily USD budget cap that falls back seamlessly to deterministic fixtures.
  - Set `CHRONOMESH_CORS_ORIGINS='["https://<your-web-domain>.vercel.app"]'` (JSON array format).
  - `/api/v1/runs/{run_id}/stream` sends `X-Accel-Buffering: no`, `Cache-Control: no-cache`, and 15-second `: ping` keepalives for reverse-proxy SSE reliability.
- **Next.js 15 Studio UI ([apps/web/vercel.json](apps/web/vercel.json)):** Import the repo on **Vercel**, set Root Directory to `apps/web`, and set `NEXT_PUBLIC_ENGINE_URL=https://<your-engine-domain>`.

---

## REST & SSE API Reference

| Method & Endpoint | Description |
| :--- | :--- |
| `GET /healthz` | Liveness, SQLite WAL / DB status, UTC daily USD budget & rate-limit status |
| `GET /api/v1/scenarios` | List all 3 built-in enterprise multi-agent scenarios & default fault profiles |
| `GET /api/v1/scenarios/{id}/source` | Return the actual `@mesh.node` Python SDK source code for a scenario |
| `GET /api/v1/runs` | List recent execution runs ordered newest-first |
| `POST /api/v1/runs` | Launch a scenario run with optional chaos config & autonomous healing (rate-limited) |
| `GET /api/v1/runs/{run_id}` | Hydrate complete DAG nodes, snapshots, edges, breaker events, scorecards & policies |
| `GET /api/v1/runs/{run_id}/snapshots/{snap_id}` | Retrieve full immutable snapshot + structured parent memory diff |
| `POST /api/v1/runs/{run_id}/fork` | Developer time-travel: patch historical snapshot JSON/model & replay forward (rate-limited) |
| `GET /api/v1/runs/{run_id}/stream` | Typed Server-Sent Events (`text/event-stream`) with `Last-Event-ID` replay & 15s keepalive |
| `GET /api/v1/policies` | List synthesized guardrail policies with rendered YAML & unified diff |
| `PATCH /api/v1/policies/{policy_id}` | Live runtime enable/disable toggle without server restart (rate-limited) |
| `GET /api/v1/policies/{policy_id}/regression` | Export incident JSON fixture & runnable standalone `pytest` regression suite |

---

## Verification & Quality Gates

```bash
# Backend unit + API E2E + safeguard tests, strict mypy, and ruff lint
cd apps/engine
uv run pytest
uv run mypy app
uv run ruff check app tests

# Frontend strict TypeScript, ESLint, and production Next.js build
cd apps/web
npx tsc --noEmit
npm run lint
npm run build

# Re-run the 40-trial healing & immunity benchmark
uv run --project apps/engine python scripts/benchmark_healing.py
```

---

## Repository Layout

```text
chronomesh/
├── apps/
│   ├── engine/                 # Python 3.12 + FastAPI Control Plane Engine
│   │   ├── app/
│   │   │   ├── api/            # REST + SSE routers (runs, scenarios, policies, stream)
│   │   │   ├── core/           # Snapshot CoW, DAG runner, breakers, chaos, forker, oracle, synthesizer, safeguards
│   │   │   ├── db/             # SQLAlchemy 2.0 async models & append-only repository
│   │   │   ├── scenarios/      # 3 enterprise @mesh.node workloads (FinOps, SRE, SQL)
│   │   │   ├── schemas/        # Canonical Pydantic v2 domain & SSE contracts
│   │   │   └── sdk/            # @mesh.node decorator & ChronoMeshWorkflow SDK
│   │   ├── tests/              # 55 unit, E2E, SSE, self-healing & safeguard tests
│   │   └── Dockerfile
│   └── web/                    # Next.js 15 + React 19 + React Flow Studio UI
│       ├── public/media/       # Custom editorial horological/architectural visual & video loops
│       ├── src/
│       │   ├── app/            # App Router layout, global light/dark tokens, landing + studio page
│       │   ├── components/     # DAG canvas, fullscreen studio shell, 3-tab inspector, WebGL rift
│       │   ├── hooks/          # Typed EventSource SSE hook with REST hydration fallback
│       │   ├── lib/            # 1:1 Zod wire schemas, typed API client, DAG swimlane layout
│       │   └── store/          # Zustand run/inspector/policy state store
│       ├── Dockerfile
│       └── vercel.json
├── docs/
│   ├── ARCHITECTURE.md         # Deep technical architecture & invariants
│   ├── BENCHMARK_RESULTS.md    # Measured 40-trial healing & immunity report
│   ├── DEVPOST_SUBMISSION.md   # Rubric-aligned submission summary & 2m 45s demo script
│   └── ROADMAP.md              # 7-day execution tracker
├── scripts/
│   └── benchmark_healing.py    # Reproducible 40-trial benchmark harness
├── docker-compose.yml
├── railway.toml
└── render.yaml
```

---

## Open-Source, Pre-Existing Components & AI Disclosure

In accordance with hackathon transparency guidelines:

- **Built Fresh for This Hackathon:** The entire ChronoMesh control plane engine (`apps/engine`), `@mesh.node` SDK, copy-on-write SHA-256 checkpointer, deterministic circuit breakers, 4-mode chaos fault proxy, parallel counterfactual fork runner, deterministic verification oracle, YAML guardrail synthesizer, `pytest` regression exporter, Next.js 15 Studio UI (`apps/web`), hand-written GLSL WebGL Temporal Rift shader, and 40-trial benchmark suite were designed and built from scratch during the hackathon build window.
- **Open-Source Frameworks & Libraries Used:** FastAPI, Pydantic v2, SQLAlchemy 2.0, `aiosqlite`, PyYAML, `httpx`, `uvicorn`, Next.js 15, React 19, Tailwind CSS v4, `@xyflow/react`, Zustand, Zod, and `lucide-react`.
- **AI Assistance Disclosure:** AI coding assistants (Antigravity / Gemini) were used for collaborative engineering, test generation, and refactoring; custom generative media prompts were used to produce the original horological/architectural artwork and video loops in `apps/web/public/media/`. All architectural decisions, deterministic verification invariants, benchmarks, and automated test suites were verified directly against live execution.
