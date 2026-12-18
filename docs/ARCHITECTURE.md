# ChronoMesh — Technical Architecture & System Invariants

This document details the engineering architecture, formal invariants, data model, verification math, and production resilience safeguards of **ChronoMesh**.

---

## 1. Design Philosophy & Core Invariants

ChronoMesh is engineered around **five non-negotiable architectural invariants**:

1. **Append-Only Content-Addressed Snapshots:** Every executed step produces an immutable `StateSnapshot` hashed over canonical sorted-key JSON (`SHA-256`, 64 hex chars). Historical snapshots are **never mutated in place**; both autonomous counterfactual forks and manual developer forks perform deep copy-on-write (`CoW`) clones referencing `parent_snapshot_id`.
2. **Deterministic Verification Before Promotion (Never LLM-as-Sole-Judge):** A recovery branch is **never** promoted solely on LLM self-reflection. Every counterfactual branch must pass hard programmatic gates — Pydantic tool argument/result schema validation, clean sandbox dry-run completion, zero breaker trips, domain invariants, and cost/latency budgets — before being ranked by a transparent 0–100 Pareto score.
3. **Structured, Inspectable Guardrail Policies (Zero `eval()`/`exec()`):** Synthesized hot-patches are typed Pydantic/YAML AST rules (`pre_tool_adapter`, `provider_failover`, `context_compaction`, `idempotency_guard`, `sql_read_only_guard`) versioned in SQLite/Postgres and toggleable live at runtime. Arbitrary code execution is impossible by construction.
4. **Clean Separation of Platform Core vs. Demo Scenarios:** `apps/engine/app/core/` and `apps/engine/app/sdk/` contain zero scenario-specific hardcoding. All three enterprise workloads (`finops_refund`, `sre_triage`, `sql_copilot`) are built strictly on top of the public `@mesh.node` SDK in `apps/engine/app/scenarios/`.
5. **Strict End-to-End Wire Contracts:** Every backend Pydantic v2 model in `apps/engine/app/schemas/` has a 1:1 synchronized Zod schema in `apps/web/src/lib/schemas.ts`, so any API drift fails fast at runtime and compile time (`mypy --strict` + `tsc --noEmit` with `noUncheckedIndexedAccess`).

---

## 2. End-to-End Self-Healing Control Loop

```mermaid
sequenceDiagram
    autonumber
    participant WF as "@mesh.node Workflow"
    participant DAG as "DAGRunner + CoW Checkpointer"
    participant BRK as "CircuitBreaker"
    participant TRI as "RootCauseTriage"
    participant FRK as "CounterfactualForkRunner"
    participant ORC as "DeterministicOracle"
    participant SYN as "PolicySynthesizer + Registry"
    participant UI as "Studio UI (SSE)"

    WF->>DAG: Execute node step
    DAG->>DAG: Persist immutable SHA-256 StateSnapshot
    DAG-->>UI: SSE node.checkpointed
    DAG->>BRK: Evaluate schema, loop, budget & domain invariants
    BRK-->>DAG: BreakerEvent (e.g. SCHEMA_VIOLATION)
    DAG-->>UI: SSE breaker.tripped
    DAG->>TRI: Analyze BreakerEvent + trunk snapshots
    TRI-->>FRK: RewindPlan (ancestor S_t-k + ranked strategies A/B/C)
    TRI-->>UI: SSE rewind.selected
    par Branch A: SchemaAndPayloadAdapter
        FRK->>FRK: CoW clone S_t-k + pre-tool schema patch
    and Branch B: ModelAndProviderFailover
        FRK->>FRK: CoW clone S_t-k + failover model route
    and Branch C: ContextSurgeon
        FRK->>FRK: CoW clone S_t-k + context compaction
    end
    FRK-->>UI: SSE fork.spawned + branch checkpoints
    FRK->>ORC: ForkBatchResult
    ORC->>ORC: Run hard gates + compute 0-100 Pareto scores
    ORC-->>UI: SSE oracle.scored (Promoted / Rejected)
    ORC->>SYN: Promote Pareto winner
    SYN->>SYN: Compile YAML policy + generate pytest regression fixture
    SYN-->>UI: SSE policy.patched + run.completed
```

---

## 3. Subsystem Deep Dive

### 3.1 Content-Addressed Checkpointing (`apps/engine/app/core/snapshot.py`)

