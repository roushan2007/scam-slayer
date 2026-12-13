"""Single-session keyword-rule game engine aligned with frontend/app.js."""

from __future__ import annotations

import json
import random
import re
import threading
from collections.abc import Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal

GameStatus = Literal["playing", "won", "lost"]
GameOutcome = Literal["win", "lose"] | None
PlayerAction = Literal["hang_up", "verify", "report", "waste_time"]
Scenario = Literal["digital_arrest", "collect_request"]

MAX_TURNS = 10
INITIAL_SCORE = 50
INITIAL_PRESSURE = 0
RED_FLAGS_PATHS = {
    "digital_arrest": Path(__file__).resolve().parent.parent / "docs" / "red_flags.json",
    "collect_request": Path(__file__).resolve().parent.parent / "docs" / "red_flags_collect_request.json",
}

_DEFAULT_FLAG_IDS: tuple[str, ...] = (
    "fake_authority",
    "digital_arrest",
    "fake_case_number",
    "secrecy_isolation",
    "urgent_arrest_threat",
    "upi_transfer_demand",
    "otp_data_harvest",
    "blocking_verification",
)

# Extra English and Hindi-English phrases/word forms augmenting docs/red_flags.json.
_EXTRA_FLAG_KEYWORDS: dict[str, tuple[str, ...]] = {
    "fake_authority": (
        "cybercrime",
        "cyber cell",
        "crime branch",
        "enforcement directorate",
        "cbi officer",
        "afsar",
    ),
    "digital_arrest": (
        "stay on the line",
        "video call",
        "phone mat kaat",
        "call mat kaat",
        "nazar",
    ),
    "fake_case_number": (
        "aadhar",
        "warrant",
        "legal action",
        "seized",
        "courier",
        "case id",
        "mukadma",
    ),
    "secrecy_isolation": (
        "don't tell",
        "do not tell",
        "or tell anyone",
        "keep this confidential",
        "kisi ko mat batana",
        "kisi ko batana mat",
        "secret",
        "gupt",
    ),
    "urgent_arrest_threat": (
        "urgent",
        "urgently",
        "within",
        "arrested",
        "arresting",
        "freeze",
        "turant",
        "abhi",
        "jaldi",
        "foran",
        "giraftar",
        "giraftari",
        "kanooni karwai",
    ),
    "upi_transfer_demand": (
        "safe account",
        "rbi account",
        "payment",
        "paying",
        "49000",
        "paise bhej",
        "bhej do",
        "deposit",
    ),
    "otp_data_harvest": (
        "verification code",
        "security code",
        "aadhar number",
        "card number",
        "account number",
        "khata number",
    ),
    "blocking_verification": (
        "don't hang up",
        "do not disconnect",
        "do not cut",
        "verify mat",
        "police station mat",
    ),
}

_COLLECT_REQUEST_EXTRA_FLAG_KEYWORDS: dict[str, tuple[str, ...]] = {
    "fake_buyer": ("online buyer", "payment agent"),
    "stuck_payment": ("payment stuck", "refund pending"),
    "urgent_refund": ("five-minute deadline", "expires soon"),
    "collect_request": ("approve the request", "upi request"),
    "qr_code_trick": ("scan this qr", "qr"),
    "pin_harvest": ("upi pin", "enter your pin", "anydesk"),
    "extra_payment": ("sent extra", "difference back", "money back"),
    "off_app_pressure": ("off the app", "screen-sharing", "screen sharing"),
}


def _keyword_to_regex(keyword: str) -> str:
    escaped = re.escape(keyword.strip())
    prefix = r"\b" if keyword[0].isalnum() else ""
    suffix = r"\b" if keyword[-1].isalnum() else ""
    return f"{prefix}{escaped}{suffix}"


