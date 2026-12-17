"""End-to-end REST API, interactive fork, policy toggle, SSE, and OpenAPI tests."""

from __future__ import annotations

import ast
import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

import httpx
import pytest

from app.config import Settings
from app.main import create_app


@asynccontextmanager
async def _test_client(tmp_path: Path) -> AsyncIterator[tuple[httpx.AsyncClient, Any]]:
    db_path = tmp_path / "chronomesh_api_e2e.db"
    settings = Settings(
        database_url=f"sqlite+aiosqlite:///{db_path}",
        seed_showcase_on_startup=False,
    )
    app = create_app(settings)
    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            yield client, app


@pytest.mark.asyncio
async def test_scenarios_list_and_sdk_source(tmp_path: Path) -> None:
    async with _test_client(tmp_path) as (client, _app):
        res = await client.get("/api/v1/scenarios")
        assert res.status_code == 200
        scenarios = res.json()
        ids = [item["scenario_id"] for item in scenarios]
        assert ids == ["finops_refund", "sre_triage", "sql_copilot"]
        for item in scenarios:
            assert len(item["nodes"]) == 4
            assert len(item["supported_faults"]) >= 1

        src_res = await client.get("/api/v1/scenarios/finops_refund/source")
        assert src_res.status_code == 200
        src = src_res.json()
        assert src["scenario_id"] == "finops_refund"
        assert "@mesh.node" in src["source_code"]
        assert "execute_refund" in src["source_code"]

        missing = await client.get("/api/v1/scenarios/nonexistent/source")
        assert missing.status_code == 404


@pytest.mark.asyncio
async def test_run_lifecycle_self_healing_and_zero_retry_rerun(tmp_path: Path) -> None:
    async with _test_client(tmp_path) as (client, _app):
        run1_res = await client.post(
            "/api/v1/runs",
            json={
                "scenario_id": "finops_refund",
                "chaos_config": {
                    "enabled_faults": ["schema_drift"],
                    "target_node_id": None,
                    "inject_on_attempt": 1,
                },
            },
        )
        assert run1_res.status_code == 200
        run1 = run1_res.json()
        run1_id = run1["run"]["run_id"]
        assert run1["run"]["status"] == "completed"
        assert run1["run"]["healed_count"] == 1
        assert len(run1["breaker_events"]) >= 1
        assert any(card["outcome"] == "promoted" for card in run1["scorecards"])
        assert any(p["policy_type"] == "pre_tool_adapter" for p in run1["active_policies"])

        # Main lane is 0; counterfactual forks occupy lanes >= 1.
        lanes = {node["branch_lane"] for node in run1["nodes"]}
        assert 0 in lanes
        assert any(lane >= 1 for lane in lanes)

        # Listing and hydration match persisted state.
        list_res = await client.get("/api/v1/runs")
        assert list_res.status_code == 200
        assert list_res.json()[0]["run_id"] == run1_id

        hydrate_res = await client.get(f"/api/v1/runs/{run1_id}")
        assert hydrate_res.status_code == 200
        hydrated = hydrate_res.json()
        assert hydrated["run"]["run_id"] == run1_id
        assert len(hydrated["snapshots"]) == len(run1["snapshots"])
        assert len(hydrated["edges"]) == len(run1["edges"])

        # Snapshot detail returns structured memory diff against parent.
        second_snap = next(
            snap for snap in run1["snapshots"] if snap["parent_snapshot_id"] is not None
        )
        snap_res = await client.get(
            f"/api/v1/runs/{run1_id}/snapshots/{second_snap['snapshot_id']}"
        )
        assert snap_res.status_code == 200
        snap_detail = snap_res.json()
        assert snap_detail["snapshot"]["snapshot_id"] == second_snap["snapshot_id"]
        assert snap_detail["parent_snapshot_id"] == second_snap["parent_snapshot_id"]
        assert isinstance(snap_detail["memory_diff"], list)

        # Run #2 under identical fault passes with 0 breaker trips, 0 retries, and lower cost.
        run2_res = await client.post(
            "/api/v1/runs",
            json={
                "scenario_id": "finops_refund",
                "chaos_config": {
                    "enabled_faults": ["schema_drift"],
                    "target_node_id": None,
                    "inject_on_attempt": 1,
                },
            },
        )
        assert run2_res.status_code == 200
        run2 = run2_res.json()
        assert run2["run"]["status"] == "completed"
        assert run2["run"]["healed_count"] == 0
        assert run2["run"]["total_retries"] == 0
        assert run2["breaker_events"] == []
        assert run2["run"]["total_cost_usd"] < run1["run"]["total_cost_usd"]


