"""Keyword-rule game engine for Scam Slayer (English and Hindi-English)."""

from __future__ import annotations

import re
import threading
from dataclasses import dataclass, field
from typing import Literal

GameStatus = Literal["playing", "won", "lost"]

MAX_TURNS = 10

SCAMMER_FLAG_RULES: tuple[tuple[str, re.Pattern[str]], ...] = (
    (
        "urgency",
        re.compile(
            r"\b(?:immediately|right now|urgent(?:ly)?|within|turant|abhi|jaldi|foran)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "arrest_threat",
        re.compile(
            r"\b(?:arrest(?:ed|ing)?|warrant\w*|case number|legal action|giraftar\w*|fir|jail|kanooni karwai)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "secrecy",
        re.compile(
            r"\b(?:don't tell|do not tell|keep this confidential|confidential|do not disconnect|do not inform|tell no one|kisi ko mat batana|kisi ko batana mat|phone mat kaat\w*|call mat kaat\w*)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "otp_request",
        re.compile(
            r"\b(?:otp|verification code|one time password|security code)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "suspicious_link",
        re.compile(
            r"https?://|\b(?:http|links?|click(?:ed|ing)?|download(?:ed|ing)?|install(?:ed|ing)?|apk|anydesk|teamviewer)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "safe_account_payment",
        re.compile(
            r"\b(?:transfer(?:red|ring)?|safe account|rbi account|verification account|pay(?:ing|ment)?|fine|upi|paise bhej\w*|bhej do|deposit)\b",
            re.IGNORECASE,
        ),
    ),
)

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

_CLOSING_WIN_HANGUP = (
    "Wait—do not disconnect! If you hang up or call 1930, the arrest warrant activates immediately—"
)
_CLOSING_WIN_TURNS = (
    "Enough! You keep stalling and refusing to cooperate—our local unit is closing this call now."
)
_CLOSING_LOST = (
    "Good, stay right on the line and follow my next instructions—your verification is now in progress."
)


@dataclass
class GameState:
    """Mutable per-game session state."""

    game_id: str
    score: int = 100
    turns: int = 0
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


def _clamp_score(score: int) -> int:
    return max(0, min(100, score))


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


def closing_line_for(status: GameStatus, *, via_win_move: bool = False) -> str:
    """Return a short in-character closing line when the game ends."""
    if status == "won":
        return _CLOSING_WIN_HANGUP if via_win_move else _CLOSING_WIN_TURNS
    return _CLOSING_LOST


def process_player_turn(
    game_id: str,
    message: str,
    *,
    reset: bool = False,
) -> tuple[GameState, bool, str | None]:
    """Apply player rules for a turn.

    Returns (state, should_call_llm, closing_reply).
    """
    with _GAMES_LOCK:
        if reset or game_id not in GAMES:
            GAMES[game_id] = GameState(game_id=game_id)
        state = GAMES[game_id]

        if state.status != "playing":
            return state, False, closing_line_for(state.status)

        check = evaluate_player_message(message)
        state.turns += 1
        state.score = _clamp_score(state.score + check.score_delta)

        if check.serious_mistake or state.score <= 0:
            state.status = "lost"
            return state, False, closing_line_for("lost")

        if check.win_move:
            state.status = "won"
            return state, False, closing_line_for("won", via_win_move=True)

        if state.turns >= MAX_TURNS and state.score > 0:
            state.status = "won"
            return state, False, closing_line_for("won", via_win_move=False)

        return state, True, None


def record_scammer_flags(game_id: str, reply: str) -> GameState:
    """Detect red flags in the scammer reply and append unique IDs to state."""
    detected = detect_scammer_flags(reply)
    with _GAMES_LOCK:
        state = GAMES.setdefault(game_id, GameState(game_id=game_id))
        for flag_id in detected:
            if flag_id not in state.flags_found:
                state.flags_found.append(flag_id)
        return state


def get_game_summary(game_id: str) -> dict[str, object] | None:
    """Return debrief summary (caught vs missed flags and final score) for game_id."""
    with _GAMES_LOCK:
        state = GAMES.get(game_id)
        if state is None:
            return None
        caught = list(state.flags_found)
        missed = [flag_id for flag_id in ALL_FLAG_IDS if flag_id not in state.flags_found]
        return {
            "game_id": state.game_id,
            "score": state.score,
            "status": state.status,
            "game_over": state.status != "playing",
            "turns": state.turns,
            "flags_caught": caught,
            "flags_missed": missed,
        }
