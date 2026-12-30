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

  function cleanSpeechText(text) {
    return String(text || '')
      .replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, '')
      .replace(/[✨🚀💻👑🍗📱🎩📈🙏🛵⚖️🧋🐉🐶🦅🎰🎉🔥❄️💥🚧🏥⛓️🛡️💎🃏📍🗺️📂📡🏆🤖⏸️▶️🔊🗣️]/g, '')
      .replace(/[｜|]/g, '，')
      .replace(/[～~]/g, '，')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function pickBestWebVoice(gender) {
    if (typeof window.speechSynthesis === 'undefined') return null;
    const voices = window.speechSynthesis.getVoices() || [];
    const tw = voices.filter(function (v) { return /zh[-_]TW|cmn[-_]TW/i.test(v.lang); });
    const pool = tw.length > 0 ? tw : voices.filter(function (v) { return /^zh/i.test(v.lang); });
    if (pool.length === 0) return null;

    function score(v) {
      const n = (v.name || '').toLowerCase();
      let s = 0;
      if (/zh[-_]TW/i.test(v.lang)) s += 100;
      if (n.indexOf('natural') >= 0 || n.indexOf('neural') >= 0 || n.indexOf('online') >= 0) s += 260;
      if (n.indexOf('google') >= 0) s += 180;
      if (n.indexOf('hsiaochen') >= 0 || n.indexOf('hsiaoyu') >= 0 || n.indexOf('meijia') >= 0) s += 160;
      if (n.indexOf('yunjhe') >= 0) s += 150;
      if (gender === 'male' && (n.indexOf('yunjhe') >= 0 || n.indexOf('zhiwei') >= 0 || n.indexOf('male') >= 0)) s += 90;
      if (gender !== 'male' && (n.indexOf('hsiaochen') >= 0 || n.indexOf('hsiaoyu') >= 0 || n.indexOf('meijia') >= 0 || n.indexOf('yating') >= 0 || n.indexOf('female') >= 0)) s += 90;
      return s;
    }

    return pool.slice().sort(function (a, b) { return score(b) - score(a); })[0];
  }

  // Returns a Promise that resolves ONLY AFTER speech finishes (or reading time if voice muted)
  function speakAndWait(text, voiceProfile, speedFactor) {
    const sp = speedFactor || 1;
    if (!text) return Promise.resolve();
    const cleanText = cleanSpeechText(text);
    if (!cleanText) return Promise.resolve();
    const estReadMs = Math.max(1500, Math.min(5500, Math.round((cleanText.length * 195 + 750) / sp)));

    if (!voiceEnabled) {
      return new Promise(function (resolve) { setTimeout(resolve, estReadMs); });
    }

    const gender = (voiceProfile && voiceProfile.gender) || 'female';
    const rawPitch = (voiceProfile && voiceProfile.pitch) || 1.02;
    const pitch = Math.max(0.92, Math.min(1.12, rawPitch));
    const rate = Math.max(0.92, Math.min(1.16, ((voiceProfile && voiceProfile.rate) || 1.02) * (sp > 1.5 ? 1.1 : 1.0)));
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
      const safetyTimer = setTimeout(finish, Math.max(estReadMs + 1600, 3200));
      pendingTtsResolvers[uttId] = finish;

      // 1. Native Android Neural TextToSpeech with gender/style voice matching & utteranceId callback
      if (window.AndroidBridge && typeof window.AndroidBridge.speakWithVoice === 'function') {
        try {
          const started = window.AndroidBridge.speakWithVoice(uttId, cleanText, Number(pitch), Number(rate), String(gender));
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

      // 2. Web Browser SpeechSynthesis preferring Natural/Neural/Google zh-TW voices
      if (typeof window.speechSynthesis !== 'undefined') {
        try {
          window.speechSynthesis.cancel();
          const utter = new SpeechSynthesisUtterance(cleanText);
          utter.lang = 'zh-TW';
          utter.pitch = pitch;
          utter.rate = rate;
          const bestVoice = pickBestWebVoice(gender);
          if (bestVoice) utter.voice = bestVoice;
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
