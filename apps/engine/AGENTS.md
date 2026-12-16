---
description: Backend engineering rules for ChronoMesh Python FastAPI control plane, state graph engine, parallel forker, oracle, and SDK.
---

# ChronoMesh Engine Rules (`apps/engine/AGENTS.md`)

## 1. Python & FastAPI Standards

- Target **Python 3.12+** managed with `uv` (`pyproject.toml`).
- Use **Pydantic v2** (`ConfigDict(frozen=True)` for immutable snapshot payloads and SSE events) and explicit return type annotations on every function.
- All I/O (LLM calls, DB persistence, sandbox tool calls, SSE pub/sub) MUST be non-blocking `async`/`await`. Never call blocking `time.sleep` or synchronous `requests` inside async routes or runner tasks (use `asyncio.sleep` and `httpx.AsyncClient`).

## 2. State Graph & Counterfactual Forking Rules

- **Canonical Hashing (`core/snapshot.py`):** Serialize state dictionaries with `json.dumps(..., sort_keys=True, separators=(",", ":"))` before SHA-256 hashing so identical states always produce identical content hashes.
- **Copy-on-Write Isolation (`core/forker.py`):** Deep-copy (`copy.deepcopy` or Pydantic `.model_copy(deep=True)`) the ancestor `StateSnapshot` before passing state into parallel counterfactual branches (`asyncio.gather(..., return_exceptions=True)`). One crashing branch must NEVER cancel or corrupt sibling branches.
- **Circuit Breaker Determinism (`core/breaker.py`):** Evaluate fast deterministic checks in order:
  1. Schema / tool contract validation
  2. Semantic loop detection (repeated `(tool_name, canonical_args_hash)` within window)
  3. Cost & latency budget ceilings
  4. Node-specific domain invariant functions (`Callable[[SnapshotState], InvariantResult]`)

## 3. Oracle & Policy Synthesizer Rules

- **`core/oracle.py`:** Must output a transparent `OracleScorecard` per branch containing boolean pass/fail flags (`schema_valid`, `invariants_passed`, `dry_run_passed`), detailed failure reasons, measured `latency_ms`, `cost_usd`, and composite Pareto score.
- **`core/synthesizer.py`:** Synthesize declarative policy rules (`PreToolAdapterPolicy`, `ProviderFailoverPolicy`, `ContextCompactionPolicy`, `IdempotencyGuardPolicy`) serialized as validated Pydantic models—never `eval()` or arbitrary untrusted `exec()` code generation.

## 4. Typed SSE Streaming Contract

- Every SSE message emitted on `/api/v1/runs/{run_id}/stream` MUST carry:
  `event_id`, `run_id`, `timestamp_iso`, `event_type`, `branch_id`, `snapshot_id`, and `payload`.
- Include heartbeat ping comments (`: ping\n\n`) every 15 seconds so reverse proxies (Vercel/Railway/Fly/Nginx) never drop live streams.
