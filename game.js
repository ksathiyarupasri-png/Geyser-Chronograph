(() => {
  "use strict";

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const overlay = document.getElementById("overlay");
  const startButton = document.getElementById("start-button");
  const scoreElement = document.getElementById("score");
  const timeElement = document.getElementById("time");
  const livesElement = document.getElementById("lives");
  const chargeElement = document.getElementById("charge");
  const bestElement = document.getElementById("best-score");
  const pauseButton = document.getElementById("pause-button");
  const soundToggle = document.getElementById("sound-toggle");

  const W = 960;
  const H = 600;
  const FLOOR = 506;
  const ROUND_LENGTH = 60;
  const LEVEL_ONE = Object.freeze({
    geyserInterval: 10,
    geyserIntervalStep: 2,
    warning: 1.55,
    duration: 2.8,
    initialCooldown: 7,
    initialCooldownStep: 2,
    plumeHeight: 125,
    syncWindowMs: 220,
    pressureWaveSpeed: 180
  });
  const LEVEL_TWO = Object.freeze({
    geyserInterval: 7.5,
    geyserIntervalStep: 1.5,
    warning: 1.2,
    duration: 2.4,
    initialCooldown: 4.5,
    initialCooldownStep: 1.5,
    plumeHeight: 155,
    syncWindowMs: 260,
    thermalPhaseSeconds: 6,
    pressureWaveSpeed: 300
  });
  const VENT_MACHINE_OFFSET_X = 39;
  const VENT_MACHINE_HIT_RADIUS_X = 23;
  const THERMAL_PHASE_SECONDS = 10;
  const vents = [180, 388, 590, 790];
  const unitKeys = new Map([
    ["Digit1", 0], ["Numpad1", 0],
    ["Digit2", 1], ["Numpad2", 1],
    ["Digit3", 2], ["Numpad3", 2],
    ["Digit4", 3], ["Numpad4", 3]
  ]);
  const keys = new Set();
  const touch = { left: false, right: false, jump: false };
  let pointerPosition = null;
  const player = { x: 480, y: FLOOR - 42, vx: 0, vy: 0, w: 27, h: 39, grounded: true, invulnerable: 0, dashTime: 0, dashCooldown: 0, facing: 1 };
  let state = "ready";
  let selectedLevel = 1;
  let soundEnabled = true;
  let audioContext = null;
  let elapsed = 0;
  let score = 0;
  let lives = 3;
  let charge = 0;
  let clock = 0;
  let lastFrame = 0;
  let particles = [];
  let droplets = [];
  let pressureWaves = [];
  let shake = 0;
  let best = Number(localStorage.getItem("geyserChronographBest") || 0);
  bestElement.textContent = formatScore(best);

  const random = (min, max) => min + Math.random() * (max - min);
  const audioContextConstructor = window.AudioContext || window.webkitAudioContext;

  const soundPatterns = {
    jump: [{ frequency: 270, endFrequency: 430, duration: .11, volume: .045 }],
    dash: [
      { frequency: 480, endFrequency: 760, duration: .09, volume: .04 },
      { frequency: 740, endFrequency: 980, delay: .04, duration: .08, volume: .025 }
    ],
    stabilize: [
      { frequency: 390, endFrequency: 600, duration: .13, volume: .05 },
      { frequency: 590, endFrequency: 880, delay: .08, duration: .16, volume: .035 }
    ],
    collect: [
      { frequency: 660, duration: .08, volume: .035 },
      { frequency: 880, delay: .06, duration: .1, volume: .03 }
    ],
    warning: [{ frequency: 560, endFrequency: 430, duration: .14, wave: "triangle", volume: .03 }],
    syncGood: [
      { frequency: 520, duration: .1, volume: .04 },
      { frequency: 780, delay: .07, duration: .13, volume: .04 }
    ],
    syncBad: [{ frequency: 250, endFrequency: 145, duration: .2, wave: "triangle", volume: .05 }],
    pressure: [{ frequency: 190, endFrequency: 110, duration: .18, wave: "triangle", volume: .045 }],
    hit: [{ frequency: 170, endFrequency: 65, duration: .28, wave: "sawtooth", volume: .055 }],
    relayStart: [{ frequency: 330, endFrequency: 520, duration: .16, volume: .04 }],
    relayStop: [{ frequency: 360, endFrequency: 240, duration: .12, volume: .035 }],
    pause: [{ frequency: 440, endFrequency: 330, duration: .1, volume: .025 }],
    win: [
      { frequency: 523, duration: .18, volume: .045 },
      { frequency: 659, delay: .12, duration: .18, volume: .04 },
      { frequency: 784, delay: .24, duration: .18, volume: .04 },
      { frequency: 1046, delay: .36, duration: .32, volume: .045 }
    ],
    loss: [
      { frequency: 330, endFrequency: 270, duration: .16, volume: .045 },
      { frequency: 247, endFrequency: 190, delay: .14, duration: .2, volume: .04 },
      { frequency: 165, endFrequency: 100, delay: .3, duration: .3, volume: .04 }
    ],
    toggleOn: [{ frequency: 600, endFrequency: 820, duration: .08, volume: .025 }]
  };

  function getAudioContext() {
    if (!soundEnabled || !audioContextConstructor) return null;
    if (!audioContext) audioContext = new audioContextConstructor();
    if (audioContext.state === "suspended") {
      audioContext.resume().catch(error => console.error("Unable to resume sound effects.", error));
    }
    return audioContext;
  }

  function playSound(name) {
    const context = getAudioContext();
    const pattern = soundPatterns[name];
    if (!context || !pattern) return;

    for (const note of pattern) {
      const startAt = context.currentTime + (note.delay || 0);
      const duration = note.duration;
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = note.wave || "sine";
      oscillator.frequency.setValueAtTime(note.frequency, startAt);
      if (note.endFrequency) oscillator.frequency.exponentialRampToValueAtTime(note.endFrequency, startAt + duration);
      gain.gain.setValueAtTime(.0001, startAt);
      gain.gain.exponentialRampToValueAtTime(note.volume, startAt + .012);
      gain.gain.exponentialRampToValueAtTime(.0001, startAt + duration);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(startAt);
      oscillator.stop(startAt + duration + .015);
    }
  }

  function renderSoundToggle() {
    soundToggle.dataset.soundEnabled = String(soundEnabled);
    soundToggle.setAttribute("aria-pressed", String(soundEnabled));
    soundToggle.title = `Sound effects ${soundEnabled ? "on" : "off"} (M)`;
  }

  function toggleSoundEffects() {
    soundEnabled = !soundEnabled;
    renderSoundToggle();
    if (soundEnabled) {
      playSound("toggleOn");
    } else if (audioContext && audioContext.state === "running") {
      audioContext.suspend().catch(error => console.error("Unable to suspend sound effects.", error));
    }
  }

  function getThermalPhaseSeconds() {
    return selectedLevel === 2 ? LEVEL_TWO.thermalPhaseSeconds : THERMAL_PHASE_SECONDS;
  }

  function isExpansionPhase() {
    const phaseSeconds = getThermalPhaseSeconds();
    return elapsed % (phaseSeconds * 2) < phaseSeconds;
  }

  function getThermalIntensity() {
    const phaseSeconds = getThermalPhaseSeconds();
    const cycleElapsed = elapsed % (phaseSeconds * 2);
    const phaseElapsed = cycleElapsed % phaseSeconds;
    return cycleElapsed < phaseSeconds ? phaseElapsed / phaseSeconds : 1 - phaseElapsed / phaseSeconds;
  }

  function formatScore(value) {
    return String(value).padStart(4, "0");
  }

  const geysers = vents.map((x, i) => ({
    x,
    phase: random(0, 3.8),
    interval: LEVEL_ONE.geyserInterval + i * LEVEL_ONE.geyserIntervalStep,
    warning: LEVEL_ONE.warning,
    duration: LEVEL_ONE.duration,
    height: 0,
    mode: "idle",
    cooldown: random(.1, 2.2),
    stabilized: false,
    safeUntil: 0,
    lapElapsedMs: 0,
    lapStartedAt: 0,
    lapRunning: false,
    splitElapsedMs: null,
    relaySynced: false,
    relaySyncBeat: null,
    relaySyncPhaseMs: null
  }));
  const unitPanels = [...document.querySelectorAll("[data-unit-panel]")];
  const dualSyncControls = document.querySelector("[data-dual-sync-controls]");
  const dualSyncLabel = document.querySelector("[data-dual-sync-label]");
  const dualSyncButtons = [...document.querySelectorAll("[data-dual-sync]")];
  const gameShell = document.querySelector(".game-shell");
  const levelSelector = document.querySelector("[data-level-selector]");
  const levelSelectButtons = [...document.querySelectorAll("[data-level-select]")];
  const relayPanel = document.querySelector("[data-relay-panel]");
  const relayToggle = document.querySelector("[data-relay-toggle]");
  const relayStatus = document.querySelector("[data-master-status]");
  const relayReadout = document.querySelector("[data-master-readout]");
  const relayMarker = document.querySelector("[data-master-marker]");
  const relayPhaseLabel = document.querySelector("[data-phase-label]");
  const relayFeedback = document.querySelector("[data-relay-feedback]");
  const relayCheck = document.querySelector("[data-relay-check]");
  const thermalPanel = document.querySelector("[data-thermal-phase]");
  const thermalState = document.querySelector("[data-thermal-state]");
  const thermalNote = document.querySelector("[data-thermal-note]");
  const thermalFill = document.querySelector("[data-thermal-fill]");
  const thermalMeter = document.querySelector(".thermal-meter");
  const thermalCountdown = document.querySelector("[data-thermal-countdown]");
  const basinTemperature = document.querySelector("[data-basin-temperature]");
  const routePressure = document.querySelector("[data-route-pressure]");
  const levelGuide = document.querySelector("[data-level-guide]");
  const guideStepLabel = document.querySelector("[data-guide-step]");
  const guideTitle = document.querySelector("[data-guide-title]");
  const guideMessage = document.querySelector("[data-guide-message]");
  const guideProgress = document.querySelector("[data-guide-progress]");
  const hudLevel = document.querySelector("[data-hud-level]");
  const hudSync = document.querySelector("[data-hud-sync]");
  const hudSyncBlock = document.querySelector(".sync-block");
  const hudProgress = document.querySelector("[data-hud-progress]");
  const hudProgressFill = document.querySelector("[data-hud-progress-fill]");
  const hudProgressValue = document.querySelector("[data-hud-progress-value]");
  const guide = {
    reachedFirstVent: false,
    firstVentOperated: false,
    firstTimerStarted: false,
    relayStarted: false,
    relayCompleted: false
  };
  const relay = {
    running: false,
    startAt: 0,
    beatMs: 800,
    windowMs: LEVEL_ONE.syncWindowMs,
    nextBeat: 0,
    progress: 0,
    completed: 0,
    alignment: "standby",
    attemptResult: "none",
    attemptUnitIndex: -1,
    attemptUntil: 0,
    syncedThisBeat: new Set(),
    feedback: "Start the master beat, then sync units 01–04 in order.",
    feedbackUntil: 0
  };
  relayPanel.style.setProperty("--sync-window-ratio", `${relay.windowMs / relay.beatMs * 100}%`);

  function formatLapTime(timeMs) {
    const centiseconds = Math.floor(timeMs / 10);
    const minutes = Math.floor(centiseconds / 6000);
    const seconds = Math.floor(centiseconds / 100) % 60;
    const hundredths = centiseconds % 100;
    return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}.${String(hundredths).padStart(2, "0")}`;
  }

  function getLapElapsed(unit, now) {
    return unit.lapElapsedMs + (unit.lapRunning ? now - unit.lapStartedAt : 0);
  }

  function getLevelRules() {
    return selectedLevel === 2 ? LEVEL_TWO : LEVEL_ONE;
  }

  function getRelayTargets() {
    if (selectedLevel === 2) return relay.progress % 2 === 0 ? [0, 2] : [1, 3];
    return [relay.progress];
  }

  function getRelaySequenceLength() {
    return selectedLevel === 2 ? 2 : geysers.length;
  }

  function updateLevelIntro() {
    const levelLabel = selectedLevel === 1 ? "LEVEL 01 · QUIET GEOTHERMAL BASIN" : "LEVEL 02 · SPLIT-LANE GEOTHERMAL FIELD";
    document.getElementById("overlay-eyebrow").textContent = levelLabel;
    document.getElementById("overlay-copy").innerHTML = selectedLevel === 1
      ? "A gentle guided field study.<br>Watch the low pressure fronts and learn to route around them."
      : "Two lanes, two targets per beat.<br>Sync both lane units inside each master-beat window.";
    startButton.innerHTML = `BEGIN LEVEL 0${selectedLevel} <span aria-hidden="true">↗</span>`;
  }

  function selectLevel(level) {
    selectedLevel = level === 2 ? 2 : 1;
    delete overlay.dataset.outcome;
    document.getElementById("overlay-title").innerHTML = "Geyser<br><em>Chronograph</em>";
    relay.windowMs = getLevelRules().syncWindowMs;
    relayPanel.style.setProperty("--sync-window-ratio", `${relay.windowMs / relay.beatMs * 100}%`);
    relayPanel.querySelector(".master-timing-track").setAttribute("aria-label", `Beat phase track. The highlighted beginning is the ${relay.windowMs} millisecond synchronization window.`);
    gameShell.dataset.level = String(selectedLevel);
    document.querySelector(".edition").textContent = selectedLevel === 1 ? "LEVEL 01 · BEGINNER" : "LEVEL 02 · SPLIT-LANE";
    relayPanel.querySelector(".master-beat-pips").setAttribute("aria-label", selectedLevel === 2
      ? "Dual target pattern: units 01 and 03, then units 02 and 04"
      : "Four beat staggered relay");
    levelSelectButtons.forEach(button => {
      button.setAttribute("aria-pressed", String(Number(button.dataset.levelSelect) === selectedLevel));
    });
    updateLevelIntro();
    guide.reachedFirstVent = false;
    guide.firstVentOperated = false;
    guide.firstTimerStarted = false;
    guide.relayStarted = false;
    guide.relayCompleted = false;
    relay.running = false;
    relay.startAt = 0;
    relay.progress = 0;
    relay.nextBeat = 0;
    relay.completed = 0;
    relay.attemptUntil = 0;
    relay.syncedThisBeat.clear();
    resetRelayMarks();
    geysers.forEach(unit => {
      unit.lapElapsedMs = 0;
      unit.lapStartedAt = 0;
      unit.lapRunning = false;
      unit.splitElapsedMs = null;
    });
    renderChronographs();
    renderRelay(performance.now());
  }

  function getLevelOneGuideStep() {
    return !guide.reachedFirstVent ? 0
      : !guide.firstVentOperated ? 1
        : !guide.firstTimerStarted ? 2
          : !guide.relayStarted ? 3
            : guide.relayCompleted ? 8
              : 4 + relay.progress;
  }

  function getLevelTwoProgress() {
    if (guide.relayCompleted) return 1;
    const lockedTargets = getRelayTargets().filter(index => relay.syncedThisBeat.has(index));
    return Math.min(1, (relay.progress + lockedTargets.length / 2) / 2);
  }

  function getLevelProgress() {
    return selectedLevel === 2 ? getLevelTwoProgress() : getLevelOneGuideStep() / 8;
  }

  function renderLevelGuide(now = performance.now()) {
    if (selectedLevel === 2) {
      guideTitle.textContent = "LEVEL 02 · DUAL-LANE DRILL";
      if (guide.relayCompleted) {
        levelGuide.dataset.complete = "true";
        guideStepLabel.textContent = "DUAL-LANE CHALLENGE CLEAR";
        guideMessage.textContent = "Both lanes matched the master beat: 01 + 03, then 02 + 04. Dual targets verified.";
        guideProgress.style.width = "100%";
        return;
      }

      levelGuide.dataset.complete = "false";
      if (!relay.running) {
        guideStepLabel.textContent = "SPLIT-LANE DRILL";
        guideMessage.textContent = "West lane: 01 → 02. East lane: 03 → 04. Start the relay; jump or stabilize vents to clear crossing pressure fronts.";
        guideProgress.style.width = "0%";
        return;
      }

      const targets = getRelayTargets();
      const lockedTargets = targets.filter(index => relay.syncedThisBeat.has(index));
      guideStepLabel.textContent = `PAIR ${relay.progress + 1} OF 2 · ${lockedTargets.length}/2 LOCKED`;
      guideProgress.style.width = `${getLevelTwoProgress() * 100}%`;
      if (now < relay.startAt) {
        guideMessage.textContent = "Two-beat count-in. Pair 1: WEST 01 + EAST 03 on the first cue; pair 2: WEST 02 + EAST 04 on the next.";
        return;
      }

      const elapsedMs = now - relay.startAt;
      const beat = Math.floor(elapsedMs / relay.beatMs);
      const phase = elapsedMs % relay.beatMs;
      if (beat === relay.nextBeat && phase <= relay.windowMs) {
        const remainingTargets = targets.filter(index => !relay.syncedThisBeat.has(index));
        if (remainingTargets.length === 1) {
          const unit = String(remainingTargets[0] + 1).padStart(2, "0");
          guideMessage.textContent = `CUE OPEN · Unit ${unit} is still needed. Press its SYNC now, before this beat's ${relay.windowMs} ms window closes.`;
        } else {
          const first = String(targets[0] + 1).padStart(2, "0");
          const second = String(targets[1] + 1).padStart(2, "0");
          guideMessage.textContent = `CUE OPEN · Sync both units ${first} + ${second} now, one in each lane, before the ${relay.windowMs} ms window closes.`;
        }
      } else {
        guideMessage.textContent = `Wait for the next green cue. Pair ${relay.progress + 1} targets: units ${String(targets[0] + 1).padStart(2, "0")} + ${String(targets[1] + 1).padStart(2, "0")} on the same beat.`;
      }
      return;
    }

    guideTitle.textContent = "LEVEL 01 · FIELD GUIDE";
    const step = getLevelOneGuideStep();
    const instructions = [
      "Move to vent 01 with the arrow keys or A/D. Pressure fronts travel along the ground; jump over them or stabilize their vent.",
      "At vent 01, press E, key 1, OPERATE, or click its numbered console.",
      "Start vent 01's lap timer below with START. Each unit keeps its own time.",
      "Start the master relay below. It gives a two-beat count-in before unit 01 leads.",
      "LEVEL 01 COMPLETE · All four units matched the master beat. Explore the calm basin."
    ];
    let message = step === 8 ? instructions[4] : instructions[Math.min(step, 3)];
    if (step >= 4 && step < 8) {
      const unitIndex = step - 4;
      const unitNumber = String(unitIndex + 1).padStart(2, "0");
      const beatNumber = unitIndex + 1;
      if (!relay.running) {
        message = `UNIT ${unitNumber} · BEAT ${beatNumber} OF 4 — Start the relay to continue. Each unit takes the next beat in sequence.`;
      } else {
        if (now < relay.startAt) {
          message = `UNIT ${unitNumber} · BEAT ${beatNumber} OF 4 — Listen through the count-in. Unit 01 leads, then each unit follows one beat later.`;
        } else {
          const elapsedMs = now - relay.startAt;
          const beat = Math.floor(elapsedMs / relay.beatMs);
          const phase = elapsedMs % relay.beatMs;
          if (beat === relay.nextBeat && phase <= relay.windowMs) {
            message = `UNIT ${unitNumber} · BEAT ${beatNumber} OF 4 — CUE NOW. Press this unit's SYNC button inside the green 0–${relay.windowMs} ms window.`;
          } else if (beat === relay.nextBeat && phase > relay.windowMs) {
            message = `UNIT ${unitNumber} · BEAT ${beatNumber} OF 4 — Window closed. Wait for its next green cue; do not jump ahead.`;
          } else {
            message = `UNIT ${unitNumber} · BEAT ${beatNumber} OF 4 — Wait for its green cue. Units sync one beat apart, in order.`;
          }
        }
      }
    }
    levelGuide.dataset.complete = String(step === 8);
    guideStepLabel.textContent = step === 8 ? "FIELD GUIDE COMPLETE" : `STEP ${step + 1} OF 8`;
    if (guideMessage.textContent !== message) guideMessage.textContent = message;
    guideProgress.style.width = `${step / 8 * 100}%`;
  }

  function updateLevelGuide() {
    if (!guide.reachedFirstVent && Math.abs(player.x - geysers[0].x) <= 82) {
      guide.reachedFirstVent = true;
      renderLevelGuide();
    }
  }

  function renderHudStatus(now) {
    const levelText = `0${selectedLevel}`;
    if (hudLevel.textContent !== levelText) hudLevel.textContent = levelText;

    let syncState = "standby";
    let syncText = "STANDBY";
    if (relay.running) {
      if (now < relay.startAt) {
        syncState = "active";
        syncText = "COUNT IN";
      } else if (relay.alignment === "matched") {
        syncState = "matched";
        syncText = `MATCHED ${geysers.length}/${geysers.length}`;
      } else if (relay.alignment === "mismatch") {
        syncState = "mismatch";
        syncText = "OFF BEAT";
      } else {
        syncState = "active";
        const syncedCount = selectedLevel === 2
          ? relay.progress * 2 + relay.syncedThisBeat.size
          : relay.progress;
        syncText = syncedCount > 0 ? `SYNC ${syncedCount}/${geysers.length}` : "LISTENING";
      }
    } else if (relay.alignment === "matched") {
      syncState = "matched";
      syncText = `MATCHED ${geysers.length}/${geysers.length}`;
    }
    if (hudSync.textContent !== syncText) hudSync.textContent = syncText;
    hudSyncBlock.dataset.hudSyncState = syncState;

    const progress = Math.round(getLevelProgress() * 100);
    const progressText = `${progress}%`;
    if (hudProgressFill.style.width !== progressText) hudProgressFill.style.width = progressText;
    if (hudProgressValue.textContent !== progressText) hudProgressValue.textContent = progressText;
    if (hudProgress.getAttribute("aria-valuenow") !== String(progress)) {
      hudProgress.setAttribute("aria-valuenow", String(progress));
    }
  }

  function renderChronographs() {
    const now = performance.now();
    const gameOver = state === "over";
    unitPanels.forEach((panel, index) => {
      const unit = geysers[index];
      if (!unit) return;

      const elapsedMs = getLapElapsed(unit, now);
      const splitActive = unit.splitElapsedMs !== null;
      const liveHand = panel.querySelector(".live-hand");
      const splitHand = panel.querySelector(".split-hand");
      liveHand.style.setProperty("--angle", `${(elapsedMs % 60000) / 60000 * 360}deg`);
      splitHand.style.setProperty("--angle", `${((unit.splitElapsedMs || 0) % 60000) / 60000 * 360}deg`);
      panel.dataset.running = String(unit.lapRunning);
      panel.dataset.splitActive = String(splitActive);
      panel.querySelector("[data-unit-time]").textContent = formatLapTime(elapsedMs);
      panel.querySelector("[data-unit-split]").textContent = splitActive ? formatLapTime(unit.splitElapsedMs) : "--:--.--";
      panel.querySelector("[data-unit-status]").textContent = unit.lapRunning ? "RUNNING" : "STOPPED";
      const toggleButton = panel.querySelector('[data-unit-action="toggle"]');
      toggleButton.textContent = unit.lapRunning ? "STOP" : "START";
      toggleButton.disabled = gameOver;
      const splitButton = panel.querySelector('[data-unit-action="split"]');
      splitButton.textContent = splitActive ? "REJOIN" : "SPLIT";
      splitButton.disabled = gameOver || !unit.lapRunning;
      panel.querySelector('[data-unit-action="reset"]').disabled = gameOver;
      panel.querySelector('[data-unit-action="sync"]').disabled = gameOver || !relay.running;
    });
  }

  function controlChronograph(index, action) {
    if (state === "over") return;
    const unit = geysers[index];
    if (!unit) return;

    const now = performance.now();
    if (action === "sync") {
      trySyncUnit(index, now);
    } else if (action === "toggle") {
      if (unit.lapRunning) {
        unit.lapElapsedMs = getLapElapsed(unit, now);
        unit.lapRunning = false;
      } else {
        unit.lapStartedAt = now;
        unit.lapRunning = true;
        if (index === 0) {
          guide.firstTimerStarted = true;
          renderLevelGuide();
        }
      }
    } else if (action === "split" && unit.lapRunning) {
      unit.splitElapsedMs = unit.splitElapsedMs === null ? getLapElapsed(unit, now) : null;
    } else if (action === "reset") {
      unit.lapElapsedMs = 0;
      unit.lapStartedAt = 0;
      unit.lapRunning = false;
      unit.splitElapsedMs = null;
    }

    renderChronographs();
    renderRelay(performance.now());
  }

  function setRelayFeedback(message, now = performance.now()) {
    relay.feedback = message;
    relay.feedbackUntil = now + 1300;
    relayFeedback.classList.remove("feedback-pop");
    void relayFeedback.offsetWidth;
    relayFeedback.classList.add("feedback-pop");
  }

  function showSyncAttempt(index, correct, now) {
    playSound(correct ? "syncGood" : "syncBad");
    relay.attemptResult = correct ? "correct" : "incorrect";
    relay.attemptUnitIndex = index;
    relay.attemptUntil = now + 750;
    relayPanel.dataset.syncResult = "none";
    unitPanels.forEach(panel => { panel.dataset.syncResult = "none"; });
    const unitPanel = unitPanels[index];
    void relayPanel.offsetWidth;
    if (unitPanel) void unitPanel.offsetWidth;
    relayPanel.dataset.syncResult = relay.attemptResult;
    if (unitPanel) unitPanel.dataset.syncResult = relay.attemptResult;
  }

  function resetRelayMarks() {
    geysers.forEach(geyser => {
      geyser.relaySynced = false;
      geyser.relaySyncBeat = null;
      geyser.relaySyncPhaseMs = null;
    });
    relay.syncedThisBeat.clear();
    relay.alignment = relay.running ? "checking" : "standby";
  }

  function verifyRelayAlignment() {
    const firstBeat = geysers[0] && geysers[0].relaySyncBeat;
    const allInWindow = geysers.every(unit =>
      unit.relaySynced &&
      Number.isFinite(unit.relaySyncPhaseMs) &&
      unit.relaySyncPhaseMs >= 0 &&
      unit.relaySyncPhaseMs <= relay.windowMs
    );
    const beatPatternMatches = selectedLevel === 2
      ? geysers[2].relaySyncBeat === firstBeat &&
        geysers[1].relaySyncBeat === firstBeat + 1 &&
        geysers[3].relaySyncBeat === firstBeat + 1
      : geysers.every((unit, index) => unit.relaySyncBeat === firstBeat + index);
    relay.alignment = allInWindow && beatPatternMatches ? "matched" : "mismatch";
  }

  function toggleRelay() {
    if (state === "over") return;
    const now = performance.now();
    relay.running = !relay.running;
    relay.attemptUntil = 0;
    relay.progress = 0;
    relay.nextBeat = 0;
    relay.completed = 0;
    relay.syncedThisBeat.clear();
    resetRelayMarks();

    if (relay.running) {
      playSound("relayStart");
      relay.startAt = now + relay.beatMs * 2;
      guide.relayStarted = true;
      renderLevelGuide();
      setRelayFeedback(selectedLevel === 2
        ? "Count in. WEST 01 + EAST 03 are the first dual targets."
        : "Listen for the master beat. Unit 01 leads.", now);
    } else {
      playSound("relayStop");
      setRelayFeedback("Relay stopped. Lap timers keep running.", now);
    }
    renderRelay(now);
  }

  function trySyncUnit(index, now = performance.now()) {
    if (state === "over") return;
    if (!relay.running) {
      showSyncAttempt(index, false, now);
      setRelayFeedback("Start the master beat before syncing units.", now);
      return;
    }
    if (now < relay.startAt) {
      showSyncAttempt(index, false, now);
      setRelayFeedback("Listen for the count-in. Unit 01 leads.", now);
      return;
    }

    const elapsedMs = now - relay.startAt;
    const beat = Math.floor(elapsedMs / relay.beatMs);
    const phase = elapsedMs % relay.beatMs;
    if (beat > relay.nextBeat) {
      relay.progress = 0;
      relay.nextBeat = (Math.floor(beat / 4) + 1) * 4;
      resetRelayMarks();
      setRelayFeedback("Beat missed. Relay resets at the next bar.", now);
    }

    const targets = getRelayTargets();
    if (!targets.includes(index)) {
      showSyncAttempt(index, false, now);
      setRelayFeedback(selectedLevel === 2
        ? `Wrong lane target. Sync ${targets.map(target => String(target + 1).padStart(2, "0")).join(" + ")} on this beat.`
        : `Unit ${String(targets[0] + 1).padStart(2, "0")} is next.`, now);
      return;
    }
    if (relay.syncedThisBeat.has(index)) {
      showSyncAttempt(index, false, now);
      const remaining = targets.filter(target => !relay.syncedThisBeat.has(target));
      setRelayFeedback(`Unit ${String(index + 1).padStart(2, "0")} is already locked. Sync ${remaining.map(target => String(target + 1).padStart(2, "0")).join(" + ")}.`, now);
      return;
    }
    if (beat !== relay.nextBeat) {
      showSyncAttempt(index, false, now);
      setRelayFeedback(beat < relay.nextBeat ? "Wait for the next master beat." : "Wait for the next bar.", now);
      return;
    }
    if (phase > relay.windowMs) {
      showSyncAttempt(index, false, now);
      setRelayFeedback("Late sync. Listen for this unit on the next bar.", now);
      return;
    }

    showSyncAttempt(index, true, now);
    if (relay.progress === 0 && relay.completed > 0 && relay.syncedThisBeat.size === 0) resetRelayMarks();
    geysers[index].relaySynced = true;
    geysers[index].relaySyncBeat = beat;
    geysers[index].relaySyncPhaseMs = phase;
    relay.syncedThisBeat.add(index);
    if (targets.every(target => relay.syncedThisBeat.has(target))) {
      relay.syncedThisBeat.clear();
      relay.progress += 1;
      relay.nextBeat = beat + 1;
    } else {
      const remaining = targets.filter(target => !relay.syncedThisBeat.has(target));
      setRelayFeedback(`Unit ${String(index + 1).padStart(2, "0")} locked. Also sync ${remaining.map(target => String(target + 1).padStart(2, "0")).join(" + ")} on this beat.`, now);
      return;
    }
    if (relay.progress === getRelaySequenceLength()) {
      relay.completed += 1;
      relay.progress = 0;
      verifyRelayAlignment();
      if (relay.alignment === "matched") {
        guide.relayCompleted = true;
        renderLevelGuide();
      }
      setRelayFeedback(relay.alignment === "matched"
        ? selectedLevel === 2
          ? `Both lanes matched the master beat · dual-target bar ${relay.completed} verified.`
          : `All ${geysers.length} units match the master beat · bar ${relay.completed} verified.`
        : `Bar ${relay.completed} failed alignment check. Retry the relay.`, now);
    } else {
      const nextTargets = getRelayTargets();
      setRelayFeedback(selectedLevel === 2
        ? `Both lanes locked. Next beat: units ${nextTargets.map(target => String(target + 1).padStart(2, "0")).join(" + ")}.`
        : `Unit ${String(index + 1).padStart(2, "0")} locked. Next: unit ${String(index + 2).padStart(2, "0")}.`, now);
    }
  }

  function renderRelay(now) {
    relayPanel.dataset.running = String(relay.running);
    relayPanel.dataset.alignment = relay.alignment;
    const attemptActive = now < relay.attemptUntil;
    relayPanel.dataset.syncResult = attemptActive ? relay.attemptResult : "none";
    relayToggle.textContent = relay.running ? "STOP RELAY" : "START RELAY";
    relayToggle.disabled = state === "over";

    let beat = -1;
    let phase = 0;
    if (relay.running && now >= relay.startAt) {
      const elapsedMs = now - relay.startAt;
      beat = Math.floor(elapsedMs / relay.beatMs);
      phase = elapsedMs % relay.beatMs;
      if (beat > relay.nextBeat) {
        relay.progress = 0;
        relay.nextBeat = (Math.floor(beat / 4) + 1) * 4;
        resetRelayMarks();
        setRelayFeedback("Beat missed. Relay resets at the next bar.", now);
      }
      if (relay.progress === 0 && relay.completed > 0 && beat === relay.nextBeat && relay.syncedThisBeat.size === 0) resetRelayMarks();
    }

    const countingIn = relay.running && now < relay.startAt;
    relayPanel.dataset.pulse = String(relay.running && beat >= 0 && phase <= relay.windowMs);
    relayStatus.textContent = !relay.running ? "STANDBY" : countingIn ? "COUNT IN" : relay.completed > 0 && relay.progress === 0 && beat === relay.nextBeat - 1 ? `SYNCED · ${relay.completed}` : "RELAY ACTIVE";
    relayReadout.textContent = !relay.running ? "RELAY OFFLINE" : countingIn ? `READY IN ${Math.ceil((relay.startAt - now) / relay.beatMs)}` : `BAR ${String(Math.floor(beat / 4) + 1).padStart(2, "0")} · BEAT ${(beat % 4) + 1}`;
    let phasePercent = 0;
    if (countingIn) {
      const remaining = relay.startAt - now;
      phasePercent = ((relay.beatMs - (remaining % relay.beatMs)) / relay.beatMs) * 100;
      relayPhaseLabel.textContent = `FIRST BEAT IN ${Math.ceil(remaining)} MS`;
    } else if (relay.running) {
      phasePercent = (phase / relay.beatMs) * 100;
      if (beat === relay.nextBeat && phase <= relay.windowMs) {
        relayPhaseLabel.textContent = `IN WINDOW · +${Math.floor(phase)} MS`;
      } else if (beat === relay.nextBeat) {
        const nextPass = (relay.nextBeat + 4 - beat) * relay.beatMs - phase;
        relayPhaseLabel.textContent = `WINDOW CLOSED · ${Math.ceil(nextPass)} MS`;
      } else {
        const untilCue = (relay.nextBeat - beat) * relay.beatMs - phase;
        relayPhaseLabel.textContent = `NEXT CUE IN ${Math.ceil(untilCue)} MS`;
      }
    } else {
      relayPhaseLabel.textContent = `WINDOW 0–${relay.windowMs} MS`;
    }
    relayMarker.style.setProperty("--phase-percent", `${Math.max(0, Math.min(100, phasePercent))}%`);
    if (now >= relay.feedbackUntil) {
      const targets = getRelayTargets().map(index => String(index + 1).padStart(2, "0")).join(" + ");
      relay.feedback = !relay.running
        ? selectedLevel === 2 ? "Start relay to sync the WEST and EAST lane targets together." : "Start the master beat, then sync units 01–04 in order."
        : countingIn
          ? selectedLevel === 2 ? "Count in · WEST 01 + EAST 03 lead." : "Listen for the master beat. Unit 01 leads."
          : selectedLevel === 2 ? `Sync units ${targets} together on this beat.` : `Sync unit ${targets} on its beat.`;
    }
    relayFeedback.textContent = relay.feedback;
    const matchedUnits = geysers.filter(unit => unit.relaySynced).length;
    relayCheck.textContent = relay.alignment === "matched"
      ? `MATCH · ${matchedUnits}/${geysers.length}`
      : relay.alignment === "mismatch"
        ? `OUT OF SYNC · ${matchedUnits}/${geysers.length}`
        : relay.alignment === "checking"
          ? `VERIFYING · ${matchedUnits}/${geysers.length}`
          : `WAITING · ${matchedUnits}/${geysers.length}`;

    relayPanel.querySelectorAll("[data-beat-pip]").forEach(pip => {
      const index = Number(pip.dataset.beatPip);
      pip.dataset.current = String(relay.running && getRelayTargets().includes(index) && !relay.syncedThisBeat.has(index));
      pip.dataset.complete = String(Boolean(geysers[index] && geysers[index].relaySynced));
    });

    const relayTargets = getRelayTargets();
    dualSyncControls.hidden = selectedLevel !== 2;
    dualSyncLabel.textContent = relay.running
      ? `PAIR ${relay.progress + 1} · ${relay.syncedThisBeat.size}/2 LOCKED`
      : "START RELAY TO ARM BOTH LANES";
    dualSyncButtons.forEach((button, laneIndex) => {
      const targetIndex = relayTargets[laneIndex];
      const locked = relay.syncedThisBeat.has(targetIndex);
      button.dataset.syncIndex = String(targetIndex);
      button.dataset.lane = laneIndex === 0 ? "west" : "east";
      button.dataset.syncLocked = String(locked);
      button.textContent = `${laneIndex === 0 ? "WEST" : "EAST"} · ${String(targetIndex + 1).padStart(2, "0")}${locked ? " · LOCKED" : ""}`;
      button.disabled = selectedLevel !== 2 || !relay.running || locked || state === "over";
    });

    unitPanels.forEach((panel, index) => {
      const unit = geysers[index];
      if (!unit) return;
      const target = relay.running && getRelayTargets().includes(index);
      const cue = target && !relay.syncedThisBeat.has(index) && beat === relay.nextBeat && phase <= relay.windowMs;
      panel.dataset.relayTarget = String(target);
      panel.dataset.relayCue = String(cue);
      panel.dataset.relaySynced = String(unit.relaySynced);
      panel.dataset.syncResult = attemptActive && relay.attemptUnitIndex === index ? relay.attemptResult : "none";
      panel.querySelector("[data-relay-status]").textContent = !relay.running ? "STANDBY" : cue ? "SYNC NOW" : unit.relaySynced ? "SYNCED" : target ? countingIn ? "PREPARE" : "ON DECK" : "IN QUEUE";
      panel.querySelector('[data-unit-action="sync"]').disabled = !relay.running || state === "over";
    });
    renderLevelGuide(now);
    renderHudStatus(now);
  }

  function renderThermalCycle() {
    const phaseSeconds = getThermalPhaseSeconds();
    const cycleElapsed = elapsed % (phaseSeconds * 2);
    const expanding = cycleElapsed < phaseSeconds;
    const phaseElapsed = cycleElapsed % phaseSeconds;
    const progress = phaseElapsed / phaseSeconds;
    const temperature = expanding ? 82 + progress * 34 : 116 - progress * 34;

    thermalPanel.dataset.thermalPhase = expanding ? "expansion" : "contraction";
    thermalState.textContent = expanding ? "EXPANSION" : "CONTRACTION";
    thermalNote.textContent = selectedLevel === 2
      ? expanding ? "Pressure rising · paired vents respond" : "Pressure easing · lanes settle"
      : expanding ? "Pressure rising · springs stay gentle" : "Pressure easing · basin settles";
    thermalFill.style.width = `${progress * 100}%`;
    thermalMeter.setAttribute("aria-valuemax", String(phaseSeconds));
    thermalMeter.setAttribute("aria-valuenow", phaseElapsed.toFixed(1));
    thermalCountdown.textContent = `SHIFT IN ${(phaseSeconds - phaseElapsed).toFixed(1)}S`;
    basinTemperature.textContent = `${Math.round(temperature)}°C`;
  }
  function resizeCanvas() {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = W * ratio;
    canvas.height = H * ratio;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  function startGame() {
    const rules = getLevelRules();
    delete overlay.dataset.outcome;
    elapsed = 0;
    score = 0;
    lives = 3;
    charge = 0;
    clock = 0;
    particles = [];
    droplets = [];
    pressureWaves = [];
    shake = 0;
    player.x = 480;
    player.y = FLOOR - player.h;
    player.vx = 0;
    player.vy = 0;
    player.grounded = true;
    player.invulnerable = 0;
    player.dashTime = 0;
    player.dashCooldown = 0;
    player.facing = 1;
    geysers.forEach((geyser, i) => {
      geyser.mode = "idle";
      geyser.phase = 0;
      geyser.interval = rules.geyserInterval + i * rules.geyserIntervalStep;
      geyser.warning = rules.warning;
      geyser.duration = rules.duration;
      geyser.cooldown = rules.initialCooldown + i * rules.initialCooldownStep;
      geyser.height = 0;
      geyser.stabilized = false;
      geyser.safeUntil = 0;
      geyser.lapElapsedMs = 0;
      geyser.lapStartedAt = 0;
      geyser.lapRunning = false;
      geyser.splitElapsedMs = null;
    });
    relay.running = false;
    relay.startAt = 0;
    relay.progress = 0;
    relay.nextBeat = 0;
    relay.completed = 0;
    relay.attemptResult = "none";
    relay.attemptUnitIndex = -1;
    relay.attemptUntil = 0;
    relay.feedbackUntil = 0;
    relay.syncedThisBeat.clear();
    resetRelayMarks();
    guide.reachedFirstVent = false;
    guide.firstVentOperated = false;
    guide.firstTimerStarted = false;
    guide.relayStarted = false;
    guide.relayCompleted = false;
    state = "playing";
    renderLevelGuide();
    renderChronographs();
    updateHud();
    renderRelay(performance.now());
    levelSelector.hidden = true;
    overlay.classList.add("hidden");
  }

  function finishGame(won) {
    state = "over";
    playSound(won ? "win" : "loss");
    const now = performance.now();
    relay.running = false;
    relay.attemptUntil = 0;
    geysers.forEach(unit => {
      if (unit.lapRunning) unit.lapElapsedMs = getLapElapsed(unit, now);
      unit.lapRunning = false;
    });
    renderChronographs();
    renderRelay(now);
    const newBest = score > best;
    if (newBest) {
      best = score;
      localStorage.setItem("geyserChronographBest", String(best));
      bestElement.textContent = formatScore(best);
    }
    overlay.dataset.outcome = won ? "won" : "lost";
    document.getElementById("overlay-eyebrow").textContent = won
      ? "VICTORY · BASIN SURVIVED"
      : "DEFEAT · ALL LIVES LOST";
    document.getElementById("overlay-title").innerHTML = won
      ? "You held<br><em>the basin.</em>"
      : "The pressure<br><em>won this round.</em>";
    document.getElementById("overlay-copy").innerHTML = `${won
      ? "You survived the full 60-second expedition."
      : "The springs took your last life. Reset your timing and try again."
    }<br>Score: <b>${formatScore(score)}</b>${newBest ? " · NEW BEST!" : ""}`;
    startButton.innerHTML = `RESTART LEVEL 0${selectedLevel} <span aria-hidden="true">↗</span>`;
    levelSelector.hidden = false;
    overlay.classList.remove("hidden");
  }

  function togglePause() {
    if (state === "playing") {
      playSound("pause");
      state = "paused";
      document.getElementById("overlay-eyebrow").textContent = "EXPEDITION PAUSED";
      document.getElementById("overlay-title").innerHTML = "Catch<br><em>your breath.</em>";
      document.getElementById("overlay-copy").textContent = "The springs will wait. Your timing will not.";
      startButton.innerHTML = 'RESUME EXPEDITION <span aria-hidden="true">↗</span>';
      levelSelector.hidden = true;
      overlay.classList.remove("hidden");
    } else if (state === "paused") {
      playSound("pause");
      state = "playing";
      levelSelector.hidden = true;
      overlay.classList.add("hidden");
    }
  }

  function updateAnimatedHudValue(element, value) {
    if (element.textContent === value) return;
    element.textContent = value;
    element.classList.remove("hud-value-pop");
    void element.offsetWidth;
    element.classList.add("hud-value-pop");
  }

  function updateHud() {
    updateAnimatedHudValue(scoreElement, formatScore(score));
    timeElement.textContent = String(Math.max(0, Math.ceil(ROUND_LENGTH - elapsed))).padStart(2, "0");
    updateAnimatedHudValue(livesElement, `${"♥ ".repeat(lives).trim()}${"♡ ".repeat(3 - lives)}`.trim());
    livesElement.setAttribute("aria-label", `${lives} ${lives === 1 ? "life" : "lives"}`);
    chargeElement.style.width = `${charge}%`;
  }

  function spawnBurst(x, y, color, count = 10) {
    for (let i = 0; i < count; i++) {
      const angle = random(0, Math.PI * 2);
      const speed = random(35, 175);
      particles.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life: random(.35, .8), maxLife: .8, size: random(2, 5), color });
    }
  }

  function getPlayerBounds() {
    return {
      left: player.x - player.w / 2,
      top: player.y,
      right: player.x + player.w / 2,
      bottom: player.y + player.h
    };
  }

  function intersectsAabb(first, second) {
    return first.left < second.right
      && first.right > second.left
      && first.top < second.bottom
      && first.bottom > second.top;
  }

  function circleIntersectsAabb(circle, bounds) {
    const closestX = Math.max(bounds.left, Math.min(circle.x, bounds.right));
    const closestY = Math.max(bounds.top, Math.min(circle.y, bounds.bottom));
    const dx = circle.x - closestX;
    const dy = circle.y - closestY;
    return dx * dx + dy * dy < circle.radius * circle.radius;
  }

  function startEruption(geyser) {
    playSound("warning");
    geyser.mode = "warning";
    geyser.phase = 0;
    geyser.height = 0;
    for (let i = 0; i < 3; i++) {
      droplets.push({
        x: geyser.x + random(-12, 12),
        y: FLOOR - random(90, 150),
        vx: random(-22, 22),
        vy: random(-35, 15),
        radius: random(6, 8),
        phase: random(0, Math.PI * 2),
        collected: false
      });
    }
  }

  function emitPressureWaves(geyser) {
    const speed = getLevelRules().pressureWaveSpeed * (1 + getThermalIntensity() * .18);
    for (const direction of [-1, 1]) {
      pressureWaves.push({
        source: geyser,
        x: geyser.x,
        direction,
        speed,
        phase: random(0, Math.PI * 2),
        hit: false
      });
    }
  }

  function updateGeysers(dt) {
    const expanding = isExpansionPhase();
    const rules = getLevelRules();
    for (const geyser of geysers) {
      if (geyser.stabilized) {
        if (elapsed < geyser.safeUntil) {
          geyser.mode = "idle";
          geyser.phase = 0;
          geyser.height = 0;
          continue;
        }
        geyser.stabilized = false;
        geyser.cooldown = 1.1;
      }

      if (geyser.mode === "idle") {
        geyser.cooldown -= dt * (selectedLevel === 2
          ? expanding ? 1.12 : .9
          : expanding ? .9 : .72);
        if (geyser.cooldown <= 0) startEruption(geyser);
      } else {
        geyser.phase += dt;
        if (geyser.mode === "warning" && geyser.phase >= geyser.warning) {
          geyser.mode = "active";
          geyser.phase = 0;
          emitPressureWaves(geyser);
          spawnBurst(geyser.x, FLOOR - 12, "#71d9d2", 16);
        } else if (geyser.mode === "active") {
          const progress = geyser.phase / geyser.duration;
          const pressure = selectedLevel === 2
            ? expanding ? 1.12 : .94
            : expanding ? .9 : .78;
          geyser.height = Math.sin(Math.min(1, progress) * Math.PI) * (rules.plumeHeight + (ROUND_LENGTH - elapsed) * .1) * pressure;
          if (progress >= 1) {
            geyser.mode = "cooldown";
            geyser.phase = 0;
            geyser.height = 0;
          }
        } else if (geyser.mode === "cooldown" && geyser.phase > .7) {
          geyser.mode = "idle";
          geyser.cooldown = geyser.interval * random(.8, 1.2);
        }
      }

      if (geyser.mode === "active" && geyser.height > 0
        && player.invulnerable <= 0 && player.dashTime <= 0) {
        const plumeBounds = {
          left: geyser.x - 21,
          top: FLOOR - geyser.height,
          right: geyser.x + 21,
          bottom: FLOOR
        };
        if (intersectsAabb(getPlayerBounds(), plumeBounds)) hitPlayer();
      }
    }
  }

  function updatePressureWaves(dt) {
    if (state !== "playing") return;
    for (const wave of pressureWaves) {
      wave.x += wave.direction * wave.speed * dt;
      wave.phase += dt * 8;
      if (!wave.hit && player.invulnerable <= 0 && player.dashTime <= 0
        && intersectsAabb(getPlayerBounds(), {
          left: wave.x - 17,
          top: FLOOR - 21,
          right: wave.x + 17,
          bottom: FLOOR
        })) {
        wave.hit = true;
        if (selectedLevel === 2) {
          hitPlayer();
        } else {
          playSound("pressure");
          player.vx = wave.direction * 245;
          player.vy = -180;
          player.grounded = false;
          player.invulnerable = .45;
          spawnBurst(player.x, FLOOR - 8, "#86d9d1", 9);
        }
        if (state !== "playing") break;
      }
    }
    pressureWaves = pressureWaves.filter(wave =>
      !wave.hit && wave.x > -32 && wave.x < W + 32
    );
  }

  function stabilizeVent(geyser) {
    if (state !== "playing" || !geyser || geyser.stabilized) return;

    playSound("stabilize");
    geyser.stabilized = true;
    pressureWaves = pressureWaves.filter(wave => wave.source !== geyser);
    if (geysers.indexOf(geyser) === 0) {
      guide.firstVentOperated = true;
      renderLevelGuide();
    }
    geyser.safeUntil = elapsed + (isExpansionPhase() ? 4.5 : 6);
    geyser.mode = "idle";
    geyser.phase = 0;
    geyser.height = 0;
    score += 125;
    charge = Math.min(100, charge + 20);
    spawnBurst(geyser.x, FLOOR - 14, "#f2d274", 14);
    updateHud();
  }

  function operateNearestVent() {
    if (state !== "playing" || !player.grounded) return;

    let nearest = null;
    let nearestDistance = Infinity;
    for (const geyser of geysers) {
      const distance = Math.abs(player.x - geyser.x);
      if (distance < nearestDistance) {
        nearest = geyser;
        nearestDistance = distance;
      }
    }

    if (nearest && nearestDistance <= 82) stabilizeVent(nearest);
  }

  function getCanvasPoint(event) {
    const bounds = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - bounds.left) * W / bounds.width,
      y: (event.clientY - bounds.top) * H / bounds.height
    };
  }

  function getVentMachineAtPoint(point) {
    return geysers.find(geyser => {
      const machineX = geyser.x + VENT_MACHINE_OFFSET_X;
      return Math.abs(point.x - machineX) <= VENT_MACHINE_HIT_RADIUS_X
        && point.y >= FLOOR - 37
        && point.y <= FLOOR + 6;
    });
  }

  function hitPlayer() {
    playSound("hit");
    lives -= 1;
    player.invulnerable = 1.35;
    player.vy = -320;
    player.vx = player.x < W / 2 ? -220 : 220;
    shake = .25;
    spawnBurst(player.x, player.y + player.h / 2, "#f18b76", 18);
    updateHud();
    if (lives <= 0) finishGame(false);
  }

  function updatePlayer(dt) {
    const left = keys.has("ArrowLeft") || keys.has("KeyA") || touch.left;
    const right = keys.has("ArrowRight") || keys.has("KeyD") || touch.right;
    const jump = keys.has("Space") || keys.has("ArrowUp") || keys.has("KeyW") || touch.jump;
    const dash = keys.has("ShiftLeft") || keys.has("ShiftRight");
    const direction = (right ? 1 : 0) - (left ? 1 : 0);

    if (direction) {
      player.facing = direction;
      if (player.dashTime <= 0) player.vx += direction * 1350 * dt;
    } else if (player.dashTime <= 0) {
      player.vx *= Math.pow(.001, dt);
    }
    player.vx = Math.max(-255, Math.min(255, player.vx));

    if (jump && player.grounded) {
      playSound("jump");
      player.vy = -565;
      player.grounded = false;
      spawnBurst(player.x, FLOOR - 4, "#d0d5aa", 5);
    }
    if (dash && player.dashCooldown <= 0) {
      playSound("dash");
      player.dashTime = .2;
      player.dashCooldown = .85;
      player.vx = player.facing * 630;
      player.vy = 0;
      spawnBurst(player.x, player.y + player.h / 2, "#f4d57f", 8);
    }

    player.dashTime = Math.max(0, player.dashTime - dt);
    player.dashCooldown = Math.max(0, player.dashCooldown - dt);
    player.invulnerable = Math.max(0, player.invulnerable - dt);
    player.vy += (player.dashTime > 0 ? 0 : 1500) * dt;
    player.x += player.vx * dt;
    player.y += player.vy * dt;

    if (player.x < 20) { player.x = 20; player.vx = Math.max(0, player.vx); }
    if (player.x > W - 20) { player.x = W - 20; player.vx = Math.min(0, player.vx); }
    if (player.y + player.h >= FLOOR) {
      player.y = FLOOR - player.h;
      player.vy = 0;
      player.grounded = true;
    } else player.grounded = false;
  }

  function updateCollectibles(dt) {
    for (const drop of droplets) {
      drop.phase += dt * 3;
      drop.vy += 120 * dt;
      drop.x += drop.vx * dt;
      drop.y += drop.vy * dt;
      if (!drop.collected && circleIntersectsAabb({
        x: drop.x,
        y: drop.y + Math.sin(drop.phase) * 4,
        radius: drop.radius
      }, getPlayerBounds())) {
        drop.collected = true;
        playSound("collect");
        score += 100;
        charge = Math.min(100, charge + 13);
        spawnBurst(drop.x, drop.y, "#f2d274", 12);
      }
    }
    droplets = droplets.filter(drop => !drop.collected && drop.y < FLOOR + 30);
  }

  function updateEffects(dt) {
    particles = particles.filter(p => p.life > 0);
    for (const p of particles) {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 95 * dt;
      p.vx *= .99;
    }
    shake = Math.max(0, shake - dt);
  }

  function update(dt) {
    if (state !== "playing") return;
    elapsed += dt;
    clock += dt;
    updatePlayer(dt);
    updateLevelGuide();
    updateGeysers(dt);
    updatePressureWaves(dt);
    updateCollectibles(dt);
    updateEffects(dt);
    if (Math.floor(elapsed * 4) !== Math.floor((elapsed - dt) * 4)) updateHud();
    if (elapsed >= ROUND_LENGTH && state === "playing") finishGame(true);
  }

  function drawBackground() {
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, "#9acbd0");
    sky.addColorStop(.48, "#d4dfca");
    sky.addColorStop(1, "#d6c99f");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    const glow = ctx.createRadialGradient(752, 142, 8, 752, 142, 250);
    glow.addColorStop(0, "rgba(255,244,198,.7)");
    glow.addColorStop(1, "rgba(255,244,198,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(490, 0, 460, 390);

    ctx.fillStyle = "rgba(246, 249, 229, .48)";
    ctx.beginPath();
    ctx.ellipse(158 + Math.sin(clock * .12) * 7, 126, 62, 16, 0, 0, Math.PI * 2);
    ctx.ellipse(207, 123, 38, 22, 0, 0, Math.PI * 2);
    ctx.ellipse(260, 130, 54, 14, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#a3bbb0";
    ctx.beginPath();
    ctx.moveTo(0, 341);
    ctx.lineTo(112, 244);
    ctx.lineTo(202, 322);
    ctx.lineTo(331, 218);
    ctx.lineTo(458, 328);
    ctx.lineTo(590, 242);
    ctx.lineTo(733, 330);
    ctx.lineTo(855, 226);
    ctx.lineTo(960, 308);
    ctx.lineTo(960, FLOOR);
    ctx.lineTo(0, FLOOR);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "rgba(226, 231, 205, .58)";
    ctx.beginPath();
    ctx.moveTo(112, 244); ctx.lineTo(145, 280); ctx.lineTo(125, 268); ctx.lineTo(107, 281); ctx.lineTo(94, 260); ctx.closePath();
    ctx.moveTo(331, 218); ctx.lineTo(374, 263); ctx.lineTo(350, 254); ctx.lineTo(327, 270); ctx.lineTo(301, 245); ctx.closePath();
    ctx.moveTo(855, 226); ctx.lineTo(887, 260); ctx.lineTo(867, 252); ctx.lineTo(847, 270); ctx.lineTo(832, 247); ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#758f78";
    ctx.beginPath();
    ctx.moveTo(0, 365);
    ctx.lineTo(91, 314);
    ctx.lineTo(181, 359);
    ctx.lineTo(290, 298);
    ctx.lineTo(394, 362);
    ctx.lineTo(503, 309);
    ctx.lineTo(625, 365);
    ctx.lineTo(745, 303);
    ctx.lineTo(855, 356);
    ctx.lineTo(960, 314);
    ctx.lineTo(960, FLOOR);
    ctx.lineTo(0, FLOOR);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#607e6d";
    ctx.beginPath();
    ctx.moveTo(0, 410);
    ctx.quadraticCurveTo(112, 365, 237, 402);
    ctx.quadraticCurveTo(352, 437, 473, 397);
    ctx.quadraticCurveTo(598, 361, 719, 406);
    ctx.quadraticCurveTo(847, 445, 960, 391);
    ctx.lineTo(960, FLOOR);
    ctx.lineTo(0, FLOOR);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = "rgba(103, 185, 179, .78)";
    ctx.lineWidth = 19;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-20, 433);
    ctx.bezierCurveTo(118, 405, 197, 465, 331, 445);
    ctx.bezierCurveTo(449, 427, 512, 390, 627, 425);
    ctx.bezierCurveTo(749, 463, 839, 416, 980, 438);
    ctx.stroke();
    ctx.strokeStyle = "rgba(205, 235, 213, .78)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-20, 430);
    ctx.bezierCurveTo(118, 402, 197, 462, 331, 442);
    ctx.bezierCurveTo(449, 424, 512, 387, 627, 422);
    ctx.bezierCurveTo(749, 460, 839, 413, 980, 435);
    ctx.stroke();

    const expansion = isExpansionPhase();
    const thermalIntensity = getThermalIntensity();
    for (const ventX of [250, 515, 875]) {
      const drift = Math.sin(clock * .8 + ventX) * (2 + thermalIntensity * 7);
      const rise = 12 + thermalIntensity * 30;
      ctx.fillStyle = "rgba(73, 99, 78, .7)";
      ctx.beginPath();
      ctx.ellipse(ventX, 435, 23, 7, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = expansion
        ? `rgba(255, 232, 198, ${.18 + thermalIntensity * .38})`
        : `rgba(194, 235, 239, ${.14 + thermalIntensity * .34})`;
      ctx.lineWidth = 2 + thermalIntensity * 4;
      ctx.beginPath();
      ctx.moveTo(ventX, 430);
      ctx.bezierCurveTo(ventX - 10 + drift, 430 - rise * .35, ventX + 13 - drift, 430 - rise * .7, ventX + drift, 430 - rise);
      ctx.stroke();
      ctx.lineWidth = 1.5 + thermalIntensity * 2;
      ctx.beginPath();
      ctx.moveTo(ventX + 7, 430);
      ctx.bezierCurveTo(ventX + 16 - drift, 430 - rise * .28, ventX - 8 + drift, 430 - rise * .58, ventX + 4, 430 - rise * .82);
      ctx.stroke();
    }

    ctx.fillStyle = "rgba(240, 233, 202, .4)";
    ctx.beginPath();
    ctx.ellipse(87, 461, 47, 10, -.08, 0, Math.PI * 2);
    ctx.ellipse(914, 460, 59, 12, .06, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = isExpansionPhase() ? "rgba(227, 144, 86, .055)" : "rgba(92, 178, 202, .06)";
    ctx.fillRect(0, 0, W, FLOOR);
  }

  function drawGround() {
    ctx.fillStyle = "#454a3d";
    ctx.fillRect(0, FLOOR, W, H - FLOOR);
    ctx.fillStyle = "#899078";
    ctx.fillRect(0, FLOOR, W, 4);
    ctx.fillStyle = "#605e4c";
    ctx.beginPath();
    ctx.moveTo(0, 537);
    ctx.quadraticCurveTo(197, 514, 376, 548);
    ctx.quadraticCurveTo(568, 581, 737, 542);
    ctx.quadraticCurveTo(844, 520, 960, 544);
    ctx.lineTo(960, 600);
    ctx.lineTo(0, 600);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "rgba(194, 182, 139, .5)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 539);
    ctx.quadraticCurveTo(197, 516, 376, 550);
    ctx.quadraticCurveTo(568, 583, 737, 544);
    ctx.quadraticCurveTo(844, 522, 960, 546);
    ctx.stroke();

    for (let i = 0; i < 38; i++) {
      const x = (i * 137 + 19) % W;
      const y = FLOOR + 8 + ((i * 53) % 78);
      const radius = 3 + (i % 4) * 1.5;
      ctx.fillStyle = i % 3 === 0 ? "#777765" : i % 3 === 1 ? "#55594b" : "#8a866c";
      ctx.beginPath();
      ctx.ellipse(x, y, radius * 1.55, radius * .72, (i % 5) * .18, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(224, 211, 166, .22)";
      ctx.fillRect(x - radius * .45, y - radius * .25, radius * .7, 1.5);
    }

    for (const x of [180, 388, 590, 790]) {
      ctx.fillStyle = "#555748";
      ctx.beginPath();
      ctx.ellipse(x, FLOOR + 1, 33, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#8b8064";
      for (let i = 0; i < 7; i++) {
        const angle = (i / 7) * Math.PI * 2;
        const rockX = x + Math.cos(angle) * 27;
        const rockY = FLOOR + Math.sin(angle) * 5;
        ctx.beginPath();
        ctx.ellipse(rockX, rockY, 5, 3, angle, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function drawGeysers() {
    const expansion = isExpansionPhase();
    const thermalIntensity = getThermalIntensity();
    for (const geyser of geysers) {
      const active = geyser.mode === "active";
      const warning = geyser.mode === "warning";
      const pulse = .5 + Math.sin(clock * 8 + geyser.x) * .5;
      ctx.fillStyle = active
        ? expansion ? "rgba(242, 204, 157, .72)" : "rgba(124, 224, 221, .65)"
        : warning
          ? expansion ? `rgba(246, 192, 106, ${.25 + pulse * .32})` : `rgba(122, 214, 218, ${.25 + pulse * .3})`
          : expansion ? "rgba(196, 156, 116, .28)" : "rgba(114, 163, 147, .2)";
      ctx.beginPath();
      ctx.ellipse(geyser.x, FLOOR + 1, active ? 36 : 24, 6, 0, 0, Math.PI * 2);
      ctx.fill();

      if (!active) {
        const wispHeight = 12 + thermalIntensity * 31;
        const wispDrift = Math.sin(clock * 1.6 + geyser.x) * (2 + thermalIntensity * 5);
        ctx.strokeStyle = expansion
          ? `rgba(255, 228, 190, ${.16 + thermalIntensity * .32})`
          : `rgba(182, 232, 237, ${.13 + thermalIntensity * .3})`;
        ctx.lineWidth = .8 + thermalIntensity * 1.8;
        ctx.beginPath();
        ctx.moveTo(geyser.x - 3, FLOOR - 5);
        ctx.bezierCurveTo(
          geyser.x - 10 + wispDrift,
          FLOOR - wispHeight * .35,
          geyser.x + 8 - wispDrift,
          FLOOR - wispHeight * .68,
          geyser.x + wispDrift,
          FLOOR - wispHeight
        );
        ctx.stroke();
        ctx.lineWidth = .7 + thermalIntensity * 1.2;
        ctx.beginPath();
        ctx.moveTo(geyser.x + 4, FLOOR - 5);
        ctx.bezierCurveTo(
          geyser.x + 12 - wispDrift,
          FLOOR - wispHeight * .3,
          geyser.x - 6 + wispDrift,
          FLOOR - wispHeight * .58,
          geyser.x + 5,
          FLOOR - wispHeight * .82
        );
        ctx.stroke();
      }

      if (warning) {
        ctx.strokeStyle = expansion
          ? `rgba(245, 204, 121, ${.25 + pulse * .55})`
          : `rgba(145, 226, 225, ${.25 + pulse * .5})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(geyser.x, FLOOR - 2, 18 + pulse * 8, 4 + pulse * 2, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = expansion ? "#e9c87a" : "#a8ddda";
        ctx.font = "9px DM Mono, monospace";
        ctx.textAlign = "center";
        ctx.fillText("!", geyser.x, FLOOR - 19 - pulse * 3);
      }

      if (active && geyser.height > 0) {
        const top = FLOOR - geyser.height;
        const plumeWidth = 18 + thermalIntensity * 10;
        const jet = ctx.createLinearGradient(geyser.x - 25, top, geyser.x + 25, FLOOR);
        jet.addColorStop(0, expansion ? "rgba(255, 231, 195, .18)" : "rgba(133, 225, 222, .12)");
        jet.addColorStop(.5, expansion ? "rgba(239, 209, 171, .68)" : "rgba(132, 228, 223, .62)");
        jet.addColorStop(1, expansion ? "rgba(226, 170, 125, .32)" : "rgba(130, 212, 204, .2)");
        ctx.fillStyle = jet;
        ctx.beginPath();
        ctx.moveTo(geyser.x - plumeWidth * .4, FLOOR);
        ctx.bezierCurveTo(geyser.x - plumeWidth * 1.5, FLOOR - geyser.height * .45, geyser.x - plumeWidth * .45, top + 20, geyser.x + Math.sin(clock * 5 + geyser.x) * 5, top);
        ctx.bezierCurveTo(geyser.x + plumeWidth * 1.3, top + geyser.height * .38, geyser.x + plumeWidth, FLOOR - geyser.height * .25, geyser.x + plumeWidth * .4, FLOOR);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = expansion ? "rgba(255, 244, 221, .78)" : "rgba(204, 251, 237, .65)";
        ctx.lineWidth = 1.5 + thermalIntensity;
        ctx.beginPath();
        ctx.moveTo(geyser.x - 5, FLOOR - 5);
        ctx.quadraticCurveTo(geyser.x - 17, FLOOR - geyser.height * .53, geyser.x + 1, top + 13);
        ctx.stroke();
        for (let i = 0; i < 5; i++) {
          const py = FLOOR - ((clock * 170 + i * 57 + geyser.x) % Math.max(30, geyser.height));
          ctx.fillStyle = "rgba(218, 250, 233, .7)";
          ctx.beginPath();
          ctx.arc(geyser.x + Math.sin(clock * 4 + i) * 13, py, 1.8 + (i % 2), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  function drawPressureWaves() {
    for (const wave of pressureWaves) {
      const pulse = Math.sin(wave.phase);
      ctx.save();
      ctx.translate(wave.x, FLOOR - 5);
      ctx.strokeStyle = selectedLevel === 2 ? "rgba(255, 139, 105, .78)" : "rgba(129, 219, 211, .68)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-12, 0);
      ctx.quadraticCurveTo(-5, -9 - pulse * 2, 0, -16 - pulse * 3);
      ctx.quadraticCurveTo(5, -8 + pulse * 2, 12, 0);
      ctx.stroke();
      ctx.fillStyle = selectedLevel === 2 ? "rgba(255, 166, 119, .55)" : "rgba(155, 231, 220, .45)";
      ctx.beginPath();
      ctx.ellipse(0, 0, 14, 3, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawVentMachines() {
    let pointerOnMachine = false;
    for (let index = 0; index < geysers.length; index++) {
      const geyser = geysers[index];
      const x = geyser.x + VENT_MACHINE_OFFSET_X;
      const y = FLOOR - 32;
      const inRange = state === "playing" && player.grounded && Math.abs(player.x - geyser.x) <= 82;
      const active = geyser.stabilized;
      const unit = index + 1;
      const hovered = state === "playing" && pointerPosition
        && Math.abs(pointerPosition.x - x) <= VENT_MACHINE_HIT_RADIUS_X
        && pointerPosition.y >= FLOOR - 37
        && pointerPosition.y <= FLOOR + 6;
      if (hovered) pointerOnMachine = true;

      ctx.strokeStyle = "#526b5c";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(geyser.x + 13, FLOOR - 3);
      ctx.lineTo(x - 15, FLOOR - 3);
      ctx.lineTo(x - 15, FLOOR - 12);
      ctx.stroke();

      ctx.fillStyle = "#394e48";
      ctx.fillRect(x - 15, y + 9, 31, 23);
      ctx.fillStyle = "#748779";
      ctx.fillRect(x - 18, y + 7, 37, 5);
      ctx.fillStyle = "#263b3b";
      ctx.fillRect(x - 11, y + 13, 23, 15);
      if (hovered) {
        ctx.strokeStyle = "#f2d274";
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x - 19, y + 6, 39, 28);
      }
      ctx.fillStyle = "#d9c889";
      ctx.font = "7px DM Mono, monospace";
      ctx.textAlign = "center";
      ctx.fillText(String(unit).padStart(2, "0"), x, y + 12);
      ctx.strokeStyle = active ? "#a4db9a" : "#c5bd88";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y + 20, 6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = active ? "#b9ed9b" : "#ecd486";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x, y + 20);
      ctx.lineTo(x + (active ? 2 : 4), y + 16);
      ctx.stroke();
      ctx.fillStyle = active ? "#aee58d" : "#dfa967";
      ctx.beginPath();
      ctx.arc(x + 11, y + 14, 2, 0, Math.PI * 2);
      ctx.fill();

      if (inRange || hovered) {
        const label = active
          ? `UNIT ${unit} · ${Math.ceil(geyser.safeUntil - elapsed)}s`
          : hovered ? `CLICK · UNIT ${unit}` : `E · ${unit} OPERATE`;
        ctx.font = "9px DM Mono, monospace";
        const width = ctx.measureText(label).width + 16;
        ctx.fillStyle = "rgba(12, 31, 33, .9)";
        ctx.beginPath();
        ctx.roundRect(x - width / 2, y - 25, width, 18, 5);
        ctx.fill();
        ctx.fillStyle = active ? "#b9ed9b" : "#f2d274";
        ctx.textAlign = "center";
        ctx.fillText(label, x, y - 13);
        ctx.textAlign = "left";
      }
    }
    canvas.style.cursor = pointerOnMachine ? "pointer" : "";
  }

  function drawCollectibles() {
    for (const drop of droplets) {
      const y = drop.y + Math.sin(drop.phase) * 4;
      ctx.save();
      ctx.translate(drop.x, y);
      ctx.rotate(Math.sin(drop.phase * .5) * .12);
      ctx.fillStyle = "#f4d57f";
      ctx.shadowColor = "#f5d37b";
      ctx.shadowBlur = 16;
      ctx.beginPath();
      ctx.moveTo(0, -drop.radius);
      ctx.quadraticCurveTo(drop.radius * 1.15, -drop.radius * .15, drop.radius * .65, drop.radius * .72);
      ctx.quadraticCurveTo(0, drop.radius * 1.45, -drop.radius * .65, drop.radius * .72);
      ctx.quadraticCurveTo(-drop.radius * 1.15, -drop.radius * .15, 0, -drop.radius);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = "#fff1bd";
      ctx.beginPath();
      ctx.arc(-2, -2, 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawPlayer() {
    if (player.invulnerable > 0 && Math.floor(clock * 15) % 2 === 0) return;
    const x = player.x;
    const y = player.y;
    ctx.save();
    ctx.translate(x, y);
    if (player.dashTime > 0) {
      ctx.globalAlpha = .25;
      ctx.fillStyle = "#f3d37e";
      ctx.fillRect(-player.facing * 27, 8, player.w, player.h - 4);
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = "#e9c67c";
    ctx.beginPath();
    ctx.ellipse(0, 13, 12, 14, 0, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = "#263b3b";
    ctx.fillRect(-10, 12, 20, 23);
    ctx.fillStyle = "#d8d0a6";
    ctx.fillRect(-8, 27, 7, 11);
    ctx.fillRect(2, 27, 7, 11);
    ctx.fillStyle = "#e9c67c";
    ctx.fillRect(-13, 18, 5, 12);
    ctx.fillRect(8, 18, 5, 12);
    ctx.fillStyle = "#f5f0d7";
    ctx.fillRect(player.facing > 0 ? 2 : -8, 7, 6, 3);
    ctx.fillStyle = "#172a30";
    ctx.fillRect(player.facing > 0 ? 6 : -8, 7, 2, 3);
    ctx.restore();
  }

  function drawParticles() {
    for (const p of particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawAmbientDetails() {
    ctx.fillStyle = "rgba(224, 208, 155, .35)";
    ctx.font = "9px DM Mono, monospace";
    ctx.textAlign = "left";
    ctx.fillText(selectedLevel === 1 ? "LEVEL 01 // QUIET BASIN" : "LEVEL 02 // SPLIT-LANE BASIN", 22, 93);
    ctx.textAlign = "right";
    ctx.fillText(selectedLevel === 1
      ? "SPRINGS: " + (geysers.filter(g => g.mode === "active").length ? "GENTLE" : "RESTING")
      : "DUAL TARGETS: WEST + EAST", W - 22, 93);
    ctx.textAlign = "left";
  }

  function draw() {
    ctx.save();
    if (shake > 0) ctx.translate(random(-4, 4) * shake * 4, random(-3, 3) * shake * 4);
    drawBackground();
    drawAmbientDetails();
    drawGeysers();
    drawGround();
    drawPressureWaves();
    drawVentMachines();
    drawCollectibles();
    drawPlayer();
    drawParticles();
    ctx.restore();
  }

  function renderRoutePressure() {
    if (!routePressure) return;
    const warning = geysers.some(geyser => geyser.mode === "warning");
    const active = pressureWaves.length > 0;
    if (active) {
      routePressure.dataset.pressure = "active";
      routePressure.textContent = `${pressureWaves.length} PRESSURE FRONT${pressureWaves.length === 1 ? "" : "S"} · JUMP OR CLEAR`;
    } else if (warning) {
      routePressure.dataset.pressure = "building";
      routePressure.textContent = "PRESSURE BUILDING · WATCH VENTS";
    } else {
      routePressure.dataset.pressure = "clear";
      routePressure.textContent = "ROUTE CLEAR · WATCH VENTS";
    }
  }

  function frame(timestamp) {
    const dt = Math.min(.035, (timestamp - lastFrame) / 1000 || 0);
    lastFrame = timestamp;
    update(dt);
    if (state !== "playing") updateEffects(dt);
    renderChronographs();
    renderRelay(performance.now());
    renderThermalCycle();
    renderRoutePressure();
    draw();
    requestAnimationFrame(frame);
  }

  unitPanels.forEach(panel => {
    panel.querySelectorAll("[data-unit-action]").forEach(button => {
      button.addEventListener("click", () => {
        controlChronograph(Number(panel.dataset.unitPanel), button.dataset.unitAction);
      });
    });
  });
  dualSyncButtons.forEach(button => {
    button.addEventListener("click", () => controlChronograph(Number(button.dataset.syncIndex), "sync"));
  });
  levelSelectButtons.forEach(button => {
    button.addEventListener("click", () => selectLevel(Number(button.dataset.levelSelect)));
  });
  relayToggle.addEventListener("click", toggleRelay);

  startButton.addEventListener("click", () => {
    getAudioContext();
    if (state === "paused") togglePause();
    else {
      document.getElementById("overlay-title").innerHTML = "Geyser<br><em>Chronograph</em>";
      updateLevelIntro();
      startGame();
    }
  });

  canvas.addEventListener("pointermove", event => {
    pointerPosition = getCanvasPoint(event);
  });
  canvas.addEventListener("pointerleave", () => {
    pointerPosition = null;
    canvas.style.cursor = "";
  });
  canvas.addEventListener("pointerdown", event => {
    if (state !== "playing") return;
    const geyser = getVentMachineAtPoint(getCanvasPoint(event));
    if (!geyser) return;
    event.preventDefault();
    stabilizeVent(geyser);
  });

  soundToggle.addEventListener("click", toggleSoundEffects);
  pauseButton.addEventListener("click", togglePause);
  window.addEventListener("keydown", event => {
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "Space"].includes(event.code)) event.preventDefault();
    keys.add(event.code);
    if (event.code === "KeyE" && !event.repeat) operateNearestVent();
    if (unitKeys.has(event.code) && !event.repeat) stabilizeVent(geysers[unitKeys.get(event.code)]);
    if (event.code === "KeyP" && !event.repeat) togglePause();
    if (event.code === "KeyM" && !event.repeat) toggleSoundEffects();
    if (event.code === "Enter" && (state === "ready" || state === "over")) startButton.click();
  });
  window.addEventListener("keyup", event => keys.delete(event.code));
  window.addEventListener("blur", () => {
    keys.clear();
    touch.left = touch.right = touch.jump = false;
  });

  document.querySelectorAll("[data-control]").forEach(button => {
    const control = button.dataset.control;
    const setPressed = pressed => {
      if (control === "left" || control === "right" || control === "jump") touch[control] = pressed;
      if (control === "dash" && pressed) keys.add("ShiftRight");
      if (control === "dash" && !pressed) keys.delete("ShiftRight");
      if (control === "operate" && pressed) operateNearestVent();
    };
    button.addEventListener("pointerdown", event => {
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      setPressed(true);
    });
    button.addEventListener("pointerup", () => setPressed(false));
    button.addEventListener("pointercancel", () => setPressed(false));
    button.addEventListener("lostpointercapture", () => setPressed(false));
  });

  window.addEventListener("resize", resizeCanvas);
  renderSoundToggle();
  selectLevel(1);
  renderLevelGuide();
  resizeCanvas();
  requestAnimationFrame(frame);
})();
