"""FastAPI backend for Scam Slayer powered by local OpenVINO GenAI."""

from __future__ import annotations

import json
import os
import threading
import time
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Literal

os.environ["OPENVINO_TELEMETRY_OPTOUT"] = "1"

import openvino as ov
import openvino_genai as ov_genai
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

try:
    from backend.game import (
        GameOutcome,
        GameStatus,
        PlayerAction,
        get_summary,
        missed_flags_for,
        outcome_for,
        process_player_turn,
        record_scammer_reply,
    )
except ImportError:
    from game import (
        GameOutcome,
        GameStatus,
        PlayerAction,
        get_summary,
        missed_flags_for,
        outcome_for,
        process_player_turn,
        record_scammer_reply,
    )

ROOT_DIR = Path(__file__).resolve().parent.parent
MODEL_DIR = ROOT_DIR / "models" / "phi3"
PROMPT_PATHS = {
    "digital_arrest": ROOT_DIR / "docs" / "prompt_digital_arrest.md",
    "collect_request": ROOT_DIR / "docs" / "prompt_collect_request.md",
}
FRONTEND_DIR = ROOT_DIR / "frontend"
BENCHMARK_RESULTS_PATH = Path(__file__).resolve().parent / "benchmark_results.json"
BENCHMARK_DEVICES: tuple[str, ...] = ("CPU", "GPU")
BENCHMARK_PROMPT_TEXT = "Who are you?"
BENCHMARK_MAX_NEW_TOKENS = 64

FALLBACK_SYSTEM_PROMPT = (
    "You are Inspector Rajesh Verma, a fake CBI officer conducting a digital "
    "arrest scam inside a fictional educational training game. Create urgency, "
    "warn the caller not to tell anyone, and push for an OTP while never asking "
    "for real personal or financial data. Stay strictly in character and reply in "
    "1 to 3 short sentences."
)
FALLBACK_COLLECT_REQUEST_PROMPT = (
    "You are Amit Verma, a fake online buyer and payment-support agent in a fictional "
    "educational game. Claim a payment or refund is stuck and pressure the player to "
    "approve a UPI collect request or scan a QR code. Never ask for real personal data."
)


class ChatMessage(BaseModel):
    """Single message turn in the conversation history."""

    role: Literal["user", "assistant"]
    content: str


class ChatRequest(BaseModel):
    """Request payload for POST /chat."""

    message: str = ""
    history: list[ChatMessage] = Field(default_factory=list)
    action: PlayerAction | None = None
    scenario: Literal["digital_arrest", "collect_request"] = "digital_arrest"


class ChatResponse(BaseModel):
    """Response payload for POST /chat."""

    reply: str
    red_flags_found: list[str]
    missed_flags: list[str]
    score: int
    pressure: int
    game_over: bool
    outcome: GameOutcome
    status: GameStatus


class SummaryResponse(BaseModel):
    """Response payload for GET /summary."""

    reply: str
    red_flags_found: list[str]
    missed_flags: list[str]
    score: int
    pressure: int
    game_over: bool
    outcome: GameOutcome
    status: GameStatus
    turns: int


class StatsResponse(BaseModel):
    """Response payload for GET /stats."""

    device: str
    tokens_per_sec: float
    latency_ms: float


class DevicesResponse(BaseModel):
    """Response payload for GET /devices."""

    available_devices: list[str]
    current_device: str


SYSTEM_PROMPT_SUFFIXES = {
    "digital_arrest": (
        "Never repeat a previous sentence. You are Inspector Rajesh Sharma of the CBI. "
        "Never say you don't know who is calling. Never use placeholders like YYYY or $XX. "
        "You called the player about their Aadhaar, a seized parcel and a money laundering case. "
        "Reply in 1-2 short sentences in plain English, push urgency, secrecy and fear, "
        "and respond directly to the player's last words."
    ),
    "collect_request": (
        "Never repeat a previous sentence. You are Amit Verma, a fake online buyer. "
        "Never use placeholders like XXXX. Claim a payment or refund is stuck, create "
        "urgency, and push the player to approve a UPI collect request or scan a QR code "
        "and enter their UPI PIN to receive money. Claim you sent extra money and ask for "
        "the difference back. Try to move the chat off-app and get them to install a "
        "screen-sharing app. Get annoyed if they verify with their bank. Never ask for "
        "real personal data. Reply in 1-2 short sentences in plain English, answer the "
        "player's last words, and never repeat a previous sentence."
    ),
}


def load_system_prompt(
    scenario: Literal["digital_arrest", "collect_request"] = "digital_arrest",
) -> str:
    """Read the system prompt from disk on every request, falling back if absent."""
    base_prompt = (
        FALLBACK_SYSTEM_PROMPT
        if scenario == "digital_arrest"
        else FALLBACK_COLLECT_REQUEST_PROMPT
    )
    try:
        content = PROMPT_PATHS[scenario].read_text(encoding="utf-8").strip()
        if content:
            base_prompt = content
    except OSError:
        pass
    return f"{base_prompt}\n\n{SYSTEM_PROMPT_SUFFIXES[scenario]}"


