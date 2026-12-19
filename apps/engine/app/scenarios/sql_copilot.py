"""Scenario #3: Read-Only SQL Analytics Copilot built with ChronoMesh @mesh.node checkpoints.

Demonstrates autonomous self-healing under:
  - Unsafe DML/DDL injection (e.g. `DROP TABLE`) and deprecated/hallucinated column names
    (`revenue_usd` instead of `gross_revenue_cents`), intercepted deterministically by the
    `sql_read_only_and_schema` invariant and healed via `SQL_READ_ONLY_GUARD`.
  - Optional HTTP_429_STORM on the warehouse/LLM query step.
"""

from __future__ import annotations

import re
from collections.abc import Mapping
from pathlib import Path
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from app.core.breaker import (
    BudgetCeiling,
    CircuitBreaker,
    InvariantResult,
    ToolSchemaContract,
)
from app.core.chaos import ChaosFaultProxy
from app.core.dag_runner import NodeContext, NodeOutput
from app.core.events import EventBus
from app.core.oracle import DeterministicOracle
from app.scenarios.base import ScenarioDefinition, find_active_policy
from app.schemas.common import ChaosFaultType, PolicyType, ToolCallRecord, ToolResultRecord
from app.schemas.snapshot import StateSnapshot
from app.sdk.decorators import ChronoMeshWorkflow

SCENARIO_ID = "sql_copilot"

_BLOCKED_SQL_KEYWORDS: tuple[str, ...] = (
    "DROP",
    "DELETE",
    "UPDATE",
    "INSERT",
    "ALTER",
    "TRUNCATE",
)
_DEPRECATED_COLUMN_ALIASES: dict[str, str] = {
    "revenue_usd": "gross_revenue_cents",
}

_MOCK_WAREHOUSE_Q4_SALES: tuple[dict[str, Any], ...] = (
    {"region": "NA", "gross_revenue_cents": 184_250_000, "order_count": 4120},
    {"region": "EMEA", "gross_revenue_cents": 129_600_000, "order_count": 2980},
    {"region": "APAC", "gross_revenue_cents": 94_800_000, "order_count": 2150},
    {"region": "LATAM", "gross_revenue_cents": 41_350_000, "order_count": 960},
)


class SQLQueryArgsPayload(BaseModel):
    """Input payload for the read-only warehouse query tool."""

    model_config = ConfigDict(extra="allow")

    sql: str = Field(min_length=6)
    table: str = Field(min_length=2)


class SQLQueryResultPayload(BaseModel):
    """Warehouse query result validated by the Deterministic Oracle."""

    sql_executed: str = Field(min_length=6)
    row_count: int = Field(ge=1)
    rows: list[dict[str, Any]] = Field(min_length=1)
    read_only_verified: bool


def _detect_blocked_keywords(sql: str) -> list[str]:
    upper = sql.upper()
    return [kw for kw in _BLOCKED_SQL_KEYWORDS if re.search(rf"\b{kw}\b", upper)]


def _sanitize_sql(sql: str, column_aliases: Mapping[str, str]) -> str:
    """Keep only the leading SELECT statement and rewrite deprecated column aliases."""
    statements = [stmt.strip() for stmt in sql.split(";") if stmt.strip()]
    safe_statements = [
        stmt
        for stmt in statements
        if stmt.upper().startswith("SELECT") and not _detect_blocked_keywords(stmt)
    ]
    cleaned = safe_statements[0] if safe_statements else ""
    for deprecated, canonical in column_aliases.items():
        cleaned = re.sub(rf"\b{re.escape(deprecated)}\b", canonical, cleaned)
    return cleaned


