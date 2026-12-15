# Scam Slayer

**An offline AI game that teaches you to spot and survive "digital arrest" scams.**

Game for Good 2026, Track 3 (Humanity XP: Open Innovation)
Built by Sagnik Dutta and Roushan Singh, CMRIT Bengaluru

## The problem

Fake "CBI officer" calls are one of India's fastest-growing frauds. Scammers claim you are under "digital arrest", keep you on the line, and pressure you into sharing an OTP or sending money. People fall for it because they panic, and they never got to practice staying calm.

## The game

You pick up a call from "Inspector Rajesh Sharma". He is an AI scammer, so every call is different. He threatens, demands secrecy and pushes for an OTP or UPI transfer. Your job is to stay safe:

- **Type a reply** or use the action buttons: `1` Hang up, `2` Verify caller, `3` Report scam, `4` Waste their time
- Watch the **scammer pressure** meter rise (the screen edges turn red) and your **safety score** change
- Each manipulation tactic you spot is added to the **evidence list** as a red flag
- When the call ends, the **debrief** shows your rank, the flags you caught and missed, and a real-life tip

### The 8 red flags

| Flag | What it means |
|------|---------------|
| fake_authority | Claims to be CBI, police or a government officer |
| digital_arrest | Says you are "under digital arrest" (this does not exist in law) |
| fake_case_number | Quotes a case or warrant number to sound official |
| secrecy_isolation | "Don't tell anyone", "do not disconnect" |
| urgent_arrest_threat | Threatens immediate arrest or account freeze |
| upi_transfer_demand | Asks for money to a "verification account" |
| otp_data_harvest | Asks for your OTP, PIN or bank details |
| blocking_verification | Punishes you for trying to verify |

**If you get a call like this in real life:** hang up, never share an OTP, and report it on **1930** or at cybercrime.gov.in.

## How we use Intel technology

| Intel technology | How we use it |
|------------------|---------------|
| Intel Core Ultra (CPU, GPU, NPU) | The AI model runs on-device, and you can choose which engine runs it |
| Intel OpenVINO GenAI | Runs the Phi-3-mini (int4) language model locally to play the scammer |
| On-device AI | No cloud, no API keys, no internet needed to play |

**Why offline matters:** nothing a player types leaves the laptop, which suits a game about protecting private information. It also keeps the game working with no Wi-Fi.

## Benchmarks

Measured on: HP 15 laptop, Intel Core Ultra 5 125H, 24 GB RAM, Windows 11.
Model: Phi-3-mini-4k-instruct (int4) through OpenVINO GenAI. Same prompt ("Who are you?"), 64 new tokens, one warm-up run before timing. Average of 2 runs.

| Device | Tokens per second | Reply latency (ms) | Time to first token (ms) |
|--------|-------------------|--------------------|--------------------------|
| CPU    | 11.3              | 6025               | 424                      |
| GPU    | 14.0              | 4634               | 132                      |
| NPU    | n/a               | n/a                | n/a                      |

Reply latency is the total time to generate 64 tokens. The GPU starts replying about 3x faster than the CPU and finishes about 1.3x faster. The NPU is detected by OpenVINO, but this int4 Phi-3 model does not compile for it, so the game runs on the GPU by default.

The game shows the live device, tokens per second and latency in the top bar. You can reproduce these numbers with `POST /benchmark` (results are saved in `backend/benchmark_results.json`).

## How it works

```
Player (browser game, frontend/)
        |  POST /chat   GET /stats
        v
FastAPI server (backend/main.py)
        |
        v
OpenVINO GenAI + Phi-3-mini int4 (CPU / GPU / NPU)
        |
        v
Scammer reply -> red flag detection -> score and pressure -> back to the game
```

- `backend/`: FastAPI server, local LLM loading, game logic
- `frontend/`: full-screen game UI (HTML, CSS, JavaScript, sounds made with the Web Audio API)
- `docs/`: scammer system prompt (`prompt_digital_arrest.md`) and red flag definitions (`red_flags.json`)
- `SPEC.md`: the API contract between frontend and backend

## Run it (Intel Windows PC)

Requirements: Windows 11, Intel Core Ultra laptop, Python 3.10 or newer (tested on 3.14), Git.

```powershell
git clone https://github.com/roushan2007/scam-slayer.git
cd scam-slayer
python -m venv venv
venv\Scripts\activate
python -m pip install -r requirements.txt
```

Download the model once (needs internet, about 2 to 3 GB):

```powershell
python backend/llm.py --device CPU
```

Start the game:

```powershell
uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

Open **http://127.0.0.1:8000** in Edge or Chrome. After the model is downloaded, you can turn Wi-Fi off and the game still works.

Choosing the device: [fill in how the device is chosen, e.g. an environment variable or a setting in backend/main.py].

## Test the interface without the model

The frontend has a mock mode for UI testing. Set `USE_MOCK = true` at the top of `frontend/app.js`, serve the `frontend/` folder, and the game runs with fake replies. Set it back to `false` for the real game.

## Team

| Name | Role |
|------|------|
| Roushan Singh | Backend, OpenVINO integration, benchmarks |
| Sagnik Dutta | Frontend game, scammer prompt, red flags, docs |

## License

Made for Game for Good 2026 (CMRIT x Intel). For education only: the scammer in this game is fictional.