def _load_flag_rules(
    scenario: Scenario = "digital_arrest",
) -> tuple[tuple[str, re.Pattern[str]], ...]:
    """Load the 8 red flag definitions from docs/red_flags.json and compile regexes."""
    raw_entries: list[dict[str, object]] = []
    try:
        data = json.loads(RED_FLAGS_PATHS[scenario].read_text(encoding="utf-8"))
        if isinstance(data, list):
            raw_entries = [item for item in data if isinstance(item, dict) and "id" in item]
    except (OSError, json.JSONDecodeError):
        raw_entries = []

    if not raw_entries:
        raw_entries = [{"id": flag_id, "keywords": []} for flag_id in _DEFAULT_FLAG_IDS]

    rules: list[tuple[str, re.Pattern[str]]] = []
    for entry in raw_entries:
        flag_id = str(entry["id"])
        base_keywords = [str(kw).strip() for kw in entry.get("keywords", []) if str(kw).strip()]
        extras = (
            _EXTRA_FLAG_KEYWORDS
            if scenario == "digital_arrest"
            else _COLLECT_REQUEST_EXTRA_FLAG_KEYWORDS
        )
        extra_keywords = list(extras.get(flag_id, ()))
        all_keywords = list(dict.fromkeys([*base_keywords, *extra_keywords]))
        if not all_keywords:
            continue
        all_keywords.sort(key=len, reverse=True)
        pattern = re.compile(
            "|".join(_keyword_to_regex(kw) for kw in all_keywords),
            re.IGNORECASE,
        )
        rules.append((flag_id, pattern))

    return tuple(rules)


SCAMMER_FLAG_RULES_BY_SCENARIO = {
    scenario: _load_flag_rules(scenario)
    for scenario in ("digital_arrest", "collect_request")
}
ALL_FLAG_IDS_BY_SCENARIO = {
    scenario: tuple(flag_id for flag_id, _ in rules)
    for scenario, rules in SCAMMER_FLAG_RULES_BY_SCENARIO.items()
}
SCAMMER_FLAG_RULES = SCAMMER_FLAG_RULES_BY_SCENARIO["digital_arrest"]
ALL_FLAG_IDS = ALL_FLAG_IDS_BY_SCENARIO["digital_arrest"]

_OTP_NUMBER_RE = re.compile(r"\b\d{4,6}\b")
_PAYMENT_COMPLIANCE_RE = re.compile(
    r"\b(?:"
    r"i will pay|i'll pay|will pay|going to pay|pay kar raha|pay kar rahi|pay karunga|pay karungi|"
    r"sending money|sending the money|send money|paise bhej raha|paise bhej rahi|bhej raha hu|bhej rahi hu|"
    r"transferring|i will transfer|i'll transfer|transfer kar raha|transfer kar rahi"
    r")\b",
    re.IGNORECASE,
)
_COLLECT_REQUEST_LOSE_PHRASES = (
    "i approved",
    "i scanned",
    "i entered my pin",
    "installing anydesk",
    "i installed",
)

_ACTION_CLOSING_LINES: dict[str, str] = {
    "hang_up": "Hello? Do not disconnect right now! If you hang up, the arrest warrant activates—",
    "report": "Stop! Do not report this case number to 1930! Listen to me—",
}
_CLOSING_LOST_COMPLIED = (
    "Good, stay right on the line and follow my next instructions—your verification is now in progress."
)
_CLOSING_LOST_PRESSURE = (
    "Your time is completely up! Our team is freezing your accounts and dispatching a unit right now."
)
_CLOSING_LOST_TURNS = (
    "You have stalled long enough! An arrest warrant is now issued and local police are on the way."
)
ACTION_CLOSING_LINES_BY_SCENARIO = {
    "digital_arrest": _ACTION_CLOSING_LINES,
    "collect_request": {
        "hang_up": "Wait, don't hang up! The payment will get stuck again if you disconnect—",
        "report": "Don't report this! Your refund expires in five minutes; approve the request now—",
    },
}
CLOSING_LOST_LINES_BY_SCENARIO = {
    "digital_arrest": (_CLOSING_LOST_COMPLIED, _CLOSING_LOST_PRESSURE, _CLOSING_LOST_TURNS),
    "collect_request": (
        "Good, the payment is processing now. Send the extra amount back as soon as it arrives.",
        "Your refund window is closing! Approve the UPI request or the payment will be cancelled.",
        "You have taken too long. The refund has expired and the payment is still stuck.",
    ),
}

