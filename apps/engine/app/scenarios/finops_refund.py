"""Scenario #1: FinOps Refund Swarm built with ChronoMesh @mesh.node checkpoints.

Demonstrates autonomous self-healing under:
  - SCHEMA_DRIFT: payment gateway upgraded `amount` (float dollars) -> `amount_cents` (int).
  - IDEMPOTENCY_RACE: concurrent retry hits HTTP 409 without an `idempotency_key`.
"""

from __future__ import annotations

import hashlib
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.core.breaker import (
    BudgetCeiling,
    CircuitBreaker,
    InvariantResult,
    ToolSchemaContract,
)
from app.core.chaos import ChaosFaultProxy, SchemaDriftSpec
from app.core.dag_runner import NodeContext, NodeOutput
from app.core.events import EventBus
from app.core.oracle import DeterministicOracle
from app.scenarios.base import ScenarioDefinition, find_active_policy
from app.schemas.common import ChaosFaultType, PolicyType, ToolCallRecord, ToolResultRecord
from app.schemas.snapshot import StateSnapshot
from app.sdk.decorators import ChronoMeshWorkflow

SCENARIO_ID = "finops_refund"

_MOCK_LEDGER: dict[str, dict[str, Any]] = {
    "ord_98421": {
        "customer_id": "cust_4409",
        "original_amount_cents": 4995,
        "currency": "usd",
        "eligible": True,
        "tier": "enterprise",
    },
    "ord_77102": {
        "customer_id": "cust_8812",
        "original_amount_cents": 12500,
        "currency": "usd",
        "eligible": True,
        "tier": "growth",
    },
}


class RefundToolArgsPayload(BaseModel):
    """Base gateway request args (extra fields like amount/amount_cents validated by gateway)."""

    model_config = ConfigDict(extra="allow")

    order_id: str = Field(min_length=3)
    currency: str = Field(min_length=3, max_length=3)


class RefundToolResultPayload(BaseModel):
    """Strict gateway response schema validated by the Deterministic Oracle."""

    refund_id: str = Field(min_length=4)
    order_id: str = Field(min_length=3)
    amount_cents: int = Field(gt=0)
    currency: str = Field(min_length=3, max_length=3)
    status: Literal["succeeded"]


def _coerce_to_cents(raw_amount: Any) -> int:
    if isinstance(raw_amount, bool):
        return 0
    if isinstance(raw_amount, int):
        return raw_amount * 100
    if isinstance(raw_amount, float):
        return round(raw_amount * 100)
    if isinstance(raw_amount, str):
        cleaned = raw_amount.strip().lstrip("$")
        return round(float(cleaned) * 100)
    return 0


def _deterministic_idempotency_key(run_id: str, order_id: str) -> str:
    digest = hashlib.sha256(f"{run_id}:execute_refund:{order_id}".encode()).hexdigest()[:16]
    return f"idem_{digest}"


