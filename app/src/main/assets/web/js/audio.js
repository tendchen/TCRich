window.TCRich = window.TCRich || {};

(function () {
  let audioCtx = null;
  let sfxEnabled = true;
  let voiceEnabled = true;
  let pendingTtsResolvers = {};
  let utteranceSeq = 1;

  function ensureCtx() {
    if (!sfxEnabled) return null;
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(function () {});
    }
    return audioCtx;
  }

  function playTone(freq, duration, type, volume, delay) {
    const ctx = ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime + (delay || 0);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(volume || 0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  const SFX = {
    click: function () { playTone(620, 0.05, 'triangle', 0.1); },
    dice: function () {
      // Initial hand-shake & toss onto the board (synced per-flip ticks follow in renderer.js)
      playTone(340, 0.032, 'triangle', 0.075, 0);
      playTone(460, 0.03, 'triangle', 0.065, 0.045);
      playTone(390, 0.034, 'triangle', 0.07, 0.095);
    },
    diceTick: function (progress) {
      // Realistic wooden/ivory die clack that slows down and deepens slightly for suspense
      const p = Math.max(0, Math.min(1, Number(progress) || 0));
      const baseFreq = 580 - p * 170 + (Math.random() - 0.5) * 55;
      const vol = 0.075 + p * 0.055;
      playTone(baseFreq, 0.028 + p * 0.014, 'triangle', vol, 0);
      playTone(baseFreq * 2.15, 0.014, 'sine', vol * 0.45, 0.004);
    },
    diceLand: function () {
      // Crisp final wooden settle + subtle bright reveal chime
      playTone(280, 0.055, 'triangle', 0.13, 0);
      playTone(784, 0.07, 'sine', 0.09, 0.025);
      playTone(1046.5, 0.14, 'sine', 0.1, 0.08);
    },
    step: function (idx) { playTone(360 + (idx % 6) * 45, 0.07, 'sine', 0.09); },
    scooter: function () { playTone(160, 0.09, 'sawtooth', 0.06); playTone(210, 0.08, 'sawtooth', 0.05, 0.06); },
    car: function () { playTone(110, 0.1, 'sawtooth', 0.07); playTone(170, 0.1, 'triangle', 0.06, 0.06); },
    coin: function () {
      playTone(987.77, 0.09, 'sine', 0.14, 0);
      playTone(1318.51, 0.22, 'sine', 0.14, 0.08);
    },
    build: function () {
      playTone(320, 0.08, 'triangle', 0.14, 0);
      playTone(440, 0.08, 'triangle', 0.14, 0.09);
      playTone(660, 0.18, 'triangle', 0.16, 0.18);
    },
    pay: function () {
      playTone(440, 0.1, 'sawtooth', 0.08, 0);
      playTone(311, 0.18, 'sawtooth', 0.08, 0.1);
    },
    card: function () {
      playTone(523, 0.07, 'sine', 0.12, 0);
      playTone(659, 0.07, 'sine', 0.12, 0.06);
      playTone(784, 0.14, 'sine', 0.13, 0.12);
    },
    bomb: function () {
      playTone(130, 0.22, 'sawtooth', 0.18, 0);
      playTone(85, 0.3, 'square', 0.15, 0.08);
    },
    jail: function () {
      playTone(680, 0.16, 'sawtooth', 0.11, 0);
      playTone(520, 0.18, 'sawtooth', 0.11, 0.18);
      playTone(680, 0.16, 'sawtooth', 0.11, 0.36);
    },
    stock: function () {
      playTone(880, 0.08, 'triangle', 0.12, 0);
      playTone(1174, 0.14, 'triangle', 0.12, 0.08);
    },
    pop: function () {
      playTone(740, 0.05, 'sine', 0.14, 0);
      playTone(1120, 0.08, 'sine', 0.11, 0.04);
    },
    win: function () {
      const notes = [523, 659, 784, 1046, 784, 1046];
      const times = [0, 0.11, 0.22, 0.34, 0.5, 0.62];
      notes.forEach(function (n, i) { playTone(n, 0.24, 'triangle', 0.16, times[i]); });
    }
  };

  function playGlide(freqStart, freqEnd, duration, type, volume, delay) {
    const ctx = ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime + (delay || 0);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + duration);
    gain.gain.setValueAtTime(volume || 0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  // Distinct, charming ~140ms signature audio cues played subtly as each character starts speaking
  const VOICE_CUES = {
    dragonChirp: function () {
      // 龍龍: playful cute rising baby-dragon squeak
      playGlide(660, 1080, 0.08, 'sine', 0.075, 0);
      playGlide(880, 1320, 0.09, 'triangle', 0.065, 0.075);
    },
    dogBark: function () {
      // 藍可: bouncy energetic double-yip rhythm
      playGlide(340, 560, 0.055, 'triangle', 0.085, 0);
      playGlide(410, 680, 0.065, 'triangle', 0.08, 0.075);
    },
    birdChirp: function () {
      // 小英: crisp sparkling high eagle/bird whistle trill
      playGlide(1280, 2100, 0.065, 'sine', 0.065, 0);
      playGlide(1950, 1480, 0.055, 'sine', 0.055, 0.068);
      playGlide(1650, 2320, 0.065, 'sine', 0.06, 0.125);
    },
    techBeep: function () {
      // 工程師阿明: crisp mechanical keyboard / terminal double-beep
      playTone(880, 0.04, 'square', 0.035, 0);
      playTone(1174, 0.055, 'triangle', 0.055, 0.055);
    },
    bossRing: function () {
      // 包租婆美鳳姐: commanding cash-register / rent-collector bell
      playTone(1046.5, 0.06, 'triangle', 0.075, 0);
      playTone(1396.9, 0.13, 'sine', 0.08, 0.065);
    },
    marketGong: function () {
      // 夜市王阿豪: lively warm Taiwanese night-market gong thump
      playTone(196, 0.14, 'triangle', 0.095, 0);
      playTone(293.7, 0.13, 'sawtooth', 0.045, 0.015);
      playTone(392, 0.11, 'sine', 0.06, 0.05);
    },
    popSparkle: function () {
      // 流量網紅小美: bubbly livestream heart-pop triplet
      playTone(784, 0.045, 'sine', 0.065, 0);
      playTone(1046.5, 0.045, 'sine', 0.065, 0.05);
      playTone(1568, 0.08, 'sine', 0.07, 0.10);
    },
    tycoonBass: function () {
      // 傳產陳董: deep authoritative resonant tycoon chord
      playTone(110, 0.17, 'triangle', 0.11, 0);
      playTone(164.8, 0.16, 'sine', 0.08, 0.025);
    },
    tickerUp: function () {
      // 少年股神阿宅: rapid limit-up stock ticker climb
      playTone(587, 0.035, 'triangle', 0.06, 0);
      playTone(740, 0.035, 'triangle', 0.06, 0.04);
      playTone(880, 0.035, 'triangle', 0.065, 0.08);
      playTone(1174, 0.075, 'sine', 0.07, 0.12);
    },
    templeBell: function () {
      // 媽祖代言人阿嬤: warm serene temple chime
      playTone(523.25, 0.18, 'sine', 0.075, 0);
      playTone(784, 0.14, 'sine', 0.045, 0.02);
    },
    scooterHorn: function () {
      // 外送特攻阿凱: peppy double scooter horn beep-beep
      playTone(554, 0.055, 'sawtooth', 0.04, 0);
      playTone(698, 0.055, 'triangle', 0.055, 0);
      playTone(554, 0.065, 'sawtooth', 0.04, 0.08);
      playTone(698, 0.065, 'triangle', 0.055, 0.08);
    },
    gavelTap: function () {
      // 金牌林律師: decisive courtroom gavel double-knock
      playGlide(340, 175, 0.045, 'triangle', 0.095, 0);
      playGlide(320, 165, 0.05, 'triangle', 0.09, 0.085);
    },
    bobaShake: function () {
      // 手搖飲珍妮: sweet bubbly shaker chime
      playGlide(740, 988, 0.06, 'sine', 0.06, 0);
      playGlide(988, 1318, 0.08, 'sine', 0.065, 0.065);
    }
  };

  function playVoiceCue(cueName) {
    if (!sfxEnabled || !cueName) return;
    const fn = VOICE_CUES[cueName];
    if (fn) {
      try { fn(); } catch (e) {}
    }
  }

  // Called by Android Native AndroidBridge UtteranceProgressListener when speech truly finishes!
  window.onAndroidTtsDone = function (uttId) {
    const fn = pendingTtsResolvers[uttId];
    if (fn) {
      delete pendingTtsResolvers[uttId];
      fn();
    }
  };

  function resolveAllPending() {
    Object.keys(pendingTtsResolvers).forEach(function (k) {
      const fn = pendingTtsResolvers[k];
      delete pendingTtsResolvers[k];
      try { fn(); } catch (e) {}
    });
  }

  // Pre-warm web speechSynthesis voices so distinct voices are ready on first line
  if (typeof window.speechSynthesis !== 'undefined') {
    try {
      window.speechSynthesis.getVoices();
      if (typeof window.speechSynthesis.onvoiceschanged !== 'undefined') {
        window.speechSynthesis.onvoiceschanged = function () {
          try { window.speechSynthesis.getVoices(); } catch (e) {}
        };
      }
    } catch (e) {}
  }

  function cleanSpeechText(text) {
    return String(text || '')
      .replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, '')
      .replace(/[✨🚀💻👑🍗📱🎩📈🙏🛵⚖️🧋🐉🐶🦅🎰🎉🔥❄️💥🚧🏥⛓️🛡️💎🃏📍🗺️📂📡🏆🤖⏸️▶️🔊🗣️]/g, '')
      .replace(/[｜|]/g, '，')
      .replace(/[～~]/g, '，')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function pickBestWebVoice(voiceStyle) {
    if (typeof window.speechSynthesis === 'undefined') return { voice: null, hasTrueMale: false };
    const voices = window.speechSynthesis.getVoices() || [];
    const tw = voices.filter(function (v) { return /zh[-_]TW|cmn[-_]TW/i.test(v.lang); });
    const pool = tw.length > 0 ? tw : voices.filter(function (v) { return /^zh/i.test(v.lang); });
    if (pool.length === 0) return { voice: null, hasTrueMale: false };

    function qualityScore(v) {
      const n = (v.name || '').toLowerCase();
      let s = 0;
      if (/zh[-_]TW|cmn[-_]TW/i.test(v.lang)) s += 120;
      if (n.indexOf('natural') >= 0 || n.indexOf('neural') >= 0 || n.indexOf('online') >= 0) s += 260;
      if (n.indexOf('google') >= 0) s += 180;
      if (n.indexOf('hsiaochen') >= 0 || n.indexOf('hsiaoyu') >= 0 || n.indexOf('meijia') >= 0) s += 160;
      if (n.indexOf('yunjhe') >= 0 || n.indexOf('yunxi') >= 0) s += 155;
      return s;
    }

    function isMaleVoice(v) {
      const n = (v.name || '').toLowerCase();
      return n.indexOf('yunjhe') >= 0 || n.indexOf('zhiwei') >= 0 || n.indexOf('yunxi') >= 0 ||
        n.indexOf('yunyang') >= 0 || n.indexOf('kangkang') >= 0 || n.indexOf('ctd') >= 0 ||
        n.indexOf('tpe') >= 0 || /\bmale\b/.test(n);
    }

    function isFemaleVoice(v) {
      const n = (v.name || '').toLowerCase();
      return n.indexOf('hsiaochen') >= 0 || n.indexOf('hsiaoyu') >= 0 || n.indexOf('meijia') >= 0 ||
        n.indexOf('yating') >= 0 || n.indexOf('hanhan') >= 0 || n.indexOf('xiaoxiao') >= 0 ||
        n.indexOf('ctc') >= 0 || n.indexOf('cte') >= 0 || n.indexOf('tpd') >= 0 || /\bfemale\b/.test(n);
    }

    const sorted = pool.slice().sort(function (a, b) { return qualityScore(b) - qualityScore(a); });
    const malePool = sorted.filter(isMaleVoice);
    const femalePool = sorted.filter(function (v) { return !isMaleVoice(v) || isFemaleVoice(v); });
    const fallback = sorted[0];
    const style = String(voiceStyle || 'female').toLowerCase();

    let chosen = fallback;
    if (style === 'male_deep') {
      chosen = malePool[1] || malePool[0] || fallback;
    } else if (style === 'male' || style.indexOf('male_') === 0) {
      chosen = malePool[0] || fallback;
    } else if (style === 'child' || style === 'female_bright') {
      chosen = femalePool[1] || femalePool[0] || fallback;
    } else if (style === 'female_mature' || style === 'female_elder') {
      chosen = femalePool[2] || femalePool[femalePool.length - 1] || fallback;
    } else {
      chosen = femalePool[0] || fallback;
    }
    return { voice: chosen, hasTrueMale: malePool.length > 0 };
  }

  // Returns a Promise that resolves ONLY AFTER speech finishes (or reading time if voice muted)
  function speakAndWait(text, voiceProfile, speedFactor) {
    const sp = speedFactor || 1;
    if (!text) return Promise.resolve();
    const cleanText = cleanSpeechText(text);
    if (!cleanText) return Promise.resolve();

    const style = (voiceProfile && (voiceProfile.style || voiceProfile.gender)) || 'female';
    const rawPitch = (voiceProfile && voiceProfile.pitch) || 1.02;
    const pitch = Math.max(0.58, Math.min(1.62, rawPitch));
    const baseRate = (voiceProfile && voiceProfile.rate) || 1.02;
    const rate = Math.max(0.76, Math.min(1.36, baseRate * (sp > 1.5 ? 1.12 : 1.0)));
    const estReadMs = Math.max(1450, Math.min(5800, Math.round((cleanText.length * 195 / Math.max(0.75, rate) + 720) / sp)));

    if (!voiceEnabled) {
      return new Promise(function (resolve) { setTimeout(resolve, estReadMs); });
    }

    // Play character's subtle signature audio motif so players recognize who's talking immediately!
    if (voiceProfile && voiceProfile.cue) {
      playVoiceCue(voiceProfile.cue);
    }

    const uttId = 'utt_' + (utteranceSeq++);

    return new Promise(function (resolve) {
      let settled = false;
      function finish() {
        if (settled) return;
        settled = true;
        delete pendingTtsResolvers[uttId];
        clearTimeout(safetyTimer);
        // Tiny pause after speech ends so turn transition feels natural & unhurried
        setTimeout(resolve, Math.round(350 / sp));
      }

      // Safety fallback timeout so game never hangs even if TTS engine is missing on device
      const safetyTimer = setTimeout(finish, Math.max(estReadMs + 1800, 3400));
      pendingTtsResolvers[uttId] = finish;

      // 1. Native Android Neural TextToSpeech with distinct speaker style & expressive pitch/rate
      if (window.AndroidBridge && typeof window.AndroidBridge.speakWithVoice === 'function') {
        try {
          const started = window.AndroidBridge.speakWithVoice(uttId, cleanText, Number(pitch), Number(rate), String(style));
          if (!started) {
            clearTimeout(safetyTimer);
            setTimeout(finish, estReadMs);
          }
          return;
        } catch (e) {}
      } else if (window.AndroidBridge && typeof window.AndroidBridge.speakWithId === 'function') {
        try {
          const started = window.AndroidBridge.speakWithId(uttId, cleanText, Number(pitch), Number(rate));
          if (!started) {
            clearTimeout(safetyTimer);
            setTimeout(finish, estReadMs);
          }
          return;
        } catch (e) {}
      } else if (window.AndroidBridge && typeof window.AndroidBridge.speak === 'function') {
        try {
          window.AndroidBridge.speak(cleanText, Number(pitch), Number(rate));
          clearTimeout(safetyTimer);
          setTimeout(finish, estReadMs);
          return;
        } catch (e) {}
      }

      // 2. Web Browser SpeechSynthesis preferring distinct Natural/Neural/Google zh-TW voices
      if (typeof window.speechSynthesis !== 'undefined') {
        try {
          window.speechSynthesis.cancel();
          const utter = new SpeechSynthesisUtterance(cleanText);
          utter.lang = 'zh-TW';
          const picked = pickBestWebVoice(style);
          if (picked.voice) utter.voice = picked.voice;
          const wantsMale = style === 'male' || style.indexOf('male_') === 0;
          const webPitch = (wantsMale && !picked.hasTrueMale)
            ? Math.max(0.55, Math.min(1.12, pitch * 0.80))
            : pitch;
          utter.pitch = webPitch;
          utter.rate = rate;
          utter.onend = finish;
          utter.onerror = finish;
          window.speechSynthesis.speak(utter);
          return;
        } catch (e) {}
      }

      // 3. Fallback reading timer
      clearTimeout(safetyTimer);
      setTimeout(finish, estReadMs);
    });
  }

  function speak(text, voiceProfile) {
    speakAndWait(text, voiceProfile, 1);
  }

  function vibrate(ms) {
    if (window.AndroidBridge && typeof window.AndroidBridge.vibrate === 'function') {
      try { window.AndroidBridge.vibrate(ms || 30); return; } catch (e) {}
    }
    if (navigator.vibrate) {
      try { navigator.vibrate(ms || 30); } catch (e) {}
    }
  }

  window.TCRich.Audio = {
    play: function (name, arg) { if (SFX[name]) SFX[name](arg); },
    speak: speak,
    speakAndWait: speakAndWait,
    vibrate: vibrate,
    setSfxEnabled: function (v) { sfxEnabled = !!v; },
    setVoiceEnabled: function (v) {
      voiceEnabled = !!v;
      if (!voiceEnabled) {
        resolveAllPending();
        if (window.AndroidBridge && window.AndroidBridge.stopSpeak) {
          try { window.AndroidBridge.stopSpeak(); } catch (e) {}
        }
        if (window.speechSynthesis) {
          try { window.speechSynthesis.cancel(); } catch (e) {}
        }
      }
    },
    isSfxEnabled: function () { return sfxEnabled; },
    isVoiceEnabled: function () { return voiceEnabled; }
  };
})();
