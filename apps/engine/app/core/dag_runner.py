"""Sequential and branching async DAG execution runner with automatic checkpointing."""

from __future__ import annotations

import copy
import time
from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Any, Literal, Protocol
from uuid import uuid4

from app.core.breaker import CircuitBreaker
from app.core.snapshot import ClonedState, build_snapshot, clone_snapshot_state

if TYPE_CHECKING:
    from app.core.llm import LLMResponse, MultiModelRouter
from app.schemas.common import (
    BranchKind,
    EdgeKind,
    NodeStatus,
    RunStatus,
    TelemetryMetrics,
    ToolCallRecord,
    ToolResultRecord,
)
from app.schemas.healing import BreakerEvent, ChaosFaultConfig, GuardrailPolicy
from app.schemas.snapshot import ExecutionEdge, StateMutationRequest, StateSnapshot

NodeReturnValue = "NodeOutput | Mapping[str, Any] | None"
AsyncNodeHandler = Callable[["NodeContext"], Awaitable["NodeOutput | Mapping[str, Any] | None"]]
CheckpointHook = Callable[[StateSnapshot, ExecutionEdge | None], Awaitable[None]]
NodeStartedHook = Callable[["NodeContext"], Awaitable[None]]
BreakerHook = Callable[[BreakerEvent, StateSnapshot], Awaitable[None]]


@dataclass(frozen=True, slots=True)
class NodeOutput:
    """Structured output optionally returned by a workflow node handler."""

    memory_updates: dict[str, Any] = field(default_factory=dict)
    messages_append: list[dict[str, Any]] = field(default_factory=list)
    tool_call: ToolCallRecord | None = None
    tool_result: ToolResultRecord | None = None
    telemetry: TelemetryMetrics | None = None
    status: NodeStatus = NodeStatus.HEALTHY
    error_message: str | None = None
    next_node_id: str | None = None


@dataclass(slots=True)
class NodeContext:
    """Per-step execution context passed to every workflow node."""

    run_id: str
    branch_id: str
    branch_kind: BranchKind
    step_index: int
    node_id: str
    agent_role: str
    model_id: str
    messages: list[dict[str, Any]]
    memory_state: dict[str, Any]
    parent_snapshot_id: str | None = None
    active_policies: list[GuardrailPolicy] = field(default_factory=list)
    tool_call: ToolCallRecord | None = None
    tool_result: ToolResultRecord | None = None
    input_tokens: int = 0
    output_tokens: int = 0
    cost_usd: float = 0.0
    latency_ms: float | None = None
    retries: int = 0
    llm_router: MultiModelRouter | None = None
    execution_mode: Literal["live_llm", "deterministic_replay"] = "deterministic_replay"
    llm_provider: str = "deterministic-fixture"

    def add_message(self, role: str, content: str, **extra: Any) -> None:
        """Append a message entry to the working conversation state."""
        entry: dict[str, Any] = {"role": role, "content": content, **extra}
        self.messages.append(entry)

    def record_tool_call(
        self,
        tool_name: str,
        raw_args: Mapping[str, Any],
        *,
        normalized_args: Mapping[str, Any] | None = None,
        applied_policy_ids: list[str] | None = None,
    ) -> ToolCallRecord:
        """Attach a structured tool invocation record to this step."""
        record = ToolCallRecord(
            tool_name=tool_name,
            raw_args=copy.deepcopy(dict(raw_args)),
            normalized_args=copy.deepcopy(
                dict(normalized_args if normalized_args is not None else raw_args)
            ),
            applied_policy_ids=list(applied_policy_ids or []),
        )
        self.tool_call = record
        return record

    def record_tool_result(
        self,
        *,
        ok: bool,
        status_code: int = 200,
        payload: Mapping[str, Any] | None = None,
        error_type: str | None = None,
        error_message: str | None = None,
        latency_ms: float = 0.0,
    ) -> ToolResultRecord:
        """Attach a structured tool result record to this step."""
        record = ToolResultRecord(
            ok=ok,
            status_code=status_code,
            payload=copy.deepcopy(dict(payload or {})),
            error_type=error_type,
            error_message=error_message,
            latency_ms=latency_ms,
        )
        self.tool_result = record
        return record

    def record_usage(
        self,
        *,
        input_tokens: int = 0,
        output_tokens: int = 0,
        cost_usd: float | None = None,
        latency_ms: float | None = None,
        retries: int = 0,
    ) -> None:
        """Accumulate token, cost, latency, and retry metrics for this step."""
        self.input_tokens += input_tokens
        self.output_tokens += output_tokens
        if cost_usd is not None:
            self.cost_usd += cost_usd
        if latency_ms is not None:
            self.latency_ms = latency_ms
        self.retries += retries

    async def complete_llm(
        self,
        *,
        system_instruction: str,
        prompt: str,
        model_id: str | None = None,
        max_output_tokens: int = 192,
        temperature: float = 0.0,
        metadata: dict[str, Any] | None = None,
    ) -> LLMResponse | None:
        """Invoke MultiModelRouter and record real tokens, latency, and provenance."""
        if self.llm_router is None:
            return None
        from app.core.llm import LLMRequest

        request = LLMRequest(
            messages=[{"role": "user", "content": prompt}],
            system_instruction=system_instruction,
            model_id=model_id or self.model_id,
            temperature=temperature,
            max_output_tokens=max_output_tokens,
            metadata=dict(metadata or {}),
        )
        response = await self.llm_router.complete(request)
        self.execution_mode = (
            "deterministic_replay" if response.used_deterministic_fixture else "live_llm"
        )
        self.llm_provider = response.provider
        if not response.used_deterministic_fixture:
            self.model_id = response.model_id
        self.record_usage(
            input_tokens=response.input_tokens,
            output_tokens=response.output_tokens,
            cost_usd=response.cost_usd,
            latency_ms=response.latency_ms,
        )
        return response


