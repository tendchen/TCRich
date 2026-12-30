/**
 * TCRich Taiwan Richman - Zero-Dependency Standalone Web & LAN Multiplayer Server
 * Serves app/src/main/assets/web over HTTP + RFC 6455 WebSocket + UDP LAN Broadcast Discovery!
 * Run: node server.js
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const dgram = require('dgram');

const PORT = Number(process.env.PORT) || 8765;
const UDP_PORT = 8766;
const WEB_ROOT = path.resolve(__dirname, '../app/src/main/assets/web');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

const clients = new Map(); // socket -> { peerId, name, charId, isHost }
let roomMeta = { roomName: '台灣大富翁網頁房', mapId: 'grand_taiwan', hostStarted: false };
const discoveredUdpRooms = new Map(); // ip:port -> { ... , seenAt }

function getLocalIp() {
  const ifaces = os.networkInterfaces();
  for (const name of Object.keys(ifaces)) {
    for (const iface of ifaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) return iface.address;
    }
  }
  return '127.0.0.1';
}

// RFC 6455 WebSocket framing helpers
function sendWsFrame(socket, text) {
  if (!socket || socket.destroyed) return;
  const payload = Buffer.from(text, 'utf8');
  let header;
  if (payload.length < 126) {
    header = Buffer.from([0x81, payload.length]);
  } else if (payload.length < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(payload.length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(payload.length), 2);
  }
  try {
    socket.write(Buffer.concat([header, payload]));
  } catch (e) {}
}

function broadcast(obj, excludeSocket) {
  const msg = JSON.stringify(obj);
  for (const sock of clients.keys()) {
    if (sock !== excludeSocket) sendWsFrame(sock, msg);
  }
}

function broadcastLobby() {
  const players = [];
  for (const info of clients.values()) {
    if (info.peerId) players.push(info);
  }
  broadcast({
    type: 'lobby_update',
    room: {
      roomName: roomMeta.roomName,
      mapId: roomMeta.mapId,
      hostUrl: 'http://' + getLocalIp() + ':' + PORT,
      players: players
    }
  });
}

function handleWsMessage(socket, text) {
  let msg;
  try { msg = JSON.parse(text); } catch (e) { return; }
  const info = clients.get(socket) || {};

  if (msg.type === 'hello' || msg.type === 'profile_update') {
    info.peerId = msg.peerId || info.peerId;
    info.name = msg.name || info.name || '玩家';
    info.charId = msg.charId || info.charId || 'aming';
    if (msg.isHost) {
      info.isHost = true;
      roomMeta.hostStarted = true;
    }
    clients.set(socket, info);
    broadcastLobby();
  } else if (msg.type === 'host_config') {
    if (msg.roomName) roomMeta.roomName = msg.roomName;
    if (msg.mapId) roomMeta.mapId = msg.mapId;
    roomMeta.hostStarted = true;
    broadcastLobby();
  } else if (msg.type === 'game_start' || msg.type === 'state_sync' || msg.type === 'emote' || msg.type === 'client_action') {
    broadcast(msg, msg.type === 'state_sync' ? socket : null);
  }
}

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (urlPath === '/api/rooms') {
    const now = Date.now();
    const list = [];
    if (roomMeta.hostStarted && clients.size > 0) {
      list.push({
        roomName: roomMeta.roomName,
        mapId: roomMeta.mapId,
        ip: getLocalIp(),
        port: PORT,
        playerCount: clients.size
      });
    }
    for (const [key, r] of discoveredUdpRooms.entries()) {
      if (now - r.seenAt < 6000 && !(r.ip === getLocalIp() && r.port === PORT)) {
        list.push(r);
      }
    }
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(list));
    return;
  }

  let filePath = path.join(WEB_ROOT, urlPath === '/' ? 'index.html' : urlPath);
  if (!filePath.startsWith(WEB_ROOT)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  });
});

server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key) { socket.destroy(); return; }
  const accept = crypto
    .createHash('sha1')
    .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
    .digest('base64');

  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\n' +
    'Connection: Upgrade\r\n' +
    'Sec-WebSocket-Accept: ' + accept + '\r\n\r\n'
  );

  clients.set(socket, {});
  let buf = Buffer.alloc(0);

  socket.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 2) {
      const opcode = buf[0] & 0x0f;
      const masked = (buf[1] & 0x80) !== 0;
      let payloadLen = buf[1] & 0x7f;
      let offset = 2;
      if (payloadLen === 126) {
        if (buf.length < 4) return;
        payloadLen = buf.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (buf.length < 10) return;
        payloadLen = Number(buf.readBigUInt64BE(2));
        offset = 10;
      }
      const maskLen = masked ? 4 : 0;
      if (buf.length < offset + maskLen + payloadLen) return;

      let payload = buf.subarray(offset + maskLen, offset + maskLen + payloadLen);
      if (masked) {
        const mask = buf.subarray(offset, offset + 4);
        const unmasked = Buffer.alloc(payloadLen);
        for (let i = 0; i < payloadLen; i++) unmasked[i] = payload[i] ^ mask[i % 4];
        payload = unmasked;
      }
      buf = buf.subarray(offset + maskLen + payloadLen);

      if (opcode === 0x8) {
        socket.end();
        return;
      } else if (opcode === 0x9) {
        // Pong
        socket.write(Buffer.from([0x8a, 0x00]));
      } else if (opcode === 0x1) {
        handleWsMessage(socket, payload.toString('utf8'));
      }
    }
  });

  socket.on('close', () => {
    clients.delete(socket);
    if (clients.size === 0) roomMeta.hostStarted = false;
    broadcastLobby();
  });
  socket.on('error', () => {
    clients.delete(socket);
  });
});

// UDP LAN Discovery Beacon (interoperates with Android LanDiscoveryManager!)
const udp = dgram.createSocket({ type: 'udp4', reuseAddr: true });
udp.on('message', (msg) => {
  try {
    const data = JSON.parse(msg.toString('utf8'));
    if (data && data.app === 'TCRich' && data.ip && data.port) {
      discoveredUdpRooms.set(data.ip + ':' + data.port, Object.assign({}, data, { seenAt: Date.now() }));
    }
  } catch (e) {}
});
udp.bind(UDP_PORT, () => {
  try { udp.setBroadcast(true); } catch (e) {}
});

setInterval(() => {
  if (!roomMeta.hostStarted || clients.size === 0) return;
  const beacon = Buffer.from(JSON.stringify({
    app: 'TCRich',
    roomName: roomMeta.roomName,
    mapId: roomMeta.mapId,
    ip: getLocalIp(),
    port: PORT,
    playerCount: clients.size
  }));
  udp.send(beacon, 0, beacon.length, UDP_PORT, '255.255.255.255', () => {});
}, 1800);

server.listen(PORT, '0.0.0.0', () => {
  const ip = getLocalIp();
  console.log('=======================================================');
  console.log('🇹🇼 台灣大富翁 TCRich 網頁版 & Wi-Fi 區網伺服器已啟動！');
  console.log('👉 本機瀏覽器開啟： http://localhost:' + PORT);
  console.log('👉 同 Wi-Fi 好友開啟： http://' + ip + ':' + PORT);
  console.log('=======================================================');
});