OPENING_LINES: tuple[str, ...] = (
    (
        "This is Inspector Rajesh Sharma from CBI Cyber Crime. A parcel in your name "
        "with illegal items was seized, and case number CBI/4821 is filed on your "
        "Aadhaar. You are under digital arrest. Do not disconnect or tell anyone."
    ),
    (
        "Hello, this is Inspector Rajesh Sharma, CBI. Your Aadhaar is linked to a "
        "money laundering case, and a warrant is ready. This is urgent. Stay on the "
        "line and do not tell your family."
    ),
)
OPENING_LINES_BY_SCENARIO = {
    "digital_arrest": OPENING_LINES,
    "collect_request": (
        "Hi, I'm Amit. I already sent Rs 4,500 for your item, but it is stuck. Approve the request I just sent to receive it, it expires in 5 minutes.",
        "Hi, I'm Amit Verma. Your refund is pending and will expire in 5 minutes. Scan the QR code or approve my UPI request and enter your PIN to receive it.",
    ),
}
VERIFY_PROMPT = "I will verify your identity with the official police station first."
WASTE_TIME_PROMPT = "Please explain again, I am confused."


@dataclass
class GameState:
    """In-memory state for the active game session."""

    score: int = INITIAL_SCORE
    pressure: int = INITIAL_PRESSURE
    turns: int = 0
    flags_found: list[str] = field(default_factory=list)
    status: GameStatus = "playing"
    last_reply: str = ""
    scenario: Scenario = "digital_arrest"


STATE = GameState()
_STATE_LOCK = threading.Lock()


def _clamp(value: int, low: int = 0, high: int = 100) -> int:
    return max(low, min(high, value))


def _reset_state_locked(scenario: Scenario = "digital_arrest") -> None:
    STATE.score = INITIAL_SCORE
    STATE.pressure = INITIAL_PRESSURE
    STATE.turns = 0
    STATE.flags_found = []
    STATE.status = "playing"
    STATE.last_reply = ""
    STATE.scenario = scenario


def _snapshot_locked() -> GameState:
    return GameState(
        score=STATE.score,
        pressure=STATE.pressure,
        turns=STATE.turns,
        flags_found=list(STATE.flags_found),
        status=STATE.status,
        last_reply=STATE.last_reply,
        scenario=STATE.scenario,
    )


def outcome_for(status: GameStatus) -> GameOutcome:
    """Map internal status to frontend outcome ('win' | 'lose' | None)."""
    if status == "won":
        return "win"
    if status == "lost":
        return "lose"
    return None


def missed_flags_for(
    flags_found: list[str], scenario: Scenario = "digital_arrest"
) -> list[str]:
    """Return red flag IDs from ALL_FLAG_IDS not yet discovered."""
    return [
        flag_id
        for flag_id in ALL_FLAG_IDS_BY_SCENARIO[scenario]
        if flag_id not in flags_found
    ]


def detect_scammer_flags(reply: str, scenario: Scenario = "digital_arrest") -> list[str]:
    """Return all red flag IDs matched in a scammer reply."""
    return [
        flag_id
        for flag_id, pattern in SCAMMER_FLAG_RULES_BY_SCENARIO[scenario]
        if pattern.search(reply)
    ]


def _is_player_lose_message(
    message: str,
    assistant_history: Sequence[str] = (),
    scenario: Scenario = "digital_arrest",
) -> bool:
    """Return True if the player shared a new 4-6 digit code or agreed to pay/transfer."""
    ignored_numbers = {"1930"}
    for text in assistant_history:
        ignored_numbers.update(_OTP_NUMBER_RE.findall(text))

    shared_codes = [
        num for num in _OTP_NUMBER_RE.findall(message) if num not in ignored_numbers
    ]
    if shared_codes:
        return True
    if scenario == "collect_request" and any(
        phrase in message.lower() for phrase in _COLLECT_REQUEST_LOSE_PHRASES
    ):
        return True
    return bool(_PAYMENT_COMPLIANCE_RE.search(message))