@dataclass(frozen=True, slots=True)
class NodeSpec:
    """Registered workflow node metadata and async handler."""

    node_id: str
    label: str
    agent_role: str
    model_id: str
    handler: AsyncNodeHandler
    order: int


class WorkflowProtocol(Protocol):
    """Minimal contract any ChronoMesh workflow exposes to the DAGRunner."""

    @property
    def scenario_id(self) -> str: ...

    @property
    def name(self) -> str: ...

    @property
    def default_model_id(self) -> str: ...

    @property
    def nodes(self) -> list[NodeSpec]: ...

    def get_node(self, node_id: str) -> NodeSpec: ...

    def next_node_id(self, current_node_id: str) -> str | None: ...


@dataclass(frozen=True, slots=True)
class DAGRunResult:
    """Outcome of a sequential or branched workflow execution."""

    run_id: str
    branch_id: str
    branch_kind: BranchKind
    status: RunStatus
    snapshots: list[StateSnapshot]
    edges: list[ExecutionEdge]
    total_telemetry: TelemetryMetrics
    breaker_events: list[BreakerEvent] = field(default_factory=list)

    @property
    def final_snapshot(self) -> StateSnapshot | None:
        return self.snapshots[-1] if self.snapshots else None


def _sum_telemetry(snapshots: list[StateSnapshot]) -> TelemetryMetrics:
    live_snap = next(
        (s for s in snapshots if s.telemetry.execution_mode == "live_llm"),
        None,
    )
    return TelemetryMetrics(
        input_tokens=sum(s.telemetry.input_tokens for s in snapshots),
        output_tokens=sum(s.telemetry.output_tokens for s in snapshots),
        cost_usd=round(sum(s.telemetry.cost_usd for s in snapshots), 6),
        latency_ms=round(sum(s.telemetry.latency_ms for s in snapshots), 3),
        retries=sum(s.telemetry.retries for s in snapshots),
        execution_mode="live_llm" if live_snap is not None else "deterministic_replay",
        llm_provider=(
            live_snap.telemetry.llm_provider
            if live_snap is not None
            else (
                snapshots[-1].telemetry.llm_provider
                if snapshots
                else "deterministic-fixture"
            )
        ),
    )


class DAGRepositoryProtocol(Protocol):
    """Minimal async persistence contract required by DAGRunner."""

    async def create_run(
        self,
        run_id: str,
        scenario_id: str,
        chaos_config: ChaosFaultConfig | None = None,
        status: RunStatus = RunStatus.PENDING,
    ) -> Any: ...

    async def update_run_summary(
        self,
        run_id: str,
        *,
        status: RunStatus | None = None,
        total_cost_usd: float | None = None,
        total_latency_ms: float | None = None,
        total_retries: int | None = None,
        healed_count: int | None = None,
    ) -> Any: ...

    async def save_snapshot(self, snapshot: StateSnapshot) -> StateSnapshot: ...

    async def get_snapshot(self, snapshot_id: str) -> StateSnapshot | None: ...

    async def save_edge(self, edge: ExecutionEdge) -> ExecutionEdge: ...

    async def save_breaker_event(self, event: BreakerEvent) -> BreakerEvent: ...


