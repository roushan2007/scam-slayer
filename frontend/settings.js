(function (global) {
  "use strict";

  const SETTINGS_KEY = "scam_slayer_settings_v1";

  const DEFAULT_SETTINGS = {
    audio: {
      masterVolume: 0.8,
      musicVolume: 0.45,
      sfxVolume: 0.85,
      voiceVolume: 0.75,
      muteAll: false
    },
    display: {
      displayMode: "windowed", // "windowed" | "fullscreen"
      uiScale: 1.0,
      brightness: 1.0,
      reducedMotion: false
    },
    gameplay: {
      difficulty: "standard", // "recruit" | "standard" | "hardcore"
      tutorial: true,
      hints: true,
      timerVisible: true,
      keyboardShortcuts: true
    },
    accessibility: {
      subtitles: true,
      textScale: 1.0,
      highContrast: false,
      reducedFlashing: false
    },
    language: "en"
  };

  function cloneDefaults() {
    return JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  }

  function mergeSettings(raw) {
    const base = cloneDefaults();
    if (!raw || typeof raw !== "object") return base;

    const numericRanges = {
      "audio.masterVolume": [0, 1],
      "audio.musicVolume": [0, 1],
      "audio.sfxVolume": [0, 1],
      "audio.voiceVolume": [0, 1],
      "display.uiScale": [0.85, 1.15],
      "display.brightness": [0.7, 1.2],
      "accessibility.textScale": [0.9, 1.25]
    };

    ["audio", "display", "gameplay", "accessibility"].forEach((section) => {
      if (raw[section] && typeof raw[section] === "object") {
        Object.keys(base[section]).forEach((key) => {
          const value = raw[section][key];
          if (typeof value !== typeof base[section][key]) return;

          const range = numericRanges[`${section}.${key}`];
          if (range && (!Number.isFinite(value) || value < range[0] || value > range[1])) {
            return;
          }
          if (
            section === "display" &&
            key === "displayMode" &&
            !["windowed", "fullscreen"].includes(value)
          ) {
            return;
          }
          if (
            section === "gameplay" &&
            key === "difficulty" &&
            !["recruit", "standard", "hardcore"].includes(value)
          ) {
            return;
          }

          base[section][key] = value;
        });
      }
    });

    if (raw.language === "en" || raw.language === "hi") {
      base.language = raw.language;
    }

    return base;
  }

  function loadSettings() {
    try {
      const stored = localStorage.getItem(SETTINGS_KEY);
      if (!stored) return cloneDefaults();
      return mergeSettings(JSON.parse(stored));
    } catch {
      return cloneDefaults();
    }
  }

  function saveSettings(settings) {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage quota / privacy mode failures
    }
  }

  function applySettingsToDOM(settings) {
    const root = document.documentElement;
    const body = document.body;

    root.style.setProperty("--ui-scale", String(settings.display.uiScale));
    root.style.setProperty("--text-scale", String(settings.accessibility.textScale));
    root.style.setProperty("--brightness", String(settings.display.brightness));

    body.classList.toggle("reduced-motion", Boolean(settings.display.reducedMotion));
    body.classList.toggle("high-contrast", Boolean(settings.accessibility.highContrast));
    body.classList.toggle("reduced-flashing", Boolean(settings.accessibility.reducedFlashing));
    body.classList.toggle("hide-timer", !settings.gameplay.timerVisible);
    body.classList.toggle("hide-shortcuts", !settings.gameplay.keyboardShortcuts);
    body.classList.toggle("hide-subtitles", !settings.accessibility.subtitles);
  }

  async function setFullscreen(enabled) {
    try {
      if (enabled && !document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      } else if (!enabled && document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen();
      }
      return true;
    } catch {
      return false;
    }
  }

  global.SCAM_SLAYER_SETTINGS = {
    DEFAULT_SETTINGS,
    loadSettings,
    saveSettings,
    applySettingsToDOM,
    setFullscreen,
    cloneDefaults
  };
})(window);
