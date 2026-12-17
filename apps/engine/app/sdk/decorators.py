"""Developer-facing Python SDK for declaring ChronoMesh workflows with @mesh.node."""

from __future__ import annotations

import functools
import inspect
import time
from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass
from typing import Any

from app.core.dag_runner import NodeContext, NodeOutput, NodeSpec

NodeHandlerFn = Callable[
    [NodeContext],
    Awaitable[NodeOutput | Mapping[str, Any] | None] | NodeOutput | Mapping[str, Any] | None,
]


@dataclass(frozen=True, slots=True)
class ModelPricing:
    """USD cost per 1M input and output tokens."""

    input_per_1m: float
    output_per_1m: float


DEFAULT_MODEL_PRICING: dict[str, ModelPricing] = {
    "gemini-2.5-flash": ModelPricing(input_per_1m=0.15, output_per_1m=0.60),
    "gemini-2.5-pro": ModelPricing(input_per_1m=1.25, output_per_1m=5.00),
    "gpt-4o-mini": ModelPricing(input_per_1m=0.15, output_per_1m=0.60),
    "gpt-4o": ModelPricing(input_per_1m=2.50, output_per_1m=10.00),
    "claude-3-5-haiku": ModelPricing(input_per_1m=0.80, output_per_1m=4.00),
    "claude-3-5-sonnet": ModelPricing(input_per_1m=3.00, output_per_1m=15.00),
    "deterministic-local": ModelPricing(input_per_1m=0.15, output_per_1m=0.60),
}

_FALLBACK_PRICING = ModelPricing(input_per_1m=0.20, output_per_1m=0.80)


def estimate_cost_usd(model_id: str, input_tokens: int, output_tokens: int) -> float:
    """Estimate USD cost for a model call from token counts."""
    if input_tokens <= 0 and output_tokens <= 0:
        return 0.0
    pricing = DEFAULT_MODEL_PRICING.get(model_id, _FALLBACK_PRICING)
    cost = (
        (input_tokens / 1_000_000.0) * pricing.input_per_1m
        + (output_tokens / 1_000_000.0) * pricing.output_per_1m
    )
    return round(cost, 6)


class ChronoMeshWorkflow:
    """Declarative multi-agent workflow instrumented with @mesh.node checkpoints."""

    def __init__(
        self,
        *,
        name: str,
        scenario_id: str,
        description: str = "",
        default_model_id: str = "deterministic-local",
    ) -> None:
        self._name = name
        self._scenario_id = scenario_id
        self._description = description
        self._default_model_id = default_model_id
        self._nodes: list[NodeSpec] = []
        self._node_index: dict[str, int] = {}

    @property
    def name(self) -> str:
        return self._name

    @property
    def scenario_id(self) -> str:
        return self._scenario_id

    @property
    def description(self) -> str:
        return self._description

    @property
    def default_model_id(self) -> str:
        return self._default_model_id

    @property
    def nodes(self) -> list[NodeSpec]:
        return list(self._nodes)

    def get_node(self, node_id: str) -> NodeSpec:
        idx = self._node_index.get(node_id)
        if idx is None:
            raise KeyError(f"Node '{node_id}' is not registered in workflow '{self._name}'")
        return self._nodes[idx]

    def next_node_id(self, current_node_id: str) -> str | None:
        idx = self._node_index.get(current_node_id)
        if idx is None:
            raise KeyError(f"Node '{current_node_id}' is not registered in workflow '{self._name}'")
        next_idx = idx + 1
        if next_idx >= len(self._nodes):
            return None
        return self._nodes[next_idx].node_id

    def node(
        self,
        node_id: str | None = None,
        *,
        role: str,
        label: str | None = None,
        model_id: str | None = None,
    ) -> Callable[
        [NodeHandlerFn],
        Callable[[NodeContext], Awaitable[NodeOutput | Mapping[str, Any] | None]],
    ]:
        """Register an async or sync step function as a checkpointed DAG node."""

        def decorator(
            fn: NodeHandlerFn,
        ) -> Callable[[NodeContext], Awaitable[NodeOutput | Mapping[str, Any] | None]]:
            resolved_node_id = node_id or fn.__name__
            if resolved_node_id in self._node_index:
                raise ValueError(
                    f"Duplicate node_id '{resolved_node_id}' in workflow '{self._name}'"
                )

            resolved_label = label or resolved_node_id.replace("_", " ").title()
            resolved_model_id = model_id or self._default_model_id

            @functools.wraps(fn)
            async def instrumented_handler(
                ctx: NodeContext,
            ) -> NodeOutput | Mapping[str, Any] | None:
                started = time.perf_counter()
                raw = fn(ctx)
                result: NodeOutput | Mapping[str, Any] | None
                if inspect.isawaitable(raw):
                    result = await raw
                else:
                    result = raw

                elapsed_ms = round((time.perf_counter() - started) * 1000.0, 3)
                if ctx.latency_ms is None:
                    ctx.latency_ms = elapsed_ms
                if ctx.cost_usd == 0.0 and (ctx.input_tokens > 0 or ctx.output_tokens > 0):
                    ctx.cost_usd = estimate_cost_usd(
                        ctx.model_id, ctx.input_tokens, ctx.output_tokens
                    )
                return result

            order = len(self._nodes)
            spec = NodeSpec(
                node_id=resolved_node_id,
                label=resolved_label,
                agent_role=role,
                model_id=resolved_model_id,
                handler=instrumented_handler,
                order=order,
            )
            self._node_index[resolved_node_id] = order
            self._nodes.append(spec)
            return instrumented_handler

        return decorator
