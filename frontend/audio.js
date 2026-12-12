(function (global) {
  "use strict";

  const ASSET_URLS = {
    menu_ambience: "assets/audio/menu_ambience.wav",
    incoming_call: "assets/audio/incoming_call.wav",
    button_click: "assets/audio/button_click.wav",
    evidence_found: "assets/audio/evidence_found.wav",
    warning_alert: "assets/audio/warning_alert.wav",
    victory: "assets/audio/victory.wav",
    defeat: "assets/audio/defeat.wav"
  };

  class AudioEngine {
    constructor() {
      this.ctx = null;
      this.masterGain = null;
      this.musicGain = null;
      this.sfxGain = null;
      this.voiceGain = null;

      this.buffers = {};
      this.loadingPromise = null;
      this.ambienceSource = null;
      this.ambienceGeneration = 0;
      this.previewSources = new Set();
      this.ringInterval = null;
      this.isRinging = false;

      this.prefs = {
        masterVolume: 0.8,
        musicVolume: 0.45,
        sfxVolume: 0.85,
        voiceVolume: 0.75,
        muteAll: false
      };
    }

    ensureContext() {
      if (!this.ctx) {
        const AudioCtx = global.AudioContext || global.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();

        this.masterGain = this.ctx.createGain();
        this.musicGain = this.ctx.createGain();
        this.sfxGain = this.ctx.createGain();
        this.voiceGain = this.ctx.createGain();

        this.musicGain.connect(this.masterGain);
        this.sfxGain.connect(this.masterGain);
        this.voiceGain.connect(this.masterGain);
        this.masterGain.connect(this.ctx.destination);

        this.applyPreferences(this.prefs);
      }

      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }

      if (!this.loadingPromise) {
        this.loadingPromise = this.preloadAssets();
      }
      return this.ctx;
    }

    async preloadAssets() {
      if (!this.ctx) return;
      const entries = Object.entries(ASSET_URLS);
      await Promise.all(
        entries.map(async ([key, url]) => {
          try {
            const res = await fetch(url);
            if (!res.ok) return;
            const arr = await res.arrayBuffer();
            const decoded = await this.ctx.decodeAudioData(arr);
            this.buffers[key] = decoded;
          } catch {
            // Oscillator fallback remains active if offline fetch/decode is unavailable
          }
        })
      );
    }

    applyPreferences(audioPrefs) {
      if (!audioPrefs) return;
      this.prefs = { ...this.prefs, ...audioPrefs };
      if (!this.ctx) return;

      const now = this.ctx.currentTime;
      const masterVal = this.prefs.muteAll ? 0 : this.prefs.masterVolume;

      this.masterGain.gain.setTargetAtTime(masterVal, now, 0.02);
      this.musicGain.gain.setTargetAtTime(this.prefs.musicVolume, now, 0.02);
      this.sfxGain.gain.setTargetAtTime(this.prefs.sfxVolume, now, 0.02);
      this.voiceGain.gain.setTargetAtTime(this.prefs.voiceVolume, now, 0.02);

      if (this.prefs.muteAll) {
        this.stopAmbience();
        this.stopPreviews();
      }
    }

    playBuffer(name, bus = "sfx", { loop = false, rate = 1.0, gain = 1.0 } = {}) {
      const ctx = this.ensureContext();
      if (!ctx || this.prefs.muteAll) return null;

      const buffer = this.buffers[name];
      if (!buffer) return null;

      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = loop;
      src.playbackRate.value = rate;

      const localGain = ctx.createGain();
      localGain.gain.value = gain;

      const targetBus =
        bus === "music" ? this.musicGain : bus === "voice" ? this.voiceGain : this.sfxGain;
      src.connect(localGain);
      localGain.connect(targetBus);
      src.start();
      return src;
    }

    synthTone(
      freq,
      duration,
      { bus = "sfx", type = "sine", volume = 0.16, delaySec = 0, endFreq = null, preview = false } = {}
    ) {
      const ctx = this.ensureContext();
      if (!ctx || this.prefs.muteAll) return;

      const start = ctx.currentTime + delaySec;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(freq, start);
      if (endFreq !== null) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), start + duration);
      }

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(volume, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

      const targetBus =
        bus === "music" ? this.musicGain : bus === "voice" ? this.voiceGain : this.sfxGain;
      osc.connect(gain);
      gain.connect(targetBus);

      osc.start(start);
      osc.stop(start + duration + 0.02);
      if (preview) {
        this.previewSources.add(osc);
        osc.onended = () => this.previewSources.delete(osc);
      }
    }

    startAmbience() {
      if (this.prefs.muteAll || this.ambienceSource) return;
      const generation = ++this.ambienceGeneration;
      const ctx = this.ensureContext();
      if (!ctx) return;

      const tryPlay = () => {
        if (
          generation !== this.ambienceGeneration ||
          this.prefs.muteAll ||
          this.ambienceSource ||
          this.isRinging
        ) {
          return;
        }
        const src = this.playBuffer("menu_ambience", "music", { loop: true, gain: 0.75 });
        if (src) {
          this.ambienceSource = src;
          src.onended = () => {
            if (this.ambienceSource === src) this.ambienceSource = null;
          };
        }
      };

      if (this.buffers.menu_ambience) {
        tryPlay();
      } else if (this.loadingPromise) {
        this.loadingPromise.then(tryPlay);
      }
    }

    stopAmbience() {
      this.ambienceGeneration += 1;
      if (this.ambienceSource) {
        try {
          this.ambienceSource.stop();
        } catch {
          // Already stopped
        }
        this.ambienceSource = null;
      }
    }

    trackPreview(source) {
      if (!source) return null;
      this.previewSources.add(source);
      source.onended = () => this.previewSources.delete(source);
      return source;
    }

    stopPreviews() {
      this.previewSources.forEach((source) => {
        try {
          source.stop();
        } catch {
          // Preview already ended
        }
      });
      this.previewSources.clear();
    }

    playClick() {
      if (!this.playBuffer("button_click", "sfx", { gain: 0.7 })) {
        this.synthTone(740, 0.055, { bus: "sfx", type: "sine", volume: 0.12, endFreq: 520 });
      }
    }

    playSend() {
      this.synthTone(580, 0.06, { bus: "sfx", type: "triangle", volume: 0.14, endFreq: 860 });
    }

    playVoiceTick() {
      this.synthTone(300 + Math.random() * 110, 0.025, {
        bus: "voice",
        type: "square",
        volume: 0.045
      });
    }

    playEvidenceFound() {
      if (!this.playBuffer("evidence_found", "sfx", { gain: 0.9 })) {
        this.synthTone(660, 0.1, { bus: "sfx", type: "triangle", volume: 0.18 });
        this.synthTone(990, 0.18, { bus: "sfx", type: "triangle", volume: 0.2, delaySec: 0.08 });
      }
    }

    playWarningAlert() {
      if (!this.playBuffer("warning_alert", "sfx", { gain: 0.85 })) {
        this.synthTone(180, 0.15, { bus: "sfx", type: "sawtooth", volume: 0.15, endFreq: 120 });
        this.synthTone(150, 0.17, { bus: "sfx", type: "sawtooth", volume: 0.15, delaySec: 0.17, endFreq: 95 });
      }
    }

    playVictory() {
      if (!this.playBuffer("victory", "sfx", { gain: 0.9 })) {
        this.synthTone(523.25, 0.12, { bus: "sfx", type: "triangle", volume: 0.18, delaySec: 0 });
        this.synthTone(659.25, 0.12, { bus: "sfx", type: "triangle", volume: 0.18, delaySec: 0.11 });
        this.synthTone(783.99, 0.14, { bus: "sfx", type: "triangle", volume: 0.18, delaySec: 0.22 });
        this.synthTone(1046.5, 0.26, { bus: "sfx", type: "triangle", volume: 0.2, delaySec: 0.34 });
      }
    }

    playDefeat() {
      if (!this.playBuffer("defeat", "sfx", { gain: 0.9 })) {
        this.synthTone(320, 0.2, { bus: "sfx", type: "sawtooth", volume: 0.14, endFreq: 240 });
        this.synthTone(220, 0.3, { bus: "sfx", type: "sawtooth", volume: 0.15, delaySec: 0.2, endFreq: 130 });
      }
    }

    playRingOnce() {
      if (this.prefs.muteAll || !this.isRinging) return;
      if (!this.playBuffer("incoming_call", "sfx", { gain: 0.85 })) {
        this.synthTone(440, 0.34, { bus: "sfx", type: "sine", volume: 0.14, delaySec: 0 });
        this.synthTone(480, 0.34, { bus: "sfx", type: "sine", volume: 0.12, delaySec: 0 });
        this.synthTone(440, 0.34, { bus: "sfx", type: "sine", volume: 0.14, delaySec: 0.48 });
        this.synthTone(480, 0.34, { bus: "sfx", type: "sine", volume: 0.12, delaySec: 0.48 });
      }
    }

    startRingtone() {
      this.stopRingtone();
      this.stopAmbience();
      this.isRinging = true;
      this.playRingOnce();
      this.ringInterval = setInterval(() => {
        this.playRingOnce();
      }, 2400);
    }

    stopRingtone() {
      this.isRinging = false;
      if (this.ringInterval !== null) {
        clearInterval(this.ringInterval);
        this.ringInterval = null;
      }
    }

    previewMusic() {
      this.ensureContext();
      const source = this.playBuffer("menu_ambience", "music", { gain: 0.9 });
      if (source) {
        this.trackPreview(source);
      } else {
        this.synthTone(110, 0.5, { bus: "music", type: "sine", volume: 0.18, preview: true });
      }
    }

    previewSfx() {
      this.ensureContext();
      const source = this.playBuffer("evidence_found", "sfx", { gain: 0.9 });
      if (source) {
        this.trackPreview(source);
      } else {
        this.synthTone(660, 0.1, { bus: "sfx", type: "triangle", volume: 0.18, preview: true });
        this.synthTone(990, 0.18, {
          bus: "sfx",
          type: "triangle",
          volume: 0.2,
          delaySec: 0.08,
          preview: true
        });
      }
    }

    previewVoice() {
      this.ensureContext();
      [0, 0.08, 0.16, 0.24].forEach((d, idx) => {
        this.synthTone(340 + idx * 35, 0.05, {
          bus: "voice",
          type: "square",
          volume: 0.09,
          delaySec: d,
          preview: true
        });
      });
    }
  }

  global.SCAM_SLAYER_AUDIO = new AudioEngine();
})(window);