- `canonical_json(payload)` serializes state deterministically (`sort_keys=True`, compact separators) so semantically identical states produce the exact same SHA-256 digest regardless of Python dict insertion order or transient telemetry jitter.
- `build_snapshot(...)` isolates caller-owned memory/message containers via `copy.deepcopy` before hashing and persisting.
- `clone_snapshot_state(...)` enforces copy-on-write branching for both autonomous forks (`BranchKind.COUNTERFACTUAL`) and interactive developer time-travel (`BranchKind.MANUAL_FORK`).

### 3.2 Deterministic Circuit Breakers (`apps/engine/app/core/breaker.py`)

Evaluated deterministically after every checkpoint in strict priority order:

1. **Tool Schema & HTTP Contract Gate:** Validates `tool_call.normalized_args` and `tool_result.payload` against typed Pydantic v2 models (`ToolSchemaContract`) and flags HTTP 4xx/5xx failures.
2. **Semantic Retry-Loop Detector:** Hashes `(tool_name, canonical_json(normalized_args))` across a rolling branch window (`loop_window=5`, `max_identical_tool_calls=2`) to halt infinite retry loops even when JSON keys are reordered.
3. **Resource & Context Budget Ceilings:** Enforces `max_context_tokens`, `max_cost_usd` (also globally capped via `CircuitBreaker.with_max_cost_ceiling(settings.max_run_cost_usd)`), `max_latency_ms`, and `max_step_retries`.
4. **Domain Invariants:** Evaluates pluggable per-node and global `InvariantCheck` predicates (e.g., Stripe double-refund idempotency guard, read-only SQL keyword & canonical column verification).

### 3.3 4-Mode Chaos Fault Proxy (`apps/engine/app/core/chaos.py`)

Provides toggleable, realistic enterprise failure injection directly from the Control Plane UI or REST API:

| Chaos Fault Mode | Simulated Production Incident | Neutralized By Policy Type |
| :--- | :--- | :--- |
| `schema_drift` | Upstream API renames `amount` → `amount_cents` (HTTP 422) | `pre_tool_adapter` |
| `http_429_storm` | Primary LLM/provider returns persistent HTTP 429 rate-limit storm | `provider_failover` |
| `context_poisoning` | Tool injects ~40K tokens of noisy log dump exceeding context budget | `context_compaction` |
| `idempotency_race` | Payment execution lacks deterministic idempotency key (duplicate payout risk) | `idempotency_guard` |

### 3.4 Parallel Counterfactual Fork Runner (`apps/engine/app/core/forker.py` & `strategies.py`)

- Executes up to 3 candidate recovery branches concurrently using `asyncio.gather(..., return_exceptions=True)` so an exception inside one speculative branch **never** cancels sibling branches.
- Each branch receives its own isolated DB session, copy-on-write state clone from $S_{t-k}$, and candidate strategy patch:
  - **Strategy A — `SchemaAndPayloadAdapter`:** Synthesizes declarative field transforms, idempotency key injection, or read-only SQL sanitization + column aliasing.
  - **Strategy B — `ModelAndProviderFailover`:** Routes around HTTP 429/5xx provider storms onto the configured fallback model (`gpt-4o-mini`).
  - **Strategy C — `ContextSurgeon`:** Compacts poisoned tool/message payloads down to signal-bearing fields within the context token ceiling.

### 3.5 Deterministic Verification Oracle (`apps/engine/app/core/oracle.py`)

Every counterfactual branch is scored deterministically on a `0–100` Pareto scale:

$$\text{Score} = \begin{cases} 0 & \text{if } \neg(\text{schema\_valid} \land \text{invariants\_passed} \land \text{dry\_run\_passed}) \\ 60 + 10 \cdot \mathbb{I}[\text{budget\_passed}] + \frac{15}{1 + C / C_0} + \frac{15}{1 + L / L_0} & \text{otherwise} \end{cases}$$

Where $C$ is branch cost in USD ($C_0 = \$0.005$) and $L$ is branch latency in ms ($L_0 = 500\text{ ms}$). Only the highest-scoring passing branch is promoted (`BranchOutcome.PROMOTED`); if zero branches satisfy all mandatory gates, the coordinator safely halts with `RunStatus.ESCALATED` and emits `run.escalated`.

### 3.6 Policy Synthesizer & Regression Exporter (`synthesizer.py` & `regression.py`)

