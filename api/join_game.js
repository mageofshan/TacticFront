import { kv } from '@vercel/kv';
import { GameState } from '../server/GameManager.js'; // Wait, GameManager.js is in server/
import Pusher from 'pusher';

const pusher = new Pusher({
  appId: process.env.PUSHER_APP_ID || 'dummy_app_id',
  key: process.env.PUSHER_KEY || 'dummy_key',
  secret: process.env.PUSHER_SECRET || 'dummy_secret',
  cluster: process.env.PUSHER_CLUSTER || 'mt1',
  useTLS: true,
});

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  try {
    const { roomId, clientId, playerName, factionIndex } = req.body || {};

    if (!roomId || !clientId) {
      return res.status(400).json({ error: 'Missing roomId or clientId' });
    }

    // Fetch state from KV
    const rawState = await kv.get(`game:${roomId}`);
    if (!rawState) {
      return res.status(404).json({ error: 'Game not found' });
    }

    const state = typeof rawState === 'string' ? JSON.parse(rawState) : rawState;

    // Initialize or get players list in state
    if (!state.players) {
      state.players = {};
    }

    // Check if player already joined
    if (state.players[clientId]) {
      return res.status(200).json({
        roomId,
        factionId: state.players[clientId].factionId,
        factionIndex: state.players[clientId].factionIndex
      });
    }

    // Assign a faction
    const factions = state.factions || {};
    const factionIds = Object.keys(factions);
    const assignedFactionIndex = factionIndex !== undefined ? factionIndex : Object.keys(state.players).length;
    const assignedFactionId = factionIds[assignedFactionIndex] || `f_${assignedFactionIndex}`;

    state.players[clientId] = {
      clientId,
      name: playerName || 'Player',
      factionId: assignedFactionId,
      factionIndex: assignedFactionIndex,
      connected: true,
      ready: false
    };

    state.playerCount = Object.keys(state.players).length;

    // Save updated state back to KV
    await kv.set(`game:${roomId}`, state);

    // Broadcast players update via Pusher
    await pusher.trigger(`presence-game-${roomId}`, 'player_list', Object.values(state.players));

    return res.status(200).json({
      roomId,
      factionId: assignedFactionId,
      factionIndex: assignedFactionIndex
    });
  } catch (err) {
    console.error('Failed to join game:', err);
    return res.status(500).json({ error: 'Internal Server Error' });
  }
}
