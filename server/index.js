// ═══════════════════════════════════════════════════════════════════
// TACTICFRONT — Server Entry Point (Gateway)
// Document role: Express + WebSocketServer + GameManager
// ──
// Architecture per tacticAnalysis.txt:
//   Express (REST endpoints, static files, middleware, validation)
//   + WebSocketServer (persistent multiplayer connections)
//   + GameManager (owns all active game simulations)
// ═══════════════════════════════════════════════════════════════════

import express from 'express';
import http from 'http';
import { WebSocketServer } from 'ws';
import { GameManager } from './GameManager.js';
import { Master } from './Master.js';

const PORT = process.env.PORT || 3001;

// ── Bootstrap core services ─────────────────────────────────
const gameManager = new GameManager();
const master = new Master(gameManager);

// ── Express app (HTTP gateway) ─────────────────────────────
const app = express();
app.use(express.json());

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', ...master.getStatus() });
});

// API: List all active lobbies
app.get('/api/lobbies', (req, res) => {
  res.json({ lobbies: gameManager.listGames() });
});

// API: Create a new game lobby via HTTP
app.post('/api/create_game', (req, res) => {
  const { map, hostName } = req.body || {};
  try {
    const result = gameManager.createGame({
      mapKey: map || 'small',
      hostName: hostName || 'Host',
    });
    res.status(201).json({
      gameId: result.gameId,
      mapSize: `${result.state.mapWidth}x${result.state.mapHeight}`,
      factions: result.state.factions.size,
    });
  } catch (err) {
    res.status(503).json({ error: err.message });
  }
});

// API: Get game details
app.get('/api/game/:id', (req, res) => {
  const entry = gameManager.getGame(req.params.id);
  if (!entry) {
    res.status(404).json({ error: 'Game not found' });
    return;
  }
  res.json({
    id: req.params.id,
    phase: entry.server.phase,
    players: entry.server.players.size,
    mapSize: `${entry.state.mapWidth}x${entry.state.mapHeight}`,
  });
});

// ── HTTP server (shared with WebSocket) ────────────────────
const server = http.createServer(app);

// ── WebSocket server ───────────────────────────────────────
const wss = new WebSocketServer({ server });

wss.on('connection', (ws, req) => {
  console.log(`[connect] ${req.socket.remoteAddress}`);

  // Ping/pong keepalive
  ws.alive = true;
  ws.on('pong', () => { ws.alive = true; });
  ws.on('error', (err) => console.error(`[ws error] ${req.socket.remoteAddress}:`, err.message));

  // Delegate to Master (gatekeeping + message routing)
  master.handleConnection(ws);
});

// Ping interval (keepalive) — 30s
const pingInterval = setInterval(() => {
  wss.clients.forEach((ws) => {
    if (!ws.alive) {
      ws.terminate();
      return;
    }
    ws.alive = false;
    ws.ping();
  });
}, 30000);

wss.on('close', () => clearInterval(pingInterval));

// ── Start ──────────────────────────────────────────────────
server.listen(PORT, () => {
  console.log(`⚔️ TacticFront server running on port ${PORT}`);
  console.log(`   WebSocket: ws://localhost:${PORT}`);
  console.log(`   REST API:  http://localhost:${PORT}`);
  console.log(`   Health:    http://localhost:${PORT}/health`);
});
