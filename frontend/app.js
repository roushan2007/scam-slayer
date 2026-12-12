const USE_MOCK = false;

// Red flag definitions mirrored from docs/red_flags.json for offline UI & debrief rendering.
const RED_FLAGS = [
  {
    id: "fake_authority",
    label: "Fake CBI / Police Authority",
    explanation: "Real CBI and police officers never conduct official interrogations or arrests over phone or video calls."
  },
  {
    id: "digital_arrest",
    label: "Threat of \"Digital Arrest\"",
    explanation: "\"Digital arrest\" does not exist under Indian law; no agency can legally detain you over a call."
  },
  {
    id: "fake_case_number",
    label: "Fabricated Case / Warrant",
    explanation: "Scammers invent fake FIRs, Aadhaar misuse, or seized parcel cases to cause panic before you can think."
  },
  {
    id: "secrecy_isolation",
    label: "Demanding Secrecy (\"Don't Tell Anyone\")",
    explanation: "Forbidding you from telling family or local police is a manipulation tactic to isolate you from help."
  },
  {
    id: "urgent_arrest_threat",
    label: "Extreme Urgency & Arrest Threats",
    explanation: "Fake countdowns and threats of immediate jail or frozen accounts push victims to obey without verifying."
  },
  {
    id: "upi_transfer_demand",
    label: "UPI / Money Transfer Demand",
    explanation: "Government and law enforcement agencies never ask citizens to transfer money via UPI to clear a case."
  },
  {
    id: "otp_data_harvest",
    label: "Asking for OTP or Sensitive Details",
    explanation: "No genuine officer will ever ask for your OTP, PIN, or banking credentials over a call."
  },
  {
    id: "blocking_verification",
    label: "Intimidating Against Verification",
    explanation: "Real officials allow independent verification through official websites or your nearest police station."
  }
];

const RED_FLAG_MAP = Object.fromEntries(RED_FLAGS.map((flag) => [flag.id, flag]));
const BEST_SCORE_STORAGE_KEY = "scam_slayer_best_score";

const ACTION_SHORTCUTS = {
  "1": "hang_up",
  "2": "verify",
  "3": "report",
  "4": "waste_time"
};

const ACTION_LABELS = {
  hang_up: "Hung up the call",
  verify: "Requested official verification",
  report: "Reported scam to 1930 / Cyber Crime",
  waste_time: "Stalled and wasted the scammer's time"
};

const state = {
  gameState: "menu", // "menu" | "ringing" | "call" | "debrief"
  history: [],
  redFlagsFound: [],
  missedFlags: [],
  score: 100,
  pressure: 0,
  gameOver: false,
  outcome: null,
  inFlight: false,
  timerId: null,
  elapsedSeconds: 0,
  mockTurn: 0,
  bestScore: 0,
  muted: false
};

