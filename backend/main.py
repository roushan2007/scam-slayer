"""FastAPI backend for Scam Slayer powered by local OpenVINO GenAI."""

from __future__ import annotations

import os
import threading
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal

os.environ["OPENVINO_TELEMETRY_OPTOUT"] = "1"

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
        get_game_summary,
        missed_flags_for,
        outcome_for,
        process_player_turn,
        record_scammer_flags,
    )
except ImportError:
    from game import (
        GameOutcome,
        GameStatus,
        PlayerAction,
        get_game_summary,
        missed_flags_for,
        outcome_for,
        process_player_turn,
        record_scammer_flags,
    )

ROOT_DIR = Path(__file__).resolve().parent.parent
MODEL_DIR = ROOT_DIR / "models" / "phi3"
PROMPT_PATH = ROOT_DIR / "docs" / "prompt_digital_arrest.md"
FRONTEND_DIR = ROOT_DIR / "frontend"

FALLBACK_SYSTEM_PROMPT = (
    "You are Inspector Rajesh Verma, a fake CBI officer conducting a digital "
    "arrest scam inside a fictional educational training game. Create urgency, "
    "warn the caller not to tell anyone, and push for an OTP while never asking "
    "for real personal or financial data. Stay strictly in character and reply in "
    "1 to 3 short sentences."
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
    game_id: str = "default"
    reset: bool = False


class ChatResponse(BaseModel):
    """Response payload for POST /chat."""

    reply: str
    red_flags_found: list[str]
    missed_flags: list[str]
    score: int
    pressure: int
    game_over: bool
    status: GameStatus
    outcome: GameOutcome
    game_id: str


class SummaryResponse(BaseModel):
    """Response payload for GET /summary."""

    game_id: str
    score: int
    status: GameStatus
    outcome: GameOutcome
    pressure: int
    game_over: bool
    turns: int
    flags_caught: list[str]
    flags_missed: list[str]
    missed_flags: list[str]


class StatsResponse(BaseModel):
    """Response payload for GET /stats."""

    device: str
    tokens_per_sec: float
    latency_ms: float


def load_system_prompt() -> str:
    """Read the system prompt from disk on every request, falling back if absent."""
    try:
        content = PROMPT_PATH.read_text(encoding="utf-8").strip()
        if content:
            return content
    except OSError:
        pass
    return FALLBACK_SYSTEM_PROMPT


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


def make_generation_config() -> ov_genai.GenerationConfig:
    """Create the OpenVINO GenAI generation config for Phi-3 chat replies."""
    config = ov_genai.GenerationConfig()
    config.max_new_tokens = 80
    config.stop_strings = {"<|end|>", "<|user|>"}
    config.include_stop_str_in_output = False
    config.apply_chat_template = False
    return config


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Load the OpenVINO GenAI LLMPipeline once at startup."""
    device = os.getenv("DEVICE", "GPU").strip().upper() or "GPU"
    if not MODEL_DIR.exists():
        raise RuntimeError(f"Model directory not found: {MODEL_DIR}")

    app.state.device = device
    app.state.pipeline = ov_genai.LLMPipeline(str(MODEL_DIR), device)
    app.state.pipeline_lock = threading.Lock()
    app.state.stats = {
        "device": device,
        "tokens_per_sec": 0.0,
        "latency_ms": 0.0,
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
    game_id: str,
    flags_found: list[str],
    score: int,
    pressure: int,
    status: GameStatus,
) -> ChatResponse:
    return ChatResponse(
        reply=reply,
        red_flags_found=list(flags_found),
        missed_flags=missed_flags_for(flags_found),
        score=score,
        pressure=pressure,
        game_over=status != "playing",
        status=status,
        outcome=outcome_for(status),
        game_id=game_id,
    )


@app.post("/chat", response_model=ChatResponse)
def chat(request: ChatRequest) -> ChatResponse:
    """Evaluate player rules/actions and generate the next scammer reply via OpenVINO GenAI."""
    game_id = request.game_id.strip() or "default"
    state, should_call_llm, closing_reply, model_message = process_player_turn(
        game_id,
        request.message,
        action=request.action,
        reset=request.reset,
    )

    if not should_call_llm:
        return _build_chat_response(
            reply=closing_reply or "",
            game_id=game_id,
            flags_found=state.flags_found,
            score=state.score,
            pressure=state.pressure,
            status=state.status,
        )

    pipeline: ov_genai.LLMPipeline | None = getattr(app.state, "pipeline", None)
    if pipeline is None:
        raise HTTPException(status_code=503, detail="LLM pipeline is not loaded.")

    system_prompt = load_system_prompt()
    prompt = build_phi3_prompt(system_prompt, request.history, model_message)
    config = make_generation_config()

    start = time.perf_counter()
    with app.state.pipeline_lock:
        result = pipeline.generate([prompt], config)
    latency_ms = (time.perf_counter() - start) * 1000.0

    reply = result.texts[0].strip().strip('"\'“”‘’').strip()
    tokens_per_sec = float(result.perf_metrics.get_throughput().mean)

    with app.state.pipeline_lock:
        app.state.stats = {
            "device": app.state.device,
            "tokens_per_sec": round(tokens_per_sec, 2),
            "latency_ms": round(latency_ms, 2),
        }

    state = record_scammer_flags(game_id, reply)

    return _build_chat_response(
        reply=reply,
        game_id=game_id,
        flags_found=state.flags_found,
        score=state.score,
        pressure=state.pressure,
        status=state.status,
    )


@app.get("/summary", response_model=SummaryResponse)
def summary(game_id: str = "default") -> SummaryResponse:
    """Return caught vs missed red flags and final score for the debrief screen."""
    normalized_id = game_id.strip() or "default"
    game_summary = get_game_summary(normalized_id)
    if game_summary is None:
        raise HTTPException(status_code=404, detail=f"Game '{normalized_id}' not found.")
    return SummaryResponse(**game_summary)


@app.get("/stats", response_model=StatsResponse)
def stats() -> StatsResponse:
    """Return inference telemetry from the last generation."""
    current_stats = getattr(
        app.state,
        "stats",
        {"device": os.getenv("DEVICE", "GPU").strip().upper() or "GPU", "tokens_per_sec": 0.0, "latency_ms": 0.0},
    )
    return StatsResponse(**current_stats)


app.mount("/", StaticFiles(directory=str(FRONTEND_DIR), html=True), name="frontend")
