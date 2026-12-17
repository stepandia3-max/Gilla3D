const http = require('node:http');
const { randomUUID } = require('node:crypto');
const { WebSocketServer, WebSocket } = require('ws');

const PORT = Number(process.env.PORT || 8080);
const MAX_PLAYERS = 10;
const TICK_MS = 15; // accept up to ~66 updates/sec; clients normally send ~20/sec
const players = new Map();
const chatLastSent = new Map();

const server = http.createServer((req, res) => {
  if (req.url === '/health' || req.url === '/') {
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true, game: 'GILLA 3D', players: players.size, maxPlayers: MAX_PLAYERS }));
    return;
  }
  res.writeHead(404);
  res.end('Not found');
});

const wss = new WebSocketServer({ server, maxPayload: 8192 });
const send = (ws, payload) => {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload));
};
const countMessage = (full = false) => ({ type: 'count', count: players.size, full });

function cleanPlayer(input) {
  if (!input || typeof input !== 'object') return null;
  const num = (v, fallback = 0, min = -10000, max = 10000) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  };
  const color = Array.isArray(input.color)
    ? input.color.slice(0, 3).map(v => num(v, 0.5, 0, 2))
    : [0.3, 0.8, 1];
  const point = v => v && typeof v === 'object' ? {
    x: num(v.x, 0, -20, 20), y: num(v.y, 0, -20, 20), z: num(v.z, 0, -20, 20)
  } : null;
  const safeName = typeof input.name === 'string' ? input.name.slice(0, 18).replace(/[<>]/g, '') : '';
  return {
    x: num(input.x), y: num(input.y), z: num(input.z),
    yaw: num(input.yaw, 0, -100, 100), pitch: num(input.pitch, 0, -10, 10),
    color, hat: typeof input.hat === 'string' ? input.hat.slice(0, 24) : 'none',
    paw: typeof input.paw === 'string' ? input.paw.slice(0, 24) : 'ape',
    wpn: typeof input.wpn === 'string' ? input.wpn.slice(0, 24) : 'none',
    skin: typeof input.skin === 'string' ? input.skin.slice(0, 24) : 'normal',
    isMonster: Boolean(input.isMonster), crawl: Boolean(input.crawl),
    hl: point(input.hl), hr: point(input.hr),
    tp: Boolean(input.tp),
    mapIdx: Math.round(num(input.mapIdx, 0, 0, 50)),
    mapName: typeof input.mapName === 'string' ? input.mapName.slice(0, 32) : '',
    name: safeName
  };
}

function broadcast(payload, except) {
  for (const client of wss.clients) {
    if (client !== except) send(client, payload);
  }
}

wss.on('connection', (ws, req) => {
  console.log('[GILLA] WS CONNECT', { path: req.url, ip: req.socket.remoteAddress, current: players.size, pid: process.pid });
  if (players.size >= MAX_PLAYERS) {
    send(ws, { type: 'count', count: players.size, full: true });
    ws.close(4001, 'Room full');
    return;
  }

  const id = randomUUID();
  ws.playerId = id;
  ws.isAlive = true;
  ws.lastUpdate = 0;
  ws.on('pong', () => { ws.isAlive = true; });

  const snapshot = {};
  for (const [otherId, entry] of players) snapshot[otherId] = entry.data;
  players.set(id, { ws, data: null });
  send(ws, { type: 'welcome', id, players: snapshot, count: players.size });
  broadcast(countMessage(), ws);
  broadcast({ type: 'join', id, count: players.size }, ws);

  ws.on('message', raw => {
    let message;
    try { message = JSON.parse(raw.toString()); } catch { return; }

    if (message.type === 'chat') {
      const now = Date.now();
      const last = chatLastSent.get(id) || 0;
      const text = typeof message.text === 'string' ? message.text.trim().slice(0, 300) : '';
      if (!text || now - last < 700) return;
      chatLastSent.set(id, now);
      const entry = players.get(id);
      const name = typeof message.name === 'string' ? message.name.replace(/[<>]/g, '').slice(0, 18) : '';
      broadcast({ type: 'chat', id, name: name || 'Игрок', text, ts: now });
      return;
    }
    if (message.type === 'rtc') {
      const target = typeof message.to === 'string' ? players.get(message.to) : null;
      if (!target || !message.signal || typeof message.signal !== 'object') return;
      const signal = message.signal;
      if (!['offer', 'answer', 'ice'].includes(signal.kind)) return;
      send(target.ws, { type: 'rtc', from: id, signal });
      return;
    }
    if (message.type !== 'player') return;
    const data = cleanPlayer(message.data);
    if (!data) return;
    const now = Date.now();
    if (now - ws.lastUpdate < TICK_MS) return;
    ws.lastUpdate = now;
    const entry = players.get(id);
    if (!entry) return;
    entry.data = data;
    if (!entry.loggedFirstUpdate) { entry.loggedFirstUpdate = true; console.log('[GILLA] FIRST PLAYER UPDATE', { id, count: players.size }); }
    broadcast({ type: 'player', id, data, count: players.size }, ws);
  });

  ws.on('close', (code, reason) => {
    console.log('[GILLA] WS CLOSE', { id, code, reason: reason.toString(), before: players.size });
    players.delete(id);
    chatLastSent.delete(id);
    broadcast({ type: 'leave', id, count: players.size });
    broadcast(countMessage());
  });
  ws.on('error', () => {});
});

const snapshotSync = setInterval(() => {\n  const snapshot = {};\n  for (const [id, entry] of players) if (entry.data) snapshot[id] = entry.data;\n  const payload = { type: 'snapshot', players: snapshot, count: players.size };\n  for (const client of wss.clients) send(client, payload);\n}, 500);\n\nconst heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 30000);

server.listen(PORT, '0.0.0.0', () => {
  console.log(`GILLA 3D multiplayer server listening on ${PORT}; max players: ${MAX_PLAYERS}`);
});

function shutdown() {
  clearInterval(heartbeat);\n  clearInterval(snapshotSync);
  for (const ws of wss.clients) ws.close(1001, 'Server shutting down');
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
