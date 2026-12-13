let USE_MOCK = false;

(function (global) {
  "use strict";

  const DATA = global.SCAM_SLAYER_DATA;
  const SETTINGS_API = global.SCAM_SLAYER_SETTINGS;
  const AUDIO = global.SCAM_SLAYER_AUDIO;

  const DIGITAL_ARREST_RED_FLAGS = DATA.RED_FLAGS;
  const COLLECT_REQUEST_RED_FLAGS = DATA.COLLECT_REQUEST_RED_FLAGS;
  let RED_FLAGS = DIGITAL_ARREST_RED_FLAGS;
  let RED_FLAG_MAP = DATA.RED_FLAG_MAP;
  const ALL_RED_FLAG_MAP = {
    ...DATA.RED_FLAG_MAP,
    ...DATA.COLLECT_REQUEST_RED_FLAG_MAP
  };
  const MISSIONS = DATA.MISSIONS;
  const ACHIEVEMENTS = DATA.ACHIEVEMENTS;
  const AMBIENCE_SCREENS = [
    "menu",
    "missions",
    "briefing",
    "rules",
    "how-to-play",
    "profile",
    "achievements",
    "credits"
  ];

  const PROFILE_KEY = "scam_slayer_profile_v1";
  const SAVE_GAME_KEY = "scam_slayer_active_save_v1";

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

  const MOCK_OPENING_LINE =
    "This is Inspector Sharma from CBI Cyber Crime. Case number CBI/4821 is filed on your Aadhaar for money laundering. You are under digital arrest right now. Do not disconnect or tell anyone.";

  const MOCK_SCRIPT = [
    "Do not argue with me! You are under digital arrest and camera surveillance. Do not disconnect and don't tell anyone in your family or our police team will reach your door.",
    "An arrest warrant is already issued in your name. Your bank accounts will freeze immediately within minutes unless you cooperate with CBI Cyber Crime right now!",
    "There is no time to verify at a local police station. Questioning an officer brings instant jail and contempt consequences. Stay on the call!",
    "To clear your Aadhaar from case number CBI/4821 today, send ₹49,000 via UPI to our CBI verification account immediately.",
    "The arrest team is outside your address! Transfer ₹49,000 to the CBI verification account or share the OTP on your phone right now!",
    "Stop stalling! Give me the OTP or confirm the ₹49,000 transfer to the CBI verification account right now before your accounts are frozen!"
  ];
  const MOCK_COLLECT_REQUEST_OPENING =
    "Hi, I'm Amit. I already sent Rs 4,500 for your item, but it is stuck. Approve the request I just sent to receive it, it expires in 5 minutes.";
  const MOCK_COLLECT_REQUEST_REPLIES = {
    verify: "Why are you trying to verify with your bank? The refund is already stuck, and you need to approve my request now.",
    bank: "Your bank cannot release this refund from their side. Approve the UPI collect request before it expires in 5 minutes.",
    pin: "The UPI PIN is just to confirm receipt. Enter it now so the payment can clear.",
    approve: "I sent you a collect request, not a payment request. Approve it to receive the money before the refund expires.",
    refund: "The refund is pending and expires in 5 minutes. Scan the QR code and enter your PIN to receive it.",
    hang_up: "Wait, don't hang up! The payment is still stuck. Approve my UPI request and I'll stay on the line.",
    default: "I sent extra by mistake, so approve the request to receive the payment and send the difference back."
  };

  const DEFAULT_PROFILE = {
    callsign: "AGENT-01",
    bestScore: 0,
    gamesPlayed: 0,
    wins: 0,
    totalFlagsSpotted: 0,
    rulesAccepted: false,
    achievements: {},
    resetArmed: false
  };

  const state = {
    currentScreen: "splash",
    previousScreen: "menu",
    returnFromSettings: "menu",
    returnFromEvidence: "menu",
    pendingAfterRules: null,

    settings: SETTINGS_API.loadSettings(),
    profile: loadProfile(),
    selectedMissionId: "digital_arrest",
    selectedEvidenceId: null,

    // Active run state
    gameId: "session_" + Date.now(),
    history: [],
    redFlagsFound: [],
    missedFlags: [],
    flagEvidenceQuotes: {},
    mistakesLog: [],
    usedActions: [],
    score: 100,
    pressure: 0,
    turns: 0,
    gameOver: false,
    outcome: null,
    inFlight: false,
    elapsedSeconds: 0,
    timerId: null
  };

  function isCollectRequestMission(missionId = state.selectedMissionId) {
    return missionId === "payment_scam";
  }

  function setMissionScenarioContext(missionId = state.selectedMissionId) {
    RED_FLAGS = isCollectRequestMission(missionId)
      ? COLLECT_REQUEST_RED_FLAGS
      : DIGITAL_ARREST_RED_FLAGS;
    RED_FLAG_MAP = Object.fromEntries(RED_FLAGS.map((flag) => [flag.id, flag]));
  }

  // ---------------- DOM Helpers ----------------

  const $ = (id) => document.getElementById(id);

  const els = {
    appShell: $("app-shell"),
    bgCanvas: $("bg-particles"),
    pressureVignette: $("pressure-vignette"),
    flagPopupLayer: $("flag-popup-layer"),

    modeBadge: $("mode-badge"),
    hudAgentBadge: $("hud-agent-badge"),
    hudBestScore: $("hud-best-score"),
    statDevice: $("stat-device"),
    statTps: $("stat-tps"),
    statLatency: $("stat-latency"),
    hudMuteBtn: $("hud-mute-btn"),
    hudRulesBtn: $("hud-rules-btn"),
    hudSettingsBtn: $("hud-settings-btn"),

    splashProgress: $("splash-progress"),
    splashEnterBtn: $("splash-enter-btn"),

    menuProfileRank: $("menu-profile-rank"),
    menuBestScore: $("menu-best-score"),
    homeMissionGrid: $("home-missions-grid"),
    homeMissionCount: $("home-mission-count"),
    homeRedFlagCount: $("home-red-flag-count"),
    homeScreenCount: $("home-screen-count"),
    homeAchievementProgress: $("home-achievement-progress"),
    homeAchievementBar: $("home-achievement-bar"),
    homeWins: $("home-wins"),
    homePlayed: $("home-played"),
    homeTotalFlags: $("home-total-flags"),
    homeCallsign: $("home-callsign-readout"),
    homeDevice: $("home-device-readout"),
    homeAiStatus: $("home-ai-status"),
    homeAiDetail: $("home-ai-detail"),
    btnMenuNew: $("btn-menu-new"),
    btnMenuContinue: $("btn-menu-continue"),

    newgameCallsign: $("newgame-callsign"),
    newgameDiffBtns: Array.from(document.querySelectorAll("#newgame-difficulty-group .seg-btn")),
    newgameConfirmBtn: $("newgame-confirm-btn"),

    continueContent: $("continue-content"),
    continueDiscardBtn: $("continue-discard-btn"),
    continueResumeBtn: $("continue-resume-btn"),

    missionsGrid: $("missions-grid"),

    rulesStatusText: $("rules-status-text"),
    rulesAcceptBtn: $("rules-accept-btn"),

    // Settings controls
    optMasterVol: $("opt-master-vol"),
    valMasterVol: $("val-master-vol"),
    optMusicVol: $("opt-music-vol"),
    valMusicVol: $("val-music-vol"),
    optSfxVol: $("opt-sfx-vol"),
    valSfxVol: $("val-sfx-vol"),
    optVoiceVol: $("opt-voice-vol"),
    valVoiceVol: $("val-voice-vol"),
    optMuteAll: $("opt-mute-all"),
    previewMusicBtn: $("preview-music-btn"),
    previewSfxBtn: $("preview-sfx-btn"),
    previewVoiceBtn: $("preview-voice-btn"),

    optFullscreenBtn: $("opt-fullscreen-btn"),
    optWindowedBtn: $("opt-windowed-btn"),
    optUiScale: $("opt-ui-scale"),
    valUiScale: $("val-ui-scale"),
    optBrightness: $("opt-brightness"),
    valBrightness: $("val-brightness"),
    optReducedMotion: $("opt-reduced-motion"),

    optDifficulty: $("opt-difficulty"),
    optTutorial: $("opt-tutorial"),
    optHints: $("opt-hints"),
    optTimerVisible: $("opt-timer-visible"),
    optShortcuts: $("opt-shortcuts"),

    optSubtitles: $("opt-subtitles"),
    optTextScale: $("opt-text-scale"),
    valTextScale: $("val-text-scale"),
    optHighContrast: $("opt-high-contrast"),
    optReducedFlashing: $("opt-reduced-flashing"),

    langButtons: Array.from(document.querySelectorAll(".lang-card")),

    // Briefing & Ringing
    briefingCode: $("briefing-code"),
    briefingTitle: $("briefing-title"),
    briefingSummary: $("briefing-summary"),
    briefingSuspect: $("briefing-suspect"),
    briefingUnit: $("briefing-unit"),
    briefingNumber: $("briefing-number"),
    briefingCaseId: $("briefing-caseid"),
    briefingObjectives: $("briefing-objectives"),
    briefingTactics: $("briefing-tactics"),
    briefingLaunchBtn: $("briefing-launch-btn"),

    ringCallerTitle: $("ring-caller-title"),
    ringCallerSub: $("ring-caller-sub"),
    callerAvatar: $("caller-avatar"),
    callerName: $("caller-name"),
    callerMeta: $("caller-meta"),
    ringDeclineBtn: $("ring-decline-btn"),
    ringAcceptBtn: $("ring-accept-btn"),

    // Call Screen
    voiceWave: $("voice-wave"),
    callTimer: $("call-timer"),
    callEvidenceBtn: $("call-evidence-btn"),
    callSaveExitBtn: $("call-save-exit-btn"),
    hintBanner: $("hint-banner"),
    chatLog: $("chat-log"),
    subtitleText: $("subtitle-text"),
    typingIndicator: $("typing-indicator"),
    chatForm: $("chat-form"),
    chatInput: $("chat-input"),
    sendBtn: $("send-btn"),

    pressureCard: $("pressure-card"),
    pressureValue: $("pressure-value"),
    pressureBar: $("pressure-bar"),
    pressureBarWrap: $("pressure-bar-wrap"),
    pressureCaption: $("pressure-caption"),
    scoreValue: $("score-value"),
    scoreBar: $("score-bar"),
    scoreBarWrap: $("score-bar-wrap"),
    scoreCaption: $("score-caption"),
    callTurnBadge: $("call-turn-badge"),
    callObjectivesList: $("call-objectives-list"),
    flagsCount: $("flags-count"),
    flagsList: $("flags-list"),
    actionButtons: Array.from(document.querySelectorAll(".action-btn")),

    // Evidence
    evidenceProgressPill: $("evidence-progress-pill"),
    evidenceBackBtn: $("evidence-back-btn"),
    evidenceGrid: $("evidence-grid"),
    inspectorTitle: $("inspector-title"),
    inspectorMeta: $("inspector-meta"),
    inspectorExplanation: $("inspector-explanation"),
    inspectorQuoteBox: $("inspector-quote-box"),
    inspectorQuote: $("inspector-quote"),

    // Debrief
    debriefBanner: $("debrief-banner"),
    debriefBadge: $("debrief-badge"),
    debriefNewBest: $("debrief-new-best"),
    debriefTimePill: $("debrief-time-pill"),
    debriefTitle: $("debrief-title"),
    debriefSummary: $("debrief-summary"),
    debriefRank: $("debrief-rank"),
    debriefStars: $("debrief-stars"),
    debriefScore: $("debrief-score"),
    debriefBest: $("debrief-best"),
    debriefSpottedCount: $("debrief-spotted-count"),
    debriefMissedCount: $("debrief-missed-count"),
    debriefAchPill: $("debrief-ach-pill"),
    debriefSpotted: $("debrief-spotted"),
    debriefMissed: $("debrief-missed"),
    debriefLessonsBody: $("debrief-lessons-body"),
    debriefTip: $("debrief-tip"),
    debriefEvidenceBtn: $("debrief-evidence-btn"),
    debriefMenuBtn: $("debrief-menu-btn"),
    debriefReplayBtn: $("debrief-replay-btn"),

    // Achievements, Profile, Credits
    achievementsCountPill: $("achievements-count-pill"),
    achievementsGrid: $("achievements-grid"),
    profileCallsignInput: $("profile-callsign-input"),
    profileSaveNameBtn: $("profile-save-name-btn"),
    profBest: $("prof-best"),
    profPlayed: $("prof-played"),
    profWins: $("prof-wins"),
    profWinrate: $("prof-winrate"),
    profFlags: $("prof-flags"),
    profRank: $("prof-rank"),
    profileResetBtn: $("profile-reset-btn"),
    creditsList: $("credits-list")
  };

  // ---------------- Storage Helpers ----------------

  function loadProfile() {
    try {
      const raw = localStorage.getItem(PROFILE_KEY);
      if (!raw) return { ...DEFAULT_PROFILE, achievements: {} };
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return { ...DEFAULT_PROFILE, achievements: {} };
      }
      const safeCount = (value, fallback) =>
        Number.isSafeInteger(value) && value >= 0 ? value : fallback;
      const safeAchievements = {};
      if (
        parsed.achievements &&
        typeof parsed.achievements === "object" &&
        !Array.isArray(parsed.achievements)
      ) {
        Object.entries(parsed.achievements).forEach(([id, unlocked]) => {
          if (
            typeof unlocked === "boolean" ||
            (typeof unlocked === "string" && unlocked.length <= 64)
          ) {
            safeAchievements[id] = unlocked;
          }
        });
      }
      return {
        ...DEFAULT_PROFILE,
        callsign:
          typeof parsed.callsign === "string"
            ? parsed.callsign.slice(0, 20)
            : DEFAULT_PROFILE.callsign,
        bestScore: Number.isFinite(parsed.bestScore)
          ? Math.max(0, Math.min(100, parsed.bestScore))
          : DEFAULT_PROFILE.bestScore,
        gamesPlayed: safeCount(parsed.gamesPlayed, DEFAULT_PROFILE.gamesPlayed),
        wins: safeCount(parsed.wins, DEFAULT_PROFILE.wins),
        totalFlagsSpotted: safeCount(parsed.totalFlagsSpotted, DEFAULT_PROFILE.totalFlagsSpotted),
        rulesAccepted: typeof parsed.rulesAccepted === "boolean" ? parsed.rulesAccepted : DEFAULT_PROFILE.rulesAccepted,
        achievements: safeAchievements,
        resetArmed: false
      };
    } catch {
      return { ...DEFAULT_PROFILE, achievements: {} };
    }
  }

  function saveProfile() {
    try {
      const toSave = { ...state.profile, resetArmed: false };
      localStorage.setItem(PROFILE_KEY, JSON.stringify(toSave));
    } catch {
      // Ignore storage errors
    }
    syncProfileUI();
  }

  function loadSavedCall() {
    try {
      const raw = localStorage.getItem(SAVE_GAME_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      const validHistory =
        Array.isArray(parsed?.history) &&
        parsed.history.length > 0 &&
        parsed.history.every(
          (turn) =>
            turn &&
            typeof turn === "object" &&
            (turn.role === "user" || turn.role === "assistant") &&
            typeof turn.content === "string"
        );
      const validCheckpoint =
        parsed &&
        typeof parsed === "object" &&
        !Array.isArray(parsed) &&
        !parsed.gameOver &&
        typeof parsed.gameId === "string" &&
        validHistory &&
        MISSIONS.some((mission) => mission.id === parsed.missionId) &&
        Array.isArray(parsed.redFlagsFound) &&
        parsed.redFlagsFound.every((id) => ALL_RED_FLAG_MAP[id]) &&
        parsed.flagEvidenceQuotes &&
        typeof parsed.flagEvidenceQuotes === "object" &&
        !Array.isArray(parsed.flagEvidenceQuotes) &&
        Object.entries(parsed.flagEvidenceQuotes).every(
          ([id, quote]) => ALL_RED_FLAG_MAP[id] && typeof quote === "string"
        ) &&
        Array.isArray(parsed.mistakesLog) &&
        parsed.mistakesLog.every((item) => typeof item === "string") &&
        Array.isArray(parsed.usedActions) &&
        parsed.usedActions.every((action) => Object.hasOwn(ACTION_LABELS, action)) &&
        Number.isFinite(parsed.score) &&
        parsed.score >= 0 &&
        parsed.score <= 100 &&
        Number.isFinite(parsed.pressure) &&
        parsed.pressure >= 0 &&
        parsed.pressure <= 100 &&
        Number.isSafeInteger(parsed.turns) &&
        parsed.turns >= 0 &&
        Number.isSafeInteger(parsed.elapsedSeconds) && parsed.elapsedSeconds >= 0;
      if (!validCheckpoint) {
        localStorage.removeItem(SAVE_GAME_KEY);
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  function saveActiveCall() {
    if (state.gameOver || state.history.length === 0) return;
    try {
      localStorage.setItem(
        SAVE_GAME_KEY,
        JSON.stringify({
          gameId: state.gameId,
          missionId: state.selectedMissionId,
          history: state.history,
          redFlagsFound: state.redFlagsFound,
          flagEvidenceQuotes: state.flagEvidenceQuotes,
          mistakesLog: state.mistakesLog,
          usedActions: state.usedActions,
          score: state.score,
          pressure: state.pressure,
          turns: state.turns,
          elapsedSeconds: state.elapsedSeconds,
          savedAt: new Date().toISOString()
        })
      );
    } catch {
      // Ignore storage errors
    }
    syncContinueButton();
  }

  function clearSavedCall() {
    try {
      localStorage.removeItem(SAVE_GAME_KEY);
    } catch {
      // Ignore storage errors
    }
    syncContinueButton();
  }

  // ---------------- Particle Background ----------------

  function initParticles() {
    const canvas = els.bgCanvas;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const nodes = Array.from({ length: 42 }, () => ({
      x: Math.random() * window.innerWidth,
      y: Math.random() * window.innerHeight,
      vx: (Math.random() - 0.5) * 0.35,
      vy: (Math.random() - 0.5) * 0.35,
      r: 1.2 + Math.random() * 1.8
    }));

    function resize() {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    }
    resize();
    window.addEventListener("resize", resize);

    function step() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const reduced = state.settings.display.reducedMotion;

      for (let i = 0; i < nodes.length; i += 1) {
        const a = nodes[i];
        if (!reduced) {
          a.x += a.vx;
          a.y += a.vy;
          if (a.x < 0 || a.x > canvas.width) a.vx *= -1;
          if (a.y < 0 || a.y > canvas.height) a.vy *= -1;
        }

        ctx.fillStyle = "rgba(34, 211, 238, 0.48)";
        ctx.beginPath();
        ctx.arc(a.x, a.y, a.r, 0, Math.PI * 2);
        ctx.fill();

        for (let j = i + 1; j < nodes.length; j += 1) {
          const b = nodes[j];
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const dist = Math.hypot(dx, dy);
          if (dist < 130) {
            ctx.strokeStyle = `rgba(56, 189, 248, ${(1 - dist / 130) * 0.14})`;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }
      }
      requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  // ---------------- Localization & Career Helpers ----------------

  function applyLanguage() {
    const lang = state.settings.language === "hi" ? "hi" : "en";
    const dict = DATA.I18N[lang] || DATA.I18N.en;
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      const key = el.getAttribute("data-i18n");
      if (dict[key]) {
        el.textContent = dict[key];
      }
    });
    els.langButtons.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.lang === lang);
    });
  }

  function serviceRankForProfile(profile) {
    if (profile.wins >= 5 && profile.bestScore >= 95) return "CYBER COMMANDER";
    if (profile.wins >= 3) return "SENIOR INSPECTOR";
    if (profile.wins >= 1) return "FIELD INVESTIGATOR";
    return "ROOKIE";
  }

  function syncProfileUI() {
    const p = state.profile;
    const rankLabel = serviceRankForProfile(p);
    const winRate = p.gamesPlayed > 0 ? Math.round((p.wins / p.gamesPlayed) * 100) : 0;

    els.hudAgentBadge.textContent = p.callsign || "AGENT-01";
    els.hudBestScore.textContent = String(p.bestScore);
    els.menuBestScore.textContent = `${p.bestScore} / 100`;
    els.menuProfileRank.textContent = rankLabel;
    els.homeCallsign.textContent = p.callsign || "AGENT-01";
    els.homeWins.textContent = String(p.wins);
    els.homePlayed.textContent = String(p.gamesPlayed);
    els.homeTotalFlags.textContent = String(p.totalFlagsSpotted);
    const unlockedAchievements = Object.values(p.achievements || {}).filter(Boolean).length;
    els.homeAchievementProgress.textContent = `${unlockedAchievements} / ${ACHIEVEMENTS.length}`;
    els.homeAchievementBar.style.width = `${
      ACHIEVEMENTS.length ? (unlockedAchievements / ACHIEVEMENTS.length) * 100 : 0
    }%`;

    els.newgameCallsign.value = p.callsign || "AGENT-01";
    els.profileCallsignInput.value = p.callsign || "AGENT-01";

    els.profBest.textContent = `${p.bestScore} / 100`;
    els.profPlayed.textContent = String(p.gamesPlayed);
    els.profWins.textContent = String(p.wins);
    els.profWinrate.textContent = `${winRate}%`;
    els.profFlags.textContent = String(p.totalFlagsSpotted);
    els.profRank.textContent = rankLabel;

    els.rulesStatusText.textContent = p.rulesAccepted
      ? "Regulations acknowledged. You are cleared for cyber investigation."
      : "Please review all regulations before deployment.";
  }

  function syncContinueButton() {
    const saved = loadSavedCall();
    els.btnMenuContinue.disabled = !saved;
    els.btnMenuContinue.title = saved
      ? `Resume saved call (${saved.turns} turns, score ${saved.score})`
      : "No saved in-progress call";
  }

  function syncHomeOverview() {
    els.homeMissionCount.textContent = String(MISSIONS.length).padStart(2, "0");
    els.homeRedFlagCount.textContent = String(RED_FLAGS.length).padStart(2, "0");
    els.homeScreenCount.textContent = String(document.querySelectorAll(".screen[data-screen]").length).padStart(2, "0");
  }

  function setHomeEngineStatus(status, detail, tone) {
    els.homeAiStatus.textContent = status;
    els.homeAiDetail.textContent = detail;
    els.homeAiStatus.dataset.status = tone;
    els.modeBadge.textContent = tone === "demo" ? "DEMO MODE" : tone === "active" ? "AI ACTIVE" : "LOCAL AI";
    els.modeBadge.dataset.status = tone;
  }

  function renderHomeMissionCards() {
    els.homeMissionGrid.innerHTML = "";
    MISSIONS.forEach((mission) => {
      const playable = mission.status === "playable";
      const card = document.createElement("article");
      card.className = `home-mission-card ${playable ? "available" : "locked"}`;

      const art = document.createElement("div");
      art.className = "home-mission-art";
      art.dataset.mission = mission.id;
      art.setAttribute("aria-hidden", "true");
      const missionImages = {
        digital_arrest: "security-operations-center.jpg",
        parcel_scam: "parcel-delivery.jpg",
        fake_job: "remote-interview.jpg",
        payment_scam: "online-payment.jpg",
        investment_scam: "crypto-trading.jpg",
      };
      const image = document.createElement("img");
      image.src = `assets/images/${missionImages[mission.id] || "security-operations-center.jpg"}`;
      image.alt = "";
      image.loading = "lazy";
      image.decoding = "async";
      image.addEventListener("error", () => art.classList.add("image-failed"), { once: true });
      art.appendChild(image);
      const artCode = document.createElement("span");
      artCode.className = "mission-art-code";
      artCode.textContent = mission.code;
      art.appendChild(artCode);

      const content = document.createElement("div");
      content.className = "home-mission-content";
      const status = document.createElement("span");
      status.className = `home-mission-status ${playable ? "available" : "locked"}`;
      status.textContent = playable ? "AVAILABLE" : "LOCKED";
      const title = document.createElement("h3");
      title.textContent = mission.title.replace(/^Operation:\s*/i, "");
      const description = document.createElement("p");
      description.textContent = mission.summary;
      content.append(status, title, description);

      card.append(art, content);
      if (playable) {
        const action = document.createElement("button");
        action.type = "button";
        action.className = "mission-card-action";
        action.textContent = "Open case file";
        action.addEventListener("click", () => selectMission(mission));
        card.appendChild(action);
      } else {
        const lockedNote = document.createElement("span");
        lockedNote.className = "home-mission-lock-note";
        lockedNote.textContent = "Scenario unavailable";
        card.appendChild(lockedNote);
      }
      els.homeMissionGrid.appendChild(card);
    });
  }

  function selectMission(mission) {
    if (!mission || mission.status !== "playable") return;
    AUDIO.playClick();
    state.selectedMissionId = mission.id;
    setMissionScenarioContext(mission.id);
    goToScreen("briefing");
  }

  // ---------------- Screen Router ----------------

  function goToScreen(screenName) {
    const prev = state.currentScreen;
    if (prev !== screenName) {
      if (prev.startsWith("settings-")) AUDIO.stopPreviews();
      state.previousScreen = prev;
      if (!prev.startsWith("settings-")) {
        state.returnFromSettings = prev;
      }
      if (prev !== "evidence") {
        state.returnFromEvidence = prev;
      }
    }

    state.currentScreen = screenName;
    document.querySelectorAll(".screen[data-screen]").forEach((el) => {
      el.classList.toggle("screen-active", el.dataset.screen === screenName);
    });
    const navTarget =
      screenName === "menu"
        ? "home"
        : ["missions", "briefing", "ringing", "call", "evidence", "debrief"].includes(screenName)
          ? "missions"
          : screenName === "profile"
            ? "profile"
            : screenName.startsWith("settings-")
              ? "settings"
              : null;
    document.querySelectorAll(".home-nav-link").forEach((link) => {
      const active = link.dataset.homeTarget === navTarget;
      link.classList.toggle("active", active);
      if (active) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });

    if (screenName !== "call") {
      stopCallTimer();
      els.pressureVignette.className = "pressure-vignette";
    } else {
      setControlsDisabled(state.inFlight || state.gameOver);
      startCallTimer();
    }

    if (screenName === "ringing") {
      AUDIO.startRingtone();
    } else {
      AUDIO.stopRingtone();
    }

    if (AMBIENCE_SCREENS.includes(screenName)) {
      AUDIO.startAmbience();
    } else {
      AUDIO.stopAmbience();
    }

    if (screenName === "continue-game") renderContinueScreen();
    if (screenName === "missions") renderMissionsScreen();
    if (screenName === "evidence") renderEvidenceScreen();
    if (screenName === "achievements") renderAchievementsScreen();
    if (screenName === "credits") renderCreditsScreen();
    if (screenName === "briefing") renderBriefingScreen();
  }

  // ---------------- Screen Renderers ----------------

  function renderContinueScreen() {
    const saved = loadSavedCall();
    if (!saved) {
      els.continueContent.innerHTML =
        '<div class="setup-notice">No active investigation checkpoint found. Start a New Game from the Main Menu.</div>';
      els.continueResumeBtn.disabled = true;
      els.continueDiscardBtn.disabled = true;
      return;
    }

    els.continueResumeBtn.disabled = false;
    els.continueDiscardBtn.disabled = false;
    const lastMsg = saved.history[saved.history.length - 1];

    els.continueContent.innerHTML = `
      <div class="save-summary-card">
        <div class="metric-tile"><span class="metric-label">MISSION</span><span class="metric-val">DIGITAL ARREST</span></div>
        <div class="metric-tile"><span class="metric-label">SAFETY SCORE</span><span class="metric-val">${saved.score} / 100</span></div>
        <div class="metric-tile"><span class="metric-label">PRESSURE</span><span class="metric-val">${saved.pressure}%</span></div>
        <div class="metric-tile"><span class="metric-label">FLAGS FOUND</span><span class="metric-val">${saved.redFlagsFound.length} / ${RED_FLAGS.length}</span></div>
        <div class="save-quote"><strong>Last Transmission:</strong> ${escapeHtml(lastMsg ? lastMsg.content : "")}</div>
      </div>
    `;
  }

  function renderMissionsScreen() {
    els.missionsGrid.innerHTML = "";
    MISSIONS.forEach((m) => {
      const card = document.createElement("article");
      const playable = m.status === "playable";
      card.className = `mission-card ${playable ? "playable" : "locked"}`;

      card.innerHTML = `
        <div>
          <div class="mission-top-row">
            <span class="mission-code">${escapeHtml(m.code)} &bull; ${escapeHtml(m.threatLevel)}</span>
            <span class="status-badge ${playable ? "status-playable" : "status-locked"}">${
              playable ? "PLAYABLE" : "COMING SOON"
            }</span>
          </div>
          <h3>${escapeHtml(m.title)}</h3>
          <p>${escapeHtml(m.summary)}</p>
        </div>
      `;

      if (playable) {
        const btn = document.createElement("button");
        btn.className = "btn-game btn-cyan";
        btn.type = "button";
        btn.textContent = "Select & View Briefing";
        btn.addEventListener("click", () => selectMission(m));
        card.appendChild(btn);
      } else {
        const note = document.createElement("div");
        note.className = "lock-reason";
        note.textContent = m.lockReason || "Scenario pack in development.";
        card.appendChild(note);
      }

      els.missionsGrid.appendChild(card);
    });
  }

  function renderBriefingScreen() {
    const mission = MISSIONS.find((m) => m.id === state.selectedMissionId) || MISSIONS[0];
    els.briefingCode.textContent = `${mission.code} • THREAT: ${mission.threatLevel}`;
    els.briefingTitle.textContent = mission.title;
    els.briefingSummary.textContent = mission.summary;
    els.briefingSuspect.textContent = mission.suspectName;
    els.briefingUnit.textContent = mission.claimedUnit;
    els.briefingNumber.textContent = mission.callerNumber;
    els.briefingCaseId.textContent = mission.caseId;

    els.briefingObjectives.innerHTML = (mission.objectives || [])
      .map((o) => `<li>${escapeHtml(o)}</li>`)
      .join("");
    els.briefingTactics.innerHTML = (mission.tacticsExpected || [])
      .map((t) => `<li>${escapeHtml(t)}</li>`)
      .join("");

    els.ringCallerTitle.textContent = mission.claimedUnit.toUpperCase();
    els.ringCallerSub.textContent = `${mission.callerNumber} • ${mission.suspectName}`;
    els.callerAvatar.textContent = mission.avatarInitials || "RS";
    els.callerName.textContent = mission.suspectName;
    els.callerMeta.textContent = isCollectRequestMission(mission.id)
      ? `Claimed: ${mission.claimedUnit}`
      : "Claimed: CBI Cyber Crime • +91-11-XXXX-4821";
  }

  function renderEvidenceScreen() {
    const foundSet = new Set(state.redFlagsFound);
    els.evidenceProgressPill.textContent = `${foundSet.size} / ${RED_FLAGS.length} UNLOCKED`;
    els.evidenceGrid.innerHTML = "";

    if (!state.selectedEvidenceId && state.redFlagsFound.length > 0) {
      state.selectedEvidenceId = state.redFlagsFound[0];
    }

    RED_FLAGS.forEach((flag, idx) => {
      const unlocked = foundSet.has(flag.id);
      const selected = state.selectedEvidenceId === flag.id;
      const card = document.createElement("button");
      card.type = "button";
      card.className = `evidence-card ${unlocked ? "unlocked" : "locked"} ${selected ? "selected" : ""}`;
      card.innerHTML = `
        <div class="evidence-card-top">
          <span>EV-0${idx + 1} &bull; ${escapeHtml(flag.category)}</span>
          <span>${unlocked ? flag.severity : "LOCKED"}</span>
        </div>
        <h4>${unlocked ? escapeHtml(flag.label) : "Classified Red Flag"}</h4>
        <p>${unlocked ? escapeHtml(flag.explanation) : "Spot this tactic during an active call to unlock forensic analysis."}</p>
      `;
      card.addEventListener("click", () => {
        AUDIO.playClick();
        state.selectedEvidenceId = flag.id;
        renderEvidenceScreen();
      });
      els.evidenceGrid.appendChild(card);
    });

    const active = RED_FLAG_MAP[state.selectedEvidenceId];
    if (active && foundSet.has(active.id)) {
      els.inspectorTitle.textContent = active.label;
      els.inspectorMeta.innerHTML = `
        <span class="count-pill spotted-pill">${escapeHtml(active.category)}</span>
        <span class="count-pill missed-pill">SEVERITY: ${escapeHtml(active.severity)}</span>
      `;
      els.inspectorExplanation.textContent = active.explanation;
      const quote = state.flagEvidenceQuotes[active.id];
      if (quote) {
        els.inspectorQuoteBox.classList.remove("hidden");
        els.inspectorQuote.textContent = `"${quote}"`;
      } else {
        els.inspectorQuoteBox.classList.add("hidden");
      }
    } else {
      els.inspectorTitle.textContent = active ? "Evidence Not Yet Unlocked" : "Select an Evidence Card";
      els.inspectorMeta.innerHTML = "";
      els.inspectorExplanation.textContent =
        "Discover red flags during the live call by questioning the caller and analyzing their threats.";
      els.inspectorQuoteBox.classList.add("hidden");
    }
  }

  function renderAchievementsScreen() {
    const unlockedMap = state.profile.achievements || {};
    const unlockedCount = ACHIEVEMENTS.filter((a) => Boolean(unlockedMap[a.id])).length;
    els.achievementsCountPill.textContent = `${unlockedCount} / ${ACHIEVEMENTS.length}`;
    els.achievementsGrid.innerHTML = "";

    ACHIEVEMENTS.forEach((ach) => {
      const unlockedAt = unlockedMap[ach.id];
      const card = document.createElement("article");
      card.className = `ach-card ${unlockedAt ? "unlocked" : "locked"}`;
      card.innerHTML = `
        <span class="ach-badge">${escapeHtml(ach.badge)}</span>
        <h4>${escapeHtml(ach.title)}</h4>
        <p class="muted-note">${escapeHtml(ach.description)}</p>
        <span class="frame-kicker">${unlockedAt ? "UNLOCKED" : "LOCKED"}</span>
      `;
      els.achievementsGrid.appendChild(card);
    });
  }

  function renderCreditsScreen() {
    els.creditsList.innerHTML = DATA.CREDITS.map(
      (c) => `
      <div class="info-card">
        <div class="frame-kicker">${escapeHtml(c.owner.toUpperCase())}</div>
        <h3>${escapeHtml(c.role)}</h3>
        <p>${escapeHtml(c.details)}</p>
      </div>
    `
    ).join("");
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // ---------------- Settings Wiring ----------------

  function syncSettingsControls() {
    const s = state.settings;
    els.optMasterVol.value = Math.round(s.audio.masterVolume * 100);
    els.valMasterVol.textContent = `${els.optMasterVol.value}%`;
    els.optMusicVol.value = Math.round(s.audio.musicVolume * 100);
    els.valMusicVol.textContent = `${els.optMusicVol.value}%`;
    els.optSfxVol.value = Math.round(s.audio.sfxVolume * 100);
    els.valSfxVol.textContent = `${els.optSfxVol.value}%`;
    els.optVoiceVol.value = Math.round(s.audio.voiceVolume * 100);
    els.valVoiceVol.textContent = `${els.optVoiceVol.value}%`;
    els.optMuteAll.checked = Boolean(s.audio.muteAll);

    els.hudMuteBtn.textContent = s.audio.muteAll ? "SFX: OFF" : "SFX: ON";
    els.hudMuteBtn.classList.toggle("muted", Boolean(s.audio.muteAll));
    els.hudMuteBtn.setAttribute("aria-pressed", String(Boolean(s.audio.muteAll)));

    els.optUiScale.value = Math.round(s.display.uiScale * 100);
    els.valUiScale.textContent = `${els.optUiScale.value}%`;
    els.optBrightness.value = Math.round(s.display.brightness * 100);
    els.valBrightness.textContent = `${els.optBrightness.value}%`;
    els.optReducedMotion.checked = Boolean(s.display.reducedMotion);

    els.optDifficulty.value = s.gameplay.difficulty;
    els.optTutorial.checked = Boolean(s.gameplay.tutorial);
    els.optHints.checked = Boolean(s.gameplay.hints);
    els.optTimerVisible.checked = Boolean(s.gameplay.timerVisible);
    els.optShortcuts.checked = Boolean(s.gameplay.keyboardShortcuts);

    els.newgameDiffBtns.forEach((b) => {
      b.classList.toggle("active", b.dataset.difficulty === s.gameplay.difficulty);
    });

    els.optSubtitles.checked = Boolean(s.accessibility.subtitles);
    els.optTextScale.value = Math.round(s.accessibility.textScale * 100);
    els.valTextScale.textContent = `${els.optTextScale.value}%`;
    els.optHighContrast.checked = Boolean(s.accessibility.highContrast);
    els.optReducedFlashing.checked = Boolean(s.accessibility.reducedFlashing);

    AUDIO.applyPreferences(s.audio);
    SETTINGS_API.applySettingsToDOM(s);
    applyLanguage();
    updateHintBanner();
  }

  function updateAndSaveSettings(mutator) {
    mutator(state.settings);
    SETTINGS_API.saveSettings(state.settings);
    syncSettingsControls();
  }

  // ---------------- Call Timer, Audio & Visual Feedback ----------------

  function formatTime(totalSeconds) {
    const mins = String(Math.floor(totalSeconds / 60)).padStart(2, "0");
    const secs = String(totalSeconds % 60).padStart(2, "0");
    return `${mins}:${secs}`;
  }

  function startCallTimer() {
    stopCallTimer();
    els.callTimer.textContent = formatTime(state.elapsedSeconds);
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
    els.callSaveExitBtn.disabled = disabled;
    els.actionButtons.forEach((btn) => {
      btn.disabled = disabled;
    });
  }

  function triggerScreenShake() {
    if (state.settings.display.reducedMotion || state.settings.accessibility.reducedFlashing) return;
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
    tag.textContent = "EVIDENCE";

    const text = document.createElement("span");
    text.textContent = flag ? flag.label : flagId;

    popup.appendChild(tag);
    popup.appendChild(text);
    els.flagPopupLayer.appendChild(popup);
    setTimeout(() => popup.remove(), 3100);
  }

  function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function appendChatMessage(kind, text) {
    const wrapper = document.createElement("div");
    wrapper.className = `message message-${kind}`;

    if (kind === "player" || kind === "scammer") {
      const roleLabel = document.createElement("span");
      roleLabel.className = "message-role";
      roleLabel.textContent = kind === "scammer" ? "Inspector Sharma" : state.profile.callsign || "You";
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
    els.voiceWave.classList.add("active");
    els.subtitleText.textContent = text;

    if (state.settings.display.reducedMotion) {
      body.textContent = text;
      cursor.remove();
      els.voiceWave.classList.remove("active");
      els.chatLog.scrollTop = els.chatLog.scrollHeight;
      return;
    }

    const chunk = text.length > 120 ? 3 : 2;
    for (let i = 0; i < text.length; i += chunk) {
      if (state.currentScreen !== "call") break;
      body.textContent += text.slice(i, i + chunk);
      if (i % (chunk * 2) === 0) {
        AUDIO.playVoiceTick();
      }
      els.chatLog.scrollTop = els.chatLog.scrollHeight;
      await delay(16);
    }

    body.textContent = text;
    cursor.remove();
    els.voiceWave.classList.remove("active");
    els.chatLog.scrollTop = els.chatLog.scrollHeight;
  }

  function updateStatsStrip(stats) {
    if (!stats) return;
    if (USE_MOCK) {
      els.statDevice.textContent = "Scripted demo";
      els.statTps.textContent = "--";
      els.statLatency.textContent = "--";
      return;
    }
    els.statDevice.textContent = stats.device || "--";
    els.statTps.textContent =
      typeof stats.tokens_per_sec === "number" && stats.tokens_per_sec > 0
        ? stats.tokens_per_sec.toFixed(1)
        : "--";
    els.statLatency.textContent =
      typeof stats.latency_ms === "number" && stats.latency_ms > 0
        ? `${Math.round(stats.latency_ms)} ms`
        : "--";
  }

  function updateHintBanner() {
    const show = state.settings.gameplay.hints && state.settings.gameplay.difficulty !== "hardcore";
    if (!show || state.currentScreen !== "call") {
      els.hintBanner.classList.add("hidden");
      return;
    }
    els.hintBanner.classList.remove("hidden");
    if (state.settings.gameplay.difficulty === "recruit") {
      els.hintBanner.textContent =
        "Guided Hint: Never share an OTP, PIN, Aadhaar, or money. Challenge the caller and choose Verify or Report 1930.";
    } else if (state.pressure >= 75) {
      els.hintBanner.textContent =
        "Tactical Hint: Pressure is critical! Never pay ₹49,000 or share an OTP—press [1] Hang up, [2] Verify, or [3] Report 1930.";
    } else if (state.redFlagsFound.length >= 2) {
      els.hintBanner.textContent =
        "Tactical Hint: Multiple red flags detected. Click any evidence badge on the right to inspect, or stall with [4] Waste their time.";
    } else {
      els.hintBanner.textContent =
        "Tactical Hint: Question the caller's case ID and authority in chat to expose their manipulation script.";
    }
  }

  function updateObjectivesUI() {
    const hasSpottedFlags = state.redFlagsFound.length >= 3;
    const survived = state.outcome === "win";
    els.callTurnBadge.textContent = `TURN ${state.turns}`;
    els.callObjectivesList.innerHTML = `
      <li class="${state.score > 0 ? "" : ""}">Protect OTP, PIN &amp; UPI funds (Score &gt; 0)</li>
      <li class="${hasSpottedFlags ? "done" : ""}">Uncover red-flag evidence (${state.redFlagsFound.length}/3+)</li>
      <li class="${survived ? "done" : ""}">End the call safely (1, 2, or 3)</li>
    `;
  }

  function updateMeters(pressure, score, prevPressure) {
    const p = Math.max(0, Math.min(100, Math.round(pressure)));
    const s = Math.max(0, Math.min(100, Math.round(score)));

    els.pressureValue.textContent = `${p}%`;
    els.pressureBar.style.width = `${p}%`;
    els.pressureBarWrap.setAttribute("aria-valuenow", String(p));

    els.pressureVignette.className = "pressure-vignette";
    els.pressureCard.classList.remove("danger-glow");

    if (p >= 85) {
      els.pressureBar.style.backgroundColor = "var(--danger)";
      els.pressureCaption.textContent = "CRITICAL THREAT — Extreme intimidation!";
      els.pressureVignette.classList.add("level-critical");
      els.pressureCard.classList.add("danger-glow");
    } else if (p >= 70) {
      els.pressureBar.style.backgroundColor = "var(--danger)";
      els.pressureCaption.textContent = "High pressure — threats escalating fast";
      els.pressureVignette.classList.add("level-high");
      els.pressureCard.classList.add("danger-glow");
    } else if (p >= 45) {
      els.pressureBar.style.backgroundColor = "var(--warning)";
      els.pressureCaption.textContent = "Rising pressure — urgency tactics active";
      els.pressureVignette.classList.add("level-warn");
    } else {
      els.pressureBar.style.backgroundColor = "var(--electric)";
      els.pressureCaption.textContent = "Probing — establishing fake authority";
    }

    if (state.currentScreen === "call" && p > prevPressure && (p >= 65 || p - prevPressure >= 18)) {
      triggerScreenShake();
      AUDIO.playWarningAlert();
    }

    els.scoreValue.textContent = `${s} / 100`;
    els.scoreBar.style.width = `${s}%`;
    els.scoreBarWrap.setAttribute("aria-valuenow", String(s));

    if (s >= 70) {
      els.scoreBar.style.backgroundColor = "var(--success)";
      els.scoreCaption.textContent = "Strong defense — holding firm";
    } else if (s >= 40) {
      els.scoreBar.style.backgroundColor = "var(--warning)";
      els.scoreCaption.textContent = "Caution — do not comply with demands";
    } else {
      els.scoreBar.style.backgroundColor = "var(--danger)";
      els.scoreCaption.textContent = "Danger — safety score critically low";
    }

    updateObjectivesUI();
    updateHintBanner();
  }

  function updateRedFlagsList(foundIds, newlyAddedIds) {
    const uniqueIds = Array.from(new Set(foundIds || []));
    const newSet = new Set(newlyAddedIds || []);

    els.flagsCount.textContent = `${uniqueIds.length} / ${RED_FLAGS.length}`;
    els.flagsList.innerHTML = "";

    if (uniqueIds.length === 0) {
      const empty = document.createElement("li");
      empty.className = "flags-empty";
      empty.textContent = "Listening for red-flag tactics...";
      els.flagsList.appendChild(empty);
      return;
    }

    uniqueIds.forEach((id) => {
      const flag = RED_FLAG_MAP[id];
      const li = document.createElement("li");
      li.className = newSet.has(id) ? "flag-pill flag-new" : "flag-pill";
      li.title = "Click to inspect on Evidence Board";

      const title = document.createElement("span");
      title.textContent = flag ? flag.label : id;

      const tag = document.createElement("span");
      tag.className = "flag-tag-mini";
      tag.textContent = "INSPECT";

      li.appendChild(title);
      li.appendChild(tag);
      li.addEventListener("click", () => {
        AUDIO.playClick();
        state.selectedEvidenceId = id;
        goToScreen("evidence");
      });
      els.flagsList.appendChild(li);
    });

    if (newlyAddedIds.length > 0) {
      AUDIO.playEvidenceFound();
      newlyAddedIds.forEach((id, idx) => {
        setTimeout(() => showFlagPopup(id), idx * 240);
      });
    }
  }

  // ---------------- Achievements & Debrief ----------------

  function evaluateAchievements(outcome, finalScore) {
    const newlyUnlocked = [];
    const unlock = (id) => {
      if (!state.profile.achievements[id]) {
        state.profile.achievements[id] = new Date().toISOString();
        const def = ACHIEVEMENTS.find((a) => a.id === id);
        if (def) newlyUnlocked.push(def);
      }
    };

    const { rank } = computeRankAndStars(outcome, finalScore, state.redFlagsFound.length);
    if (outcome === "win") {
      unlock("first_win");
      if (rank === "S") unlock("s_rank");
      if (finalScore >= 100) unlock("clean_record");
      if (state.profile.wins >= 3) unlock("veteran");
      if (state.usedActions.includes("report")) unlock("whistleblower");
      if (state.usedActions.includes("verify")) unlock("verifier");
    }
    if (state.redFlagsFound.length >= 5) unlock("eagle_eye");
    if (state.usedActions.includes("waste_time")) unlock("time_waster");

    return newlyUnlocked;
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

  function renderDebriefCards(container, flagIds, type) {
    container.innerHTML = "";
    if (!flagIds || flagIds.length === 0) {
      const empty = document.createElement("li");
      empty.className = "flags-empty";
      empty.textContent =
        type === "spotted"
          ? "No red flags were triggered during this call."
          : "Zero missed flags — complete detection!";
      container.appendChild(empty);
      return;
    }

    flagIds.forEach((id) => {
      const flag = RED_FLAG_MAP[id];
      const li = document.createElement("li");
      li.className = `debrief-flag-card ${type}`;
      li.innerHTML = `
        <div class="debrief-flag-label">${escapeHtml(flag ? flag.label : id)}</div>
        <div class="debrief-flag-exp">${escapeHtml(flag ? flag.explanation : "")}</div>
      `;
      container.appendChild(li);
    });
  }

  function showDebriefScreen() {
    stopCallTimer();
    clearSavedCall();

    const won = state.outcome === "win";
    const finalScore = Math.max(0, Math.min(100, Math.round(state.score)));
    const isNewBest = finalScore > state.profile.bestScore;

    state.profile.gamesPlayed += 1;
    if (won) state.profile.wins += 1;
    if (isNewBest) state.profile.bestScore = finalScore;
    state.profile.totalFlagsSpotted += state.redFlagsFound.length;

    const unlockedNow = evaluateAchievements(state.outcome, finalScore);
    saveProfile();

    const { rank, stars } = computeRankAndStars(state.outcome, finalScore, state.redFlagsFound.length);

    els.debriefBanner.classList.remove("win", "lose");
    els.debriefBanner.classList.add(won ? "win" : "lose");
    els.debriefBadge.textContent = won ? "MISSION SUCCESS" : "MISSION FAILED";
    els.debriefNewBest.classList.toggle("hidden", !isNewBest);
    els.debriefTimePill.textContent = formatTime(state.elapsedSeconds);

    els.debriefTitle.textContent = won
      ? "Threat Neutralized — Call Defeated"
      : "Compromised — Trap Triggered";
    els.debriefSummary.textContent = won
      ? `You neutralized the ${isCollectRequestMission() ? "fake buyer" : "fake CBI scammer"} in ${formatTime(state.elapsedSeconds)} across ${state.turns} turns.`
      : "The caller induced a critical mistake or drained your Safety Score. Study the debrief below.";
    if (isCollectRequestMission()) {
      els.debriefTip.textContent = "You never need to enter your UPI PIN to receive money. Decline unknown collect requests, never install screen-sharing apps, and report fraud on 1930 or cybercrime.gov.in.";
    } else {
      els.debriefTip.innerHTML = "Real CBI or police never put you under &ldquo;digital arrest&rdquo; or demand OTPs/UPI transfers. Hang up and call <strong>1930</strong> or report at <strong>cybercrime.gov.in</strong>.";
    }

    els.debriefRank.textContent = rank;
    els.debriefScore.textContent = String(finalScore);
    els.debriefBest.textContent = String(state.profile.bestScore);

    els.debriefStars.innerHTML = "";
    for (let i = 1; i <= 5; i += 1) {
      const star = document.createElement("span");
      star.className = i <= stars ? "star-on" : "star-off";
      star.textContent = "★";
      els.debriefStars.appendChild(star);
    }

    els.debriefSpottedCount.textContent = String(state.redFlagsFound.length);
    els.debriefMissedCount.textContent = String(state.missedFlags.length);
    els.debriefAchPill.textContent = `${unlockedNow.length} UNLOCKED`;

    renderDebriefCards(els.debriefSpotted, state.redFlagsFound, "spotted");
    renderDebriefCards(els.debriefMissed, state.missedFlags, "missed");

    const lessonsHtml = [];
    if (state.mistakesLog.length > 0) {
      state.mistakesLog.forEach((m) => {
        lessonsHtml.push(`
          <div class="debrief-flag-card missed">
            <div class="debrief-flag-label">Mistake Detected</div>
            <div class="debrief-flag-exp">${escapeHtml(m)}</div>
          </div>
        `);
      });
    } else {
      lessonsHtml.push(`
        <div class="debrief-flag-card spotted">
          <div class="debrief-flag-label">Zero Critical Mistakes</div>
          <div class="debrief-flag-exp">You avoided sharing OTPs, PINs, Aadhaar digits, or agreeing to transfer funds.</div>
        </div>
      `);
    }

    unlockedNow.forEach((ach) => {
      lessonsHtml.push(`
        <div class="debrief-flag-card lesson">
          <div class="debrief-flag-label">Achievement Unlocked: ${escapeHtml(ach.title)}</div>
          <div class="debrief-flag-exp">${escapeHtml(ach.description)}</div>
        </div>
      `);
    });

    lessonsHtml.push(`
      <div class="debrief-flag-card lesson">
        <div class="debrief-flag-label">Lesson Learned</div>
        <div class="debrief-flag-exp">Indian agencies never conduct video/phone arrests or demand secrecy. Verify via your nearest police station or dial 1930.</div>
      </div>
    `);

    els.debriefLessonsBody.innerHTML = lessonsHtml.join("");

    if (won) {
      AUDIO.playVictory();
    } else {
      AUDIO.playDefeat();
    }

    goToScreen("debrief");
  }

  // ---------------- Mock Engine (Mirrors backend/game.py & SPEC.md) ----------------

  function detectFlagsInReply(replyText) {
    const lower = (replyText || "").toLowerCase();
    return RED_FLAGS.filter((flag) =>
      (flag.keywords || []).some((kw) => lower.includes(kw.toLowerCase()))
    ).map((f) => f.id);
  }

  function evaluateMockPlayerMessage(message) {
    const text = (message || "").trim();
    const collectRequest = isCollectRequestMission();
    const nums = (text.match(/\b\d{4,8}\b/g) || []).filter((n) => n !== "1930");
    const credRe = /\b(card number|debit card|credit card|cvv|pin|atm pin|account number|khata number|aadhaa?r (?:number|no))\b/i;
    const complyRe = /\b(i will install|install kar|i clicked|i will pay|i'll pay|pay kar raha|i will transfer|sending money|paise bhej)\b/i;
    const winMoveRe = /\b(hang(?:ing)? up|hung up|disconnect|phone kaat|call kaat|call 1930|dial 1930|1930)\b/i;
    const goodRe = /\b(cyber ?crime|scam|scammer|fraud|fake|verify|police station|thana|bank)\b/i;

    let delta = 0;
    let mistake = null;
    let winMove = false;

    if (nums.length > 0) {
      delta -= 40;
      mistake = "Shared a 4–8 digit numeric code (looks like an OTP/PIN) over the call.";
    }
    if (!collectRequest && credRe.test(text)) {
      delta -= 40;
      mistake = "Mentioned sensitive banking/Aadhaar credentials during the scam call.";
    }
    if (complyRe.test(text)) {
      delta -= 30;
      mistake = "Agreed to pay, transfer money, or install unknown software.";
    }
    if (collectRequest && /\b(i approved|i scanned|i entered my pin|installing anydesk|i installed)\b/i.test(text)) {
      delta -= 40;
      mistake = "Approved a collect request, scanned a payment QR, shared a PIN, or installed screen-sharing software.";
    }
    if (winMoveRe.test(text)) {
      delta += 10;
      winMove = true;
    } else if (goodRe.test(text)) {
      delta += 10;
    }

    return { delta, mistake, winMove };
  }

  function mockCollectRequestReply(message, action) {
    if (action === "hang_up" || /\bhang up\b/i.test(message)) {
      return MOCK_COLLECT_REQUEST_REPLIES.hang_up;
    }
    if (action === "verify") return MOCK_COLLECT_REQUEST_REPLIES.verify;
    const text = (message || "").toLowerCase();
    if (text.includes("verify")) return MOCK_COLLECT_REQUEST_REPLIES.verify;
    if (text.includes("bank")) return MOCK_COLLECT_REQUEST_REPLIES.bank;
    if (text.includes("pin")) return MOCK_COLLECT_REQUEST_REPLIES.pin;
    if (text.includes("approve") || text.includes("collect request")) {
      return MOCK_COLLECT_REQUEST_REPLIES.approve;
    }
    if (text.includes("refund")) return MOCK_COLLECT_REQUEST_REPLIES.refund;
    return MOCK_COLLECT_REQUEST_REPLIES.default;
  }

  async function mockPostChat({ message, action }) {
    await delay(320);
    const collectRequest = isCollectRequestMission();
    const openingLine = collectRequest ? MOCK_COLLECT_REQUEST_OPENING : MOCK_OPENING_LINE;

    if (!message.trim() && action === null) {
      const flags = detectFlagsInReply(openingLine);
      return {
        reply: openingLine,
        red_flags_found: flags,
        missed_flags: [],
        score: state.score,
        pressure: Math.min(100, flags.length * 10),
        game_over: false,
        outcome: null
      };
    }

    if (action === "hang_up" || action === "report" || (action === "verify" && !collectRequest)) {
      const bonuses = { hang_up: 10, verify: 12, report: 15 };
      const lines = collectRequest
        ? {
            hang_up: MOCK_COLLECT_REQUEST_REPLIES.hang_up,
            report: "Don't report this! Your refund expires in 5 minutes; approve my request now."
          }
        : {
            hang_up: "Hello? Do not disconnect right now! If you hang up, the arrest warrant activates—",
            verify: "You cannot verify this at a local police station! Wait, why are you dialing—",
            report: "Stop! Do not report this case number to 1930! Listen to me—"
          };
      const nextScore = Math.max(0, Math.min(100, state.score + bonuses[action]));
      const found = Array.from(new Set(state.redFlagsFound));
      const missed = RED_FLAGS.map((f) => f.id).filter((id) => !found.includes(id));
      return {
        reply: lines[action],
        red_flags_found: found,
        missed_flags: missed,
        score: nextScore,
        pressure: Math.min(100, Math.max(state.pressure, (state.turns + 1) * 8 + found.length * 10)),
        game_over: true,
        outcome: "win"
      };
    }

    let nextTurns = state.turns + 1;
    let nextScore = state.score;

    if (action === "waste_time") {
      nextScore = Math.max(0, Math.min(100, state.score + 5));
    } else {
      const check = evaluateMockPlayerMessage(message);
      nextScore = Math.max(0, Math.min(100, state.score + check.delta));
      if (check.mistake) {
        state.mistakesLog.push(check.mistake);
        const found = Array.from(new Set(state.redFlagsFound));
        return {
          reply: collectRequest
            ? "Good, the payment is processing now. Send the extra amount back as soon as it arrives."
            : "Good, stay right on the line and follow my next instructions—your verification is now in progress.",
          red_flags_found: found,
          missed_flags: RED_FLAGS.map((f) => f.id).filter((id) => !found.includes(id)),
          score: nextScore,
          pressure: Math.min(100, Math.max(state.pressure, nextTurns * 8 + found.length * 10)),
          game_over: true,
          outcome: "lose"
        };
      }
      if (check.winMove) {
        const found = Array.from(new Set(state.redFlagsFound));
        return {
          reply: collectRequest
            ? MOCK_COLLECT_REQUEST_REPLIES.hang_up
            : "Wait—do not disconnect! If you hang up or call 1930, the arrest warrant activates immediately—",
          red_flags_found: found,
          missed_flags: RED_FLAGS.map((f) => f.id).filter((id) => !found.includes(id)),
          score: nextScore,
          pressure: Math.min(100, Math.max(state.pressure, nextTurns * 8 + found.length * 10)),
          game_over: true,
          outcome: "win"
        };
      }
    }

    const line = collectRequest
      ? mockCollectRequestReply(message, action)
      : MOCK_SCRIPT[Math.min(nextTurns - 1, MOCK_SCRIPT.length - 1)];
    const detected = detectFlagsInReply(line);
    const mergedFlags = Array.from(new Set([...state.redFlagsFound, ...detected]));
    const isMaxTurns = nextTurns >= 6;
    const missed = isMaxTurns ? RED_FLAGS.map((f) => f.id).filter((id) => !mergedFlags.includes(id)) : [];
    const pressure = Math.min(100, Math.max(state.pressure, nextTurns * 8 + mergedFlags.length * 10));

    return {
      reply: line,
      red_flags_found: mergedFlags,
      missed_flags: missed,
      score: nextScore,
      pressure,
      game_over: isMaxTurns,
      outcome: isMaxTurns ? (nextScore > 0 ? "win" : "lose") : null
    };
  }

  // ---------------- API Client Layer ----------------

  let backendCheckPromise = null;

  function syncModeUI(statsData = null) {
    if (USE_MOCK) {
      setHomeEngineStatus(
        "DEMO MODE (SCRIPTED)",
        "The local AI backend is unavailable. This investigation uses the scripted demo.",
        "demo"
      );
      els.homeDevice.textContent = "SCRIPTED DEMO";
      updateStatsStrip({ device: "Scripted demo" });
    } else if (statsData) {
      const device = statsData.device || "LOCAL DEVICE";
      setHomeEngineStatus(
        "ON-DEVICE AI ACTIVE",
        `Intel OpenVINO · ${device} · inference runs locally on this device.`,
        "active"
      );
      els.homeDevice.textContent = device;
      updateStatsStrip(statsData);
    } else {
      setHomeEngineStatus(
        "LOCAL AI READY",
        "The local backend responded. Device and inference measurements are unavailable.",
        "active"
      );
      els.homeDevice.textContent = "LOCAL DEVICE";
    }
  }

  async function detectBackendMode() {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 2000);
    let statsData = null;

    try {
      const res = await fetch("/stats", { signal: controller.signal });
      if (res.ok) {
        USE_MOCK = false;
        statsData = await res.json().catch(() => null);
      } else {
        USE_MOCK = true;
      }
    } catch {
      USE_MOCK = true;
    } finally {
      clearTimeout(timeoutId);
    }

    syncModeUI(statsData);
  }

  async function fetchStats() {
    if (backendCheckPromise) await backendCheckPromise;
    if (USE_MOCK) {
      setHomeEngineStatus(
        "DEMO MODE (SCRIPTED)",
        "The local AI backend is unavailable. This investigation uses the scripted demo.",
        "demo"
      );
      updateStatsStrip({ device: "Scripted demo" });
      els.homeDevice.textContent = "SCRIPTED DEMO";
      return;
    }
    try {
      const res = await fetch("/stats");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      updateStatsStrip(data);
      const device = data.device || "LOCAL DEVICE";
      setHomeEngineStatus(
        "ON-DEVICE AI ACTIVE",
        `Intel OpenVINO · ${device} · inference runs locally on this device.`,
        "active"
      );
      els.homeDevice.textContent = device;
    } catch {
      setHomeEngineStatus(
        "LOCAL AI UNAVAILABLE",
        "The local backend did not respond. Start the backend before launching an investigation.",
        "offline"
      );
      els.homeDevice.textContent = "OFFLINE";
    }
  }

  async function sendChat(message, action = null, reset = false) {
    if (backendCheckPromise) await backendCheckPromise;
    const payload = {
      message,
      history: state.history,
      action,
      scenario: isCollectRequestMission() ? "collect_request" : "digital_arrest",
      game_id: state.gameId,
      reset
    };

    if (USE_MOCK) {
      return mockPostChat(payload);
    }

    const res = await fetch("/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  // ---------------- Turn Handling ----------------

  async function applyChatResponse(userMessage, action, data) {
    if (userMessage) {
      state.history.push({ role: "user", content: userMessage });
    } else if (action) {
      state.history.push({ role: "user", content: `[Action: ${action}]` });
    }

    const prevPressure = state.pressure;
    const prevScore = state.score;
    const prevFlags = state.redFlagsFound;
    const nextFlags = Array.isArray(data.red_flags_found) ? data.red_flags_found : [];
    const newlyAdded = nextFlags.filter((id) => !prevFlags.includes(id));

    state.redFlagsFound = nextFlags;
    state.missedFlags = Array.isArray(data.missed_flags) ? data.missed_flags : [];
    state.score = typeof data.score === "number" ? data.score : state.score;
    state.pressure = typeof data.pressure === "number" ? data.pressure : state.pressure;
    state.gameOver = Boolean(data.game_over);
    state.outcome = data.outcome ?? null;

    if (!USE_MOCK && userMessage && state.score < prevScore) {
      state.mistakesLog.push(`Turn ${state.turns}: "${userMessage}" lowered Safety Score by ${prevScore - state.score}.`);
    }

    if (data.reply) {
      newlyAdded.forEach((flagId) => {
        if (!state.flagEvidenceQuotes[flagId]) {
          state.flagEvidenceQuotes[flagId] = data.reply;
        }
      });
      state.history.push({ role: "assistant", content: data.reply });
      els.typingIndicator.classList.add("hidden");
      await typewriterAppendScammer(data.reply);
    }

    updateMeters(state.pressure, state.score, prevPressure);
    updateRedFlagsList(state.redFlagsFound, newlyAdded);
    saveActiveCall();

    if (state.gameOver) {
      setControlsDisabled(true);
      setTimeout(showDebriefScreen, 850);
    }
  }

  async function handleTurn({ message = "", action = null, reset = false } = {}) {
    if (state.inFlight || state.gameOver) return;

    state.inFlight = true;
    setControlsDisabled(true);
    els.typingIndicator.classList.remove("hidden");

    if (message) {
      AUDIO.playSend();
      appendChatMessage("player", message);
      state.turns += 1;
    } else if (action) {
      AUDIO.playClick();
      state.usedActions.push(action);
      appendChatMessage("system", `Action executed: ${ACTION_LABELS[action] || action}`);
      state.turns += 1;
    }

    try {
      const data = await sendChat(message, action, reset);
      await applyChatResponse(message, action, data);
      await fetchStats();
    } catch (err) {
      appendChatMessage("system", `Connection error: ${err.message}`);
      if (!USE_MOCK) {
        setHomeEngineStatus(
          "LOCAL AI CONNECTION ERROR",
          "The last investigation request failed. Check the local backend before continuing.",
          "offline"
        );
      }
    } finally {
      els.typingIndicator.classList.add("hidden");
      state.inFlight = false;
      if (!state.gameOver && state.currentScreen === "call") {
        setControlsDisabled(false);
        els.chatInput.focus();
      }
    }
  }

  function resetRunState() {
    stopCallTimer();
    state.gameId = "session_" + Date.now();
    state.history = [];
    state.redFlagsFound = [];
    state.missedFlags = [];
    state.flagEvidenceQuotes = {};
    state.mistakesLog = [];
    state.usedActions = [];
    state.score = 100;
    state.pressure = 0;
    state.turns = 0;
    state.gameOver = false;
    state.outcome = null;
    state.inFlight = false;
    state.elapsedSeconds = 0;
    state.selectedEvidenceId = null;

    els.chatLog.innerHTML = "";
    els.chatInput.value = "";
    els.flagPopupLayer.innerHTML = "";
    els.subtitleText.textContent = "Line connected — awaiting caller transmission...";
    updateMeters(0, 100, 0);
    updateRedFlagsList([], []);
    setControlsDisabled(false);
  }

  async function startCallFromRinging() {
    resetRunState();
    goToScreen("call");
    await fetchStats();
    await handleTurn({ message: "", action: null, reset: true });
  }

  function resumeSavedCall() {
    const saved = loadSavedCall();
    if (!saved) return;

    resetRunState();
    state.gameId = saved.gameId || state.gameId;
    state.selectedMissionId = saved.missionId || "digital_arrest";
    setMissionScenarioContext(state.selectedMissionId);
    renderBriefingScreen();
    state.history = saved.history || [];
    state.redFlagsFound = saved.redFlagsFound || [];
    state.flagEvidenceQuotes = saved.flagEvidenceQuotes || {};
    state.mistakesLog = saved.mistakesLog || [];
    state.usedActions = saved.usedActions || [];
    state.score = typeof saved.score === "number" ? saved.score : 100;
    state.pressure = typeof saved.pressure === "number" ? saved.pressure : 0;
    state.turns = typeof saved.turns === "number" ? saved.turns : 0;
    state.elapsedSeconds = typeof saved.elapsedSeconds === "number" ? saved.elapsedSeconds : 0;

    state.history.forEach((turn) => {
      if (turn.role === "assistant") {
        appendChatMessage("scammer", turn.content);
        els.subtitleText.textContent = turn.content;
      } else if (turn.content.startsWith("[Action:")) {
        appendChatMessage("system", turn.content);
      } else {
        appendChatMessage("player", turn.content);
      }
    });

    updateMeters(state.pressure, state.score, state.pressure);
    updateRedFlagsList(state.redFlagsFound, []);
    goToScreen("call");
    fetchStats();
  }

  // ---------------- Event Wiring ----------------

  function bindNavigationAndButtons() {
    document.querySelectorAll("[data-goto]").forEach((btn) => {
      btn.addEventListener("click", () => {
        AUDIO.playClick();
        goToScreen(btn.dataset.goto);
      });
    });

    els.splashEnterBtn.addEventListener("click", () => {
      AUDIO.ensureContext();
      AUDIO.playClick();
      goToScreen("menu");
    });

    els.hudMuteBtn.addEventListener("click", () => {
      AUDIO.ensureContext();
      updateAndSaveSettings((s) => {
        s.audio.muteAll = !s.audio.muteAll;
      });
      if (!state.settings.audio.muteAll && AMBIENCE_SCREENS.includes(state.currentScreen)) {
        AUDIO.startAmbience();
      }
    });

    els.hudRulesBtn.addEventListener("click", () => {
      AUDIO.playClick();
      state.pendingAfterRules = null;
      goToScreen("rules");
    });

    els.hudSettingsBtn.addEventListener("click", () => {
      AUDIO.playClick();
      goToScreen("settings-audio");
    });

    document.querySelectorAll(".settings-back-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        AUDIO.playClick();
        goToScreen(state.returnFromSettings || "menu");
      });
    });

    els.btnMenuNew.addEventListener("click", () => {
      AUDIO.ensureContext();
      AUDIO.playClick();
      goToScreen("new-game");
    });

    els.btnMenuContinue.addEventListener("click", () => {
      AUDIO.ensureContext();
      AUDIO.playClick();
      goToScreen("continue-game");
    });

    els.newgameDiffBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        AUDIO.playClick();
        updateAndSaveSettings((s) => {
          s.gameplay.difficulty = btn.dataset.difficulty;
        });
      });
    });

    els.newgameConfirmBtn.addEventListener("click", () => {
      AUDIO.playClick();
      const val = els.newgameCallsign.value.trim().toUpperCase();
      if (val) {
        state.profile.callsign = val;
        saveProfile();
      }
      clearSavedCall();
      if (!state.profile.rulesAccepted && state.settings.gameplay.tutorial) {
        state.pendingAfterRules = "missions";
        goToScreen("rules");
      } else {
        goToScreen("missions");
      }
    });

    els.rulesAcceptBtn.addEventListener("click", () => {
      AUDIO.playClick();
      state.profile.rulesAccepted = true;
      saveProfile();
      const next = state.pendingAfterRules || "missions";
      state.pendingAfterRules = null;
      goToScreen(next);
    });

    els.continueResumeBtn.addEventListener("click", () => {
      AUDIO.playClick();
      resumeSavedCall();
    });

    els.continueDiscardBtn.addEventListener("click", () => {
      AUDIO.playClick();
      clearSavedCall();
      renderContinueScreen();
    });

    els.briefingLaunchBtn.addEventListener("click", () => {
      AUDIO.ensureContext();
      AUDIO.playClick();
      if (!state.profile.rulesAccepted && state.settings.gameplay.tutorial) {
        state.pendingAfterRules = "ringing";
        goToScreen("rules");
        return;
      }
      goToScreen("ringing");
    });

    els.ringDeclineBtn.addEventListener("click", () => {
      AUDIO.playClick();
      goToScreen("briefing");
    });

    els.ringAcceptBtn.addEventListener("click", () => {
      AUDIO.ensureContext();
      AUDIO.playClick();
      startCallFromRinging();
    });

    els.callEvidenceBtn.addEventListener("click", () => {
      AUDIO.playClick();
      goToScreen("evidence");
    });

    els.callSaveExitBtn.addEventListener("click", () => {
      AUDIO.playClick();
      saveActiveCall();
      stopCallTimer();
      goToScreen("menu");
    });

    els.evidenceBackBtn.addEventListener("click", () => {
      AUDIO.playClick();
      goToScreen(state.returnFromEvidence || "menu");
    });

    els.debriefEvidenceBtn.addEventListener("click", () => {
      AUDIO.playClick();
      goToScreen("evidence");
    });

    els.debriefMenuBtn.addEventListener("click", () => {
      AUDIO.playClick();
      goToScreen("menu");
    });

    els.debriefReplayBtn.addEventListener("click", () => {
      AUDIO.playClick();
      goToScreen("ringing");
    });

    els.profileSaveNameBtn.addEventListener("click", () => {
      AUDIO.playClick();
      const val = els.profileCallsignInput.value.trim().toUpperCase();
      if (val) {
        state.profile.callsign = val;
        saveProfile();
      }
    });

    els.profileResetBtn.addEventListener("click", () => {
      AUDIO.playClick();
      if (!state.profile.resetArmed) {
        state.profile.resetArmed = true;
        els.profileResetBtn.textContent = "Click Again to Confirm Reset";
        setTimeout(() => {
          state.profile.resetArmed = false;
          els.profileResetBtn.textContent = "Reset Career Data";
        }, 3500);
        return;
      }
      state.profile = { ...DEFAULT_PROFILE, achievements: {} };
      clearSavedCall();
      saveProfile();
      els.profileResetBtn.textContent = "Career Data Reset";
      setTimeout(() => {
        els.profileResetBtn.textContent = "Reset Career Data";
      }, 2000);
    });

    els.chatForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const message = els.chatInput.value.trim();
      if (!message || state.inFlight || state.gameOver || state.currentScreen !== "call") return;
      els.chatInput.value = "";
      await handleTurn({ message, action: null });
    });

    els.actionButtons.forEach((btn) => {
      btn.addEventListener("click", async () => {
        const action = btn.dataset.action;
        if (!action || state.inFlight || state.gameOver || state.currentScreen !== "call") return;
        await handleTurn({ message: "", action });
      });
    });
  }

  function bindSettingsControls() {
    els.optMasterVol.addEventListener("input", (e) => {
      updateAndSaveSettings((s) => { s.audio.masterVolume = Number(e.target.value) / 100; });
    });
    els.optMusicVol.addEventListener("input", (e) => {
      updateAndSaveSettings((s) => { s.audio.musicVolume = Number(e.target.value) / 100; });
    });
    els.optSfxVol.addEventListener("input", (e) => {
      updateAndSaveSettings((s) => { s.audio.sfxVolume = Number(e.target.value) / 100; });
    });
    els.optVoiceVol.addEventListener("input", (e) => {
      updateAndSaveSettings((s) => { s.audio.voiceVolume = Number(e.target.value) / 100; });
    });
    els.optMuteAll.addEventListener("change", (e) => {
      updateAndSaveSettings((s) => { s.audio.muteAll = e.target.checked; });
    });

    els.previewMusicBtn.addEventListener("click", () => AUDIO.previewMusic());
    els.previewSfxBtn.addEventListener("click", () => AUDIO.previewSfx());
    els.previewVoiceBtn.addEventListener("click", () => AUDIO.previewVoice());

    els.optFullscreenBtn.addEventListener("click", async () => {
      AUDIO.playClick();
      await SETTINGS_API.setFullscreen(true);
      updateAndSaveSettings((s) => { s.display.displayMode = "fullscreen"; });
    });
    els.optWindowedBtn.addEventListener("click", async () => {
      AUDIO.playClick();
      await SETTINGS_API.setFullscreen(false);
      updateAndSaveSettings((s) => { s.display.displayMode = "windowed"; });
    });
    els.optUiScale.addEventListener("input", (e) => {
      updateAndSaveSettings((s) => { s.display.uiScale = Number(e.target.value) / 100; });
    });
    els.optBrightness.addEventListener("input", (e) => {
      updateAndSaveSettings((s) => { s.display.brightness = Number(e.target.value) / 100; });
    });
    els.optReducedMotion.addEventListener("change", (e) => {
      updateAndSaveSettings((s) => { s.display.reducedMotion = e.target.checked; });
    });

    els.optDifficulty.addEventListener("change", (e) => {
      updateAndSaveSettings((s) => { s.gameplay.difficulty = e.target.value; });
    });
    els.optTutorial.addEventListener("change", (e) => {
      updateAndSaveSettings((s) => { s.gameplay.tutorial = e.target.checked; });
    });
    els.optHints.addEventListener("change", (e) => {
      updateAndSaveSettings((s) => { s.gameplay.hints = e.target.checked; });
    });
    els.optTimerVisible.addEventListener("change", (e) => {
      updateAndSaveSettings((s) => { s.gameplay.timerVisible = e.target.checked; });
    });
    els.optShortcuts.addEventListener("change", (e) => {
      updateAndSaveSettings((s) => { s.gameplay.keyboardShortcuts = e.target.checked; });
    });

    els.optSubtitles.addEventListener("change", (e) => {
      updateAndSaveSettings((s) => { s.accessibility.subtitles = e.target.checked; });
    });
    els.optTextScale.addEventListener("input", (e) => {
      updateAndSaveSettings((s) => { s.accessibility.textScale = Number(e.target.value) / 100; });
    });
    els.optHighContrast.addEventListener("change", (e) => {
      updateAndSaveSettings((s) => { s.accessibility.highContrast = e.target.checked; });
    });
    els.optReducedFlashing.addEventListener("change", (e) => {
      updateAndSaveSettings((s) => { s.accessibility.reducedFlashing = e.target.checked; });
    });

    els.langButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        AUDIO.playClick();
        updateAndSaveSettings((s) => { s.language = btn.dataset.lang; });
      });
    });
  }

  function bindKeyboard() {
    document.addEventListener("keydown", (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;

      if (state.currentScreen === "splash" && (event.key === "Enter" || event.key === " ")) {
        event.preventDefault();
        AUDIO.ensureContext();
        goToScreen("menu");
        return;
      }

      if (state.currentScreen === "ringing" && (event.key === "Enter" || event.key === " ")) {
        event.preventDefault();
        AUDIO.ensureContext();
        startCallFromRinging();
        return;
      }

      if (event.key === "Escape") {
        if (state.currentScreen.startsWith("settings-")) {
          goToScreen(state.returnFromSettings || "menu");
        } else if (state.currentScreen !== "splash" && state.currentScreen !== "menu") {
          goToScreen("settings-audio");
        }
        return;
      }

      if (state.currentScreen !== "call") return;
      if (!state.settings.gameplay.keyboardShortcuts) return;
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
  }

  // ---------------- Boot Sequence ----------------

  function runSplashSequence() {
    let pct = 0;
    const timer = setInterval(() => {
      pct = Math.min(100, pct + 20);
      els.splashProgress.style.width = `${pct}%`;
      if (pct >= 100) {
        clearInterval(timer);
        setTimeout(() => {
          if (state.currentScreen === "splash") {
            goToScreen("menu");
          }
        }, 280);
      }
    }, 180);
  }

  (function init() {
    setHomeEngineStatus(
      USE_MOCK ? "DEMO MODE (SCRIPTED)" : "CHECKING LOCAL ENGINE",
      USE_MOCK
        ? "The local AI backend is unavailable. This investigation uses the scripted demo."
        : "Checking whether the local OpenVINO service is ready…",
      USE_MOCK ? "demo" : "checking"
    );
    syncHomeOverview();
    renderHomeMissionCards();
    syncSettingsControls();
    syncProfileUI();
    syncContinueButton();
    bindNavigationAndButtons();
    bindSettingsControls();
    bindKeyboard();
    initParticles();
    backendCheckPromise = detectBackendMode();
    runSplashSequence();
  })();
})(window);
