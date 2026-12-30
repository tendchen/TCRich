window.TCRich = window.TCRich || {};

(function () {
  const PREFIX = 'tcrich_save_slot_';
  const SLOTS = ['autosave', 'slot1', 'slot2', 'slot3'];

  function readRaw(key) {
    if (window.AndroidBridge && typeof window.AndroidBridge.loadData === 'function') {
      try {
        const nativeVal = window.AndroidBridge.loadData(key);
        if (nativeVal && nativeVal.length > 0) return nativeVal;
      } catch (e) {}
    }
    try {
      return localStorage.getItem(key);
    } catch (e) {
      return null;
    }
  }

  function writeRaw(key, value) {
    let ok = false;
    try {
      localStorage.setItem(key, value);
      ok = true;
    } catch (e) {}
    if (window.AndroidBridge && typeof window.AndroidBridge.saveData === 'function') {
      try {
        window.AndroidBridge.saveData(key, value);
        ok = true;
      } catch (e) {}
    }
    return ok;
  }

  function removeRaw(key) {
    try { localStorage.removeItem(key); } catch (e) {}
    if (window.AndroidBridge && typeof window.AndroidBridge.deleteData === 'function') {
      try { window.AndroidBridge.deleteData(key); } catch (e) {}
    }
  }

  function buildMeta(state) {
    const map = window.TCRich.Maps.getById(state.mapId);
    const activePlayers = state.players.filter(function (p) { return !p.bankrupt; });
    const sorted = state.players.slice().sort(function (a, b) {
      return window.TCRich.Engine.calcNetWorth(state, b) - window.TCRich.Engine.calcNetWorth(state, a);
    });
    const leader = sorted[0];
    return {
      savedAt: Date.now(),
      mapId: state.mapId,
      mapName: map ? map.name : state.mapId,
      round: state.round,
      maxRounds: state.settings.maxRounds,
      playerCount: state.players.length,
      aliveCount: activePlayers.length,
      leaderName: leader ? leader.name : '-',
      leaderWorth: leader ? window.TCRich.Engine.calcNetWorth(state, leader) : 0,
      presetName: state.settings.presetName || '標準局'
    };
  }

  window.TCRich.Storage = {
    SLOTS: SLOTS,
    saveToSlot: function (slotId, state) {
      const payload = {
        version: 1,
        meta: buildMeta(state),
        state: JSON.parse(JSON.stringify(state))
      };
      return writeRaw(PREFIX + slotId, JSON.stringify(payload));
    },
    loadFromSlot: function (slotId) {
      const raw = readRaw(PREFIX + slotId);
      if (!raw) return null;
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || !parsed.state || !Array.isArray(parsed.state.players)) return null;
        return parsed;
      } catch (e) {
        return null;
      }
    },
    deleteSlot: function (slotId) {
      removeRaw(PREFIX + slotId);
    },
    listSlots: function () {
      return SLOTS.map(function (slotId) {
        const data = window.TCRich.Storage.loadFromSlot(slotId);
        return {
          slotId: slotId,
          label: slotId === 'autosave' ? '自動存檔 (Auto)' : ('存檔欄位 ' + slotId.replace('slot', '')),
          meta: data ? data.meta : null
        };
      });
    },
    exportJson: function (state) {
      const payload = {
        version: 1,
        meta: buildMeta(state),
        state: state
      };
      return JSON.stringify(payload, null, 2);
    },
    parseImportJson: function (jsonText) {
      const parsed = JSON.parse(jsonText);
      const st = parsed.state || parsed;
      if (!st || !st.mapId || !Array.isArray(st.players) || !Array.isArray(st.tiles)) {
        throw new Error('無效的存檔檔案格式');
      }
      return st;
    }
  };
})();