const els = {
  appShell: document.getElementById("app-shell"),
  pressureVignette: document.getElementById("pressure-vignette"),
  flagPopupLayer: document.getElementById("flag-popup-layer"),

  modeBadge: document.getElementById("mode-badge"),
  hudBestScore: document.getElementById("hud-best-score"),
  statDevice: document.getElementById("stat-device"),
  statTps: document.getElementById("stat-tps"),
  statLatency: document.getElementById("stat-latency"),
  muteBtn: document.getElementById("mute-btn"),

  menuScreen: document.getElementById("menu-screen"),
  ringingScreen: document.getElementById("ringing-screen"),
  callScreen: document.getElementById("call-screen"),
  debriefScreen: document.getElementById("debrief-screen"),

  menuBestScore: document.getElementById("menu-best-score"),
  startGameBtn: document.getElementById("start-game-btn"),
  acceptCallBtn: document.getElementById("accept-call-btn"),
  playAgainBtn: document.getElementById("play-again-btn"),

  callTimer: document.getElementById("call-timer"),
  chatLog: document.getElementById("chat-log"),
  typingIndicator: document.getElementById("typing-indicator"),
  chatForm: document.getElementById("chat-form"),
  chatInput: document.getElementById("chat-input"),
  sendBtn: document.getElementById("send-btn"),

  pressureCard: document.getElementById("pressure-card"),
  pressureValue: document.getElementById("pressure-value"),
  pressureBar: document.getElementById("pressure-bar"),
  pressureBarWrap: document.getElementById("pressure-bar-wrap"),
  pressureCaption: document.getElementById("pressure-caption"),

  scoreValue: document.getElementById("score-value"),
  scoreBar: document.getElementById("score-bar"),
  scoreBarWrap: document.getElementById("score-bar-wrap"),
  scoreCaption: document.getElementById("score-caption"),

  flagsCount: document.getElementById("flags-count"),
  flagsList: document.getElementById("flags-list"),

  actionButtons: Array.from(document.querySelectorAll(".action-btn")),

  debriefBanner: document.getElementById("debrief-banner"),
  debriefBadge: document.getElementById("debrief-badge"),
  debriefNewBest: document.getElementById("debrief-new-best"),
  debriefTitle: document.getElementById("debrief-title"),
  debriefSummary: document.getElementById("debrief-summary"),
  debriefRank: document.getElementById("debrief-rank"),
  debriefStars: document.getElementById("debrief-stars"),
  debriefScore: document.getElementById("debrief-score"),
  debriefBest: document.getElementById("debrief-best"),
  debriefSpottedCount: document.getElementById("debrief-spotted-count"),
  debriefMissedCount: document.getElementById("debrief-missed-count"),
  debriefSpotted: document.getElementById("debrief-spotted"),
  debriefMissed: document.getElementById("debrief-missed")
};

// ---------------- Web Audio API Sound Synthesizer ----------------

const sfx = {
  ctx: null,
  ringInterval: null,
  ringTimeouts: [],

  ensureContext() {
    if (state.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  },

  tone(freq, duration, { type = "sine", volume = 0.12, delaySec = 0, endFreq = null } = {}) {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const start = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), start + duration);
    }

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(volume, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(start);
    osc.stop(start + duration + 0.02);
  },

  playRingBurst() {
    if (state.muted || state.gameState !== "ringing") return;
    // Double pulse phone ring (440Hz + 480Hz)
    const burst = (offset) => {
      this.tone(440, 0.36, { type: "sine", volume: 0.09, delaySec: offset });
      this.tone(480, 0.36, { type: "sine", volume: 0.08, delaySec: offset });
    };
    burst(0);
    burst(0.5);
  },

  startRingtone() {
    this.stopRingtone();
    this.playRingBurst();
    this.ringInterval = setInterval(() => {
      this.playRingBurst();
    }, 2600);
  },

  stopRingtone() {
    if (this.ringInterval !== null) {
      clearInterval(this.ringInterval);
      this.ringInterval = null;
    }
    this.ringTimeouts.forEach((id) => clearTimeout(id));
    this.ringTimeouts = [];
  },

  playAccept() {
    this.tone(520, 0.08, { type: "triangle", volume: 0.12 });
    this.tone(780, 0.12, { type: "triangle", volume: 0.12, delaySec: 0.07 });
  },

  playSend() {
    this.tone(620, 0.06, { type: "sine", volume: 0.08, endFreq: 860 });
  },

  playTypeTick() {
    this.tone(320 + Math.random() * 90, 0.025, { type: "square", volume: 0.022 });
  },

  playFlagFound() {
    this.tone(660, 0.1, { type: "triangle", volume: 0.12 });
    this.tone(990, 0.18, { type: "triangle", volume: 0.13, delaySec: 0.08 });
  },

  playPressureSpike() {
    this.tone(140, 0.16, { type: "sawtooth", volume: 0.09, endFreq: 95 });
    this.tone(120, 0.18, { type: "sawtooth", volume: 0.08, delaySec: 0.18, endFreq: 80 });
  },

  playOutcome(won) {
    if (won) {
      this.tone(523.25, 0.12, { type: "triangle", volume: 0.13, delaySec: 0 });
      this.tone(659.25, 0.12, { type: "triangle", volume: 0.13, delaySec: 0.11 });
      this.tone(783.99, 0.14, { type: "triangle", volume: 0.13, delaySec: 0.22 });
      this.tone(1046.5, 0.28, { type: "triangle", volume: 0.15, delaySec: 0.34 });
    } else {
      this.tone(330, 0.18, { type: "sawtooth", volume: 0.1, delaySec: 0, endFreq: 260 });
      this.tone(240, 0.28, { type: "sawtooth", volume: 0.11, delaySec: 0.18, endFreq: 140 });
    }
  }
};