class DAGRunner:
    """Executes workflows step-by-step, persisting immutable snapshots and DAG edges."""

    def __init__(
        self,
        repository: DAGRepositoryProtocol,
        *,
        breaker: CircuitBreaker | None = None,
        on_node_started: NodeStartedHook | None = None,
        on_checkpoint: CheckpointHook | None = None,
        on_breaker_tripped: BreakerHook | None = None,
        llm_router: MultiModelRouter | None = None,
    ) -> None:
        self._repo = repository
        self._breaker = breaker
        self._on_node_started = on_node_started
        self._on_checkpoint = on_checkpoint
        self._on_breaker_tripped = on_breaker_tripped
        self._llm_router = llm_router

    async def load_ancestor_state(
        self,
        snapshot_id: str,
        *,
        mutation: StateMutationRequest | None = None,
    ) -> tuple[StateSnapshot, ClonedState]:
        """Load an ancestor snapshot from storage and return an isolated COW state clone."""
        source = await self._repo.get_snapshot(snapshot_id)
        if source is None:
            raise KeyError(f"Ancestor snapshot '{snapshot_id}' not found")

        cloned = clone_snapshot_state(
            source,
            memory_patch=mutation.memory_patch if mutation is not None else None,
            override_model_id=mutation.override_model_id if mutation is not None else None,
            override_system_instruction=(
                mutation.override_system_instruction if mutation is not None else None
            ),
        )
        return source, cloned

    async def run_workflow(
        self,
        workflow: WorkflowProtocol,
        *,
        run_id: str | None = None,
        initial_memory: Mapping[str, Any] | None = None,
        initial_messages: list[dict[str, Any]] | None = None,
        chaos_config: ChaosFaultConfig | None = None,
        active_policies: list[GuardrailPolicy] | None = None,
        breaker: CircuitBreaker | None = None,
        branch_id: str = "main",
        branch_kind: BranchKind = BranchKind.MAIN,
        start_node_id: str | None = None,
        create_run_record: bool = True,
        max_steps: int = 32,
    ) -> DAGRunResult:
        """Execute a workflow from the start (or `start_node_id`) on a new or existing run."""
        if not workflow.nodes:
            raise ValueError(f"Workflow '{workflow.name}' has no registered nodes")

        resolved_run_id = run_id or f"run_{uuid4().hex[:12]}"
        if create_run_record:
            await self._repo.create_run(
                run_id=resolved_run_id,
                scenario_id=workflow.scenario_id,
                chaos_config=chaos_config,
                status=RunStatus.RUNNING,
            )

        entry_node_id = start_node_id or workflow.nodes[0].node_id
        return await self._execute_chain(
            workflow=workflow,
            run_id=resolved_run_id,
            start_node_id=entry_node_id,
            working_memory=copy.deepcopy(dict(initial_memory)) if initial_memory else {},
            working_messages=copy.deepcopy(initial_messages) if initial_messages else [],
            parent_snapshot_id=None,
            start_step_index=0,
            branch_id=branch_id,
            branch_kind=branch_kind,
            first_edge_kind=EdgeKind.SEQUENTIAL,
            first_edge_label=None,
            override_model_id=None,
            active_policies=list(active_policies or []),
            breaker=breaker if breaker is not None else self._breaker,
            update_run_record=create_run_record,
            max_steps=max_steps,
        )

    async def fork_from_snapshot(
        self,
        workflow: WorkflowProtocol,
        *,
        source_snapshot_id: str,
        mutation: StateMutationRequest | None = None,
        branch_id: str | None = None,
        branch_kind: BranchKind = BranchKind.MANUAL_FORK,
        edge_kind: EdgeKind = EdgeKind.MANUAL_FORK,
        edge_label: str | None = None,
        start_node_id: str | None = None,
        replay_source_node: bool = False,
        messages_override: list[dict[str, Any]] | None = None,
        active_policies: list[GuardrailPolicy] | None = None,
        breaker: CircuitBreaker | None = None,
        max_steps: int = 32,
    ) -> DAGRunResult:
        """Branch forward from any historical snapshot without mutating the source state."""
        source, cloned = await self.load_ancestor_state(source_snapshot_id, mutation=mutation)
        working_messages = (
            copy.deepcopy(messages_override) if messages_override is not None else cloned.messages
        )

        if start_node_id is not None:
            resolved_start = start_node_id
        elif replay_source_node:
            resolved_start = source.node_id
        else:
            next_id = workflow.next_node_id(source.node_id)
            if next_id is None:
                raise ValueError(
                    f"Snapshot '{source_snapshot_id}' is already at terminal node "
                    f"'{source.node_id}'; pass replay_source_node=True or start_node_id"
                )
            resolved_start = next_id

        resolved_branch_id = branch_id or (
            f"{mutation.branch_label}_{uuid4().hex[:6]}"
            if mutation is not None
            else f"fork_{uuid4().hex[:8]}"
        )
        resolved_edge_label = edge_label or (
            mutation.branch_label if mutation is not None else branch_kind.value
        )

        return await self._execute_chain(
            workflow=workflow,
            run_id=source.run_id,
            start_node_id=resolved_start,
            working_memory=cloned.memory_state,
            working_messages=working_messages,
            parent_snapshot_id=source.snapshot_id,
            start_step_index=source.step_index + 1,
            branch_id=resolved_branch_id,
            branch_kind=branch_kind,
            first_edge_kind=edge_kind,
            first_edge_label=resolved_edge_label,
            override_model_id=mutation.override_model_id if mutation is not None else None,
            active_policies=list(active_policies or []),
            breaker=breaker if breaker is not None else self._breaker,
            update_run_record=False,
            max_steps=max_steps,
        )

    async def _execute_chain(
        self,
        *,
        workflow: WorkflowProtocol,
        run_id: str,
        start_node_id: str,
        working_memory: dict[str, Any],
        working_messages: list[dict[str, Any]],
        parent_snapshot_id: str | None,
        start_step_index: int,
        branch_id: str,
        branch_kind: BranchKind,
        first_edge_kind: EdgeKind,
        first_edge_label: str | None,
        override_model_id: str | None,
        active_policies: list[GuardrailPolicy],
        breaker: CircuitBreaker | None,
        update_run_record: bool,
        max_steps: int,
    ) -> DAGRunResult:
        snapshots: list[StateSnapshot] = []
        edges: list[ExecutionEdge] = []
        breaker_events: list[BreakerEvent] = []
        current_node_id: str | None = start_node_id
        current_parent_id = parent_snapshot_id
        step_index = start_step_index
        run_status = RunStatus.COMPLETED
        steps_executed = 0
        cumulative_cost_usd = 0.0
        cumulative_latency_ms = 0.0

        while current_node_id is not None:
            if steps_executed >= max_steps:
                run_status = RunStatus.FAILED
                break

            spec = workflow.get_node(current_node_id)
            effective_model = override_model_id or spec.model_id
            ctx = NodeContext(
                run_id=run_id,
                branch_id=branch_id,
                branch_kind=branch_kind,
                step_index=step_index,
                node_id=spec.node_id,
                agent_role=spec.agent_role,
                model_id=effective_model,
                messages=working_messages,
                memory_state=working_memory,
                parent_snapshot_id=current_parent_id,
                active_policies=active_policies,
                llm_router=self._llm_router,
            )

            if self._on_node_started is not None:
                await self._on_node_started(ctx)

            started = time.perf_counter()
            node_status = NodeStatus.HEALTHY
            error_message: str | None = None
            next_override: str | None = None
            explicit_telemetry: TelemetryMetrics | None = None

            try:
                raw_output = await spec.handler(ctx)
                if isinstance(raw_output, NodeOutput):
                    if raw_output.memory_updates:
                        working_memory.update(copy.deepcopy(raw_output.memory_updates))
                    if raw_output.messages_append:
                        working_messages.extend(copy.deepcopy(raw_output.messages_append))
                    if raw_output.tool_call is not None:
                        ctx.tool_call = raw_output.tool_call
                    if raw_output.tool_result is not None:
                        ctx.tool_result = raw_output.tool_result
                    explicit_telemetry = raw_output.telemetry
                    node_status = raw_output.status
                    error_message = raw_output.error_message
                    next_override = raw_output.next_node_id
                elif isinstance(raw_output, Mapping):
                    working_memory.update(copy.deepcopy(dict(raw_output)))
            except Exception as exc:
                node_status = NodeStatus.FAILED
                error_message = f"{type(exc).__name__}: {exc}"
                run_status = RunStatus.FAILED

            measured_latency_ms = round((time.perf_counter() - started) * 1000.0, 3)
            telemetry = (
                explicit_telemetry
                if explicit_telemetry is not None
                else TelemetryMetrics(
                    input_tokens=ctx.input_tokens,
                    output_tokens=ctx.output_tokens,
                    cost_usd=round(ctx.cost_usd, 6),
                    latency_ms=(
                        round(ctx.latency_ms, 3)
                        if ctx.latency_ms is not None
                        else measured_latency_ms
                    ),
                    retries=ctx.retries,
                    execution_mode=ctx.execution_mode,
                    llm_provider=ctx.llm_provider,
                )
            )

            snapshot = build_snapshot(
                run_id=run_id,
                node_id=spec.node_id,
                agent_role=spec.agent_role,
                step_index=step_index,
                messages=working_messages,
                memory_state=working_memory,
                parent_snapshot_id=current_parent_id,
                branch_id=branch_id,
                branch_kind=branch_kind,
                model_id=ctx.model_id,
                status=node_status,
                tool_call=ctx.tool_call,
                tool_result=ctx.tool_result,
                telemetry=telemetry,
                error_message=error_message,
            )

            tripped_event: BreakerEvent | None = None
            if breaker is not None and node_status == NodeStatus.HEALTHY:
                tripped_event = breaker.evaluate(
                    snapshot,
                    history=snapshots,
                    cumulative_cost_usd=cumulative_cost_usd,
                    cumulative_latency_ms=cumulative_latency_ms,
                )
                if tripped_event is not None:
                    node_status = NodeStatus.BREAKER_TRIPPED
                    error_message = tripped_event.diagnostic_summary
                    # Preserve snapshot_id so the persisted BreakerEvent references it cleanly
                    # while recomputing the content_hash for the tripped status.
                    snapshot = build_snapshot(
                        run_id=run_id,
                        node_id=spec.node_id,
                        agent_role=spec.agent_role,
                        step_index=step_index,
                        messages=working_messages,
                        memory_state=working_memory,
                        parent_snapshot_id=current_parent_id,
                        branch_id=branch_id,
                        branch_kind=branch_kind,
                        model_id=effective_model,
                        status=node_status,
                        tool_call=ctx.tool_call,
                        tool_result=ctx.tool_result,
                        telemetry=telemetry,
                        error_message=error_message,
                        snapshot_id=snapshot.snapshot_id,
                        created_at=snapshot.created_at,
                    )

            await self._repo.save_snapshot(snapshot)
            snapshots.append(snapshot)
            cumulative_cost_usd += telemetry.cost_usd
            cumulative_latency_ms += telemetry.latency_ms

            edge: ExecutionEdge | None = None
            if current_parent_id is not None:
                is_first = steps_executed == 0
                edge = ExecutionEdge(
                    edge_id=f"edge_{uuid4().hex[:12]}",
                    run_id=run_id,
                    source_snapshot_id=current_parent_id,
                    target_snapshot_id=snapshot.snapshot_id,
                    edge_kind=first_edge_kind if is_first else EdgeKind.SEQUENTIAL,
                    label=first_edge_label if is_first else None,
                )
                await self._repo.save_edge(edge)
                edges.append(edge)

            if self._on_checkpoint is not None:
                await self._on_checkpoint(snapshot, edge)

            if tripped_event is not None:
                await self._repo.save_breaker_event(tripped_event)
                breaker_events.append(tripped_event)
                if self._on_breaker_tripped is not None:
                    await self._on_breaker_tripped(tripped_event, snapshot)

            current_parent_id = snapshot.snapshot_id
            step_index += 1
            steps_executed += 1

            if node_status in (NodeStatus.FAILED, NodeStatus.BREAKER_TRIPPED):
                if node_status == NodeStatus.BREAKER_TRIPPED:
                    run_status = RunStatus.HEALING
                else:
                    run_status = RunStatus.FAILED
                break

            current_node_id = (
                next_override if next_override is not None else workflow.next_node_id(spec.node_id)
            )

        total_telemetry = _sum_telemetry(snapshots)
        if update_run_record:
            await self._repo.update_run_summary(
                run_id,
                status=run_status,
                total_cost_usd=total_telemetry.cost_usd,
                total_latency_ms=total_telemetry.latency_ms,
                total_retries=total_telemetry.retries,
            )

        return DAGRunResult(
            run_id=run_id,
            branch_id=branch_id,
            branch_kind=branch_kind,
            status=run_status,
            snapshots=snapshots,
            edges=edges,
            total_telemetry=total_telemetry,
            breaker_events=breaker_events,
        )
