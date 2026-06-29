import { kv } from '@vercel/kv';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const { id } = req.query;

  try {
    const gameData = await kv.get(`game:${id}`);

    if (!gameData) {
      return res.status(404).json({ error: 'Game not found' });
    }

    return res.status(200).json({
      id: id,
      phase: gameData.phase,
      players: gameData.playerCount || 0,
      mapSize: `${gameData.mapWidth}x${gameData.mapHeight}`,
      state: gameData // Returning full state for client sync
    });
  } catch (err) {
    console.error('Failed to get game:', err);
    return res.status(500).json({ error: 'Internal Server Error' });
  }
}