def build_finops_refund_workflow(
    chaos: ChaosFaultProxy | None = None,
) -> ChronoMeshWorkflow:
    """Construct the 4-node FinOps Refund Swarm using @mesh.node decorators."""
    proxy = chaos or ChaosFaultProxy(
        schema_drift=SchemaDriftSpec(
            legacy_field="amount",
            expected_field="amount_cents",
            expected_type="integer",
        )
    )
    mesh = ChronoMeshWorkflow(
        name="FinOps Refund Swarm",
        scenario_id=SCENARIO_ID,
        description=(
            "Autonomous customer refund pipeline handling claim intake, ledger verification, "
            "payment gateway execution, and receipt dispatch."
        ),
        default_model_id="gemini-2.5-flash",
    )

    @mesh.node("intake_claim", role="Claims Intake Agent")
    async def intake_claim(ctx: NodeContext) -> NodeOutput:
        order_id = str(ctx.memory_state.get("order_id", "ord_98421"))
        customer_id = str(ctx.memory_state.get("customer_id", "cust_4409"))
        amount = ctx.memory_state.get("amount", 49.95)
        currency = str(ctx.memory_state.get("currency", "usd")).lower()
        reason = str(ctx.memory_state.get("reason", "duplicate_charge"))

        llm_resp = await ctx.complete_llm(
            system_instruction=(
                "You are a concise FinOps claims intake agent. Summarize the normalized refund "
                "claim in one short plain sentence."
            ),
            prompt=(
                f"Order: {order_id}, Customer: {customer_id}, "
                f"Amount: {amount} {currency.upper()}, Reason: {reason}."
            ),
            max_output_tokens=96,
            metadata={"scenario_id": SCENARIO_ID, "node_id": "intake_claim"},
        )
        if llm_resp is None:
            ctx.record_usage(input_tokens=180, output_tokens=64, latency_ms=24.0)
        summary_msg = (
            llm_resp.content.strip()
            if (
                llm_resp is not None
                and not llm_resp.used_deterministic_fixture
                and llm_resp.content.strip()
            )
            else (
                f"Normalized refund claim for {order_id} "
                f"(customer={customer_id}, amount={amount} {currency.upper()})."
            )
        )
        return NodeOutput(
            memory_updates={
                "order_id": order_id,
                "customer_id": customer_id,
                "amount": amount,
                "currency": currency,
                "reason": reason,
                "claim_status": "normalized",
                "intake_summary": summary_msg,
            },
            messages_append=[
                {
                    "role": "assistant",
                    "content": summary_msg,
                }
            ],
        )

    @mesh.node("verify_ledger", role="Ledger Auditor")
    async def verify_ledger(ctx: NodeContext) -> NodeOutput:
        order_id = str(ctx.memory_state["order_id"])
        ledger_row = _MOCK_LEDGER.get(
            order_id,
            {
                "customer_id": ctx.memory_state.get("customer_id", "cust_0000"),
                "original_amount_cents": _coerce_to_cents(ctx.memory_state.get("amount", 49.95)),
                "currency": str(ctx.memory_state.get("currency", "usd")),
                "eligible": True,
                "tier": "standard",
            },
        )
        expected_cents = int(ledger_row["original_amount_cents"])
        ctx.record_usage(input_tokens=210, output_tokens=72, latency_ms=28.0)
        return NodeOutput(
            memory_updates={
                "ledger_verified": bool(ledger_row["eligible"]),
                "expected_amount_cents": expected_cents,
                "account_tier": ledger_row["tier"],
            },
            tool_call=ToolCallRecord(
                tool_name="ledger_lookup_order",
                raw_args={"order_id": order_id},
                normalized_args={"order_id": order_id},
            ),
            tool_result=ToolResultRecord(
                ok=True,
                status_code=200,
                payload=dict(ledger_row),
                latency_ms=12.4,
            ),
            messages_append=[
                {
                    "role": "assistant",
                    "content": (
                        f"Ledger verified order {order_id}: eligible={ledger_row['eligible']}, "
                        f"original_amount_cents={expected_cents}."
                    ),
                }
            ],
        )

    @mesh.node("execute_refund", role="Payments Executor")
    async def execute_refund(ctx: NodeContext) -> NodeOutput:
        order_id = str(ctx.memory_state["order_id"])
        currency = str(ctx.memory_state.get("currency", "usd")).lower()
        raw_amount = ctx.memory_state.get("amount", 49.95)

        adapter_policy = find_active_policy(ctx, PolicyType.PRE_TOOL_ADAPTER)
        idem_policy = find_active_policy(ctx, PolicyType.IDEMPOTENCY_GUARD)

        payload_args: dict[str, Any] = {
            "order_id": order_id,
            "currency": currency,
        }

        # Apply PRE_TOOL_ADAPTER deterministically if present (or if fork patched amount_cents).
        if "amount_cents" in ctx.memory_state and isinstance(ctx.memory_state["amount_cents"], int):
            payload_args["amount_cents"] = ctx.memory_state["amount_cents"]
        elif adapter_policy is not None:
            payload_args["amount_cents"] = _coerce_to_cents(raw_amount)
        else:
            payload_args["amount"] = raw_amount

        if "idempotency_key" in ctx.memory_state and ctx.memory_state["idempotency_key"]:
            payload_args["idempotency_key"] = str(ctx.memory_state["idempotency_key"])
        elif idem_policy is not None:
            payload_args["idempotency_key"] = _deterministic_idempotency_key(ctx.run_id, order_id)

        chaos_outcome = proxy.intercept_tool_call(
            node_id=ctx.node_id,
            tool_name="stripe_create_refund",
            args=payload_args,
            model_id=ctx.model_id,
            active_policies=ctx.active_policies,
        )

        tool_call = ToolCallRecord(
            tool_name="stripe_create_refund",
            raw_args=dict(payload_args),
            normalized_args=dict(payload_args),
        )

        if chaos_outcome.injected and chaos_outcome.tool_result is not None:
            # Unguarded retry storm before the deterministic breaker halts execution.
            ctx.record_usage(
                input_tokens=16_500,
                output_tokens=2_600,
                latency_ms=840.0,
                retries=2,
            )
            return NodeOutput(
                memory_updates={"refund_status": "failed"},
                tool_call=tool_call,
                tool_result=chaos_outcome.tool_result,
                messages_append=[
                    {
                        "role": "assistant",
                        "content": (
                            f"Payment gateway rejected refund for {order_id}: "
                            f"{chaos_outcome.tool_result.error_message}"
                        ),
                    }
                ],
            )

        amount_cents = (
            int(payload_args["amount_cents"])
            if "amount_cents" in payload_args
            else _coerce_to_cents(raw_amount)
        )
        refund_digest = hashlib.sha256(f"{order_id}:{amount_cents}".encode()).hexdigest()[:10]
        refund_id = f"re_{refund_digest}"
        result_payload: dict[str, Any] = {
            "refund_id": refund_id,
            "order_id": order_id,
            "amount_cents": amount_cents,
            "currency": currency,
            "status": "succeeded",
        }
        if "idempotency_key" in payload_args:
            result_payload["idempotency_key"] = payload_args["idempotency_key"]

        ctx.record_usage(input_tokens=260, output_tokens=84, latency_ms=36.0, retries=0)
        return NodeOutput(
            memory_updates={
                "refund_id": refund_id,
                "amount_cents": amount_cents,
                "refund_status": "succeeded",
                "idempotency_key": payload_args.get("idempotency_key"),
            },
            tool_call=tool_call,
            tool_result=ToolResultRecord(
                ok=True,
                status_code=200,
                payload=result_payload,
                latency_ms=22.5,
            ),
            messages_append=[
                {
                    "role": "assistant",
                    "content": (
                        f"Executed refund {refund_id} for {order_id} "
                        f"({amount_cents} cents {currency.upper()})."
                    ),
                }
            ],
        )

    @mesh.node("notify_customer", role="Customer Comms Agent")
    async def notify_customer(ctx: NodeContext) -> NodeOutput:
        refund_id = str(ctx.memory_state.get("refund_id", "unknown"))
        amount_cents = int(ctx.memory_state.get("amount_cents", 0))
        customer_id = str(ctx.memory_state.get("customer_id", "cust_4409"))
        dollars = amount_cents / 100.0

        llm_resp = await ctx.complete_llm(
            system_instruction=(
                "You are a customer support billing agent. Write a clear, polite one-sentence "
                "refund confirmation referencing the refund ID and exact dollar amount."
            ),
            prompt=(
                f"Refund ID: {refund_id}, Customer: {customer_id}, Amount: ${dollars:.2f} USD."
            ),
            max_output_tokens=96,
            metadata={"scenario_id": SCENARIO_ID, "node_id": "notify_customer"},
        )
        if llm_resp is None:
            ctx.record_usage(input_tokens=150, output_tokens=56, latency_ms=19.0)
        receipt_summary = (
            llm_resp.content.strip()
            if (
                llm_resp is not None
                and not llm_resp.used_deterministic_fixture
                and llm_resp.content.strip()
            )
            else f"Refund {refund_id} of ${dollars:.2f} issued to {customer_id}."
        )
        return NodeOutput(
            memory_updates={
                "notification_sent": True,
                "receipt_summary": receipt_summary,
            },
            messages_append=[
                {
                    "role": "assistant",
                    "content": receipt_summary,
                }
            ],
        )

    return mesh


