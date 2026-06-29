import { kv } from '@vercel/kv';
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
    const { roomId, clientId } = req.body || {};

    if (!roomId || !clientId) {
      return res.status(400).json({ error: 'Missing roomId or clientId' });
    }

    const rawState = await kv.get(`game:${roomId}`);
    if (!rawState) {
      return res.status(404).json({ error: 'Game not found' });
    }

    const state = typeof rawState === 'string' ? JSON.parse(rawState) : rawState;

    // Verify host (first player in players list is host)
    const players = state.players || {};
    const playerList = Object.values(players);
    if (playerList.length === 0 || playerList[0].clientId !== clientId) {
      return res.status(403).json({ error: 'Only the host can start the game' });
    }

    if (playerList.length < 2) {
      return res.status(400).json({ error: 'Need at least 2 players to start' });
    }

    // Set state to playing
    state.status = 'playing';
    state.phase = 'PLAYING';

    await kv.set(`game:${roomId}`, state);

    // Broadcast game start and phase change
    await pusher.trigger(`presence-game-${roomId}`, 'game_start', {
      mapWidth: state.mapWidth,
      mapHeight: state.mapHeight,
      mapSizeKey: state.mapSizeKey,
      factions: Object.values(state.factions || {}),
      cities: state.cities || [],
      season: state.season,
      weather: state.weather
    });

    await pusher.trigger(`presence-game-${roomId}`, 'phase', {
      phase: 'PLAYING'
    });

    return res.status(200).json({ success: true });
  } catch (err) {
    console.error('Failed to start game:', err);
    return res.status(500).json({ error: 'Internal Server Error' });
  }
}
