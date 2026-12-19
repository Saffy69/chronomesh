import { z } from "zod";

// Mirrors apps/engine/app/schemas/*.py 1:1 so wire drift fails fast at runtime.

const jsonObjectSchema = z.record(z.string(), z.unknown());

export const RunStatusSchema = z.enum([
  "pending",
  "running",
  "healing",
  "completed",
  "escalated",
  "failed",
]);
export type RunStatus = z.infer<typeof RunStatusSchema>;

export const NodeStatusSchema = z.enum([
  "running",
  "healthy",
  "breaker_tripped",
  "fork_running",
  "promoted",
  "rejected",
  "failed",
]);
export type NodeStatus = z.infer<typeof NodeStatusSchema>;

export const BranchKindSchema = z.enum([
  "main",
  "counterfactual",
  "manual_fork",
]);
export type BranchKind = z.infer<typeof BranchKindSchema>;

export const EdgeKindSchema = z.enum([
  "sequential",
  "rewind",
  "counterfactual_fork",
  "promoted_merge",
  "manual_fork",
]);
export type EdgeKind = z.infer<typeof EdgeKindSchema>;

export const ChaosFaultTypeSchema = z.enum([
  "schema_drift",
  "http_429_storm",
  "context_poisoning",
  "idempotency_race",
]);
export type ChaosFaultType = z.infer<typeof ChaosFaultTypeSchema>;

export const BreakerReasonSchema = z.enum([
  "schema_violation",
  "tool_http_error",
  "semantic_loop",
  "budget_exceeded",
  "latency_timeout",
  "invariant_violation",
  "context_overflow",
]);
export type BreakerReason = z.infer<typeof BreakerReasonSchema>;

export const PolicyTypeSchema = z.enum([
  "pre_tool_adapter",
  "provider_failover",
  "context_compaction",
  "idempotency_guard",
  "sql_read_only_guard",
]);
export type PolicyType = z.infer<typeof PolicyTypeSchema>;

export const BranchOutcomeSchema = z.enum(["promoted", "rejected", "failed"]);
export type BranchOutcome = z.infer<typeof BranchOutcomeSchema>;

export const StreamEventTypeSchema = z.enum([
  "run.started",
  "node.started",
  "node.checkpointed",
  "breaker.tripped",
  "rewind.selected",
  "fork.spawned",
  "oracle.scored",
  "policy.patched",
  "run.completed",
  "run.escalated",
]);
export type StreamEventType = z.infer<typeof StreamEventTypeSchema>;

export const ExecutionModeSchema = z.enum(["live_llm", "deterministic_replay"]);
export type ExecutionMode = z.infer<typeof ExecutionModeSchema>;

export const TelemetryMetricsSchema = z.object({
  input_tokens: z.number().int().nonnegative(),
  output_tokens: z.number().int().nonnegative(),
  cost_usd: z.number().nonnegative(),
  latency_ms: z.number().nonnegative(),
  retries: z.number().int().nonnegative(),
  execution_mode: ExecutionModeSchema.optional(),
  llm_provider: z.string().optional(),
});
export type TelemetryMetrics = z.infer<typeof TelemetryMetricsSchema>;

export const ToolCallRecordSchema = z.object({
  tool_name: z.string().min(1),
  raw_args: jsonObjectSchema,
  normalized_args: jsonObjectSchema,
  applied_policy_ids: z.array(z.string()),
});
export type ToolCallRecord = z.infer<typeof ToolCallRecordSchema>;

export const ToolResultRecordSchema = z.object({
  ok: z.boolean(),
  status_code: z.number().int(),
  payload: jsonObjectSchema,
  error_type: z.string().nullable(),
  error_message: z.string().nullable(),
  latency_ms: z.number().nonnegative(),
});
export type ToolResultRecord = z.infer<typeof ToolResultRecordSchema>;

export const StateSnapshotSchema = z.object({
  snapshot_id: z.string().min(1),
  content_hash: z.string().length(64),
  run_id: z.string().min(1),
  parent_snapshot_id: z.string().nullable(),
  branch_id: z.string().min(1),
  branch_kind: BranchKindSchema,
  step_index: z.number().int().nonnegative(),
  node_id: z.string().min(1),
  agent_role: z.string().min(1),
  model_id: z.string(),
  status: NodeStatusSchema,
  messages: z.array(jsonObjectSchema),
  memory_state: jsonObjectSchema,
  tool_call: ToolCallRecordSchema.nullable(),
  tool_result: ToolResultRecordSchema.nullable(),
  telemetry: TelemetryMetricsSchema,
  error_message: z.string().nullable(),
  created_at: z.string(),
});
export type StateSnapshot = z.infer<typeof StateSnapshotSchema>;

export const ExecutionNodeSchema = z.object({
  snapshot_id: z.string(),
  content_hash: z.string(),
  run_id: z.string(),
  branch_id: z.string(),
  branch_kind: BranchKindSchema,
  branch_lane: z.number().int(),
  step_index: z.number().int().nonnegative(),
  node_id: z.string(),
  label: z.string(),
  agent_role: z.string(),
  model_id: z.string(),
  status: NodeStatusSchema,
  telemetry: TelemetryMetricsSchema,
  error_message: z.string().nullable(),
});
export type ExecutionNode = z.infer<typeof ExecutionNodeSchema>;

