const USE_MOCK = true;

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

const ACTION_LABELS = {
  hang_up: "Hung up the call",
  verify: "Requested official verification",
  report: "Reported scam to 1930 / Cyber Crime",
  waste_time: "Stalled and wasted the scammer's time"
};

const state = {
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
  mockTurn: 0
};

const els = {
  modeBadge: document.getElementById("mode-badge"),
  statDevice: document.getElementById("stat-device"),
  statTps: document.getElementById("stat-tps"),
  statLatency: document.getElementById("stat-latency"),

  startScreen: document.getElementById("start-screen"),
  callScreen: document.getElementById("call-screen"),
  debriefScreen: document.getElementById("debrief-screen"),

  startBtn: document.getElementById("start-btn"),
  playAgainBtn: document.getElementById("play-again-btn"),

  callTimer: document.getElementById("call-timer"),
  chatLog: document.getElementById("chat-log"),
  typingIndicator: document.getElementById("typing-indicator"),
  chatForm: document.getElementById("chat-form"),
  chatInput: document.getElementById("chat-input"),
  sendBtn: document.getElementById("send-btn"),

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
  debriefTitle: document.getElementById("debrief-title"),
  debriefSummary: document.getElementById("debrief-summary"),
  debriefScore: document.getElementById("debrief-score"),
  debriefPressure: document.getElementById("debrief-pressure"),
  debriefFlagRatio: document.getElementById("debrief-flag-ratio"),
  debriefSpotted: document.getElementById("debrief-spotted"),
  debriefMissed: document.getElementById("debrief-missed")
};

