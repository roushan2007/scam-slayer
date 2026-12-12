"""Keyword-rule game engine for Scam Slayer (English and Hindi-English)."""

from __future__ import annotations

import json
import re
import threading
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal

GameStatus = Literal["playing", "won", "lost"]
GameOutcome = Literal["win", "lose"] | None
PlayerAction = Literal["hang_up", "verify", "report", "waste_time"]

MAX_TURNS = 10
RED_FLAGS_PATH = Path(__file__).resolve().parent.parent / "docs" / "red_flags.json"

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


def _keyword_to_regex(keyword: str) -> str:
    escaped = re.escape(keyword.strip())
    prefix = r"\b" if keyword[0].isalnum() else ""
    suffix = r"\b" if keyword[-1].isalnum() else ""
    return f"{prefix}{escaped}{suffix}"


def _load_flag_rules() -> tuple[tuple[str, re.Pattern[str]], ...]:
    """Load the 8 red flag definitions from docs/red_flags.json and compile regexes."""
    raw_entries: list[dict[str, object]] = []
    try:
        data = json.loads(RED_FLAGS_PATH.read_text(encoding="utf-8"))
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
        extra_keywords = list(_EXTRA_FLAG_KEYWORDS.get(flag_id, ()))
        all_keywords = list(dict.fromkeys([*base_keywords, *extra_keywords]))
        if not all_keywords:
            continue
        # Longest phrases first so multi-word matches precede shorter tokens.
        all_keywords.sort(key=len, reverse=True)
        pattern = re.compile(
            "|".join(_keyword_to_regex(kw) for kw in all_keywords),
            re.IGNORECASE,
        )
        rules.append((flag_id, pattern))

    return tuple(rules)


SCAMMER_FLAG_RULES: tuple[tuple[str, re.Pattern[str]], ...] = _load_flag_rules()
ALL_FLAG_IDS: tuple[str, ...] = tuple(flag_id for flag_id, _ in SCAMMER_FLAG_RULES)

_OTP_NUMBER_RE = re.compile(r"\b\d{4,8}\b")

_CREDENTIAL_MISTAKE_RE = re.compile(
    r"\b(?:card number|debit card|credit card|cvv|pin|atm pin|account number|khata number|aadhaa?r (?:number|no))\b",
    re.IGNORECASE,
)

_COMPLIANCE_MISTAKE_RE = re.compile(
    r"\b(?:ok i will install|i will install|i'll install|install kar raha|install kar liya|i clicked|clicked the link|click kar diya|i will pay|i'll pay|pay kar raha|i will transfer|sending money|paise bhej raha|bhej raha hu|bhej rahi hu)\b",
    re.IGNORECASE,
)