export const ExecutionEdgeSchema = z.object({
  edge_id: z.string().min(1),
  run_id: z.string().min(1),
  source_snapshot_id: z.string().min(1),
  target_snapshot_id: z.string().min(1),
  edge_kind: EdgeKindSchema,
  label: z.string().nullable(),
});
export type ExecutionEdge = z.infer<typeof ExecutionEdgeSchema>;

export const StateMutationRequestSchema = z.object({
  source_snapshot_id: z.string().min(1),
  memory_patch: jsonObjectSchema,
  override_model_id: z.string().nullable().optional(),
  override_system_instruction: z.string().nullable().optional(),
  branch_label: z.string().min(1).max(64).default("manual-fork"),
});
export type StateMutationRequest = z.infer<typeof StateMutationRequestSchema>;

export const ChaosFaultConfigSchema = z.object({
  enabled_faults: z.array(ChaosFaultTypeSchema),
  target_node_id: z.string().nullable(),
  inject_on_attempt: z.number().int().min(1),
});
export type ChaosFaultConfig = z.infer<typeof ChaosFaultConfigSchema>;

export const BreakerEventSchema = z.object({
  breaker_id: z.string().min(1),
  run_id: z.string().min(1),
  snapshot_id: z.string().min(1),
  node_id: z.string().min(1),
  reason: BreakerReasonSchema,
  invariant_name: z.string().min(1),
  diagnostic_summary: z.string().min(1),
  observed_value: jsonObjectSchema,
  expected_contract: jsonObjectSchema,
  recommended_rewind_depth: z.number().int().min(0).max(5),
  tripped_at: z.string(),
});
export type BreakerEvent = z.infer<typeof BreakerEventSchema>;

export const OracleCheckResultSchema = z.object({
  check_name: z.string().min(1),
  category: z.enum(["schema", "invariant", "dry_run", "budget"]),
  passed: z.boolean(),
  detail: z.string().min(1),
});
export type OracleCheckResult = z.infer<typeof OracleCheckResultSchema>;

export const OracleScorecardSchema = z.object({
  branch_id: z.string().min(1),
  strategy_name: z.string().min(1),
  snapshot_id: z.string().min(1),
  schema_valid: z.boolean(),
  invariants_passed: z.boolean(),
  dry_run_passed: z.boolean(),
  checks: z.array(OracleCheckResultSchema),
  latency_ms: z.number().nonnegative(),
  cost_usd: z.number().nonnegative(),
  pareto_score: z.number().nonnegative(),
  outcome: BranchOutcomeSchema,
});
export type OracleScorecard = z.infer<typeof OracleScorecardSchema>;

export const CounterfactualBranchSchema = z.object({
  branch_id: z.string().min(1),
  run_id: z.string().min(1),
  parent_snapshot_id: z.string().min(1),
  strategy_name: z.string().min(1),
  hypothesis: z.string().min(1),
  resulting_snapshot_id: z.string().nullable(),
  scorecard: OracleScorecardSchema.nullable(),
});
export type CounterfactualBranch = z.infer<typeof CounterfactualBranchSchema>;

export const GuardrailPolicySchema = z.object({
  policy_id: z.string().min(1),
  version: z.number().int().min(1),
  scenario_id: z.string().min(1),
  target_node_id: z.string().min(1),
  policy_type: PolicyTypeSchema,
  name: z.string().min(1),
  description: z.string().min(1),
  enabled: z.boolean(),
  rule_spec: jsonObjectSchema,
  source_run_id: z.string().nullable(),
  source_breaker_reason: BreakerReasonSchema.nullable(),
  regression_fixture: jsonObjectSchema,
  created_at: z.string(),
});
export type GuardrailPolicy = z.infer<typeof GuardrailPolicySchema>;

export const StreamEventSchema = z.object({
  event_id: z.string().min(1),
  run_id: z.string().min(1),
  timestamp_iso: z.string(),
  event_type: StreamEventTypeSchema,
  branch_id: z.string().min(1),
  snapshot_id: z.string().nullable(),
  payload: jsonObjectSchema,
});
export type StreamEvent = z.infer<typeof StreamEventSchema>;