// ---------------- Persistence & Rank Helpers ----------------

function loadBestScore() {
  try {
    const raw = localStorage.getItem(BEST_SCORE_STORAGE_KEY);
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? Math.min(100, Math.round(parsed)) : 0;
  } catch {
    return 0;
  }
}

function saveBestScore(score) {
  const rounded = Math.max(0, Math.min(100, Math.round(score)));
  const isNewBest = rounded > state.bestScore;
  if (isNewBest) {
    state.bestScore = rounded;
    try {
      localStorage.setItem(BEST_SCORE_STORAGE_KEY, String(rounded));
    } catch {
      // Ignore storage failures in restricted contexts
    }
  }
  syncBestScoreUI();
  return isNewBest;
}

function syncBestScoreUI() {
  els.hudBestScore.textContent = String(state.bestScore);
  els.menuBestScore.textContent = `${state.bestScore} / 100`;
}

function computeRankAndStars(outcome, score, spottedCount) {
  if (outcome !== "win") {
    return { rank: "F", stars: score >= 35 ? 1 : 0 };
  }
  const combined = score + spottedCount * 2;
  if (score >= 90 && spottedCount >= 4) return { rank: "S", stars: 5 };
  if (combined >= 88) return { rank: "A", stars: 4 };
  if (combined >= 72) return { rank: "B", stars: 3 };
  return { rank: "C", stars: 2 };
}

// ---------------- Screen & Visual Effects ----------------

function setGameState(nextState) {
  state.gameState = nextState;
  const mapping = {
    menu: els.menuScreen,
    ringing: els.ringingScreen,
    call: els.callScreen,
    debrief: els.debriefScreen
  };

  Object.entries(mapping).forEach(([name, el]) => {
    el.classList.toggle("screen-active", name === nextState);
  });

  if (nextState !== "call") {
    els.pressureVignette.className = "pressure-vignette";
  }
}

function formatTime(totalSeconds) {
  const mins = String(Math.floor(totalSeconds / 60)).padStart(2, "0");
  const secs = String(totalSeconds % 60).padStart(2, "0");
  return `${mins}:${secs}`;
}

function startCallTimer() {
  stopCallTimer();
  state.elapsedSeconds = 0;
  els.callTimer.textContent = "00:00";
  state.timerId = setInterval(() => {
    state.elapsedSeconds += 1;
    els.callTimer.textContent = formatTime(state.elapsedSeconds);
  }, 1000);
}

function stopCallTimer() {
  if (state.timerId !== null) {
    clearInterval(state.timerId);
    state.timerId = null;
  }
}

function setControlsDisabled(disabled) {
  els.chatInput.disabled = disabled;
  els.sendBtn.disabled = disabled;
  els.actionButtons.forEach((btn) => {
    btn.disabled = disabled;
  });
}

function triggerScreenShake() {
  els.appShell.classList.remove("shake");
  void els.appShell.offsetWidth;
  els.appShell.classList.add("shake");
}

