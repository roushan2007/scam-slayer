# Scam Slayer — Specification

## Overview

**Scam Slayer** is an offline educational game where the player chats with an AI scammer posing as a fake CBI officer conducting a "digital arrest" call. The player's goal is to recognize manipulation tactics and spot red flags before falling for the scam.

## Tech Stack

- **Backend**: Python, FastAPI
- **Local LLM**: OpenVINO GenAI (offline inference only)
- **Frontend**: Plain HTML, CSS, and JavaScript served directly by FastAPI
- **Target Platform**: The game must be built, tested, and demoed on an Intel Windows PC.

## Screen Layout

1. **Top Strip**: Displays inference telemetry — active `device`, `tokens/sec`, and `latency`.
2. **Main View (Split Layout)**:
   - **Left Panel (Chat)**: Conversation thread between the AI scammer and the player, plus message input.
   - **Right Panel (Status & Telemetry)**:
     - Scammer pressure meter
     - Player safety score
     - List of red flags found
3. **Bottom Action Bar**: Action buttons for player responses/decisions:
   - `Hang up`
   - `Verify caller`
   - `Report scam`
   - `Waste their time`
4. **Debrief Screen**: Shown when the game ends (`game_over: true`), summarizing the player's score, red flags spotted and missed, and key takeaways.

## API Contract

### `POST /chat`

Processes a player message or action within the ongoing call.

- **Request Body**:
  ```json
  {
    "message": "string",
    "history": [
      { "role": "user" | "assistant", "content": "string" }
    ],
    "action": null
  }
  ```
  - `action` *(optional)*: One of `null`, `"hang_up"`, `"verify"`, `"report"`, or `"waste_time"`.

- **Response Body**:
  ```json
  {
    "reply": "string",
    "red_flags_found": ["string"],
    "missed_flags": ["string"],
    "score": 0,
    "pressure": 0,
    "game_over": false,
    "outcome": null
  }
  ```
  - `red_flags_found`: Cumulative list of red flag IDs from `docs/red_flags.md` spotted so far.
  - `missed_flags`: Empty list until `game_over` is `true`, then the red flag ids the player did not spot.
  - `score`: Player safety score from `0` to `100`.
  - `pressure`: Scammer pressure level from `0` to `100`.
  - `outcome`: Always present. `null` until `game_over` is `true`, then `"win"` or `"lose"`.

### `GET /stats`

Returns local OpenVINO inference performance metrics.

- **Response Body**:
  ```json
  {
    "device": "string",
    "tokens_per_sec": 0.0,
    "latency_ms": 0.0
  }
  ```
