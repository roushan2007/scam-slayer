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
from pydantic import BaseModel, Field

ROOT_DIR = Path(__file__).resolve().parent.parent
MODEL_DIR = ROOT_DIR / "models" / "phi3"
PROMPT_PATH = ROOT_DIR / "docs" / "prompt_digital_arrest.md"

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

    message: str
    history: list[ChatMessage] = Field(default_factory=list)


class ChatResponse(BaseModel):
    """Response payload for POST /chat."""

    reply: str
    red_flags_found: list[str]
    score: int
    game_over: bool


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


@app.post("/chat", response_model=ChatResponse)
def chat(request: ChatRequest) -> ChatResponse:
    """Generate the next in-character scammer reply via OpenVINO GenAI."""
    pipeline: ov_genai.LLMPipeline | None = getattr(app.state, "pipeline", None)
    if pipeline is None:
        raise HTTPException(status_code=503, detail="LLM pipeline is not loaded.")

    system_prompt = load_system_prompt()
    prompt = build_phi3_prompt(system_prompt, request.history, request.message)
    config = make_generation_config()

    start = time.perf_counter()
    with app.state.pipeline_lock:
        result = pipeline.generate([prompt], config)
    latency_ms = (time.perf_counter() - start) * 1000.0

    reply = result.texts[0].strip()
    tokens_per_sec = float(result.perf_metrics.get_throughput().mean)

    with app.state.pipeline_lock:
        app.state.stats = {
            "device": app.state.device,
            "tokens_per_sec": round(tokens_per_sec, 2),
            "latency_ms": round(latency_ms, 2),
        }

    return ChatResponse(
        reply=reply,
        red_flags_found=[],
        score=100,
        game_over=False,
    )


@app.get("/stats", response_model=StatsResponse)
def stats() -> StatsResponse:
    """Return inference telemetry from the last generation."""
    current_stats = getattr(
        app.state,
        "stats",
        {"device": os.getenv("DEVICE", "GPU").strip().upper() or "GPU", "tokens_per_sec": 0.0, "latency_ms": 0.0},
    )
    return StatsResponse(**current_stats)