@pytest.mark.asyncio
async def test_interactive_manual_fork_preserves_original_snapshot_immutably(
    tmp_path: Path,
) -> None:
    async with _test_client(tmp_path) as (client, _app):
        base_res = await client.post(
            "/api/v1/runs",
            json={
                "scenario_id": "finops_refund",
                "chaos_config": {
                    "enabled_faults": [],
                    "target_node_id": None,
                    "inject_on_attempt": 1,
                },
            },
        )
        assert base_res.status_code == 200
        base_run = base_res.json()
        run_id = base_run["run"]["run_id"]

        intake_snap = next(
            snap for snap in base_run["snapshots"] if snap["node_id"] == "intake_claim"
        )
        original_hash = intake_snap["content_hash"]
        original_order_id = intake_snap["memory_state"]["order_id"]

        fork_res = await client.post(
            f"/api/v1/runs/{run_id}/fork",
            json={
                "source_snapshot_id": intake_snap["snapshot_id"],
                "memory_patch": {
                    "order_id": "ord_77102",
                    "customer_id": "cust_8812",
                    "amount": 125.00,
                },
                "override_model_id": "gemini-2.5-pro",
                "branch_label": "vip-override",
                "chaos_config": {
                    "enabled_faults": [],
                    "target_node_id": None,
                    "inject_on_attempt": 1,
                },
            },
        )
        assert fork_res.status_code == 200
        fork = fork_res.json()
        assert fork["status"] == "completed"
        assert fork["branch_id"].startswith("manual_vip-override_")
        assert len(fork["snapshots"]) == 3
        assert fork["edges"][0]["edge_kind"] == "manual_fork"
        assert fork["edges"][0]["source_snapshot_id"] == intake_snap["snapshot_id"]
        assert all(node["branch_lane"] >= 1 for node in fork["nodes"])
        assert all(snap["model_id"] == "gemini-2.5-pro" for snap in fork["snapshots"])
        assert fork["snapshots"][-1]["memory_state"]["order_id"] == "ord_77102"

        # Original snapshot remains 100% immutable in storage.
        orig_res = await client.get(
            f"/api/v1/runs/{run_id}/snapshots/{intake_snap['snapshot_id']}"
        )
        assert orig_res.status_code == 200
        orig_after = orig_res.json()["snapshot"]
        assert orig_after["content_hash"] == original_hash
        assert orig_after["memory_state"]["order_id"] == original_order_id

        # Full run hydration now contains both main and manual_fork branches.
        hydrated = (await client.get(f"/api/v1/runs/{run_id}")).json()
        branch_ids = {snap["branch_id"] for snap in hydrated["snapshots"]}
        assert "main" in branch_ids
        assert fork["branch_id"] in branch_ids