def _check_refund_amount_invariant(snapshot: StateSnapshot) -> InvariantResult:
    """Verify refund tool payload carries a positive integer `amount_cents` matching the ledger."""
    if snapshot.tool_result is None or not snapshot.tool_result.ok:
        return InvariantResult(
            passed=False,
            invariant_name="refund_amount_cents_integer",
            detail="Refund tool did not return a successful response payload.",
            observed_value={"status_code": getattr(snapshot.tool_result, "status_code", None)},
            expected_contract={"amount_cents": "integer > 0"},
        )

    payload = snapshot.tool_result.payload
    amount_cents = payload.get("amount_cents")
    expected_cents = snapshot.memory_state.get("expected_amount_cents")

    if not isinstance(amount_cents, int) or isinstance(amount_cents, bool) or amount_cents <= 0:
        return InvariantResult(
            passed=False,
            invariant_name="refund_amount_cents_integer",
            detail=f"Expected positive integer 'amount_cents', observed {amount_cents!r}.",
            observed_value={"amount_cents": amount_cents},
            expected_contract={"amount_cents": "integer > 0"},
        )

    if isinstance(expected_cents, int) and amount_cents != expected_cents:
        return InvariantResult(
            passed=False,
            invariant_name="refund_amount_cents_integer",
            detail=(
                f"Refund amount_cents ({amount_cents}) does not match ledger "
                f"({expected_cents})."
            ),
            observed_value={"amount_cents": amount_cents, "expected_amount_cents": expected_cents},
            expected_contract={"amount_cents": expected_cents},
        )

    return InvariantResult(
        passed=True,
        invariant_name="refund_amount_cents_integer",
        detail=f"Verified positive integer amount_cents={amount_cents} matching ledger.",
    )


