"""Minimal OpenVINO GenAI smoke test for local Phi-3 inference."""

from __future__ import annotations

import argparse
import os
from pathlib import Path

os.environ.setdefault("OPENVINO_TELEMETRY_OPTOUT", "1")
os.environ.setdefault("HF_HUB_DISABLE_XET", "1")

import openvino_genai as ov_genai
from huggingface_hub import snapshot_download

MODEL_ID = "OpenVINO/Phi-3-mini-4k-instruct-int4-ov"
MODEL_DIR = Path(__file__).resolve().parent.parent / "models" / "phi3"
SUPPORTED_DEVICES = ("CPU", "GPU", "NPU")
TEST_PROMPT = "Explain in two sentences why you should never share an OTP over the phone."


def ensure_model_downloaded(model_dir: Path, repo_id: str = MODEL_ID) -> None:
    """Download the OpenVINO model into model_dir if it has no files yet."""
    if model_dir.exists() and any(entry.is_file() for entry in model_dir.iterdir()):
        return
    model_dir.mkdir(parents=True, exist_ok=True)
    snapshot_download(repo_id=repo_id, local_dir=str(model_dir))


def parse_args() -> argparse.Namespace:
    """Parse command-line arguments."""
    parser = argparse.ArgumentParser(
        description="Run a single local OpenVINO GenAI test generation."
    )
    parser.add_argument(
        "--device",
        type=str.upper,
        choices=SUPPORTED_DEVICES,
        default="CPU",
        help="OpenVINO device to run inference on (default: CPU).",
    )
    return parser.parse_args()


def main() -> None:
    """Download the model if needed, load LLMPipeline, and print one reply with metrics."""
    args = parse_args()
    ensure_model_downloaded(MODEL_DIR)

    pipe = ov_genai.LLMPipeline(str(MODEL_DIR), args.device)
    result = pipe.generate([TEST_PROMPT], max_new_tokens=128)

    reply = result.texts[0].strip()
    metrics = result.perf_metrics
    ttft_ms = metrics.get_ttft().mean
    tokens_per_sec = metrics.get_throughput().mean

    print(f"Device: {args.device}")
    print(f"Reply: {reply}")
    print(f"Time to first token: {ttft_ms:.2f} ms")
    print(f"Tokens per second: {tokens_per_sec:.2f} tok/s")


if __name__ == "__main__":
    main()
