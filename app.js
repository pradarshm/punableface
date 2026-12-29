(() => {
  "use strict";

  // Owner configuration (edit here to change the default PIN in code)
  const DEFAULT_OWNER_PIN = "1234";

  const STORAGE_KEYS = {
    scores: "mpf_scores_v1",
    lastLeftIdx: "mpf_last_left_idx_v1",
    lastRightIdx: "mpf_last_right_idx_v1",
    muted: "mpf_muted_v1",
    ownerPin: "mpf_owner_pin_v1",
    labels: "mpf_labels_v1",
  };

  const COMIC_WORDS = [
    { text: "POW!", fill: "#FFD60A", wordColor: "#FF2E54" },
    { text: "THWACK!", fill: "#00BBF9", wordColor: "#FFFFFF" },
    { text: "BAM!", fill: "#FF2E54", wordColor: "#FFD60A" },
    { text: "SMACK!", fill: "#FFFFFF", wordColor: "#1D4ED8" },
    { text: "WHAM!", fill: "#FFD60A", wordColor: "#111111" },
    { text: "BONK!", fill: "#FF9500", wordColor: "#FFFFFF" },
    { text: "KAPOW!", fill: "#00F5D4", wordColor: "#FF2E54" },
    { text: "CRACK!", fill: "#FFE66D", wordColor: "#B91234" },
  ];

  const PUNCH_DURATION_MS = 290; // Snappy 250-350ms punch cycle
  const IMPACT_DELAY_MS = 78; // Exact moment glove reaches target face
  const COMBO_WINDOW_MS = 1300;
  const MAX_ACTIVE_ARMS = 10;

  // ===========================
  // DOM REFERENCES
  // ===========================
  const dom = {
    appShell: document.getElementById("app-shell"),
    arenaStage: document.getElementById("arena-stage"),
    leftChip: document.getElementById("score-left-chip"),
    rightChip: document.getElementById("score-right-chip"),
    leftScoreLabel: document.getElementById("left-score-label"),
    rightScoreLabel: document.getElementById("right-score-label"),
    leftCount: document.getElementById("left-count"),
    rightCount: document.getElementById("right-count"),
    totalCount: document.getElementById("total-count"),
    totalBadge: document.getElementById("total-badge"),
    meterLeft: document.getElementById("meter-left"),
    meterRight: document.getElementById("meter-right"),
    meterSpark: document.getElementById("meter-spark"),
    muteBtn: document.getElementById("mute-btn"),

    leaderCrown: document.getElementById("leader-crown"),
    tieChip: document.getElementById("tie-chip"),
    comboBadge: document.getElementById("combo-badge"),
    comboCount: document.getElementById("combo-count"),
    comboText: document.getElementById("combo-text"),

    cardLeft: document.getElementById("card-left"),
    cardRight: document.getElementById("card-right"),
    cardLeftInner: document.getElementById("card-left-inner"),
    cardRightInner: document.getElementById("card-right-inner"),
    leftCardTag: document.getElementById("left-card-tag"),
    rightCardTag: document.getElementById("right-card-tag"),
    leftCardName: document.getElementById("left-card-name"),
    rightCardName: document.getElementById("right-card-name"),
    leftCardHits: document.getElementById("left-card-hits"),
    rightCardHits: document.getElementById("right-card-hits"),
    imgLeft: document.getElementById("img-left"),
    imgLeftBg: document.getElementById("img-left-bg"),
    imgRight: document.getElementById("img-right"),
    imgRightBg: document.getElementById("img-right-bg"),
    emptyLeft: document.getElementById("empty-left"),
    emptyRight: document.getElementById("empty-right"),
    emptyLeftTitle: document.getElementById("empty-left-title"),
    flashLeft: document.getElementById("flash-left"),
    flashRight: document.getElementById("flash-right"),

    boxer: document.getElementById("audience-boxer"),
    idleGloveLeft: document.getElementById("idle-glove-left"),
    idleGloveRight: document.getElementById("idle-glove-right"),
    anchorLeft: document.getElementById("anchor-left"),
    anchorRight: document.getElementById("anchor-right"),
    fxLayer: document.getElementById("fx-layer"),
    toast: document.getElementById("toast"),

    ownerBtn: document.getElementById("owner-btn"),
    ownerModal: document.getElementById("owner-modal"),
    ownerClose: document.getElementById("owner-close"),
    ownerGate: document.getElementById("owner-gate"),
    ownerPinInput: document.getElementById("owner-pin-input"),
    ownerPinError: document.getElementById("owner-pin-error"),
    ownerBody: document.getElementById("owner-body"),
    ownerLeftTotal: document.getElementById("owner-left-total"),
    ownerRightTotal: document.getElementById("owner-right-total"),
    resetScoresBtn: document.getElementById("reset-scores-btn"),
    pinChangeForm: document.getElementById("pin-change-form"),
    newPinInput: document.getElementById("new-pin-input"),
    rerollLeftBtn: document.getElementById("reroll-left-btn"),
  };

  // ===========================
  // SAFE STORAGE HELPERS
  // ===========================
  const SafeStorage = {
    get(key, fallback = null) {
      try {
        const raw = window.localStorage.getItem(key);
        return raw === null ? fallback : raw;
      } catch {
        return fallback;
      }
    },
    set(key, value) {
      try {
        window.localStorage.setItem(key, value);
      } catch {
        // Ignore storage errors (private mode / quota)
      }
    },
    getJSON(key, fallback) {
      const raw = this.get(key, null);
      if (raw === null) return fallback;
      try {
        return JSON.parse(raw);
      } catch {
        return fallback;
      }
    },
    setJSON(key, obj) {
      this.set(key, JSON.stringify(obj));
    },
  };

  // Global score backend config (uses Vercel Postgres /api/scores when hosted)
  const GLOBAL_API_URL = "/api/scores";
  const SYNC_DEBOUNCE_MS = 220;
  const POLL_INTERVAL_MS = 2000;
  const isRemoteHost = window.location.protocol === "http:" || window.location.protocol === "https:";

  // Score persistence helper (caches last known global count + falls back locally if offline/file://)
  const ScoreStore = {
    loadLocalCache() {
      const data = SafeStorage.getJSON(STORAGE_KEYS.scores, null);
      return {
        left: Math.max(0, Number.isFinite(Number(data?.left)) ? Math.floor(Number(data.left)) : 0),
        right: Math.max(0, Number.isFinite(Number(data?.right)) ? Math.floor(Number(data.right)) : 0),
      };
    },
    saveLocalCache(scores) {
      SafeStorage.setJSON(STORAGE_KEYS.scores, {
        left: scores.left,
        right: scores.right,
      });
    },
    async fetchGlobal() {
      if (!isRemoteHost) return null;
      const res = await fetch(GLOBAL_API_URL, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      return {
        left: Math.max(0, Number(data.left) || 0),
        right: Math.max(0, Number(data.right) || 0),
      };
    },
    async pushHits(leftDelta, rightDelta) {
      const res = await fetch(GLOBAL_API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "hit", left: leftDelta, right: rightDelta }),
        keepalive: true,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      return {
        left: Math.max(0, Number(data.left) || 0),
        right: Math.max(0, Number(data.right) || 0),
      };
    },
    async resetGlobal(pin) {
      const res = await fetch(GLOBAL_API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reset", pin }),
      });
      if (res.status === 403) {
        const err = new Error("Incorrect owner PIN");
        err.code = "BAD_PIN";
        throw err;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      return {
        left: Math.max(0, Number(data.left) || 0),
        right: Math.max(0, Number(data.right) || 0),
      };
    },
  };

  // IndexedDB store for user-uploaded exact corner face images
  const ImageDB = {
    dbName: "MostPunchableFaceDB",
    storeName: "images",
    _dbPromise: null,
    open() {
      if (this._dbPromise) return this._dbPromise;
      this._dbPromise = new Promise((resolve, reject) => {
        if (!("indexedDB" in window)) {
          reject(new Error("IndexedDB unavailable"));
          return;
        }
        const req = window.indexedDB.open(this.dbName, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(this.storeName)) {
            db.createObjectStore(this.storeName);
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      return this._dbPromise;
    },
    async getAll() {
      try {
        const db = await this.open();
        return await new Promise((resolve, reject) => {
          const tx = db.transaction(this.storeName, "readonly");
          const store = tx.objectStore(this.storeName);
          const result = {};
          const req = store.openCursor();
          req.onsuccess = () => {
            const cursor = req.result;
            if (cursor) {
              result[cursor.key] = cursor.value;
              cursor.continue();
            } else {
              resolve(result);
            }
          };
          req.onerror = () => reject(req.error);
        });
      } catch {
        return {};
      }
    },
    async set(key, value) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(this.storeName, "readwrite");
        tx.objectStore(this.storeName).put(value, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    },
    async remove(key) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(this.storeName, "readwrite");
        tx.objectStore(this.storeName).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    },
  };

  // ===========================
  // APP STATE
  // ===========================
  const state = {
    scores: { left: 0, right: 0 },
    serverScores: { left: 0, right: 0 },
    pendingHits: { left: 0, right: 0 },
    inFlightHits: { left: 0, right: 0 },
    flushTimer: null,
    isFlushing: false,
    syncSeq: 0,
    globalLoaded: false,
    useGlobalApi: isRemoteHost,
    currentLeader: "none",
    muted: SafeStorage.get(STORAGE_KEYS.muted, "0") === "1",
    combo: 0,
    comboTimer: null,
    lastPunchTime: 0,
    lastTargetSide: null,
    lastHand: null,
    activeHandCount: { left: 0, right: 0 },
    activeArms: [],
    toastTimer: null,
    ownerUnlocked: false,
    leftSlotIndex: 0,
    rightSlotIndex: 0,
    uploadedImages: {},
    customLabels: SafeStorage.getJSON(STORAGE_KEYS.labels, {
      "left-0": "",
      "left-1": "",
      "left-2": "",
      right: "",
    }),
  };

  // ===========================
  // WEB AUDIO API SOUND ENGINE
  // ===========================
  const SoundFX = {
    ctx: null,
    noiseBuffer: null,
    ensureContext() {
      if (state.muted) return null;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      if (!this.ctx) {
        this.ctx = new AudioCtx();
        // Pre-build a short crisp white noise buffer for leather slap layer
        const length = Math.floor(this.ctx.sampleRate * 0.14);
        this.noiseBuffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
        const data = this.noiseBuffer.getChannelData(0);
        for (let i = 0; i < length; i += 1) {
          data[i] = Math.random() * 2 - 1;
        }
      }
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    },
    playPunch(combo = 1) {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const pitchJitter = 0.92 + Math.random() * 0.18;
      const comboBoost = Math.min(combo, 12) * 0.015;

      // 1. Low meaty thump
      const osc = ctx.createOscillator();
      const thumpGain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime((165 + comboBoost * 240) * pitchJitter, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.115);

      thumpGain.gain.setValueAtTime(0.48, now);
      thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);

      osc.connect(thumpGain);
      thumpGain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.14);

      // 2. Crisp boxing glove leather crack / slap
      if (this.noiseBuffer) {
        const noise = ctx.createBufferSource();
        noise.buffer = this.noiseBuffer;

        const filter = ctx.createBiquadFilter();
        filter.type = "bandpass";
        filter.frequency.setValueAtTime((1150 + Math.random() * 450) * pitchJitter, now);
        filter.Q.setValueAtTime(1.15, now);

        const crackGain = ctx.createGain();
        crackGain.gain.setValueAtTime(0.36, now);
        crackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);

        noise.connect(filter);
        filter.connect(crackGain);
        crackGain.connect(ctx.destination);
        noise.start(now);
        noise.stop(now + 0.085);
      }

      // 3. Subtle cartoon snap pop
      const popOsc = ctx.createOscillator();
      const popGain = ctx.createGain();
      popOsc.type = "sine";
      popOsc.frequency.setValueAtTime(520 * pitchJitter, now);
      popOsc.frequency.exponentialRampToValueAtTime(140, now + 0.045);

      popGain.gain.setValueAtTime(0.16, now);
      popGain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);

      popOsc.connect(popGain);
      popGain.connect(ctx.destination);
      popOsc.start(now);
      popOsc.stop(now + 0.055);
    },
    playBell(doubleRing = false) {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const strike = (offset) => {
        const t = ctx.currentTime + offset;
        const freqs = [988, 1976, 2940];
        freqs.forEach((f, idx) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = "sine";
          osc.frequency.setValueAtTime(f, t);
          const vol = idx === 0 ? 0.14 : idx === 1 ? 0.07 : 0.035;
          gain.gain.setValueAtTime(vol, t);
          gain.gain.exponentialRampToValueAtTime(0.0008, t + (idx === 0 ? 0.65 : 0.36));
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(t);
          osc.stop(t + 0.7);
        });
      };
      strike(0);
      if (doubleRing) strike(0.17);
    },
    voiceAudio: { left: null, right: null },
    initVoiceLines() {
      const m = window.FACE_ASSETS || {};
      const sources = {
        left: m.leftPunchSound || null,
        right: m.rightPunchSound || null,
      };
      ["left", "right"].forEach((side) => {
        const src = sources[side];
        if (!src || this.voiceAudio[side]) return;
        const audio = new Audio(src);
        audio.preload = "auto";
        audio.volume = 0.95;
        this.voiceAudio[side] = audio;
      });
    },
    playVoice(side) {
      if (state.muted) return;
      this.initVoiceLines();
      const otherSide = side === "left" ? "right" : "left";
      // Stop the opposing corner's voice clip so memes don't talk over each other
      const other = this.voiceAudio[otherSide];
      if (other && !other.paused) {
        other.pause();
        other.currentTime = 0;
      }
      const audio = this.voiceAudio[side];
      if (!audio) return;
      // Let the full voice clip finish during rapid clicks on the same corner
      if (!audio.paused && !audio.ended) return;
      audio.currentTime = 0;
      audio.play().catch(() => {});
    },
    stopAllVoices() {
      ["left", "right"].forEach((side) => {
        const audio = this.voiceAudio[side];
        if (audio && !audio.paused) {
          audio.pause();
          audio.currentTime = 0;
        }
      });
    },
  };

  // ===========================
  // IMAGE RESOLUTION & ROTATION
  // ===========================
  function getManifest() {
    const m = window.FACE_ASSETS || {};
    const rightFaces = Array.isArray(m.rightFaces) && m.rightFaces.length > 0
      ? m.rightFaces
      : m.rightFace
        ? [m.rightFace]
        : [];
    return {
      leftFaces: Array.isArray(m.leftFaces) ? m.leftFaces : [],
      rightFaces,
      rightFace: m.rightFace || null,
    };
  }

  function getLeftSlotData(index) {
    const key = `left-${index}`;
    const manifestLeft = getManifest().leftFaces[index] || null;
    const uploadedSrc = state.uploadedImages[key] || null;
    const customLabel = (state.customLabels[key] || "").trim();
    const defaultLabel = manifestLeft?.label || `Face ${index + 1}`;
    return {
      key,
      index,
      src: uploadedSrc || manifestLeft?.src || null,
      label: customLabel || defaultLabel,
    };
  }

  function getRightSlotData(index = state.rightSlotIndex) {
    const uploadedSrc = state.uploadedImages.right || null;
    const rightList = getManifest().rightFaces;
    const manifestRight = rightList[index] || rightList[0] || null;
    const customLabel = (state.customLabels.right || "").trim();
    const defaultLabel = manifestRight?.label || "Bani";
    return {
      key: "right",
      index,
      hasMultiple: !uploadedSrc && rightList.length > 1,
      src: uploadedSrc || manifestRight?.src || null,
      label: customLabel || defaultLabel,
    };
  }

  // Pick a random index DIFFERENT from the previous load
  function pickNonRepeatingIndex(pool, storageKey) {
    if (pool.length === 0) return 0;
    if (pool.length === 1) {
      SafeStorage.set(storageKey, String(pool[0]));
      return pool[0];
    }

    const lastRaw = SafeStorage.get(storageKey, null);
    const lastIdx = lastRaw !== null ? Number(lastRaw) : -1;
    const candidates = pool.filter((idx) => idx !== lastIdx);
    const chosenPool = candidates.length > 0 ? candidates : pool;
    const picked = chosenPool[Math.floor(Math.random() * chosenPool.length)];
    SafeStorage.set(storageKey, String(picked));
    return picked;
  }

  function pickNextLeftIndex() {
    const allSlots = [0, 1, 2];
    const withImages = allSlots.filter((idx) => Boolean(getLeftSlotData(idx).src));
    const pool = withImages.length > 0 ? withImages : allSlots;
    return pickNonRepeatingIndex(pool, STORAGE_KEYS.lastLeftIdx);
  }

  function pickNextRightIndex() {
    if (state.uploadedImages.right) return 0;
    const rightList = getManifest().rightFaces;
    if (rightList.length <= 1) return 0;
    const pool = rightList.map((_, idx) => idx);
    return pickNonRepeatingIndex(pool, STORAGE_KEYS.lastRightIdx);
  }

  function renderCornerImages() {
    const leftData = getLeftSlotData(state.leftSlotIndex);
    const rightData = getRightSlotData(state.rightSlotIndex);

    // Left face card
    dom.leftCardTag.textContent = `BLUE · #${leftData.index + 1}`;
    dom.leftCardName.textContent = leftData.label;
    dom.leftScoreLabel.textContent = leftData.label.toUpperCase();
    dom.emptyLeftTitle.textContent = `${leftData.label.toUpperCase()} SLOT`;
    dom.cardLeft.setAttribute("aria-label", `Punch ${leftData.label} (left face)`);

    if (leftData.src) {
      dom.imgLeft.src = leftData.src;
      dom.imgLeft.alt = leftData.label;
      dom.imgLeft.hidden = false;
      dom.imgLeftBg.src = leftData.src;
      dom.imgLeftBg.hidden = false;
      dom.emptyLeft.hidden = true;
    } else {
      dom.imgLeft.removeAttribute("src");
      dom.imgLeft.hidden = true;
      dom.imgLeftBg.removeAttribute("src");
      dom.imgLeftBg.hidden = true;
      dom.emptyLeft.hidden = false;
    }

    // Right face card
    dom.rightCardTag.textContent = rightData.hasMultiple ? `RED · #${rightData.index + 1}` : "RED · FIXED";
    dom.rightCardName.textContent = rightData.label;
    dom.rightScoreLabel.textContent = rightData.label.toUpperCase();
    dom.cardRight.setAttribute("aria-label", `Punch ${rightData.label} (right face)`);

    if (rightData.src) {
      dom.imgRight.src = rightData.src;
      dom.imgRight.alt = rightData.label;
      dom.imgRight.hidden = false;
      dom.imgRightBg.src = rightData.src;
      dom.imgRightBg.hidden = false;
      dom.emptyRight.hidden = true;
    } else {
      dom.imgRight.removeAttribute("src");
      dom.imgRight.hidden = true;
      dom.imgRightBg.removeAttribute("src");
      dom.imgRightBg.hidden = true;
      dom.emptyRight.hidden = false;
    }
  }

  // Handle broken image paths gracefully (e.g. typo in assets/manifest.js)
  function attachImageFallback(imgEl, emptyEl, bgEl = null) {
    imgEl.addEventListener("error", () => {
      imgEl.hidden = true;
      if (bgEl) bgEl.hidden = true;
      emptyEl.hidden = false;
    });
  }

  // ===========================
  // SCOREBOARD, CROWN & METER
  // ===========================
  function retriggerClass(el, className) {
    el.classList.remove(className);
    // Force layout flush so rapid repeated clicks restart the animation immediately
    void el.offsetWidth;
    el.classList.add(className);
  }

  function formatNumber(n) {
    return n.toLocaleString("en-US");
  }

  function positionLeaderCrown(switching = false) {
    const leader = state.currentLeader;
    if (leader === "none") {
      dom.leaderCrown.classList.remove("is-visible", "is-switching");
      dom.leaderCrown.dataset.leader = "none";
      return;
    }

    const stageRect = dom.arenaStage.getBoundingClientRect();
    const targetCard = leader === "left" ? dom.cardLeft : dom.cardRight;
    const cardRect = targetCard.getBoundingClientRect();
    const crownW = dom.leaderCrown.offsetWidth || 76;
    const crownH = dom.leaderCrown.offsetHeight || 62;

    const x = cardRect.left - stageRect.left + cardRect.width / 2 - crownW / 2;
    const y = Math.max(0, cardRect.top - stageRect.top - crownH * 1.15);

    dom.leaderCrown.dataset.leader = leader;
    dom.leaderCrown.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(1)`;
    dom.leaderCrown.classList.add("is-visible");

    if (switching) {
      retriggerClass(dom.leaderCrown, "is-switching");
    }
  }

  function renderScores(popSide = null, silent = false) {
    const { left, right } = state.scores;
    const total = left + right;

    dom.leftCount.textContent = formatNumber(left);
    dom.rightCount.textContent = formatNumber(right);
    dom.totalCount.textContent = formatNumber(total);
    dom.leftCardHits.textContent = formatNumber(left);
    dom.rightCardHits.textContent = formatNumber(right);
    dom.ownerLeftTotal.textContent = formatNumber(left);
    dom.ownerRightTotal.textContent = formatNumber(right);

    if (popSide === "left" || popSide === "both") {
      retriggerClass(dom.leftCount, "score-pop");
      retriggerClass(dom.totalCount, "score-pop");
      retriggerClass(dom.leftCardHits, "score-pop");
    }
    if (popSide === "right" || popSide === "both") {
      retriggerClass(dom.rightCount, "score-pop");
      if (popSide !== "both") retriggerClass(dom.totalCount, "score-pop");
      retriggerClass(dom.rightCardHits, "score-pop");
    }

    // Tug-of-war ratio meter
    const leftPct = total === 0 ? 50 : Math.min(94, Math.max(6, (left / total) * 100));
    const rightPct = 100 - leftPct;
    dom.meterLeft.style.width = `${leftPct}%`;
    dom.meterRight.style.width = `${rightPct}%`;
    dom.meterSpark.style.left = `${leftPct}%`;

    // Determine leader and move golden crown
    const prevLeader = state.currentLeader;
    const nextLeader = left > right ? "left" : right > left ? "right" : "none";
    state.currentLeader = nextLeader;

    dom.leftChip.classList.toggle("is-leading", nextLeader === "left");
    dom.rightChip.classList.toggle("is-leading", nextLeader === "right");
    dom.cardLeft.classList.toggle("is-leading", nextLeader === "left");
    dom.cardRight.classList.toggle("is-leading", nextLeader === "right");
    dom.tieChip.classList.toggle("is-visible", total > 0 && nextLeader === "none");

    const leadChanged = prevLeader !== nextLeader;
    positionLeaderCrown(leadChanged && nextLeader !== "none");

    if (!silent && leadChanged && prevLeader !== "none" && nextLeader !== "none") {
      SoundFX.playBell(false);
      const leaderName = nextLeader === "left" ? dom.leftCardName.textContent : dom.rightCardName.textContent;
      showToast(`👑 ${leaderName} takes the crown!`);
    }
  }

  // ===========================
  // COMBO TRACKING
  // ===========================
  function bumpCombo() {
    const now = performance.now();
    if (now - state.lastPunchTime <= COMBO_WINDOW_MS) {
      state.combo += 1;
    } else {
      state.combo = 1;
    }
    state.lastPunchTime = now;

    window.clearTimeout(state.comboTimer);
    state.comboTimer = window.setTimeout(() => {
      state.combo = 0;
      dom.comboBadge.classList.remove("is-visible", "tier-super", "tier-ultra");
    }, COMBO_WINDOW_MS);

    if (state.combo >= 3) {
      dom.comboCount.textContent = `${state.combo}x`;
      let label = "COMBO!";
      dom.comboBadge.classList.remove("tier-super", "tier-ultra");
      if (state.combo >= 20) {
        label = "UNSTOPPABLE!";
        dom.comboBadge.classList.add("tier-ultra");
      } else if (state.combo >= 10) {
        label = "ULTRA COMBO!";
        dom.comboBadge.classList.add("tier-ultra");
      } else if (state.combo >= 5) {
        label = "SUPER COMBO!";
        dom.comboBadge.classList.add("tier-super");
      }
      dom.comboText.textContent = label;
      dom.comboBadge.classList.add("is-visible");
      retriggerClass(dom.comboBadge, "is-pop");

      if (state.combo === 5 || state.combo === 10 || state.combo === 20 || (state.combo > 20 && state.combo % 15 === 0)) {
        SoundFX.playBell(false);
      }
    }
  }

  // ===========================
  // BOXER HAND & PUNCH PHYSICS
  // ===========================
  function choosePunchHand(targetSide) {
    const now = performance.now();
    const isRapidSameSide =
      targetSide === state.lastTargetSide && now - state.lastPunchTime <= COMBO_WINDOW_MS;

    let hand;
    if (isRapidSameSide && state.lastHand) {
      // Alternate both hands on repeated clicks for a one-two combo!
      hand = state.lastHand === "left" ? "right" : "left";
    } else {
      // First punch on a side matches that side's gloved hand
      hand = targetSide;
    }

    state.lastTargetSide = targetSide;
    state.lastHand = hand;
    return hand;
  }

  let gloveUid = 0;

  function createGloveSVG(hand) {
    // Oriented pointing RIGHT (+X axis); mirrored vertically for natural thumb side
    const thumbSide = hand === "left" ? -1 : 1;
    gloveUid += 1;
    const gradId = `flyGlove_${gloveUid}`;
    return `
      <svg viewBox="0 0 112 92" style="transform: scaleY(${thumbSide});" aria-hidden="true">
        <defs>
          <linearGradient id="${gradId}" x1="15%" y1="15%" x2="85%" y2="85%">
            <stop offset="0%" stop-color="#FF657F" />
            <stop offset="48%" stop-color="#FF2E54" />
            <stop offset="100%" stop-color="#B91234" />
          </linearGradient>
        </defs>
        <!-- White wrist cuff -->
        <rect x="4" y="21" width="28" height="50" rx="9" fill="#FFF9EC" stroke="#111" stroke-width="6" />
        <line x1="18" y1="30" x2="18" y2="62" stroke="#FFD60A" stroke-width="6" stroke-linecap="round" />
        <!-- Big glossy fist -->
        <path
          d="M28 20 C44 9 78 9 96 22 C108 32 108 60 95 70 C77 82 43 82 28 71 Z"
          fill="url(#${gradId})"
          stroke="#111"
          stroke-width="6.5"
          stroke-linejoin="round"
        />
        <!-- Thumb pad -->
        <ellipse cx="56" cy="18" rx="18" ry="12" transform="rotate(-10 56 18)" fill="#FF3D60" stroke="#111" stroke-width="6" />
        <!-- Knuckle gloss streak -->
        <path d="M52 34 C66 28 82 32 89 44" fill="none" stroke="#FFC9D4" stroke-width="6.5" stroke-linecap="round" opacity="0.9" />
      </svg>
    `;
  }

  function spawnPunchArm(hand, startX, startY, endX, endY) {
    // Keep DOM super lean even during frantic rapid clicking
    while (state.activeArms.length >= MAX_ACTIVE_ARMS) {
      const oldest = state.activeArms.shift();
      if (oldest && oldest.el.parentNode) {
        oldest.el.remove();
        if (oldest.done) oldest.done();
      }
    }

    const dx = endX - startX;
    const dy = endY - startY;
    const distance = Math.max(40, Math.hypot(dx, dy));
    const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;

    const armEl = document.createElement("div");
    armEl.className = "punch-arm";
    armEl.style.transform = `translate3d(${startX}px, ${startY}px, 0) rotate(${angleDeg}deg)`;

    const shaftEl = document.createElement("div");
    shaftEl.className = "punch-shaft";

    const gloveEl = document.createElement("div");
    gloveEl.className = "punch-glove";
    gloveEl.innerHTML = createGloveSVG(hand);

    armEl.appendChild(shaftEl);
    armEl.appendChild(gloveEl);
    dom.fxLayer.appendChild(armEl);

    const shaftH = shaftEl.offsetHeight || 28;
    const gloveW = gloveEl.offsetWidth || 82;
    const gloveH = gloveEl.offsetHeight || 68;
    const maxShaftLen = Math.max(18, distance - gloveW * 0.62);

    shaftEl.style.top = `${-shaftH / 2}px`;
    gloveEl.style.top = `${-gloveH / 2}px`;

    // Hide corresponding resting glove while this hand is actively punching
    state.activeHandCount[hand] += 1;
    updateIdleGloveVisibility(hand);

    let cleaned = false;
    const finishHand = () => {
      if (cleaned) return;
      cleaned = true;
      state.activeHandCount[hand] = Math.max(0, state.activeHandCount[hand] - 1);
      updateIdleGloveVisibility(hand);
      if (armEl.parentNode) armEl.remove();
      const idx = state.activeArms.indexOf(record);
      if (idx !== -1) state.activeArms.splice(idx, 1);
    };

    const record = { el: armEl, done: finishHand };
    state.activeArms.push(record);

    // Subtle speed-lines trailing toward impact
    spawnSpeedLines(startX, startY, endX, endY, angleDeg, distance);

    // Smooth GPU-accelerated WAAPI punch extension + hit-stop + return (~290ms)
    if (typeof shaftEl.animate === "function" && typeof gloveEl.animate === "function") {
      shaftEl.animate(
        [
          { width: "16px", opacity: 0.95, offset: 0 },
          { width: `${maxShaftLen}px`, opacity: 1, offset: 0.3 },
          { width: `${maxShaftLen * 1.04}px`, opacity: 1, offset: 0.44 },
          { width: "12px", opacity: 0.25, offset: 1 },
        ],
        {
          duration: PUNCH_DURATION_MS,
          easing: "cubic-bezier(0.18, 0.92, 0.28, 1)",
          fill: "forwards",
        }
      );

      const gloveAnim = gloveEl.animate(
        [
          { transform: "translate3d(0px, 0, 0) scale(0.84)", opacity: 1, offset: 0 },
          { transform: `translate3d(${maxShaftLen - 10}px, 0, 0) scale(1.22)`, opacity: 1, offset: 0.3 },
          { transform: `translate3d(${maxShaftLen - 4}px, 0, 0) scale(1.28)`, opacity: 1, offset: 0.44 },
          { transform: "translate3d(0px, 0, 0) scale(0.82)", opacity: 0.15, offset: 1 },
        ],
        {
          duration: PUNCH_DURATION_MS,
          easing: "cubic-bezier(0.18, 0.92, 0.28, 1)",
          fill: "forwards",
        }
      );

      gloveAnim.onfinish = finishHand;
      gloveAnim.oncancel = finishHand;
    } else {
      window.setTimeout(finishHand, PUNCH_DURATION_MS);
    }

    // Defensive cleanup safety timer
    window.setTimeout(finishHand, PUNCH_DURATION_MS + 90);
  }

  function updateIdleGloveVisibility(hand) {
    const el = hand === "left" ? dom.idleGloveLeft : dom.idleGloveRight;
    el.classList.toggle("is-hidden", state.activeHandCount[hand] > 0);
  }

  function spawnSpeedLines(startX, startY, endX, endY, angleDeg, distance) {
    const rad = (angleDeg * Math.PI) / 180;
    const nx = -Math.sin(rad);
    const ny = Math.cos(rad);
    [-16, 16].forEach((offset) => {
      const line = document.createElement("div");
      line.className = "speed-line";
      const lineLen = Math.min(90, distance * 0.36);
      const sx = startX + (endX - startX) * 0.4 + nx * offset;
      const sy = startY + (endY - startY) * 0.4 + ny * offset;
      line.style.left = `${sx}px`;
      line.style.top = `${sy}px`;
      line.style.width = `${lineLen}px`;
      line.style.transform = `rotate(${angleDeg}deg)`;
      dom.fxLayer.appendChild(line);

      if (typeof line.animate === "function") {
        const anim = line.animate(
          [
            { opacity: 0, transform: `rotate(${angleDeg}deg) scaleX(0.3)` },
            { opacity: 0.95, transform: `rotate(${angleDeg}deg) scaleX(1)`, offset: 0.35 },
            { opacity: 0, transform: `rotate(${angleDeg}deg) translateX(26px) scaleX(0.4)` },
          ],
          { duration: 190, easing: "ease-out", fill: "forwards" }
        );
        anim.onfinish = () => line.remove();
      }
      window.setTimeout(() => line.remove(), 260);
    });
  }

  function spawnImpactBurst(x, y) {
    const choice = COMIC_WORDS[Math.floor(Math.random() * COMIC_WORDS.length)];
    const rot = -14 + Math.random() * 28;

    // Expanding shockwave ring
    const ring = document.createElement("div");
    ring.className = "shockwave";
    ring.style.left = `${x}px`;
    ring.style.top = `${y}px`;
    ring.style.borderColor = choice.fill === "#FFFFFF" ? "#FFD60A" : choice.fill;
    dom.fxLayer.appendChild(ring);
    window.setTimeout(() => ring.remove(), 340);

    // Jagged comic starburst with bold word
    const burst = document.createElement("div");
    burst.className = "comic-burst";
    burst.style.left = `${x}px`;
    burst.style.top = `${y}px`;
    burst.style.setProperty("--burst-rot", `${rot.toFixed(1)}deg`);
    burst.style.setProperty("--word-color", choice.wordColor);

    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", "0 0 180 140");
    const poly = document.createElementNS(svgNS, "polygon");
    poly.setAttribute(
      "points",
      "90,4 108,34 146,16 135,50 176,66 138,88 158,122 114,106 90,136 66,106 22,122 42,88 4,66 45,50 34,16 72,34"
    );
    poly.setAttribute("fill", choice.fill);
    poly.setAttribute("stroke", "#111111");
    poly.setAttribute("stroke-width", "6");
    poly.setAttribute("stroke-linejoin", "round");
    svg.appendChild(poly);

    const wordSpan = document.createElement("span");
    wordSpan.className = "comic-burst-word";
    wordSpan.textContent = choice.text;

    burst.appendChild(svg);
    burst.appendChild(wordSpan);
    dom.fxLayer.appendChild(burst);
    window.setTimeout(() => burst.remove(), 520);

    // 4-5 mini comic stars shooting outward
    const starCount = state.combo >= 5 ? 6 : 4;
    for (let i = 0; i < starCount; i += 1) {
      const star = document.createElement("div");
      star.className = "impact-star";
      star.style.left = `${x}px`;
      star.style.top = `${y}px`;
      const angle = (Math.PI * 2 * i) / starCount + (Math.random() - 0.5) * 0.5;
      const dist = 48 + Math.random() * 48;
      const starColor = i % 2 === 0 ? "#FFD60A" : "#FFFFFF";
      star.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l2.9 6.6 7.1.6-5.4 4.7 1.7 7-6.3-3.8L5.7 21l1.7-7L2 9.2l7.1-.6z" fill="${starColor}" stroke="#111" stroke-width="2" stroke-linejoin="round"/></svg>`;
      dom.fxLayer.appendChild(star);

      if (typeof star.animate === "function") {
        const anim = star.animate(
          [
            { transform: "translate(-50%, -50%) scale(0.4) rotate(0deg)", opacity: 1 },
            {
              transform: `translate(calc(-50% + ${(Math.cos(angle) * dist).toFixed(1)}px), calc(-50% + ${(Math.sin(angle) * dist).toFixed(1)}px)) scale(1.15) rotate(${160 + Math.random() * 140}deg)`,
              opacity: 0,
            },
          ],
          { duration: 360 + Math.random() * 120, easing: "cubic-bezier(0.18, 0.9, 0.3, 1)", fill: "forwards" }
        );
        anim.onfinish = () => star.remove();
      }
      window.setTimeout(() => star.remove(), 520);
    }
  }

  function resolveImpactPoint(targetSide, clientX, clientY) {
    const innerEl = targetSide === "left" ? dom.cardLeftInner : dom.cardRightInner;
    const rect = innerEl.getBoundingClientRect();

    // Keyboard activation (0, 0) lands near card center with subtle lively scatter
    if (!Number.isFinite(clientX) || !Number.isFinite(clientY) || (clientX === 0 && clientY === 0)) {
      return {
        x: rect.left + rect.width * 0.5 + (Math.random() - 0.5) * 26,
        y: rect.top + rect.height * 0.48 + (Math.random() - 0.5) * 26,
      };
    }

    // Pointer click lands right where clicked, clamped inside the face frame
    const padX = rect.width * 0.18;
    const padY = rect.height * 0.18;
    return {
      x: Math.min(rect.right - padX, Math.max(rect.left + padX, clientX)),
      y: Math.min(rect.bottom - padY, Math.max(rect.top + padY, clientY)),
    };
  }

  let boxerPoseTimer = null;

  function triggerBoxerLean(hand) {
    dom.boxer.classList.remove("punch-left", "punch-right");
    void dom.boxer.offsetWidth;
    dom.boxer.classList.add(hand === "left" ? "punch-left" : "punch-right");
    window.clearTimeout(boxerPoseTimer);
    boxerPoseTimer = window.setTimeout(() => {
      dom.boxer.classList.remove("punch-left", "punch-right");
    }, 230);
  }

  function recalcDisplayedScores() {
    state.scores = {
      left: state.serverScores.left + state.inFlightHits.left + state.pendingHits.left,
      right: state.serverScores.right + state.inFlightHits.right + state.pendingHits.right,
    };
  }

  function scheduleHitFlush(immediate = false) {
    if (!state.useGlobalApi) return;
    if (immediate) {
      window.clearTimeout(state.flushTimer);
      state.flushTimer = null;
      flushPendingHits();
      return;
    }
    if (state.flushTimer) return;
    state.flushTimer = window.setTimeout(() => {
      state.flushTimer = null;
      flushPendingHits();
    }, SYNC_DEBOUNCE_MS);
  }

  async function flushPendingHits() {
    if (!state.useGlobalApi || state.isFlushing) return;
    const sendLeft = Math.min(100, state.pendingHits.left);
    const sendRight = Math.min(100, state.pendingHits.right);
    if (sendLeft === 0 && sendRight === 0) return;

    state.isFlushing = true;
    state.pendingHits.left -= sendLeft;
    state.pendingHits.right -= sendRight;
    state.inFlightHits.left += sendLeft;
    state.inFlightHits.right += sendRight;

    try {
      state.syncSeq += 1;
      const latest = await ScoreStore.pushHits(sendLeft, sendRight);
      state.serverScores = latest;
      state.inFlightHits.left = Math.max(0, state.inFlightHits.left - sendLeft);
      state.inFlightHits.right = Math.max(0, state.inFlightHits.right - sendRight);
      state.globalLoaded = true;
      recalcDisplayedScores();
      ScoreStore.saveLocalCache(state.scores);
      renderScores(null, true);
    } catch {
      // Restore unsent batch back into pendingHits for retry on next punch/poll
      state.inFlightHits.left = Math.max(0, state.inFlightHits.left - sendLeft);
      state.inFlightHits.right = Math.max(0, state.inFlightHits.right - sendRight);
      state.pendingHits.left += sendLeft;
      state.pendingHits.right += sendRight;
    } finally {
      state.isFlushing = false;
      if (state.pendingHits.left > 0 || state.pendingHits.right > 0) {
        scheduleHitFlush(false);
      }
    }
  }

  function flushWithBeacon() {
    if (!state.useGlobalApi || typeof navigator.sendBeacon !== "function") return;
    const sendLeft = Math.min(100, state.pendingHits.left);
    const sendRight = Math.min(100, state.pendingHits.right);
    if (sendLeft === 0 && sendRight === 0) return;
    const payload = JSON.stringify({ action: "hit", left: sendLeft, right: sendRight });
    const blob = new Blob([payload], { type: "application/json" });
    if (navigator.sendBeacon(GLOBAL_API_URL, blob)) {
      state.pendingHits.left -= sendLeft;
      state.pendingHits.right -= sendRight;
    }
  }

  async function syncGlobalScores(silent = true) {
    if (!state.useGlobalApi || state.isFlushing) return;
    if (state.pendingHits.left > 0 || state.pendingHits.right > 0) {
      await flushPendingHits();
      return;
    }
    const reqSeq = state.syncSeq;
    try {
      const latest = await ScoreStore.fetchGlobal();
      if (!latest) return;
      // Ignore stale GET responses if a punch or reset landed while GET was in flight
      if (reqSeq !== state.syncSeq || state.isFlushing) return;
      const wasLoaded = state.globalLoaded;
      const prevLeft = state.scores.left;
      const prevRight = state.scores.right;
      state.serverScores = latest;
      state.globalLoaded = true;
      recalcDisplayedScores();
      ScoreStore.saveLocalCache(state.scores);
      const leftUp = wasLoaded && state.scores.left > prevLeft;
      const rightUp = wasLoaded && state.scores.right > prevRight;
      const popSide = leftUp && rightUp ? "both" : leftUp ? "left" : rightUp ? "right" : null;
      renderScores(popSide, !wasLoaded || silent);
    } catch {
      if (!state.globalLoaded) {
        // Offline / local static server without /api/scores — fall back smoothly
        state.useGlobalApi = false;
        state.serverScores = ScoreStore.loadLocalCache();
        recalcDisplayedScores();
        renderScores(null, true);
      }
    }
  }

  function renderScoresLoading() {
    dom.leftCount.textContent = "…";
    dom.rightCount.textContent = "…";
    dom.totalCount.textContent = "…";
    dom.leftCardHits.textContent = "…";
    dom.rightCardHits.textContent = "…";
    dom.ownerLeftTotal.textContent = "…";
    dom.ownerRightTotal.textContent = "…";
  }

  // ===========================
  // MAIN PUNCH ACTION
  // ===========================
  function punchFace(targetSide, clientX, clientY) {
    const hand = choosePunchHand(targetSide);

    // 1. Update combo & global hit counter INSTANTLY (0ms latency, batched to Postgres!)
    bumpCombo();
    state.pendingHits[targetSide] += 1;
    recalcDisplayedScores();
    ScoreStore.saveLocalCache(state.scores);
    renderScores(targetSide);
    const shouldFlushNow = state.pendingHits.left + state.pendingHits.right >= 10;
    scheduleHitFlush(shouldFlushNow);

    // 2. Measure exact boxer shoulder anchor & target hit point
    const anchorEl = hand === "left" ? dom.anchorLeft : dom.anchorRight;
    const anchorRect = anchorEl.getBoundingClientRect();
    const startX = anchorRect.left + anchorRect.width / 2;
    const startY = anchorRect.top + anchorRect.height / 2;
    const impact = resolveImpactPoint(targetSide, clientX, clientY);

    // 3. Boxer torso twist / lean recoil into the punch
    triggerBoxerLean(hand);

    // 4. Fire dynamic rubber-hose punching arm & glove
    spawnPunchArm(hand, startX, startY, impact.x, impact.y);

    // 5. Sync impact FX right when the fist collides with the face (~78ms)
    const targetCard = targetSide === "left" ? dom.cardLeft : dom.cardRight;
    const flashEl = targetSide === "left" ? dom.flashLeft : dom.flashRight;

    // Trigger each corner's meme voice line immediately on click gesture
    SoundFX.playVoice(targetSide);

    window.setTimeout(() => {
      SoundFX.playPunch(state.combo);
      retriggerClass(targetCard, "is-punched");
      retriggerClass(flashEl, "is-flashing");
      retriggerClass(dom.appShell, "arena-bump");
      spawnImpactBurst(impact.x, impact.y);
      positionLeaderCrown(false);
    }, IMPACT_DELAY_MS);
  }

  // ===========================
  // TOAST FEEDBACK
  // ===========================
  function showToast(message) {
    dom.toast.textContent = message;
    dom.toast.classList.add("is-visible");
    window.clearTimeout(state.toastTimer);
    state.toastTimer = window.setTimeout(() => {
      dom.toast.classList.remove("is-visible");
    }, 2400);
  }

  // ===========================
  // SOUND MUTE TOGGLE
  // ===========================
  function syncMuteUI() {
    dom.muteBtn.classList.toggle("is-muted", state.muted);
    dom.muteBtn.setAttribute("aria-pressed", String(state.muted));
    dom.muteBtn.setAttribute(
      "aria-label",
      state.muted ? "Unmute punch sound effects" : "Mute punch sound effects"
    );
  }

  dom.muteBtn.addEventListener("click", () => {
    state.muted = !state.muted;
    SafeStorage.set(STORAGE_KEYS.muted, state.muted ? "1" : "0");
    syncMuteUI();
    if (state.muted) {
      SoundFX.stopAllVoices();
    } else {
      SoundFX.playPunch(1);
    }
  });

  // ===========================
  // CARD CLICK & KEYBOARD INPUT
  // ===========================
  // Use pointerdown for instant rapid taps/clicks while keeping keyboard Enter/Space working cleanly
  function wireCard(cardEl, side) {
    let lastPointerDownAt = 0;
    cardEl.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      lastPointerDownAt = performance.now();
      punchFace(side, e.clientX, e.clientY);
    });
    cardEl.addEventListener("click", (e) => {
      if (e.detail > 0 && performance.now() - lastPointerDownAt < 650) return;
      punchFace(side, e.clientX, e.clientY);
    });
  }

  wireCard(dom.cardLeft, "left");
  wireCard(dom.cardRight, "right");

  window.addEventListener("keydown", (e) => {
    // Do not intercept typing when modal is open
    if (!dom.ownerModal.hidden) {
      if (e.key === "Escape") closeOwnerModal();
      return;
    }
    if (e.repeat) return;
    if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") {
      e.preventDefault();
      punchFace("left", 0, 0);
    } else if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") {
      e.preventDefault();
      punchFace("right", 0, 0);
    }
  });

  // ===========================
  // OWNER PANEL (RESET & IMAGES)
  // ===========================
  function getOwnerPin() {
    return SafeStorage.get(STORAGE_KEYS.ownerPin, DEFAULT_OWNER_PIN) || DEFAULT_OWNER_PIN;
  }

  function openOwnerModal() {
    dom.ownerModal.hidden = false;
    dom.ownerPinError.hidden = true;
    dom.ownerPinInput.value = "";

    if (state.ownerUnlocked) {
      dom.ownerGate.hidden = true;
      dom.ownerBody.hidden = false;
      refreshOwnerPreviews();
    } else {
      dom.ownerGate.hidden = false;
      dom.ownerBody.hidden = true;
      window.setTimeout(() => dom.ownerPinInput.focus(), 40);
    }
  }

  function closeOwnerModal() {
    dom.ownerModal.hidden = true;
  }

  function refreshOwnerPreviews() {
    ["left-0", "left-1", "left-2", "right"].forEach((slotKey) => {
      const previewEl = document.getElementById(`preview-${slotKey}`);
      const labelInput = document.getElementById(`label-${slotKey}`);
      if (!previewEl || !labelInput) return;

      const slotData =
        slotKey === "right"
          ? getRightSlotData()
          : getLeftSlotData(Number(slotKey.split("-")[1]));

      labelInput.value = state.customLabels[slotKey] || "";
      previewEl.innerHTML = "";
      if (slotData.src) {
        const img = document.createElement("img");
        img.src = slotData.src;
        img.alt = slotData.label;
        previewEl.appendChild(img);
      } else {
        const span = document.createElement("span");
        span.textContent = "Empty";
        previewEl.appendChild(span);
      }
    });
  }

  if (dom.ownerBtn) dom.ownerBtn.addEventListener("click", openOwnerModal);
  dom.ownerClose.addEventListener("click", closeOwnerModal);
  dom.ownerModal.addEventListener("click", (e) => {
    if (e.target === dom.ownerModal) closeOwnerModal();
  });

  dom.ownerGate.addEventListener("submit", (e) => {
    e.preventDefault();
    const entered = dom.ownerPinInput.value.trim();
    if (entered === getOwnerPin()) {
      state.ownerUnlocked = true;
      state.verifiedPin = entered;
      dom.ownerGate.hidden = true;
      dom.ownerBody.hidden = false;
      dom.ownerPinError.hidden = true;
      refreshOwnerPreviews();
    } else {
      dom.ownerPinError.textContent = "Incorrect owner PIN. Please try again.";
      dom.ownerPinError.hidden = false;
      dom.ownerPinInput.value = "";
      dom.ownerPinInput.focus();
    }
  });

  // Owner tabs
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tab = btn.dataset.tab;
      document.querySelectorAll(".tab-btn").forEach((other) => {
        const active = other === btn;
        other.classList.toggle("is-active", active);
        other.setAttribute("aria-selected", String(active));
      });
      document.getElementById("tab-fight").hidden = tab !== "fight";
      document.getElementById("tab-images").hidden = tab !== "images";
      if (tab === "images") refreshOwnerPreviews();
    });
  });

  // Reset fight counters (owner only — verified server-side when global DB is active)
  dom.resetScoresBtn.addEventListener("click", async () => {
    if (!state.ownerUnlocked) return;
    dom.resetScoresBtn.disabled = true;
    try {
      let zeroed = { left: 0, right: 0 };
      if (state.useGlobalApi) {
        zeroed = await ScoreStore.resetGlobal(state.verifiedPin || getOwnerPin());
      }
      window.clearTimeout(state.flushTimer);
      state.flushTimer = null;
      state.pendingHits = { left: 0, right: 0 };
      state.inFlightHits = { left: 0, right: 0 };
      state.syncSeq += 1;
      state.serverScores = zeroed;
      state.scores = { ...zeroed };
      ScoreStore.saveLocalCache(zeroed);
      state.combo = 0;
      dom.comboBadge.classList.remove("is-visible", "tier-super", "tier-ultra");
      renderScores(null, true);
      SoundFX.playBell(true);
      showToast("Fresh fight! Global scores reset to 0 – 0.");
      closeOwnerModal();
    } catch (err) {
      if (err?.code === "BAD_PIN") {
        showToast("Server rejected PIN. Set OWNER_PIN in Vercel env vars.");
      } else {
        showToast("Could not reset global scores. Try again.");
      }
    } finally {
      dom.resetScoresBtn.disabled = false;
    }
  });

  // Change owner PIN
  dom.pinChangeForm.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!state.ownerUnlocked) return;
    const newPin = dom.newPinInput.value.trim();
    if (newPin.length < 4) {
      showToast("PIN must be at least 4 characters.");
      return;
    }
    SafeStorage.set(STORAGE_KEYS.ownerPin, newPin);
    dom.newPinInput.value = "";
    showToast("Owner PIN updated.");
  });

  // Upload exact face images into IndexedDB
  function readFileAsDataURL(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
  }

  document.querySelectorAll("input[data-upload]").forEach((input) => {
    input.addEventListener("change", async () => {
      if (!state.ownerUnlocked) return;
      const slotKey = input.dataset.upload;
      const file = input.files?.[0];
      if (!file) return;
      try {
        const dataUrl = await readFileAsDataURL(file);
        await ImageDB.set(slotKey, dataUrl);
        state.uploadedImages[slotKey] = dataUrl;
        if (slotKey.startsWith("left-")) {
          state.leftSlotIndex = Number(slotKey.split("-")[1]);
          SafeStorage.set(STORAGE_KEYS.lastLeftIdx, String(state.leftSlotIndex));
        }
        renderCornerImages();
        refreshOwnerPreviews();
        positionLeaderCrown(false);
        showToast("Image saved!");
      } catch {
        showToast("Could not save image in this browser.");
      } finally {
        input.value = "";
      }
    });
  });

  // Clear uploaded image for a slot
  document.querySelectorAll("button[data-clear]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!state.ownerUnlocked) return;
      const slotKey = btn.dataset.clear;
      try {
        await ImageDB.remove(slotKey);
        delete state.uploadedImages[slotKey];
        renderCornerImages();
        refreshOwnerPreviews();
        showToast("Slot cleared.");
      } catch {
        showToast("Could not clear image.");
      }
    });
  });

  // Custom labels
  ["left-0", "left-1", "left-2", "right"].forEach((slotKey) => {
    const labelInput = document.getElementById(`label-${slotKey}`);
    if (!labelInput) return;
    labelInput.addEventListener("input", () => {
      if (!state.ownerUnlocked) return;
      state.customLabels[slotKey] = labelInput.value;
      SafeStorage.setJSON(STORAGE_KEYS.labels, state.customLabels);
      renderCornerImages();
    });
  });

  // Preview next random left face without needing a full reload
  dom.rerollLeftBtn.addEventListener("click", () => {
    state.leftSlotIndex = pickNextLeftIndex();
    renderCornerImages();
    showToast(`Showing Left Face ${state.leftSlotIndex + 1}`);
  });

  // ===========================
  // RESIZE / LAYOUT SYNC
  // ===========================
  const repositionCrown = () => positionLeaderCrown(false);
  window.addEventListener("resize", repositionCrown, { passive: true });
  if ("ResizeObserver" in window) {
    const ro = new ResizeObserver(repositionCrown);
    ro.observe(dom.arenaStage);
    ro.observe(dom.cardLeft);
    ro.observe(dom.cardRight);
  }

  // ===========================
  // BOOTSTRAP
  // ===========================
  async function init() {
    attachImageFallback(dom.imgLeft, dom.emptyLeft, dom.imgLeftBg);
    attachImageFallback(dom.imgRight, dom.emptyRight, dom.imgRightBg);
    syncMuteUI();
    SoundFX.initVoiceLines();

    // Load any owner-uploaded exact images before picking the random faces
    state.uploadedImages = await ImageDB.getAll();
    state.leftSlotIndex = pickNextLeftIndex();
    state.rightSlotIndex = pickNextRightIndex();

    renderCornerImages();
    if (isRemoteHost) {
      renderScoresLoading();
      await syncGlobalScores(true);
      // Keep scoreboard live across all users automatically (no refresh needed!)
      window.setInterval(() => {
        if (document.visibilityState === "visible") {
          syncGlobalScores(false);
        }
      }, POLL_INTERVAL_MS);
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") {
          flushWithBeacon();
        } else {
          syncGlobalScores(false);
        }
      });
      window.addEventListener("pagehide", flushWithBeacon);
    } else {
      state.serverScores = ScoreStore.loadLocalCache();
      recalcDisplayedScores();
      renderScores(null, true);
    }
    requestAnimationFrame(() => positionLeaderCrown(false));

    // Hidden owner access via URL query param (?owner=1)
    if (new URLSearchParams(window.location.search).get("owner") === "1") {
      openOwnerModal();
    }
  }

  init();
})();