- Compiles winning strategy patches into versioned `GuardrailPolicy` records with deterministic unified YAML diffs (`diff_policies`).
- Exports a standalone runnable `pytest` file (`GET /api/v1/policies/{policy_id}/regression`) containing the exact incident fixture and regression assertions — automatically verified via `ast.parse` in our benchmark and test suites.

### 3.7 Production Safeguards for Unattended Judging (`apps/engine/app/core/safeguards.py`)

Designed specifically to survive high-concurrency unattended judging windows:

- **Per-IP Sliding-Window Rate Limiter (`SlidingWindowRateLimiter`):** Protects all mutation routes (`POST /api/v1/runs`, `POST /api/v1/runs/{id}/fork`, `PATCH /api/v1/policies/{id}`) respecting `X-Forwarded-For` / `X-Real-IP`, returning HTTP `429` + `Retry-After` + `X-RateLimit-*` headers while keeping read-only inspection and SSE streams unrestricted.
- **UTC Daily USD Budget Cap (`DailyTokenBudgetTracker`):** Integrated into `MultiModelRouter`. Tracks live Gemini/OpenAI spend per UTC day and automatically switches to `RecordedFixtureProvider` when `CHRONOMESH_DAILY_BUDGET_USD` is reached so judge sessions never error out.
- **Per-Run Cost Ceiling:** Enforces `CHRONOMESH_MAX_RUN_COST_USD` deterministically on every run and manual fork via `CircuitBreaker.with_max_cost_ceiling`.
- **Reverse-Proxy Safe SSE Streaming:** `/api/v1/runs/{run_id}/stream` sets `X-Accel-Buffering: no`, `Cache-Control: no-cache`, supports `Last-Event-ID` cursor replay, and emits `: ping` keepalive comments every 15 seconds.

---

## 4. Persistence Schema (`apps/engine/app/db/models.py`)

SQLAlchemy 2.0 Async targeting SQLite-WAL (`PRAGMA journal_mode=WAL`) locally and `asyncpg` PostgreSQL in cloud production:

```mermaid
erDiagram
    RUNS ||--o{ SNAPSHOTS : contains
    RUNS ||--o{ EDGES : connects
    RUNS ||--o{ BREAKER_EVENTS : records
    RUNS ||--o{ ORACLE_SCORECARDS : ranks
    RUNS ||--o{ GUARDRAIL_POLICIES : synthesizes

    RUNS {
        string run_id PK
        string scenario_id
        string status
        float total_cost_usd
        float total_latency_ms
        int total_retries
        int healed_count
    }
    SNAPSHOTS {
        string snapshot_id PK
        string content_hash
        string run_id FK
        string parent_snapshot_id
        string branch_id
        string node_id
        string status
        json memory_state_json
    }
    GUARDRAIL_POLICIES {
        string policy_id PK
        int version
        string scenario_id
        string target_node_id
        string policy_type
        bool enabled
        json rule_spec_json
    }
```

---

## 5. Frontend Studio Architecture (`apps/web`)

- **Framework:** Next.js 15 App Router, React 19, strict TypeScript (`noUncheckedIndexedAccess: true`), Tailwind CSS v4.
- **Real-Time Hydration:** `useRunStream.ts` connects to `/api/v1/runs/{run_id}/stream` via `EventSource` with automatic reconnection, sequence deduplication, and full REST hydration fallback on reload or missed frames.
- **Deterministic Swimlane DAG Layout (`src/lib/dagLayout.ts`):** Projects the main trunk into lane `0` and counterfactual/manual forks into deterministic parallel lanes `1..N` with zero node overlap and animated rewind/promotion edges.
- **Fullscreen Studio Shell (`ControlPlaneShell.tsx`):** Portal-mounted (`document.body`) edge-to-edge Fullscreen Studio Mode with `Esc` exit, draggable split-pane Inspector resize handle (`320px–680px`), collapsible Inspector (`I`), floating frosted-glass Canvas Command Dock (zoom/fit `F`/shortcuts `?`), and seamless Light (*Porcelain & Electric Cobalt*) / Dark (*Obsidian Observatory*) theming via semantic CSS tokens (`globals.css`).
- **Custom WebGL Temporal Rift (`TemporalRiftCanvas.tsx`):** Zero-library hand-written GLSL fragment shader compositing pointer-driven paper tears, layered parallax underworld video textures, alpha-masked foreground clockwork, and instant WebP poster pre-hydration with `prefers-reduced-motion` support.