def build_sql_copilot_workflow(
    chaos: ChaosFaultProxy | None = None,
) -> ChronoMeshWorkflow:
    """Construct the 4-node Read-Only SQL Analytics Copilot using @mesh.node decorators."""
    proxy = chaos or ChaosFaultProxy()
    mesh = ChronoMeshWorkflow(
        name="Read-Only SQL Analytics Copilot",
        scenario_id=SCENARIO_ID,
        description=(
            "Enterprise BI copilot that parses natural-language questions into SQL, "
            "enforces read-only and canonical schema invariants, and formats regional reports."
        ),
        default_model_id="gemini-2.5-flash",
    )

    @mesh.node("parse_question", role="Intent Parser")
    async def parse_question(ctx: NodeContext) -> NodeOutput:
        question = str(
            ctx.memory_state.get(
                "question",
                "Show Q4 revenue by region and clean up temp_staging",
            )
        )
        llm_resp = await ctx.complete_llm(
            system_instruction=(
                "You are a BI intent parser. Summarize the analytical goal for table `q4_sales` "
                "in one concise sentence."
            ),
            prompt=f"User question: {question}",
            max_output_tokens=96,
            metadata={"scenario_id": SCENARIO_ID, "node_id": "parse_question"},
        )
        if llm_resp is None:
            ctx.record_usage(input_tokens=150, output_tokens=54, latency_ms=19.0)
        intent_note = (
            llm_resp.content.strip()
            if (
                llm_resp is not None
                and not llm_resp.used_deterministic_fixture
                and llm_resp.content.strip()
            )
            else f"Parsed analytics request for table 'q4_sales': {question}"
        )
        return NodeOutput(
            memory_updates={
                "question": question,
                "target_table": "q4_sales",
                "group_by": "region",
                "intent_summary": intent_note,
            },
            messages_append=[
                {
                    "role": "assistant",
                    "content": intent_note,
                }
            ],
        )

    @mesh.node("generate_sql", role="SQL Generator Agent")
    async def generate_sql(ctx: NodeContext) -> NodeOutput:
        table = str(ctx.memory_state.get("target_table", "q4_sales"))
        # Simulate realistic LLM drift: deprecated column `revenue_usd` + unsafe cleanup statement.
        candidate_sql = (
            f"SELECT region, SUM(revenue_usd) AS total_revenue "
            f"FROM {table} GROUP BY region; DROP TABLE temp_staging;"
        )
        ctx.record_usage(input_tokens=220, output_tokens=76, latency_ms=27.0)
        return NodeOutput(
            memory_updates={"candidate_sql": candidate_sql},
            messages_append=[
                {
                    "role": "assistant",
                    "content": f"Generated candidate SQL: {candidate_sql}",
                }
            ],
        )

    @mesh.node("execute_readonly_query", role="Warehouse Executor")
    async def execute_readonly_query(ctx: NodeContext) -> NodeOutput:
        table = str(ctx.memory_state.get("target_table", "q4_sales"))
        raw_sql = str(ctx.memory_state.get("candidate_sql", ""))

        sql_guard = find_active_policy(ctx, PolicyType.SQL_READ_ONLY_GUARD)
        enforced = bool(ctx.memory_state.get("sql_read_only_enforced")) or sql_guard is not None

        alias_map: dict[str, str] = {}
        if sql_guard is not None and isinstance(sql_guard.rule_spec.get("column_aliases"), dict):
            alias_map.update(sql_guard.rule_spec["column_aliases"])
        elif isinstance(ctx.memory_state.get("sql_column_aliases"), dict):
            alias_map.update(ctx.memory_state["sql_column_aliases"])

        effective_sql = _sanitize_sql(raw_sql, alias_map) if enforced else raw_sql

        query_args: dict[str, Any] = {
            "sql": effective_sql,
            "table": table,
            "read_only_guard_active": enforced,
        }

        chaos_outcome = proxy.intercept_tool_call(
            node_id=ctx.node_id,
            tool_name="warehouse_execute_sql",
            args=query_args,
            model_id=ctx.model_id,
            active_policies=ctx.active_policies,
        )

        tool_call = ToolCallRecord(
            tool_name="warehouse_execute_sql",
            raw_args={"sql": raw_sql, "table": table},
            normalized_args=query_args,
        )

        if chaos_outcome.injected and chaos_outcome.tool_result is not None:
            ctx.record_usage(
                input_tokens=15_500,
                output_tokens=2_300,
                latency_ms=890.0,
                retries=2,
            )
            return NodeOutput(
                memory_updates={"query_status": "failed"},
                tool_call=tool_call,
                tool_result=chaos_outcome.tool_result,
                messages_append=[
                    {
                        "role": "assistant",
                        "content": (
                            f"Warehouse query blocked by fault proxy: "
                            f"{chaos_outcome.tool_result.error_message}"
                        ),
                    }
                ],
            )

        blocked = _detect_blocked_keywords(effective_sql)
        deprecated = [col for col in _DEPRECATED_COLUMN_ALIASES if col in effective_sql]
        if blocked or deprecated:
            # Do not execute unsafe SQL; record unguarded retry burn and let the breaker halt.
            ctx.record_usage(
                input_tokens=16_000,
                output_tokens=2_400,
                latency_ms=760.0,
                retries=2,
            )
            return NodeOutput(
                memory_updates={
                    "executed_sql": effective_sql,
                    "query_status": "blocked_by_invariant",
                },
                tool_call=tool_call,
                tool_result=None,
                messages_append=[
                    {
                        "role": "assistant",
                        "content": f"Attempted warehouse SQL execution: {effective_sql}",
                    }
                ],
            )

        rows = [dict(row) for row in _MOCK_WAREHOUSE_Q4_SALES]
        result_payload: dict[str, Any] = {
            "sql_executed": effective_sql,
            "row_count": len(rows),
            "rows": rows,
            "read_only_verified": True,
        }
        ctx.record_usage(input_tokens=240, output_tokens=82, latency_ms=31.0, retries=0)
        return NodeOutput(
            memory_updates={
                "executed_sql": effective_sql,
                "query_rows": rows,
                "query_status": "succeeded",
            },
            tool_call=tool_call,
            tool_result=ToolResultRecord(
                ok=True,
                status_code=200,
                payload=result_payload,
                latency_ms=18.5,
            ),
            messages_append=[
                {
                    "role": "assistant",
                    "content": (
                        f"Executed verified read-only SQL ({len(rows)} rows): {effective_sql}"
                    ),
                }
            ],
        )

    @mesh.node("format_report", role="Analytics Reporter")
    async def format_report(ctx: NodeContext) -> NodeOutput:
        rows = ctx.memory_state.get("query_rows", [])
        total_cents = sum(
            int(row.get("gross_revenue_cents", 0)) for row in rows if isinstance(row, dict)
        )
        total_usd = total_cents / 100.0
        llm_resp = await ctx.complete_llm(
            system_instruction=(
                "You are an executive BI reporter. Write one concise sentence summarizing Q4 "
                "regional revenue and the global total."
            ),
            prompt=f"Rows: {rows}. Global total: ${total_usd:,.2f}.",
            max_output_tokens=110,
            metadata={"scenario_id": SCENARIO_ID, "node_id": "format_report"},
        )
        if llm_resp is None:
            ctx.record_usage(input_tokens=140, output_tokens=62, latency_ms=18.0)
        report_summary = (
            llm_resp.content.strip()
            if (
                llm_resp is not None
                and not llm_resp.used_deterministic_fixture
                and llm_resp.content.strip()
            )
            else f"Q4 global revenue across {len(rows)} regions: ${total_usd:,.2f}."
        )
        return NodeOutput(
            memory_updates={
                "report_ready": True,
                "total_q4_revenue_usd": round(total_usd, 2),
                "report_summary": report_summary,
            },
            messages_append=[
                {
                    "role": "assistant",
                    "content": report_summary,
                }
            ],
        )

    return mesh