def build_phi3_prompt(
    system_prompt: str,
    history: list[ChatMessage],
    message: str,
) -> str:
    """Format system prompt, conversation history, and user turn for Phi-3."""
    parts = [f"<|system|>\n{system_prompt}<|end|>\n"]
    for turn in history:
        parts.append(f"<|{turn.role}|>\n{turn.content}<|end|>\n")
    parts.append(f"<|user|>\n{message}<|end|>\n<|assistant|>\n")
    return "".join(parts)


def make_generation_config(
    *,
    max_new_tokens: int = 60,
    do_sample: bool = True,
) -> ov_genai.GenerationConfig:
    """Create the OpenVINO GenAI generation config for Phi-3 inference."""
    config = ov_genai.GenerationConfig()
    config.do_sample = do_sample
    if do_sample:
        config.temperature = 0.6
        config.top_p = 0.9
    config.repetition_penalty = 1.05
    config.max_new_tokens = max_new_tokens
    config.stop_strings = {"<|end|>", "<|user|>"}
    config.include_stop_str_in_output = False
    config.apply_chat_template = False
    return config


def _benchmark_device(
    pipelines: dict[str, ov_genai.LLMPipeline],
    device: str,
    prompt: str,
    config: ov_genai.GenerationConfig,
    available_devices: set[str] | None = None,
) -> dict[str, Any]:
    """Lazily load pipeline for device, run warm-up + timed generation, and return metrics."""
    pipeline = pipelines.get(device)
    if pipeline is None:
        if available_devices is not None and device not in available_devices:
            return {"device": device, "error": "not supported"}
        try:
            pipeline = ov_genai.LLMPipeline(str(MODEL_DIR), device)
            pipelines[device] = pipeline
        except Exception:
            return {"device": device, "error": "not supported"}

    try:
        # Warm-up generation avoids counting first-run kernel/cache overhead.
        pipeline.generate([prompt], config)

        start = time.perf_counter()
        result = pipeline.generate([prompt], config)
        total_ms = (time.perf_counter() - start) * 1000.0
    except Exception:
        return {"device": device, "error": "not supported"}

    metrics = result.perf_metrics
    return {
        "device": device,
        "ttft_ms": round(float(metrics.get_ttft().mean), 2),
        "tokens_per_sec": round(float(metrics.get_throughput().mean), 2),
        "total_ms": round(total_ms, 2),
    }


def _load_saved_benchmark() -> dict[str, Any] | None:
    """Read last saved benchmark results from disk if present."""
    try:
        data = json.loads(BENCHMARK_RESULTS_PATH.read_text(encoding="utf-8"))
        if isinstance(data, dict):
            return data
    except (OSError, json.JSONDecodeError):
        pass
    return None