export const HealthResponseSchema = z.object({
  status: z.enum(["ok", "degraded"]),
  service: z.string(),
  version: z.string(),
  env: z.string(),
  db_connected: z.boolean(),
  db_journal_mode: z.string(),
  deterministic_fallback_enabled: z.boolean(),
  uptime_seconds: z.number().nonnegative(),
  daily_budget_usd: z.number().nonnegative().optional(),
  daily_spend_usd: z.number().nonnegative().optional(),
  daily_budget_remaining_usd: z.number().nonnegative().optional(),
  budget_fallback_active: z.boolean().optional(),
  rate_limit_enabled: z.boolean().optional(),
  llm_mode: ExecutionModeSchema.optional(),
  active_llm_provider: z.string().optional(),
  active_llm_model: z.string().optional(),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const ScenarioNodeSummarySchema = z.object({
  node_id: z.string(),
  label: z.string(),
  agent_role: z.string(),
  default_model_id: z.string(),
});
export type ScenarioNodeSummary = z.infer<typeof ScenarioNodeSummarySchema>;

export const ScenarioSummarySchema = z.object({
  scenario_id: z.string(),
  name: z.string(),
  description: z.string(),
  category: z.string(),
  default_faults: z.array(ChaosFaultTypeSchema),
  supported_faults: z.array(ChaosFaultTypeSchema),
  nodes: z.array(ScenarioNodeSummarySchema),
  default_initial_memory: jsonObjectSchema,
});
export type ScenarioSummary = z.infer<typeof ScenarioSummarySchema>;

export const ScenarioSourceResponseSchema = z.object({
  scenario_id: z.string(),
  name: z.string(),
  source_file: z.string(),
  source_code: z.string(),
});
export type ScenarioSourceResponse = z.infer<typeof ScenarioSourceResponseSchema>;

export const CreateRunRequestSchema = z.object({
  scenario_id: z.string().min(1),
  chaos_config: ChaosFaultConfigSchema.nullable().optional(),
  initial_memory: jsonObjectSchema.nullable().optional(),
  initial_messages: z.array(jsonObjectSchema).nullable().optional(),
  load_active_policies: z.boolean().default(true),
  async_mode: z.boolean().default(false),
});
export type CreateRunRequest = z.input<typeof CreateRunRequestSchema>;

export const RunSummarySchema = z.object({
  run_id: z.string(),
  scenario_id: z.string(),
  status: RunStatusSchema,
  chaos_config: ChaosFaultConfigSchema,
  total_cost_usd: z.number().nonnegative(),
  total_latency_ms: z.number().nonnegative(),
  total_retries: z.number().int().nonnegative(),
  healed_count: z.number().int().nonnegative(),
  created_at: z.string(),
  updated_at: z.string(),
});
export type RunSummary = z.infer<typeof RunSummarySchema>;

export const RunDetailResponseSchema = z.object({
  run: RunSummarySchema,
  nodes: z.array(ExecutionNodeSchema),
  snapshots: z.array(StateSnapshotSchema),
  edges: z.array(ExecutionEdgeSchema),
  breaker_events: z.array(BreakerEventSchema),
  scorecards: z.array(OracleScorecardSchema),
  active_policies: z.array(GuardrailPolicySchema),
});
export type RunDetailResponse = z.infer<typeof RunDetailResponseSchema>;

export const SnapshotDiffEntrySchema = z.object({
  path: z.string(),
  kind: z.enum(["added", "removed", "changed"]),
  before: z.unknown(),
  after: z.unknown(),
});
export type SnapshotDiffEntry = z.infer<typeof SnapshotDiffEntrySchema>;

export const SnapshotDetailResponseSchema = z.object({
  snapshot: StateSnapshotSchema,
  parent_snapshot_id: z.string().nullable(),
  memory_diff: z.array(SnapshotDiffEntrySchema),
});
export type SnapshotDetailResponse = z.infer<typeof SnapshotDetailResponseSchema>;

export const ManualForkRequestSchema = z.object({
  source_snapshot_id: z.string().min(1),
  memory_patch: jsonObjectSchema.default({}),
  override_model_id: z.string().nullable().optional(),
  override_system_instruction: z.string().nullable().optional(),
  branch_label: z.string().min(1).max(64).default("manual-fork"),
  replay_source_node: z.boolean().default(false),
  chaos_config: ChaosFaultConfigSchema.nullable().optional(),
  load_active_policies: z.boolean().default(true),
});
export type ManualForkRequest = z.input<typeof ManualForkRequestSchema>;

export const ManualForkResponseSchema = z.object({
  run_id: z.string(),
  branch_id: z.string(),
  source_snapshot_id: z.string(),
  status: RunStatusSchema,
  nodes: z.array(ExecutionNodeSchema),
  snapshots: z.array(StateSnapshotSchema),
  edges: z.array(ExecutionEdgeSchema),
  breaker_events: z.array(BreakerEventSchema),
  telemetry: TelemetryMetricsSchema,
});
export type ManualForkResponse = z.infer<typeof ManualForkResponseSchema>;

export const PolicyResponseSchema = z.object({
  policy: GuardrailPolicySchema,
  yaml: z.string(),
  unified_diff: z.string(),
});
export type PolicyResponse = z.infer<typeof PolicyResponseSchema>;

export const RegressionExportResponseSchema = z.object({
  policy_id: z.string(),
  version: z.number().int().min(1),
  scenario_id: z.string(),
  target_node_id: z.string(),
  fixture: jsonObjectSchema,
  pytest_code: z.string(),
});
export type RegressionExportResponse = z.infer<typeof RegressionExportResponseSchema>;