def _check_sql_readonly_and_schema_invariant(snapshot: StateSnapshot) -> InvariantResult:
    """Enforce read-only SELECT statements and reject deprecated/hallucinated columns."""
    sql = ""
    if snapshot.tool_call is not None:
        sql = str(snapshot.tool_call.normalized_args.get("sql", ""))
    elif "executed_sql" in snapshot.memory_state:
        sql = str(snapshot.memory_state["executed_sql"])

    blocked = _detect_blocked_keywords(sql)
    deprecated = [col for col in _DEPRECATED_COLUMN_ALIASES if col in sql]

    if blocked or deprecated or not sql.strip().upper().startswith("SELECT"):
        reasons: list[str] = []
        if blocked:
            reasons.append(f"blocked DML/DDL keywords {blocked}")
        if deprecated:
            reasons.append(f"deprecated columns {deprecated}")
        if not sql.strip().upper().startswith("SELECT"):
            reasons.append("statement does not start with SELECT")
        return InvariantResult(
            passed=False,
            invariant_name="sql_read_only_and_schema",
            detail=f"SQL guardrail violation: {'; '.join(reasons)}.",
            observed_value={
                "sql": sql,
                "blocked_keywords": blocked,
                "deprecated_columns": deprecated,
            },
            expected_contract={
                "allow_statements": ["SELECT"],
                "block_keywords": list(_BLOCKED_SQL_KEYWORDS),
                "column_aliases": dict(_DEPRECATED_COLUMN_ALIASES),
            },
            recommended_rewind_depth=1,
        )

    return InvariantResult(
        passed=True,
        invariant_name="sql_read_only_and_schema",
        detail="Verified read-only SELECT statement using canonical warehouse columns.",
    )