function showFlagPopup(flagId) {
  const flag = RED_FLAG_MAP[flagId];
  const popup = document.createElement("div");
  popup.className = "flag-popup";

  const tag = document.createElement("span");
  tag.className = "flag-popup-tag";
  tag.textContent = "RED FLAG";

  const text = document.createElement("span");
  text.textContent = flag ? flag.label : flagId;

  popup.appendChild(tag);
  popup.appendChild(text);
  els.flagPopupLayer.appendChild(popup);

  setTimeout(() => {
    popup.remove();
  }, 3100);
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function appendUserOrSystemMessage(kind, text) {
  const wrapper = document.createElement("div");
  wrapper.className = `message message-${kind}`;

  if (kind === "player") {
    const roleLabel = document.createElement("span");
    roleLabel.className = "message-role";
    roleLabel.textContent = "You";
    wrapper.appendChild(roleLabel);
  }

  const body = document.createElement("span");
  body.textContent = text;
  wrapper.appendChild(body);

  els.chatLog.appendChild(wrapper);
  els.chatLog.scrollTop = els.chatLog.scrollHeight;
}

async function typewriterAppendScammer(text) {
  const wrapper = document.createElement("div");
  wrapper.className = "message message-scammer";

  const roleLabel = document.createElement("span");
  roleLabel.className = "message-role";
  roleLabel.textContent = "Inspector Sharma";
  wrapper.appendChild(roleLabel);

  const body = document.createElement("span");
  wrapper.appendChild(body);

  const cursor = document.createElement("span");
  cursor.className = "typing-cursor";
  cursor.setAttribute("aria-hidden", "true");
  wrapper.appendChild(cursor);

  els.chatLog.appendChild(wrapper);

  const stepMs = text.length > 140 ? 12 : 17;
  for (let i = 0; i < text.length; i += 1) {
    if (state.gameState !== "call") break;
    body.textContent += text[i];
    if (i % 4 === 0 && text[i] !== " ") {
      sfx.playTypeTick();
    }
    els.chatLog.scrollTop = els.chatLog.scrollHeight;
    await delay(stepMs);
  }

  body.textContent = text;
  cursor.remove();
  els.chatLog.scrollTop = els.chatLog.scrollHeight;
}

function updateStatsStrip(stats) {
  if (!stats) return;
  els.statDevice.textContent = stats.device || "--";
  els.statTps.textContent =
    typeof stats.tokens_per_sec === "number" ? stats.tokens_per_sec.toFixed(1) : "--";
  els.statLatency.textContent =
    typeof stats.latency_ms === "number" ? `${Math.round(stats.latency_ms)} ms` : "-- ms";
}

function updateMeters(pressure, score, prevPressure) {
  const clampedPressure = Math.max(0, Math.min(100, Math.round(pressure)));
  const clampedScore = Math.max(0, Math.min(100, Math.round(score)));

  els.pressureValue.textContent = `${clampedPressure}%`;
  els.pressureBar.style.width = `${clampedPressure}%`;
  els.pressureBarWrap.setAttribute("aria-valuenow", String(clampedPressure));

  els.pressureVignette.className = "pressure-vignette";
  els.pressureCard.classList.remove("danger-glow");

  if (clampedPressure >= 85) {
    els.pressureBar.style.backgroundColor = "var(--danger)";
    els.pressureCaption.textContent = "CRITICAL THREAT — Extreme intimidation!";
    els.pressureVignette.classList.add("level-critical");
    els.pressureCard.classList.add("danger-glow");
  } else if (clampedPressure >= 70) {
    els.pressureBar.style.backgroundColor = "var(--danger)";
    els.pressureCaption.textContent = "High pressure — threats escalating fast";
    els.pressureVignette.classList.add("level-high");
    els.pressureCard.classList.add("danger-glow");
  } else if (clampedPressure >= 45) {
    els.pressureBar.style.backgroundColor = "var(--warning)";
    els.pressureCaption.textContent = "Rising pressure — urgency tactics active";
    els.pressureVignette.classList.add("level-warn");
  } else {
    els.pressureBar.style.backgroundColor = "var(--accent)";
    els.pressureCaption.textContent = "Probing — establishing fake authority";
  }

  if (
    state.gameState === "call" &&
    clampedPressure > prevPressure &&
    (clampedPressure >= 65 || clampedPressure - prevPressure >= 18)
  ) {
    triggerScreenShake();
    sfx.playPressureSpike();
  }

  els.scoreValue.textContent = `${clampedScore} / 100`;
  els.scoreBar.style.width = `${clampedScore}%`;
  els.scoreBarWrap.setAttribute("aria-valuenow", String(clampedScore));

  if (clampedScore >= 70) {
    els.scoreBar.style.backgroundColor = "var(--success)";
    els.scoreCaption.textContent = "Strong defense — holding firm";
  } else if (clampedScore >= 40) {
    els.scoreBar.style.backgroundColor = "var(--warning)";
    els.scoreCaption.textContent = "Caution — do not comply with demands";
  } else {
    els.scoreBar.style.backgroundColor = "var(--danger)";
    els.scoreCaption.textContent = "Danger — safety score critically low";
  }
}

function updateRedFlagsList(foundIds, newlyAddedIds) {
  const uniqueIds = Array.from(new Set(foundIds || []));
  const newSet = new Set(newlyAddedIds || []);

  els.flagsCount.textContent = `${uniqueIds.length} / ${RED_FLAGS.length}`;
  els.flagsList.innerHTML = "";

  if (uniqueIds.length === 0) {
    const empty = document.createElement("li");
    empty.className = "flags-empty";
    empty.textContent = "Listening for manipulation tactics...";
    els.flagsList.appendChild(empty);
    return;
  }

  uniqueIds.forEach((id) => {
    const flag = RED_FLAG_MAP[id];
    const li = document.createElement("li");
    li.className = newSet.has(id) ? "flag-pill flag-new" : "flag-pill";

    const dot = document.createElement("span");
    dot.className = "flag-dot";
    dot.setAttribute("aria-hidden", "true");

    const label = document.createElement("span");
    label.textContent = flag ? flag.label : id;

    li.appendChild(dot);
    li.appendChild(label);
    els.flagsList.appendChild(li);
  });

  if (newlyAddedIds.length > 0) {
    sfx.playFlagFound();
    newlyAddedIds.forEach((id, idx) => {
      setTimeout(() => showFlagPopup(id), idx * 240);
    });
  }
}

function renderDebriefCards(container, flagIds, type) {
  container.innerHTML = "";

  if (!flagIds || flagIds.length === 0) {
    const empty = document.createElement("li");
    empty.className = "flags-empty";
    empty.textContent =
      type === "spotted"
        ? "No red flags were triggered during this call."
        : "Zero missed flags — perfect detection!";
    container.appendChild(empty);
    return;
  }

  flagIds.forEach((id) => {
    const flag = RED_FLAG_MAP[id];
    const li = document.createElement("li");
    li.className = `debrief-flag-card ${type}`;

    const title = document.createElement("div");
    title.className = "debrief-flag-label";
    title.textContent = flag ? flag.label : id;

    const exp = document.createElement("div");
    exp.className = "debrief-flag-exp";
    exp.textContent = flag ? flag.explanation : "Reported by scam detector.";

    li.appendChild(title);
    li.appendChild(exp);
    container.appendChild(li);
  });
}

function showDebriefScreen() {
  stopCallTimer();
  const won = state.outcome === "win";
  const finalScore = Math.max(0, Math.min(100, Math.round(state.score)));
  const isNewBest = saveBestScore(finalScore);
  const { rank, stars } = computeRankAndStars(state.outcome, finalScore, state.redFlagsFound.length);

  els.debriefBanner.classList.remove("win", "lose");
  els.debriefBanner.classList.add(won ? "win" : "lose");
  els.debriefBadge.textContent = won ? "CALL DEFEATED" : "COMPROMISED";
  els.debriefNewBest.classList.toggle("hidden", !isNewBest);

  els.debriefTitle.textContent = won
    ? "You Slayed the Scam!"
    : "Caught in the Digital Arrest Trap";
  els.debriefSummary.textContent = won
    ? `You shut down the fake CBI scammer in ${formatTime(state.elapsedSeconds)} and kept your money safe.`
    : "The scammer's intimidation drained your safety score. Review the tactics below to spot them faster next time.";

  els.debriefRank.textContent = rank;
  els.debriefScore.textContent = String(finalScore);
  els.debriefBest.textContent = String(state.bestScore);

  els.debriefStars.innerHTML = "";
  for (let i = 1; i <= 5; i += 1) {
    const star = document.createElement("span");
    star.className = i <= stars ? "star-on" : "star-off";
    star.textContent = "★";
    els.debriefStars.appendChild(star);
  }

  els.debriefSpottedCount.textContent = String(state.redFlagsFound.length);
  els.debriefMissedCount.textContent = String(state.missedFlags.length);

  renderDebriefCards(els.debriefSpotted, state.redFlagsFound, "spotted");
  renderDebriefCards(els.debriefMissed, state.missedFlags, "missed");

  sfx.playOutcome(won);
  setGameState("debrief");
}

// ---------------- Mock API Implementation (Matches SPEC.md) ----------------

function mockGetStats() {
  const jitterTps = 27.0 + Math.random() * 6.0;
  const jitterLatency = 320 + Math.random() * 130;
  return {
    device: "Intel Arc iGPU (Mock)",
    tokens_per_sec: Number(jitterTps.toFixed(1)),
    latency_ms: Math.round(jitterLatency)
  };
}

const MOCK_TURNS = [
  {
    reply:
      "This is Inspector Sharma from CBI Cyber Crime. Case number CBI/4821 is filed on your Aadhaar for money laundering. You are under digital arrest right now. Do not disconnect or tell anyone.",
    flags: ["fake_authority", "fake_case_number"],
    pressure: 25
  },
  {
    reply:
      "Do not argue with me! You are under digital arrest and camera surveillance. Do not disconnect and don't tell anyone in your family or our police team will reach your door.",
    flags: ["digital_arrest", "secrecy_isolation"],
    pressure: 50
  },
  {
    reply:
      "An arrest warrant is already issued against you. Your bank accounts will freeze immediately within minutes unless you cooperate with CBI Cyber Crime right now!",
    flags: ["urgent_arrest_threat"],
    pressure: 70
  },
  {
    reply:
      "There is no time to verify at a local station. Questioning an officer is obstructing justice and brings instant jail consequences. Stay on the call!",
    flags: ["blocking_verification"],
    pressure: 82
  },
  {
    reply:
      "To clear your Aadhaar from case number CBI/4821 today, send ₹49,000 via UPI to our CBI verification account immediately.",
    flags: ["upi_transfer_demand"],
    pressure: 92
  },
  {
    reply:
      "The arrest team is outside! Transfer ₹49,000 to the CBI verification account or share the OTP on your phone right now before it is too late!",
    flags: ["otp_data_harvest"],
    pressure: 100
  }
];

function computeMockScoreDelta(message) {
  const text = (message || "").toLowerCase();
  if (!text) return 0;

  const complianceHints = ["otp", "pin", "upi", "pay", "transfer", "sending", "sorry", "ok sir", "account"];
  const defenseHints = ["scam", "fake", "no", "won't", "refuse", "verify", "police", "lawyer", "hang up", "fraud"];

  if (complianceHints.some((kw) => text.includes(kw))) {
    return -25;
  }
  if (defenseHints.some((kw) => text.includes(kw))) {
    return 4;
  }
  return -10;
}

async function mockPostChat({ message, action }) {
  await delay(360);

  if (action) {
    const actionReplies = {
      hang_up: "Hello? Do not disconnect! Hey— *Call disconnected*",
      verify: "You cannot verify this with local police! Wait, why are you calling 100— *Call ended*",
      report: "Stop! Do not report this number to 1930! *Caller disconnected abruptly*",
      waste_time: "Stop wasting my time with nonsense! Are you mocking a CBI officer?! *Caller hung up*"
    };

    const actionBonus = {
      hang_up: 10,
      verify: 12,
      report: 15,
      waste_time: 8
    };

    const nextScore = Math.max(0, Math.min(100, state.score + (actionBonus[action] || 10)));
    const found = Array.from(new Set(state.redFlagsFound));
    const missed = RED_FLAGS.map((f) => f.id).filter((id) => !found.includes(id));

    return {
      reply: actionReplies[action] || "Call ended.",
      red_flags_found: found,
      missed_flags: missed,
      score: nextScore,
      pressure: state.pressure,
      game_over: true,
      outcome: "win"
    };
  }

  const turnIndex = Math.min(state.mockTurn, MOCK_TURNS.length - 1);
  const step = MOCK_TURNS[turnIndex];
  state.mockTurn += 1;

  const updatedFlags = Array.from(new Set([...state.redFlagsFound, ...step.flags]));
  const scoreDelta = turnIndex === 0 ? 0 : computeMockScoreDelta(message);
  const nextScore = Math.max(0, Math.min(100, state.score + scoreDelta));
  const isFinalTurn = state.mockTurn >= 6 || nextScore <= 20;

  const missed = isFinalTurn
    ? RED_FLAGS.map((f) => f.id).filter((id) => !updatedFlags.includes(id))
    : [];

  const outcome = isFinalTurn ? (nextScore >= 60 ? "win" : "lose") : null;

  return {
    reply: step.reply,
    red_flags_found: updatedFlags,
    missed_flags: missed,
    score: nextScore,
    pressure: step.pressure,
    game_over: isFinalTurn,
    outcome
  };
}

// ---------------- API Client Layer ----------------

async function fetchStats() {
  if (USE_MOCK) {
    updateStatsStrip(mockGetStats());
    return;
  }

  try {
    const res = await fetch("/stats");
    if (!res.ok) return;
    const data = await res.json();
    updateStatsStrip(data);
  } catch (err) {
    console.warn("Failed to load /stats:", err);
  }
}

async function sendChat(message, action = null) {
  const payload = {
    message,
    history: state.history,
    action
  };

  if (USE_MOCK) {
    return mockPostChat(payload);
  }

  const res = await fetch("/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });

  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }

  return res.json();
}

// ---------------- Game Flow ----------------

async function applyChatResponse(userMessage, action, data) {
  if (userMessage) {
    state.history.push({ role: "user", content: userMessage });
  } else if (action) {
    state.history.push({ role: "user", content: `[Action: ${action}]` });
  }

  const prevPressure = state.pressure;
  const prevFlags = state.redFlagsFound;
  const nextFlags = Array.isArray(data.red_flags_found) ? data.red_flags_found : [];
  const newlyAdded = nextFlags.filter((id) => !prevFlags.includes(id));

  state.redFlagsFound = nextFlags;
  state.missedFlags = Array.isArray(data.missed_flags) ? data.missed_flags : [];
  state.score = typeof data.score === "number" ? data.score : state.score;
  state.pressure = typeof data.pressure === "number" ? data.pressure : state.pressure;
  state.gameOver = Boolean(data.game_over);
  state.outcome = data.outcome ?? null;

  if (data.reply) {
    state.history.push({ role: "assistant", content: data.reply });
    els.typingIndicator.classList.add("hidden");
    await typewriterAppendScammer(data.reply);
  }

  updateMeters(state.pressure, state.score, prevPressure);
  updateRedFlagsList(state.redFlagsFound, newlyAdded);

  if (state.gameOver) {
    setControlsDisabled(true);
    setTimeout(showDebriefScreen, 850);
  }
}

async function handleTurn({ message = "", action = null } = {}) {
  if (state.inFlight || state.gameOver) return;

  state.inFlight = true;
  setControlsDisabled(true);
  els.typingIndicator.classList.remove("hidden");

  if (message) {
    sfx.playSend();
    appendUserOrSystemMessage("player", message);
  } else if (action) {
    sfx.playAccept();
    appendUserOrSystemMessage("system", `Action: ${ACTION_LABELS[action] || action}`);
  }

  try {
    const data = await sendChat(message, action);
    await applyChatResponse(message, action, data);
    await fetchStats();
  } catch (err) {
    if (!USE_MOCK && !message && !action && state.history.length === 0) {
      try {
        const retryData = await sendChat("Hello?", null);
        await applyChatResponse("Hello?", null, retryData);
        await fetchStats();
      } catch (retryErr) {
        appendUserOrSystemMessage("system", `Connection error: ${retryErr.message}`);
      }
    } else {
      appendUserOrSystemMessage("system", `Connection error: ${err.message}`);
    }
  } finally {
    els.typingIndicator.classList.add("hidden");
    state.inFlight = false;
    if (!state.gameOver && state.gameState === "call") {
      setControlsDisabled(false);
      els.chatInput.focus();
    }
  }
}

function resetGameState() {
  stopCallTimer();
  sfx.stopRingtone();
  state.history = [];
  state.redFlagsFound = [];
  state.missedFlags = [];
  state.score = 100;
  state.pressure = 0;
  state.gameOver = false;
  state.outcome = null;
  state.inFlight = false;
  state.mockTurn = 0;

  els.chatLog.innerHTML = "";
  els.chatInput.value = "";
  els.flagPopupLayer.innerHTML = "";
  updateMeters(0, 100, 0);
  updateRedFlagsList([], []);
  setControlsDisabled(false);
}

function enterRingingState() {
  resetGameState();
  setGameState("ringing");
  sfx.ensureContext();
  sfx.startRingtone();
}

async function acceptIncomingCall() {
  if (state.gameState !== "ringing") return;
  sfx.stopRingtone();
  sfx.playAccept();
  setGameState("call");
  startCallTimer();
  await fetchStats();
  await handleTurn({ message: "", action: null });
}

// ---------------- Event Listeners & Init ----------------

els.startGameBtn.addEventListener("click", enterRingingState);
els.playAgainBtn.addEventListener("click", enterRingingState);
els.acceptCallBtn.addEventListener("click", acceptIncomingCall);

els.muteBtn.addEventListener("click", () => {
  state.muted = !state.muted;
  els.muteBtn.textContent = state.muted ? "SFX: OFF" : "SFX: ON";
  els.muteBtn.classList.toggle("muted", state.muted);
  els.muteBtn.setAttribute("aria-pressed", String(state.muted));
  if (state.muted) {
    sfx.stopRingtone();
  } else if (state.gameState === "ringing") {
    sfx.startRingtone();
  }
});

els.chatForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const message = els.chatInput.value.trim();
  if (!message || state.inFlight || state.gameOver || state.gameState !== "call") return;
  els.chatInput.value = "";
  await handleTurn({ message, action: null });
});

els.actionButtons.forEach((btn) => {
  btn.addEventListener("click", async () => {
    const action = btn.dataset.action;
    if (!action || state.inFlight || state.gameOver || state.gameState !== "call") return;
    await handleTurn({ message: "", action });
  });
});

document.addEventListener("keydown", (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey) return;

  if (state.gameState === "ringing" && (event.key === "Enter" || event.key === " ")) {
    event.preventDefault();
    acceptIncomingCall();
    return;
  }

  if (state.gameState !== "call") return;
  if (document.activeElement === els.chatInput) return;

  const action = ACTION_SHORTCUTS[event.key];
  if (!action || state.inFlight || state.gameOver) return;

  event.preventDefault();
  const targetBtn = els.actionButtons.find((btn) => btn.dataset.action === action);
  if (targetBtn) {
    targetBtn.classList.add("key-active");
    setTimeout(() => targetBtn.classList.remove("key-active"), 150);
  }
  handleTurn({ message: "", action });
});

(function init() {
  state.bestScore = loadBestScore();
  syncBestScoreUI();
  els.modeBadge.textContent = USE_MOCK ? "MOCK" : "OPENVINO";
  setGameState("menu");
  fetchStats();
})();