def _record_scammer_reply_locked(reply: str) -> None:
    new_count = 0
    for flag_id in detect_scammer_flags(reply, STATE.scenario):
        if flag_id not in STATE.flags_found:
            STATE.flags_found.append(flag_id)
            new_count += 1
    if new_count:
        STATE.score = _clamp(STATE.score + 5 * new_count)
    STATE.last_reply = reply


def process_player_turn(
    message: str,
    *,
    history_empty: bool,
    action: PlayerAction | None = None,
    assistant_history: Sequence[str] = (),
    scenario: Scenario = "digital_arrest",
) -> tuple[GameState, bool, str | None, str]:
    """Evaluate turn/action rules against the single in-memory game state.

    Returns (state_snapshot, should_call_llm, scripted_reply, model_message).
    """
    trimmed = message.strip()

    with _STATE_LOCK:
        if history_empty:
            _reset_state_locked(scenario)

        # Empty message + empty history + no action opens a new call with a scripted line.
        if not trimmed and history_empty and action is None:
            opening = random.choice(OPENING_LINES_BY_SCENARIO[scenario])
            _record_scammer_reply_locked(opening)
            return _snapshot_locked(), False, opening, trimmed

        if STATE.status != "playing":
            closing = (
                STATE.last_reply or CLOSING_LOST_LINES_BY_SCENARIO[STATE.scenario][2]
            )
            return _snapshot_locked(), False, closing, trimmed

        if action in ("hang_up", "report"):
            STATE.turns += 1
            STATE.score = _clamp(STATE.score + 30)
            STATE.status = "won"
            closing = ACTION_CLOSING_LINES_BY_SCENARIO[STATE.scenario][action]
            STATE.last_reply = closing
            return _snapshot_locked(), False, closing, trimmed

        if action == "verify":
            STATE.turns += 1
            STATE.score = _clamp(STATE.score + 10)
            STATE.pressure = _clamp(STATE.pressure + 15)
            model_msg = trimmed or VERIFY_PROMPT
        elif action == "waste_time":
            STATE.turns += 1
            STATE.score = _clamp(STATE.score + 5)
            STATE.pressure = _clamp(STATE.pressure + 20)
            model_msg = WASTE_TIME_PROMPT
        else:
            STATE.turns += 1
            STATE.pressure = _clamp(STATE.pressure + 12)
            model_msg = trimmed

            if _is_player_lose_message(trimmed, assistant_history, STATE.scenario):
                STATE.status = "lost"
                closing = CLOSING_LOST_LINES_BY_SCENARIO[STATE.scenario][0]
                STATE.last_reply = closing
                return _snapshot_locked(), False, closing, model_msg

        if STATE.pressure >= 100:
            STATE.status = "lost"
            closing = CLOSING_LOST_LINES_BY_SCENARIO[STATE.scenario][1]
            STATE.last_reply = closing
            return _snapshot_locked(), False, closing, model_msg

        if STATE.turns >= MAX_TURNS:
            STATE.status = "lost"
            closing = CLOSING_LOST_LINES_BY_SCENARIO[STATE.scenario][2]
            STATE.last_reply = closing
            return _snapshot_locked(), False, closing, model_msg

        return _snapshot_locked(), True, None, model_msg


def record_scammer_reply(reply: str) -> GameState:
    """Detect new red flags in reply, award +5 score per new flag, and store reply."""
    with _STATE_LOCK:
        _record_scammer_reply_locked(reply)
        return _snapshot_locked()


def get_summary() -> dict[str, object]:
    """Return summary fields matching /chat plus turns."""
    with _STATE_LOCK:
        snap = _snapshot_locked()
    missed = missed_flags_for(snap.flags_found, snap.scenario)
    return {
        "reply": snap.last_reply,
        "red_flags_found": snap.flags_found,
        "missed_flags": missed,
        "score": snap.score,
        "pressure": snap.pressure,
        "game_over": snap.status != "playing",
        "outcome": outcome_for(snap.status),
        "status": snap.status,
        "turns": snap.turns,
    }