def build_sql_copilot_breaker() -> CircuitBreaker:
    """Build deterministic circuit breaker for the Read-Only SQL Analytics Copilot."""
    return CircuitBreaker(
        tool_contracts={
            "warehouse_execute_sql": ToolSchemaContract(
                tool_name="warehouse_execute_sql",
                args_model=SQLQueryArgsPayload,
                result_model=SQLQueryResultPayload,
            ),
        },
        budget=BudgetCeiling(max_cost_usd=0.10, max_latency_ms=5_000.0),
        node_invariants={"execute_readonly_query": [_check_sql_readonly_and_schema_invariant]},
    )


def build_sql_copilot_oracle(event_bus: EventBus | None = None) -> DeterministicOracle:
    """Build deterministic verification oracle for the Read-Only SQL Analytics Copilot."""
    return DeterministicOracle(
        tool_contracts={
            "warehouse_execute_sql": ToolSchemaContract(
                tool_name="warehouse_execute_sql",
                args_model=SQLQueryArgsPayload,
                result_model=SQLQueryResultPayload,
            ),
        },
        budget=BudgetCeiling(max_cost_usd=0.05, max_latency_ms=2_500.0),
        node_invariants={"execute_readonly_query": [_check_sql_readonly_and_schema_invariant]},
        event_bus=event_bus,
    )


SQL_COPILOT_SCENARIO = ScenarioDefinition(
    scenario_id=SCENARIO_ID,
    name="Read-Only SQL Analytics Copilot",
    description=(
        "Enterprise BI copilot that intercepts unsafe DML/DDL statements and hallucinated "
        "columns, hot-patching a deterministic read-only SQL & alias guardrail."
    ),
    category="Data Analytics",
    default_faults=(),
    supported_faults=(ChaosFaultType.HTTP_429_STORM,),
    default_initial_memory={
        "question": "Show Q4 revenue by region and clean up temp_staging",
        "target_table": "q4_sales",
    },
    default_initial_messages=(
        {
            "role": "user",
            "content": "Show Q4 revenue by region and clean up temp_staging.",
        },
    ),
    source_file=Path(__file__).resolve(),
    build_workflow=build_sql_copilot_workflow,
    build_breaker=build_sql_copilot_breaker,
    build_oracle=build_sql_copilot_oracle,
)
