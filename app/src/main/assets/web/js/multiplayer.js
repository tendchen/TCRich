window.TCRich = window.TCRich || {};

(function () {
  let ws = null;
  let mode = 'offline'; // 'offline' | 'host' | 'client'
  let myPeerId = 'peer_' + Math.random().toString(36).slice(2, 9);
  let myName = '台灣玩家';
  let myCharId = 'aming';
  let roomInfo = null; // { roomName, hostUrl, wsUrl, players: [{peerId, name, charId, isHost}] }
  let discoveredRooms = [];
  let listeners = {};

  function emit(event, data) {
    const list = listeners[event] || [];
    list.forEach(function (fn) {
      try { fn(data); } catch (e) {}
    });
  }

  function on(event, fn) {
    if (!listeners[event]) listeners[event] = [];
    listeners[event].push(fn);
  }

  function sendRaw(obj) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(obj));
    }
  }

  function connectWebSocket(wsUrl, onOpenCallback) {
    disconnect(false);
    try {
      ws = new WebSocket(wsUrl);
    } catch (e) {
      emit('error', '無法建立連線：' + e.message);
      return;
    }

    ws.onopen = function () {
      sendRaw({
        type: 'hello',
        peerId: myPeerId,
        name: myName,
        charId: myCharId,
        isHost: mode === 'host'
      });
      if (onOpenCallback) onOpenCallback();
      emit('connected', { mode: mode, wsUrl: wsUrl });
    };

    ws.onmessage = function (evt) {
      try {
        const msg = JSON.parse(evt.data);
        if (msg.type === 'lobby_update') {
          roomInfo = Object.assign(roomInfo || {}, msg.room);
          emit('lobby_update', roomInfo);
        } else if (msg.type === 'state_sync') {
          emit('state_sync', msg.state);
        } else if (msg.type === 'client_action') {
          emit('client_action', msg);
        } else if (msg.type === 'emote') {
          emit('emote', msg);
        } else if (msg.type === 'game_start') {
          emit('game_start', msg.state);
        }
      } catch (e) {}
    };

    ws.onerror = function () {
      emit('error', '連線發生錯誤，請確認是否在同一個 Wi-Fi 下');
    };

    ws.onclose = function () {
      if (mode !== 'offline') {
        emit('disconnected', {});
      }
    };
  }

  // Called by Android Native LanDiscoveryManager when rooms on same Wi-Fi are found!
  window.onLanRoomsUpdated = function (roomsJson) {
    try {
      const list = typeof roomsJson === 'string' ? JSON.parse(roomsJson) : roomsJson;
      if (Array.isArray(list)) {
        discoveredRooms = list;
        emit('rooms_discovered', discoveredRooms);
      }
    } catch (e) {}
  };

  function startHosting(roomName, mapId, playerName, charId) {
    myName = playerName || '房主';
    myCharId = charId || 'aming';
    mode = 'host';

    // Case 1: Inside Android App -> Start Native Embedded Kotlin HTTP + WebSocket Server & NSD/UDP Broadcast!
    if (window.AndroidBridge && typeof window.AndroidBridge.startLanHost === 'function') {
      try {
        const resJson = window.AndroidBridge.startLanHost(roomName || '台灣大富翁房間', mapId || 'grand_taiwan');
        const info = JSON.parse(resJson);
        if (!info.ok) {
          mode = 'offline';
          emit('error', info.error || '啟動區網主機失敗');
          return null;
        }
        roomInfo = {
          roomName: info.roomName,
          hostUrl: info.httpUrl,
          wsUrl: info.wsUrl,
          ip: info.ip,
          port: info.port,
          mapId: mapId,
          players: []
        };
        connectWebSocket(info.wsUrl);
        return roomInfo;
      } catch (e) {
        mode = 'offline';
        emit('error', '啟動區網失敗：' + e.message);
        return null;
      }
    }

    function isStaticWebHosting() {
      if (!window.location || !window.location.hostname) return false;
      const h = window.location.hostname.toLowerCase();
      return h.endsWith('.github.io') || h.endsWith('.pages.dev') || h.endsWith('.netlify.app') || h.endsWith('.vercel.app');
    }

    // Case 2: Running in a Web Browser served by our Node.js LAN Server (http://<ip>:8765)
    if (window.location && /^https?:$/i.test(window.location.protocol)) {
      if (isStaticWebHosting()) {
        mode = 'offline';
        emit('error', '目前為 GitHub Pages 線上靜態版，支援「同機 2～8 人輪流玩」與「電腦 AI 對戰」！若需同 Wi-Fi 跨裝置連線，請使用 Android App 開房或在本機啟動 web-server。');
        return null;
      }
      const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = wsProto + '//' + window.location.host + '/ws';
      roomInfo = {
        roomName: roomName || '網頁區網房間',
        hostUrl: window.location.origin,
        wsUrl: wsUrl,
        ip: window.location.hostname,
        port: window.location.port || 8765,
        mapId: mapId,
        players: []
      };
      connectWebSocket(wsUrl, function () {
        sendRaw({ type: 'host_config', roomName: roomInfo.roomName, mapId: mapId });
      });
      return roomInfo;
    }

    mode = 'offline';
    emit('error', '單機檔案模式 (file://) 無法直接建立伺服器，請使用 Android App 開房，或執行 web-server/start-web.bat 開啟網頁區網伺服器！');
    return null;
  }

  function joinRoom(hostIpOrUrl, port, playerName, charId) {
    myName = playerName || '參戰玩家';
    myCharId = charId || 'meifeng';
    mode = 'client';

    let wsUrl = hostIpOrUrl.trim();
    if (!/^wss?:\/\//i.test(wsUrl)) {
      wsUrl = wsUrl.replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
      if (wsUrl.indexOf(':') === -1) {
        wsUrl = wsUrl + ':' + (port || 8765);
      }
      wsUrl = 'ws://' + wsUrl + '/ws';
    }
    roomInfo = {
      roomName: '連線房間',
      hostUrl: wsUrl.replace(/^ws/, 'http').replace(/\/ws$/, ''),
      wsUrl: wsUrl,
      players: []
    };
    connectWebSocket(wsUrl);
  }

  function startDiscovery() {
    discoveredRooms = [];
    if (window.AndroidBridge && typeof window.AndroidBridge.startLanDiscovery === 'function') {
      try {
        window.AndroidBridge.startLanDiscovery();
      } catch (e) {}
    } else if (window.location && /^https?:$/i.test(window.location.protocol)) {
      const h = (window.location.hostname || '').toLowerCase();
      if (h.endsWith('.github.io') || h.endsWith('.pages.dev') || h.endsWith('.netlify.app') || h.endsWith('.vercel.app')) {
        return;
      }
      // Query local LAN server for active rooms on the same Wi-Fi
      fetch(window.location.origin + '/api/rooms')
        .then(function (r) { return r.json(); })
        .then(function (list) {
          if (Array.isArray(list)) {
            discoveredRooms = list;
            emit('rooms_discovered', discoveredRooms);
          }
        })
        .catch(function () {});
    }
  }

  function stopDiscovery() {
    if (window.AndroidBridge && typeof window.AndroidBridge.stopLanDiscovery === 'function') {
      try { window.AndroidBridge.stopLanDiscovery(); } catch (e) {}
    }
  }

  function disconnect(stopHostServer) {
    if (ws) {
      try { ws.close(); } catch (e) {}
      ws = null;
    }
    if (stopHostServer !== false) {
      if (mode === 'host' && window.AndroidBridge && typeof window.AndroidBridge.stopLanHost === 'function') {
        try { window.AndroidBridge.stopLanHost(); } catch (e) {}
      }
      mode = 'offline';
      roomInfo = null;
    }
  }

  window.TCRich.Multiplayer = {
    on: on,
    getMode: function () { return mode; },
    getPeerId: function () { return myPeerId; },
    getRoomInfo: function () { return roomInfo; },
    getDiscoveredRooms: function () { return discoveredRooms; },
    isOnline: function () { return mode !== 'offline' && ws && ws.readyState === WebSocket.OPEN; },
    isHost: function () { return mode === 'host'; },
    startHosting: startHosting,
    joinRoom: joinRoom,
    startDiscovery: startDiscovery,
    stopDiscovery: stopDiscovery,
    disconnect: disconnect,
    updateMyProfile: function (name, charId) {
      myName = name;
      myCharId = charId;
      sendRaw({ type: 'profile_update', peerId: myPeerId, name: name, charId: charId });
    },
    broadcastGameStart: function (state) {
      sendRaw({ type: 'game_start', state: state });
    },
    broadcastState: function (state) {
      if (mode === 'host') {
        sendRaw({ type: 'state_sync', state: state });
      }
    },
    sendClientAction: function (actionName, payload) {
      sendRaw({
        type: 'client_action',
        peerId: myPeerId,
        action: actionName,
        payload: payload || {}
      });
    },
    sendEmote: function (playerIndex, icon, text) {
      sendRaw({
        type: 'emote',
        playerIndex: playerIndex,
        icon: icon,
        text: text
      });
    }
  };
})();