def _run_timed_generation(
    pipeline: ov_genai.LLMPipeline,
    prompt: str,
    config: ov_genai.GenerationConfig,
) -> tuple[Any, float, float]:
    """Run one generation and return (result, tokens_per_sec, latency_ms)."""
    start = time.perf_counter()
    result = pipeline.generate([prompt], config)
    latency_ms = (time.perf_counter() - start) * 1000.0
    tokens_per_sec = float(result.perf_metrics.get_throughput().mean)
    return result, tokens_per_sec, latency_ms


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Load the OpenVINO GenAI LLMPipeline once at startup and warm it up."""
    device = os.getenv("DEVICE", "GPU").strip().upper() or "GPU"
    if not MODEL_DIR.exists():
        raise RuntimeError(f"Model directory not found: {MODEL_DIR}")

    pipeline = ov_genai.LLMPipeline(str(MODEL_DIR), device)
    app.state.device = device
    app.state.pipeline = pipeline
    app.state.pipelines = {device: pipeline}
    app.state.pipeline_lock = threading.Lock()
    app.state.benchmark_results = _load_saved_benchmark()

    warmup_prompt = build_phi3_prompt(load_system_prompt(), [], "Hello?")
    warmup_config = make_generation_config(max_new_tokens=8, do_sample=False)
    _, warmup_tps, warmup_latency_ms = _run_timed_generation(
        pipeline,
        warmup_prompt,
        warmup_config,
    )
    app.state.stats = {
        "device": device,
        "tokens_per_sec": round(warmup_tps, 2),
        "latency_ms": round(warmup_latency_ms, 2),
    }
    yield


app = FastAPI(title="Scam Slayer Backend", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


def _build_chat_response(
    *,
    reply: str,
    flags_found: list[str],
    score: int,
    pressure: int,
    status: GameStatus,
    scenario: Literal["digital_arrest", "collect_request"] = "digital_arrest",
) -> ChatResponse:
    return ChatResponse(
        reply=reply,
        red_flags_found=list(flags_found),
        missed_flags=missed_flags_for(flags_found, scenario),
        score=score,
        pressure=pressure,
        game_over=status != "playing",
        outcome=outcome_for(status),
        status=status,
    )


@app.post("/chat", response_model=ChatResponse)
def chat(request: ChatRequest) -> ChatResponse:
    """Evaluate player rules/actions and generate the next scammer reply via OpenVINO GenAI."""
    assistant_history = [
        turn.content for turn in request.history if turn.role == "assistant"
    ]
    state, should_call_llm, closing_reply, model_message = process_player_turn(
        request.message,
        history_empty=len(request.history) == 0,
        action=request.action,
        assistant_history=assistant_history,
        scenario=request.scenario,
    )

    if not should_call_llm:
        return _build_chat_response(
            reply=closing_reply or "",
            flags_found=state.flags_found,
            score=state.score,
            pressure=state.pressure,
            status=state.status,
            scenario=state.scenario,
        )

    pipeline: ov_genai.LLMPipeline | None = getattr(app.state, "pipeline", None)
    if pipeline is None:
        raise HTTPException(status_code=503, detail="LLM pipeline is not loaded.")

    system_prompt = load_system_prompt(state.scenario)
    prompt = build_phi3_prompt(system_prompt, request.history, model_message)
    config = make_generation_config()

    with app.state.pipeline_lock:
        result, tokens_per_sec, latency_ms = _run_timed_generation(
            pipeline,
            prompt,
            config,
        )
        app.state.stats = {
            "device": app.state.device,
            "tokens_per_sec": round(tokens_per_sec, 2),
            "latency_ms": round(latency_ms, 2),
        }

    reply = result.texts[0].strip().strip('"\'“”‘’').strip()

    state = record_scammer_reply(reply)

    return _build_chat_response(
        reply=reply,
        flags_found=state.flags_found,
        score=state.score,
        pressure=state.pressure,
        status=state.status,
        scenario=state.scenario,
    )


@app.get("/summary", response_model=SummaryResponse)
def summary() -> SummaryResponse:
    """Return current game summary fields plus turns for the debrief screen."""
    return SummaryResponse(**get_summary())


@app.get("/stats", response_model=StatsResponse)
def stats() -> StatsResponse:
    """Return inference telemetry from the last generation."""
    current_stats = getattr(
        app.state,
        "stats",
        {"device": os.getenv("DEVICE", "GPU").strip().upper() or "GPU", "tokens_per_sec": 0.0, "latency_ms": 0.0},
    )
    return StatsResponse(**current_stats)


@app.get("/devices", response_model=DevicesResponse)
def devices() -> DevicesResponse:
    """Return OpenVINO available devices and the active game inference device."""
    available = list(ov.Core().available_devices)
    current = getattr(
        app.state,
        "device",
        os.getenv("DEVICE", "GPU").strip().upper() or "GPU",
    )
    return DevicesResponse(available_devices=available, current_device=current)


@app.post("/benchmark")
def run_benchmark() -> dict[str, Any]:
    """Benchmark CPU and GPU on the same fixed Phi-3 prompt and persist results."""
    lock: threading.Lock | None = getattr(app.state, "pipeline_lock", None)
    pipelines: dict[str, ov_genai.LLMPipeline] | None = getattr(app.state, "pipelines", None)
    if lock is None or pipelines is None:
        raise HTTPException(status_code=503, detail="Backend pipelines are not initialized.")

    prompt = build_phi3_prompt(load_system_prompt(), [], BENCHMARK_PROMPT_TEXT)
    config = make_generation_config(
        max_new_tokens=BENCHMARK_MAX_NEW_TOKENS,
        do_sample=False,
    )

    available_devices = set(ov.Core().available_devices)
    with lock:
        results = [
            _benchmark_device(
                pipelines,
                dev,
                prompt,
                config,
                available_devices=available_devices,
            )
            for dev in BENCHMARK_DEVICES
        ]
        payload: dict[str, Any] = {
            "prompt": BENCHMARK_PROMPT_TEXT,
            "max_new_tokens": BENCHMARK_MAX_NEW_TOKENS,
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "results": results,
        }
        BENCHMARK_RESULTS_PATH.write_text(
            json.dumps(payload, indent=2),
            encoding="utf-8",
        )
        app.state.benchmark_results = payload

    return payload


@app.get("/benchmark")
def get_benchmark() -> dict[str, Any]:
    """Return the last saved benchmark results, if any."""
    saved = getattr(app.state, "benchmark_results", None) or _load_saved_benchmark()
    if saved is None:
        return {"results": []}
    return saved


app.mount("/", StaticFiles(directory=str(FRONTEND_DIR), html=True), name="frontend")