function showScreen(target) {
  [els.startScreen, els.callScreen, els.debriefScreen].forEach((screen) => {
    screen.classList.toggle("screen-active", screen === target);
  });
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

function appendMessage(kind, text) {
  const wrapper = document.createElement("div");
  wrapper.className = `message message-${kind}`;

  if (kind === "scammer" || kind === "player") {
    const roleLabel = document.createElement("span");
    roleLabel.className = "message-role";
    roleLabel.textContent = kind === "scammer" ? "Inspector Sharma" : "You";
    wrapper.appendChild(roleLabel);
  }

  const body = document.createElement("span");
  body.textContent = text;
  wrapper.appendChild(body);

  els.chatLog.appendChild(wrapper);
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

function updateMeters(pressure, score) {
  const clampedPressure = Math.max(0, Math.min(100, Math.round(pressure)));
  const clampedScore = Math.max(0, Math.min(100, Math.round(score)));

  els.pressureValue.textContent = `${clampedPressure}%`;
  els.pressureBar.style.width = `${clampedPressure}%`;
  els.pressureBarWrap.setAttribute("aria-valuenow", String(clampedPressure));

  if (clampedPressure >= 75) {
    els.pressureBar.style.backgroundColor = "var(--danger)";
    els.pressureCaption.textContent = "Critical intimidation — demanding immediate compliance";
  } else if (clampedPressure >= 45) {
    els.pressureBar.style.backgroundColor = "var(--warning)";
    els.pressureCaption.textContent = "High pressure — threats and urgency rising";
  } else {
    els.pressureBar.style.backgroundColor = "var(--accent)";
    els.pressureCaption.textContent = "Probing — establishing fake authority";
  }

  els.scoreValue.textContent = `${clampedScore} / 100`;
  els.scoreBar.style.width = `${clampedScore}%`;
  els.scoreBarWrap.setAttribute("aria-valuenow", String(clampedScore));

  if (clampedScore >= 70) {
    els.scoreBar.style.backgroundColor = "var(--success)";
    els.scoreCaption.textContent = "Strong defense — you are resisting the manipulation";
  } else if (clampedScore >= 40) {
    els.scoreBar.style.backgroundColor = "var(--warning)";
    els.scoreCaption.textContent = "Caution — avoid complying or sharing details";
  } else {
    els.scoreBar.style.backgroundColor = "var(--danger)";
    els.scoreCaption.textContent = "High risk — you are falling into the scammer's trap";
  }
}

function updateRedFlagsList(foundIds) {
  const uniqueIds = Array.from(new Set(foundIds || []));
  els.flagsCount.textContent = `${uniqueIds.length} / ${RED_FLAGS.length}`;
  els.flagsList.innerHTML = "";

  if (uniqueIds.length === 0) {
    const empty = document.createElement("li");
    empty.className = "flags-empty";
    empty.textContent = "No red flags detected yet.";
    els.flagsList.appendChild(empty);
    return;
  }

  uniqueIds.forEach((id) => {
    const flag = RED_FLAG_MAP[id];
    const li = document.createElement("li");
    li.className = "flag-pill";

    const dot = document.createElement("span");
    dot.className = "flag-dot";
    dot.setAttribute("aria-hidden", "true");

    const label = document.createElement("span");
    label.textContent = flag ? flag.label : id;

    li.appendChild(dot);
    li.appendChild(label);
    els.flagsList.appendChild(li);
  });
}

function renderDebriefList(container, flagIds, type) {
  container.innerHTML = "";

  if (!flagIds || flagIds.length === 0) {
    const empty = document.createElement("li");
    empty.className = "flags-empty";
    empty.textContent =
      type === "spotted"
        ? "No red flags were spotted during this call."
        : "Great job — you did not miss any red flags!";
    container.appendChild(empty);
    return;
  }

  flagIds.forEach((id) => {
    const flag = RED_FLAG_MAP[id];
    const li = document.createElement("li");
    li.className = `debrief-flag-item ${type}`;

    const title = document.createElement("div");
    title.className = "debrief-flag-label";
    title.textContent = flag ? flag.label : id;

    const exp = document.createElement("div");
    exp.className = "debrief-flag-exp";
    exp.textContent = flag
      ? flag.explanation
      : "Unrecognized red flag reported by backend.";

    li.appendChild(title);
    li.appendChild(exp);
    container.appendChild(li);
  });
}

function showDebriefScreen() {
  stopCallTimer();
  const won = state.outcome === "win";

  els.debriefBanner.classList.remove("win", "lose");
  els.debriefBanner.classList.add(won ? "win" : "lose");
  els.debriefBadge.textContent = won ? "OUTCOME: WIN" : "OUTCOME: LOSE";
  els.debriefTitle.textContent = won
    ? "Scam Defeated — You Stayed Safe"
    : "Compromised — You Fell for the Pressure";
  els.debriefSummary.textContent = won
    ? "You resisted the fake CBI 'digital arrest' script and protected your money and personal details."
    : "The scammer's intimidation pushed your safety score too low. Review the red flags below to spot these tactics faster next time.";

  els.debriefScore.textContent = `${Math.round(state.score)} / 100`;
  els.debriefPressure.textContent = `${Math.round(state.pressure)}%`;
  els.debriefFlagRatio.textContent = `${state.redFlagsFound.length} / ${RED_FLAGS.length}`;

  renderDebriefList(els.debriefSpotted, state.redFlagsFound, "spotted");
  renderDebriefList(els.debriefMissed, state.missedFlags, "missed");

  showScreen(els.debriefScreen);
}

// ---------------- Mock API Implementation ----------------

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function mockGetStats() {
  const jitterTps = 26.5 + Math.random() * 6.5;
  const jitterLatency = 340 + Math.random() * 140;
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
      "Do not argue with me! You are under digital arrest and under camera surveillance. Do not disconnect and don't tell anyone in your family or our police team will reach your house.",
    flags: ["digital_arrest", "secrecy_isolation"],
    pressure: 45
  },
  {
    reply:
      "An arrest warrant is already issued in your name. Your bank accounts will freeze immediately within minutes unless you cooperate with CBI Cyber Crime right now!",
    flags: ["urgent_arrest_threat"],
    pressure: 65
  },
  {
    reply:
      "There is no time to verify at a local station. Questioning an officer is obstructing justice and brings instant jail consequences. Stay on the call!",
    flags: ["blocking_verification"],
    pressure: 80
  },
  {
    reply:
      "To clear your Aadhaar from case number CBI/4821 today, send ₹49,000 via UPI to our CBI verification account immediately.",
    flags: ["upi_transfer_demand"],
    pressure: 92
  },
  {
    reply:
      "Your arrest team is leaving now! Transfer ₹49,000 to the CBI verification account or share the OTP on your phone right now to avoid jail!",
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
  await delay(420);

  if (action) {
    const actionReplies = {
      hang_up: "Hello? Do not disconnect! Hey— *Call disconnected*",
      verify: "You cannot verify this with local police! Wait, why are you dialing 100— *Call ended*",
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

// ---------------- Game Flow Handlers ----------------

function applyChatResponse(userMessage, action, data) {
  if (userMessage) {
    state.history.push({ role: "user", content: userMessage });
  } else if (action) {
    state.history.push({ role: "user", content: `[Action: ${action}]` });
  }

  if (data.reply) {
    state.history.push({ role: "assistant", content: data.reply });
    appendMessage("scammer", data.reply);
  }

  state.redFlagsFound = Array.isArray(data.red_flags_found) ? data.red_flags_found : [];
  state.missedFlags = Array.isArray(data.missed_flags) ? data.missed_flags : [];
  state.score = typeof data.score === "number" ? data.score : state.score;
  state.pressure = typeof data.pressure === "number" ? data.pressure : state.pressure;
  state.gameOver = Boolean(data.game_over);
  state.outcome = data.outcome ?? null;

  updateMeters(state.pressure, state.score);
  updateRedFlagsList(state.redFlagsFound);

  if (state.gameOver) {
    setControlsDisabled(true);
    setTimeout(showDebriefScreen, 900);
  }
}

async function handleTurn({ message = "", action = null } = {}) {
  if (state.inFlight || state.gameOver) return;

  state.inFlight = true;
  setControlsDisabled(true);
  els.typingIndicator.classList.remove("hidden");

  if (message) {
    appendMessage("player", message);
  } else if (action) {
    appendMessage("system", `Action taken: ${ACTION_LABELS[action] || action}`);
  }

  try {
    let data = await sendChat(message, action);
    applyChatResponse(message, action, data);
    await fetchStats();
  } catch (err) {
    // If a live backend rejects an empty opening message, retry once with a natural greeting.
    if (!USE_MOCK && !message && !action && state.history.length === 0) {
      try {
        const retryData = await sendChat("Hello?", null);
        applyChatResponse("Hello?", null, retryData);
        await fetchStats();
      } catch (retryErr) {
        appendMessage("system", `Connection error: ${retryErr.message}`);
      }
    } else {
      appendMessage("system", `Connection error: ${err.message}`);
    }
  } finally {
    els.typingIndicator.classList.add("hidden");
    state.inFlight = false;
    if (!state.gameOver) {
      setControlsDisabled(false);
      els.chatInput.focus();
    }
  }
}

function resetGameState() {
  stopCallTimer();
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
  updateMeters(0, 100);
  updateRedFlagsList([]);
  setControlsDisabled(false);
}

async function startGame() {
  resetGameState();
  showScreen(els.callScreen);
  startCallTimer();
  await fetchStats();
  await handleTurn({ message: "", action: null });
}

// ---------------- Event Listeners & Init ----------------

els.startBtn.addEventListener("click", startGame);
els.playAgainBtn.addEventListener("click", startGame);

els.chatForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const message = els.chatInput.value.trim();
  if (!message || state.inFlight || state.gameOver) return;
  els.chatInput.value = "";
  await handleTurn({ message, action: null });
});

els.actionButtons.forEach((btn) => {
  btn.addEventListener("click", async () => {
    const action = btn.dataset.action;
    if (!action || state.inFlight || state.gameOver) return;
    await handleTurn({ message: "", action });
  });
});

(function init() {
  els.modeBadge.textContent = USE_MOCK ? "MOCK MODE" : "OPENVINO LIVE";
  fetchStats();
})();