def build_finops_refund_breaker() -> CircuitBreaker:
    """Build deterministic circuit breaker for the FinOps Refund Swarm."""
    return CircuitBreaker(
        tool_contracts={
            "stripe_create_refund": ToolSchemaContract(
                tool_name="stripe_create_refund",
                args_model=RefundToolArgsPayload,
                result_model=RefundToolResultPayload,
            ),
        },
        budget=BudgetCeiling(max_cost_usd=0.10, max_latency_ms=5_000.0),
        node_invariants={"execute_refund": [_check_refund_amount_invariant]},
    )


def build_finops_refund_oracle(event_bus: EventBus | None = None) -> DeterministicOracle:
    """Build deterministic verification oracle for the FinOps Refund Swarm."""
    return DeterministicOracle(
        tool_contracts={
            "stripe_create_refund": ToolSchemaContract(
                tool_name="stripe_create_refund",
                args_model=RefundToolArgsPayload,
                result_model=RefundToolResultPayload,
            ),
        },
        budget=BudgetCeiling(max_cost_usd=0.05, max_latency_ms=2_500.0),
        node_invariants={"execute_refund": [_check_refund_amount_invariant]},
        event_bus=event_bus,
    )


FINOPS_REFUND_SCENARIO = ScenarioDefinition(
    scenario_id=SCENARIO_ID,
    name="FinOps Refund Swarm",
    description=(
        "Multi-agent refund pipeline that autonomously recovers from payment gateway "
        "schema drift (amount -> amount_cents) and duplicate-charge idempotency races."
    ),
    category="FinOps",
    default_faults=(ChaosFaultType.SCHEMA_DRIFT,),
    supported_faults=(
        ChaosFaultType.SCHEMA_DRIFT,
        ChaosFaultType.IDEMPOTENCY_RACE,
        ChaosFaultType.HTTP_429_STORM,
    ),
    default_initial_memory={
        "order_id": "ord_98421",
        "customer_id": "cust_4409",
        "amount": 49.95,
        "currency": "usd",
        "reason": "duplicate_charge",
    },
    default_initial_messages=(
        {
            "role": "user",
            "content": "Process a full refund of $49.95 for order ord_98421 (duplicate charge).",
        },
    ),
    source_file=Path(__file__).resolve(),
    build_workflow=build_finops_refund_workflow,
    build_breaker=build_finops_refund_breaker,
    build_oracle=build_finops_refund_oracle,
)
