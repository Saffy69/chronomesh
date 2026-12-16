---
description: Zyrelyx Global AI Hackathon rubric optimization, anti-wrapper enforcement, and submission compliance checklist.
---

# Zyrelyx Hackathon Rubric & Submission Gate Rules

Every feature decision and scope trade-off in ChronoMesh is governed by the official Zyrelyx Global AI Hackathon rubric:

1. **Technical Architecture & Engineering Depth (35%)**
   - Prioritize real distributed/systems engineering: DAG state checkpointing, parallel `asyncio` counterfactual branch execution, circuit breakers, deterministic verification gates, and low-latency SSE streaming.
   - Reject "thin prompt wrapper" shortcuts (e.g., asking a single LLM call to "pretend to debug and output fake JSON").
2. **Innovation & Originality (25%)**
   - Keep **Time-Travel Counterfactual Forking + Hot-Patched Policy Synthesis** front and center in both code architecture and UI visualization.
   - Always support **two time-travel modes**:
     1. *Autonomous Self-Healing Fork*: Triggered automatically when a circuit breaker trips.
     2. *Interactive Developer Time-Travel*: User clicks any historical DAG snapshot, edits state/prompt/model, and forks execution forward.
3. **Real-World Utility & Scalability (25%)**
   - Keep the `@mesh.node` Python SDK ergonomic (3–10 lines to instrument an existing multi-agent workflow) and expose an "Inspect SDK Code" drawer in the live app.
   - Surface quantitative business impact on every run: **Retries Saved**, **Latency Delta (ms)**, **Token Cost Delta ($)**, and **Invariant Pass Rate (%)**.
4. **Execution & Demo Clarity (15%)**
   - A judge landing on the public URL must understand and experience the full failure -> fork -> oracle -> hot-patch -> self-healed re-run cycle in **under 60 seconds** with zero login walls or user-supplied API keys required.

## Compliance & 1-Week Sprint Guardrails

- **Sprint Target:** Complete all 7 Days (8 Phases per Day) within **1 Week** — finishing ~1 week ahead of the official **December 31, 2026 @ 7:15 AM PST / 15:15 UTC** cutoff.
- **Context Compaction Cadence:** Update `docs/ROADMAP.md` checkboxes at the end of every phase; expect `/compact` checkpoints **after Phase 4 (Mid-Day)** and **after Phase 8 (End-of-Day)** each day.
- **Mandatory Disclosures in `README.md` & Devpost:** Clearly credit all open-source libraries, LLM providers/models used, and AI coding tools/assistance per official hackathon rules.