@pytest.mark.asyncio
async def test_policy_list_live_toggle_and_regression_export(tmp_path: Path) -> None:
    async with _test_client(tmp_path) as (client, _app):
        heal_res = await client.post(
            "/api/v1/runs",
            json={"scenario_id": "sql_copilot"},
        )
        assert heal_res.status_code == 200
        assert heal_res.json()["run"]["healed_count"] == 1

        policies_res = await client.get("/api/v1/policies", params={"scenario_id": "sql_copilot"})
        assert policies_res.status_code == 200
        policies = policies_res.json()
        assert len(policies) == 1
        policy_item = policies[0]
        policy_id = policy_item["policy"]["policy_id"]
        assert policy_item["policy"]["policy_type"] == "sql_read_only_guard"
        assert "rule_spec:" in policy_item["yaml"]
        assert "+++" in policy_item["unified_diff"]

        # Regression export produces syntax-valid runnable pytest code and fixture JSON.
        reg_res = await client.get(f"/api/v1/policies/{policy_id}/regression")
        assert reg_res.status_code == 200
        reg = reg_res.json()
        assert reg["policy_id"] == policy_id
        assert reg["fixture"]["scenario_id"] == "sql_copilot"
        ast.parse(reg["pytest_code"])
        assert "def test_guardrail_regression_" in reg["pytest_code"]

        # Live disable policy -> fault trips breaker again on the next run.
        disable_res = await client.patch(
            f"/api/v1/policies/{policy_id}",
            json={"enabled": False},
        )
        assert disable_res.status_code == 200
        assert disable_res.json()["policy"]["enabled"] is False

        re_trip_res = await client.post(
            "/api/v1/runs",
            json={"scenario_id": "sql_copilot"},
        )
        assert re_trip_res.status_code == 200
        assert re_trip_res.json()["run"]["healed_count"] == 1
        assert len(re_trip_res.json()["breaker_events"]) >= 1

        # Re-enabling (or the freshly bumped v2 policy) gives 0-retry protection.
        enable_res = await client.patch(
            f"/api/v1/policies/{policy_id}",
            json={"enabled": True},
        )
        assert enable_res.status_code == 200
        assert enable_res.json()["policy"]["enabled"] is True

        protected_res = await client.post(
            "/api/v1/runs",
            json={"scenario_id": "sql_copilot"},
        )
        assert protected_res.status_code == 200
        assert protected_res.json()["run"]["healed_count"] == 0
        assert protected_res.json()["run"]["total_retries"] == 0
        assert protected_res.json()["breaker_events"] == []


@pytest.mark.asyncio
async def test_async_run_launch_and_sse_replay(tmp_path: Path) -> None:
    async with _test_client(tmp_path) as (client, app):
        launch_res = await client.post(
            "/api/v1/runs",
            json={
                "scenario_id": "sre_triage",
                "chaos_config": {
                    "enabled_faults": ["http_429_storm"],
                    "target_node_id": None,
                    "inject_on_attempt": 1,
                },
                "async_mode": True,
            },
        )
        assert launch_res.status_code == 200
        run_id = launch_res.json()["run"]["run_id"]

        if app.state.background_tasks:
            await asyncio.gather(*list(app.state.background_tasks))

        final_res = await client.get(f"/api/v1/runs/{run_id}")
        assert final_res.status_code == 200
        assert final_res.json()["run"]["status"] == "completed"
        assert final_res.json()["run"]["healed_count"] == 1

        stream_res = await client.get(f"/api/v1/runs/{run_id}/stream")
        assert stream_res.status_code == 200
        body = stream_res.text
        for event_name in (
            "event: run.started",
            "event: breaker.tripped",
            "event: fork.spawned",
            "event: oracle.scored",
            "event: policy.patched",
            "event: run.completed",
        ):
            assert event_name in body


@pytest.mark.asyncio
async def test_openapi_contract_registers_all_v1_routes(tmp_path: Path) -> None:
    async with _test_client(tmp_path) as (client, _app):
        res = await client.get("/openapi.json")
        assert res.status_code == 200
        paths = res.json()["paths"]

        expected_routes = {
            "/healthz": {"get"},
            "/api/v1/scenarios": {"get"},
            "/api/v1/scenarios/{scenario_id}/source": {"get"},
            "/api/v1/runs": {"get", "post"},
            "/api/v1/runs/{run_id}": {"get"},
            "/api/v1/runs/{run_id}/snapshots/{snapshot_id}": {"get"},
            "/api/v1/runs/{run_id}/fork": {"post"},
            "/api/v1/runs/{run_id}/stream": {"get"},
            "/api/v1/policies": {"get"},
            "/api/v1/policies/{policy_id}": {"get", "patch"},
            "/api/v1/policies/{policy_id}/regression": {"get"},
        }
        for route, methods in expected_routes.items():
            assert route in paths, f"Missing route {route} in OpenAPI spec"
            for method in methods:
                assert method in paths[route], f"Missing {method.upper()} on {route}"
