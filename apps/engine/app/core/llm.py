"""Multi-model async LLM adapter with failover and deterministic fixture fallback."""

from __future__ import annotations

import hashlib
import json
import time
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from typing import Any, Literal, Protocol

import httpx

from app.config import Settings, get_settings
from app.core.safeguards import DailyTokenBudgetTracker
from app.sdk.decorators import estimate_cost_usd


class LLMProviderError(RuntimeError):
    """Raised when an upstream LLM provider call fails."""

    def __init__(
        self,
        message: str,
        *,
        provider: str,
        status_code: int | None = None,
        retryable: bool = True,
    ) -> None:
        super().__init__(message)
        self.provider = provider
        self.status_code = status_code
        self.retryable = retryable


@dataclass(frozen=True, slots=True)
class LLMRequest:
    """Normalized completion request passed through the ChronoMesh model router."""

    messages: list[dict[str, Any]]
    system_instruction: str | None = None
    model_id: str | None = None
    temperature: float = 0.0
    max_output_tokens: int = 512
    response_format: str = "text"
    metadata: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True, slots=True)
class LLMResponse:
    """Normalized completion response with measured tokens, latency, and USD cost."""

    content: str
    model_id: str
    provider: str
    input_tokens: int
    output_tokens: int
    cost_usd: float
    latency_ms: float
    used_fallback: bool = False
    used_deterministic_fixture: bool = False
    structured_payload: dict[str, Any] | None = None


class LLMProvider(Protocol):
    """Minimal async interface implemented by live and deterministic model providers."""

    @property
    def provider_name(self) -> str: ...

    def is_configured(self) -> bool: ...

    async def complete(self, request: LLMRequest, *, model_id: str) -> LLMResponse: ...