GOOD_MOVE_RULES: tuple[tuple[str, bool, re.Pattern[str]], ...] = (
    (
        "hang_up",
        True,
        re.compile(
            r"\b(?:hang(?:ing)? up|hung up|disconnect(?:ing)?|phone kaat\w*|call kaat\w*|phone rakh\w*|rakh raha|kaat raha)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "call_1930",
        True,
        re.compile(r"\b(?:call 1930|dial 1930|1930)\b", re.IGNORECASE),
    ),
    (
        "cybercrime",
        False,
        re.compile(r"\b(?:cyber ?crime|cyber cell|cyber police)\b", re.IGNORECASE),
    ),
    (
        "call_out_scam",
        False,
        re.compile(
            r"\b(?:this is a scam|scam|scammer|fraud|fake officer|fake cbi|nakli|dhokha)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "verify",
        False,
        re.compile(
            r"\b(?:i will verify|verify|confirm karunga|confirm karungi|check karunga)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "call_bank",
        False,
        re.compile(
            r"\b(?:call the bank|visit the bank|bank se baat|bank jaunga|bank jaungi)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "police_station",
        False,
        re.compile(
            r"\b(?:police station|nearest police|thana|thane)\b",
            re.IGNORECASE,
        ),
    ),
)

_ACTION_WIN_BONUSES: dict[str, int] = {
    "hang_up": 10,
    "verify": 12,
    "report": 15,
}

_ACTION_CLOSING_LINES: dict[str, str] = {
    "hang_up": "Hello? Do not disconnect right now! If you hang up, the arrest warrant activates—",
    "verify": "You cannot verify this at a local police station! Wait, why are you dialing—",
    "report": "Stop! Do not report this case number to 1930! Listen to me—",
}

_CLOSING_WIN_HANGUP = (
    "Wait—do not disconnect! If you hang up or call 1930, the arrest warrant activates immediately—"
)
_CLOSING_WIN_TURNS = (
    "Enough! You keep stalling and refusing to cooperate—our local unit is closing this call now."
)
_CLOSING_LOST = (
    "Good, stay right on the line and follow my next instructions—your verification is now in progress."
)

WASTE_TIME_PROMPT = "Please explain again, I am confused."
OPENING_CALL_PROMPT = "Hello?"


@dataclass
class GameState:
    """Mutable per-game session state."""

    game_id: str
    score: int = 100
    turns: int = 0
    pressure: int = 0
    flags_found: list[str] = field(default_factory=list)
    status: GameStatus = "playing"


@dataclass(frozen=True)
class PlayerCheckResult:
    """Outcome of evaluating a single player message."""

    score_delta: int
    serious_mistake: bool
    win_move: bool


GAMES: dict[str, GameState] = {}
_GAMES_LOCK = threading.Lock()


def _clamp(value: int, low: int = 0, high: int = 100) -> int:
    return max(low, min(high, value))


def _update_pressure(state: GameState) -> None:
    computed = _clamp(state.turns * 8 + len(state.flags_found) * 10)
    state.pressure = max(state.pressure, computed)


def outcome_for(status: GameStatus) -> GameOutcome:
    """Map internal game status to frontend outcome ('win' | 'lose' | None)."""
    if status == "won":
        return "win"
    if status == "lost":
        return "lose"
    return None


def missed_flags_for(flags_found: list[str]) -> list[str]:
    """Return red flag IDs from ALL_FLAG_IDS not yet discovered."""
    return [flag_id for flag_id in ALL_FLAG_IDS if flag_id not in flags_found]


def detect_scammer_flags(reply: str) -> list[str]:
    """Return all red flag IDs matched in a scammer reply."""
    return [
        flag_id
        for flag_id, pattern in SCAMMER_FLAG_RULES
        if pattern.search(reply)
    ]


def evaluate_player_message(message: str) -> PlayerCheckResult:
    """Score player mistakes and good moves in a single message."""
    delta = 0
    serious_mistake = False
    win_move = False

    # Exclude 1930 (India's Cyber Crime Helpline) from OTP-number detection.
    shared_numbers = [
        num for num in _OTP_NUMBER_RE.findall(message) if num != "1930"
    ]
    if shared_numbers:
        delta -= 40
        serious_mistake = True

    if _CREDENTIAL_MISTAKE_RE.search(message):
        delta -= 40
        serious_mistake = True

    if _COMPLIANCE_MISTAKE_RE.search(message):
        delta -= 30
        serious_mistake = True

    for _, is_win, pattern in GOOD_MOVE_RULES:
        if pattern.search(message):
            delta += 10
            if is_win:
                win_move = True

    return PlayerCheckResult(
        score_delta=delta,
        serious_mistake=serious_mistake,
        win_move=win_move,
    )


def closing_line_for(
    status: GameStatus,
    *,
    via_win_move: bool = False,
    action: PlayerAction | None = None,
) -> str:
    """Return a short in-character closing line when the game ends."""
    if action in _ACTION_CLOSING_LINES:
        return _ACTION_CLOSING_LINES[action]
    if status == "won":
        return _CLOSING_WIN_HANGUP if via_win_move else _CLOSING_WIN_TURNS
    return _CLOSING_LOST


def process_player_turn(
    game_id: str,
    message: str,
    *,
    action: PlayerAction | None = None,
    reset: bool = False,
) -> tuple[GameState, bool, str | None, str]:
    """Apply player rules or actions for a turn.

    Returns (state, should_call_llm, closing_reply, model_message).
    """
    trimmed = message.strip()

    with _GAMES_LOCK:
        # Empty message with no action opens a brand-new call.
        if not trimmed and action is None:
            state = GameState(game_id=game_id)
            GAMES[game_id] = state
            return state, True, None, OPENING_CALL_PROMPT

        if reset or game_id not in GAMES:
            GAMES[game_id] = GameState(game_id=game_id)
        state = GAMES[game_id]

        if state.status != "playing":
            return state, False, closing_line_for(state.status), trimmed

        if action in _ACTION_WIN_BONUSES:
            state.turns += 1
            state.score = _clamp(state.score + _ACTION_WIN_BONUSES[action])
            state.status = "won"
            _update_pressure(state)
            return state, False, closing_line_for("won", action=action), trimmed

        if action == "waste_time":
            state.turns += 1
            state.score = _clamp(state.score + 5)
            _update_pressure(state)
            return state, True, None, WASTE_TIME_PROMPT

        check = evaluate_player_message(trimmed)
        state.turns += 1
        state.score = _clamp(state.score + check.score_delta)

        if check.serious_mistake or state.score <= 0:
            state.status = "lost"
            _update_pressure(state)
            return state, False, closing_line_for("lost"), trimmed

        if check.win_move:
            state.status = "won"
            _update_pressure(state)
            return state, False, closing_line_for("won", via_win_move=True), trimmed

        if state.turns >= MAX_TURNS and state.score > 0:
            state.status = "won"
            _update_pressure(state)
            return state, False, closing_line_for("won", via_win_move=False), trimmed

        _update_pressure(state)
        return state, True, None, trimmed


def record_scammer_flags(game_id: str, reply: str) -> GameState:
    """Detect red flags in the scammer reply, update pressure, and store unique IDs."""
    detected = detect_scammer_flags(reply)
    with _GAMES_LOCK:
        state = GAMES.setdefault(game_id, GameState(game_id=game_id))
        for flag_id in detected:
            if flag_id not in state.flags_found:
                state.flags_found.append(flag_id)
        _update_pressure(state)
        return state


def get_game_summary(game_id: str) -> dict[str, object] | None:
    """Return debrief summary (caught vs missed flags, score, outcome, pressure)."""
    with _GAMES_LOCK:
        state = GAMES.get(game_id)
        if state is None:
            return None
        caught = list(state.flags_found)
        missed = missed_flags_for(caught)
        return {
            "game_id": state.game_id,
            "score": state.score,
            "status": state.status,
            "outcome": outcome_for(state.status),
            "pressure": state.pressure,
            "game_over": state.status != "playing",
            "turns": state.turns,
            "flags_caught": caught,
            "flags_missed": missed,
            "missed_flags": list(missed),
        }