def _estimate_tokens(text: str) -> int:
    if not text:
        return 0
    return max(1, len(text) // 4)


def _flatten_prompt_text(request: LLMRequest) -> str:
    parts: list[str] = []
    if request.system_instruction:
        parts.append(request.system_instruction)
    for msg in request.messages:
        role = str(msg.get("role", "user"))
        content = msg.get("content", "")
        if not isinstance(content, str):
            content = json.dumps(content, sort_keys=True, default=str)
        parts.append(f"{role}: {content}")
    return "\n".join(parts)


class GeminiProvider:
    """Async Gemini REST adapter via httpx without extra SDK lock-in."""

    def __init__(
        self,
        *,
        api_key: str | None,
        timeout_seconds: float = 15.0,
        base_url: str = "https://generativelanguage.googleapis.com/v1beta",
    ) -> None:
        self._api_key = api_key
        self._timeout_seconds = timeout_seconds
        self._base_url = base_url.rstrip("/")

    @property
    def provider_name(self) -> str:
        return "gemini"

    def is_configured(self) -> bool:
        return bool(self._api_key)

    async def complete(self, request: LLMRequest, *, model_id: str) -> LLMResponse:
        if not self._api_key:
            raise LLMProviderError(
                "Gemini API key is not configured",
                provider=self.provider_name,
                retryable=True,
            )

        contents = [
            {
                "role": "model" if msg.get("role") == "assistant" else "user",
                "parts": [{"text": str(msg.get("content", ""))}],
            }
            for msg in request.messages
        ]
        body: dict[str, Any] = {
            "contents": contents or [{"role": "user", "parts": [{"text": ""}]}],
            "generationConfig": {
                "temperature": request.temperature,
                "maxOutputTokens": request.max_output_tokens,
            },
        }
        if request.system_instruction:
            body["systemInstruction"] = {"parts": [{"text": request.system_instruction}]}
        if request.response_format == "json":
            body["generationConfig"]["responseMimeType"] = "application/json"

        url = f"{self._base_url}/models/{model_id}:generateContent"
        started = time.perf_counter()
        try:
            async with httpx.AsyncClient(timeout=self._timeout_seconds) as client:
                resp = await client.post(url, params={"key": self._api_key}, json=body)
        except httpx.HTTPError as exc:
            raise LLMProviderError(
                f"Gemini transport failure: {exc}",
                provider=self.provider_name,
                retryable=True,
            ) from exc

        latency_ms = round((time.perf_counter() - started) * 1000.0, 3)
        if resp.status_code >= 400:
            retryable = resp.status_code in (408, 429) or resp.status_code >= 500
            raise LLMProviderError(
                f"Gemini HTTP {resp.status_code}: {resp.text[:240]}",
                provider=self.provider_name,
                status_code=resp.status_code,
                retryable=retryable,
            )

        data = resp.json()
        candidates = data.get("candidates") or []
        text = ""
        if candidates:
            parts = candidates[0].get("content", {}).get("parts", [])
            text = "".join(str(p.get("text", "")) for p in parts)

        usage = data.get("usageMetadata") or {}
        input_tokens = int(
            usage.get("promptTokenCount") or _estimate_tokens(_flatten_prompt_text(request))
        )
        output_tokens = int(usage.get("candidatesTokenCount") or _estimate_tokens(text))

        parsed_payload: dict[str, Any] | None = None
        if request.response_format == "json":
            try:
                loaded = json.loads(text)
                if isinstance(loaded, dict):
                    parsed_payload = loaded
            except json.JSONDecodeError:
                parsed_payload = None

        return LLMResponse(
            content=text,
            model_id=model_id,
            provider=self.provider_name,
            input_tokens=input_tokens,
            output_tokens=output_tokens,
            cost_usd=estimate_cost_usd(model_id, input_tokens, output_tokens),
            latency_ms=latency_ms,
            structured_payload=parsed_payload,
        )


class OpenAICompatibleProvider:
    """Async OpenAI-compatible chat completions adapter."""

    def __init__(
        self,
        *,
        api_key: str | None,
        base_url: str = "https://api.openai.com/v1",
        timeout_seconds: float = 15.0,
    ) -> None:
        self._api_key = api_key
        self._base_url = base_url.rstrip("/")
        self._timeout_seconds = timeout_seconds

    @property
    def provider_name(self) -> str:
        return "openai"

    def is_configured(self) -> bool:
        return bool(self._api_key)

    async def complete(self, request: LLMRequest, *, model_id: str) -> LLMResponse:
        if not self._api_key:
            raise LLMProviderError(
                "OpenAI API key is not configured",
                provider=self.provider_name,
                retryable=True,
            )

        messages: list[dict[str, str]] = []
        if request.system_instruction:
            messages.append({"role": "system", "content": request.system_instruction})
        for msg in request.messages:
            messages.append(
                {
                    "role": str(msg.get("role", "user")),
                    "content": str(msg.get("content", "")),
                }
            )

        body: dict[str, Any] = {
            "model": model_id,
            "messages": messages,
            "temperature": request.temperature,
            "max_tokens": request.max_output_tokens,
        }
        if request.response_format == "json":
            body["response_format"] = {"type": "json_object"}

        headers = {"Authorization": f"Bearer {self._api_key}"}
        url = f"{self._base_url}/chat/completions"
        started = time.perf_counter()
        try:
            async with httpx.AsyncClient(timeout=self._timeout_seconds) as client:
                resp = await client.post(url, headers=headers, json=body)
        except httpx.HTTPError as exc:
            raise LLMProviderError(
                f"OpenAI transport failure: {exc}",
                provider=self.provider_name,
                retryable=True,
            ) from exc

        latency_ms = round((time.perf_counter() - started) * 1000.0, 3)
        if resp.status_code >= 400:
            retryable = resp.status_code in (408, 429) or resp.status_code >= 500
            raise LLMProviderError(
                f"OpenAI HTTP {resp.status_code}: {resp.text[:240]}",
                provider=self.provider_name,
                status_code=resp.status_code,
                retryable=retryable,
            )

        data = resp.json()
        choices = data.get("choices") or []
        text = ""
        if choices:
            text = str(choices[0].get("message", {}).get("content", ""))

        usage = data.get("usage") or {}
        input_tokens = int(
            usage.get("prompt_tokens") or _estimate_tokens(_flatten_prompt_text(request))
        )
        output_tokens = int(usage.get("completion_tokens") or _estimate_tokens(text))

        parsed_payload: dict[str, Any] | None = None
        if request.response_format == "json":
            try:
                loaded = json.loads(text)
                if isinstance(loaded, dict):
                    parsed_payload = loaded
            except json.JSONDecodeError:
                parsed_payload = None

        return LLMResponse(
            content=text,
            model_id=model_id,
            provider=self.provider_name,
            input_tokens=input_tokens,
            output_tokens=output_tokens,
            cost_usd=estimate_cost_usd(model_id, input_tokens, output_tokens),
            latency_ms=latency_ms,
            structured_payload=parsed_payload,
        )


FixtureResponder = Callable[[LLMRequest, str], str | Mapping[str, Any]]


class RecordedFixtureProvider:
    """Zero-network deterministic provider used for offline tests and budget-safe demos."""

    def __init__(
        self,
        *,
        fixtures: Mapping[str, FixtureResponder] | None = None,
        simulated_latency_ms: float = 14.0,
    ) -> None:
        self._fixtures: dict[str, FixtureResponder] = dict(fixtures or {})
        self._simulated_latency_ms = simulated_latency_ms

    @property
    def provider_name(self) -> str:
        return "deterministic-fixture"

    def is_configured(self) -> bool:
        return True

    def register_fixture(self, key: str, responder: FixtureResponder) -> None:
        """Register a deterministic responder keyed by scenario or node identifier."""
        self._fixtures[key] = responder

    async def complete(self, request: LLMRequest, *, model_id: str) -> LLMResponse:
        fixture_key = str(
            request.metadata.get("fixture_key")
            or request.metadata.get("node_id")
            or request.metadata.get("scenario_id")
            or ""
        )
        responder = self._fixtures.get(fixture_key)
        prompt_text = _flatten_prompt_text(request)
        input_tokens = _estimate_tokens(prompt_text)

        structured_payload: dict[str, Any] | None = None
        if responder is not None:
            raw = responder(request, model_id)
            if isinstance(raw, Mapping):
                structured_payload = dict(raw)
                content = json.dumps(structured_payload, sort_keys=True)
            else:
                content = str(raw)
        else:
            digest = hashlib.sha256(f"{model_id}:{prompt_text}".encode()).hexdigest()[:12]
            if request.response_format == "json":
                structured_payload = {
                    "status": "ok",
                    "model_id": model_id,
                    "fixture_digest": digest,
                }
                content = json.dumps(structured_payload, sort_keys=True)
            else:
                content = f"[deterministic:{model_id}:{digest}] completed"

        output_tokens = _estimate_tokens(content)
        return LLMResponse(
            content=content,
            model_id=model_id,
            provider=self.provider_name,
            input_tokens=input_tokens,
            output_tokens=output_tokens,
            cost_usd=estimate_cost_usd(model_id, input_tokens, output_tokens),
            latency_ms=self._simulated_latency_ms,
            used_deterministic_fixture=True,
            structured_payload=structured_payload,
        )


def _infer_provider_name(model_id: str) -> str:
    lowered = model_id.lower()
    if lowered.startswith("gemini"):
        return "gemini"
    if lowered.startswith(("gpt-", "o1", "o3", "o4")):
        return "openai"
    return "deterministic-fixture"


class MultiModelRouter:
    """Routes completions across primary live provider, failover provider, and local fixtures."""

    def __init__(
        self,
        *,
        primary_model: str = "gemini-2.5-flash",
        fallback_model: str = "gpt-4o-mini",
        deterministic_fallback_enabled: bool = True,
        providers: Mapping[str, LLMProvider] | None = None,
        fixture_provider: RecordedFixtureProvider | None = None,
        budget_tracker: DailyTokenBudgetTracker | None = None,
    ) -> None:
        self._primary_model = primary_model
        self._fallback_model = fallback_model
        self._deterministic_fallback_enabled = deterministic_fallback_enabled
        self._fixture_provider = fixture_provider or RecordedFixtureProvider()
        self._providers: dict[str, LLMProvider] = dict(providers or {})
        self._providers.setdefault(self._fixture_provider.provider_name, self._fixture_provider)
        self._budget_tracker = budget_tracker

    @classmethod
    def from_settings(
        cls,
        settings: Settings | None = None,
        *,
        fixture_provider: RecordedFixtureProvider | None = None,
        budget_tracker: DailyTokenBudgetTracker | None = None,
    ) -> MultiModelRouter:
        """Construct a router wired from ChronoMesh runtime Settings."""
        cfg = settings or get_settings()
        providers: dict[str, LLMProvider] = {
            "gemini": GeminiProvider(
                api_key=cfg.gemini_api_key,
                timeout_seconds=cfg.llm_timeout_seconds,
            ),
            "openai": OpenAICompatibleProvider(
                api_key=cfg.openai_api_key,
                base_url=cfg.openai_base_url,
                timeout_seconds=cfg.llm_timeout_seconds,
            ),
        }
        return cls(
            primary_model=cfg.primary_model,
            fallback_model=cfg.fallback_model,
            deterministic_fallback_enabled=cfg.deterministic_fallback_enabled,
            providers=providers,
            fixture_provider=fixture_provider,
            budget_tracker=budget_tracker
            or DailyTokenBudgetTracker(daily_limit_usd=cfg.daily_budget_usd),
        )

    @property
    def primary_model(self) -> str:
        return self._primary_model

    @property
    def fallback_model(self) -> str:
        return self._fallback_model

    @property
    def fixture_provider(self) -> RecordedFixtureProvider:
        return self._fixture_provider

    @property
    def budget_tracker(self) -> DailyTokenBudgetTracker | None:
        return self._budget_tracker

    def active_mode_summary(
        self,
    ) -> tuple[Literal["live_llm", "deterministic_replay"], str, str]:
        """Return `(llm_mode, active_provider, active_model)` reflecting live config & budget."""
        budget_ok = self._budget_tracker is None or self._budget_tracker.can_spend_live()
        if budget_ok:
            for model_id in (self._primary_model, self._fallback_model):
                provider_name = _infer_provider_name(model_id)
                provider = self._providers.get(provider_name)
                if provider is not None and provider.is_configured():
                    return ("live_llm", provider.provider_name, model_id)
        return (
            "deterministic_replay",
            self._fixture_provider.provider_name,
            self._primary_model,
        )

    async def complete(
        self,
        request: LLMRequest,
        *,
        prefer_fallback: bool = False,
    ) -> LLMResponse:
        """Execute a completion with automatic failover and optional deterministic fallback."""
        requested_model = request.model_id or (
            self._fallback_model if prefer_fallback else self._primary_model
        )
        candidate_models = [requested_model]
        secondary = self._primary_model if prefer_fallback else self._fallback_model
        for candidate in (secondary, self._primary_model, self._fallback_model):
            if candidate not in candidate_models:
                candidate_models.append(candidate)

        last_error: LLMProviderError | None = None
        budget_exhausted = (
            self._budget_tracker is not None and not self._budget_tracker.can_spend_live()
        )

        if not budget_exhausted:
            for idx, model_id in enumerate(candidate_models):
                provider_name = _infer_provider_name(model_id)
                provider = self._providers.get(provider_name)
                if provider is None or not provider.is_configured():
                    continue

                try:
                    response = await provider.complete(request, model_id=model_id)
                    if (
                        self._budget_tracker is not None
                        and not response.used_deterministic_fixture
                    ):
                        self._budget_tracker.record_live_spend(response.cost_usd)
                    used_fallback = prefer_fallback or idx > 0
                    if used_fallback and not response.used_fallback:
                        return LLMResponse(
                            content=response.content,
                            model_id=response.model_id,
                            provider=response.provider,
                            input_tokens=response.input_tokens,
                            output_tokens=response.output_tokens,
                            cost_usd=response.cost_usd,
                            latency_ms=response.latency_ms,
                            used_fallback=True,
                            used_deterministic_fixture=response.used_deterministic_fixture,
                            structured_payload=response.structured_payload,
                        )
                    return response
                except LLMProviderError as exc:
                    last_error = exc
                    if not exc.retryable:
                        break
        else:
            last_error = LLMProviderError(
                "Daily USD LLM budget cap reached; switching to deterministic fallback",
                provider="budget-guard",
                status_code=429,
                retryable=False,
            )

        if self._deterministic_fallback_enabled:
            if self._budget_tracker is not None:
                self._budget_tracker.record_fixture_fallback()
            response = await self._fixture_provider.complete(request, model_id=requested_model)
            return LLMResponse(
                content=response.content,
                model_id=response.model_id,
                provider=response.provider,
                input_tokens=response.input_tokens,
                output_tokens=response.output_tokens,
                cost_usd=response.cost_usd,
                latency_ms=response.latency_ms,
                used_fallback=prefer_fallback or last_error is not None,
                used_deterministic_fixture=True,
                structured_payload=response.structured_payload,
            )

        if last_error is not None:
            raise last_error
        raise LLMProviderError(
            f"No configured LLM provider available for model '{requested_model}'",
            provider="router",
            retryable=False,
        )
