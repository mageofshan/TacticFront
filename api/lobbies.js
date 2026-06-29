import { kv } from '@vercel/kv';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  try {
    // In Vercel KV, we might store a set of active game IDs
    const gameIds = await kv.smembers('active_games');

    // Fetch details for each active game
    const lobbies = [];
    if (gameIds.length > 0) {
      // Vercel KV mget to fetch multiple game states efficiently
      const keys = gameIds.map(id => `game:${id}`);
      const gamesData = await kv.mget(...keys);

      for (let i = 0; i < gameIds.length; i++) {
        if (gamesData[i]) {
          const game = gamesData[i];
          lobbies.push({
            id: gameIds[i],
            phase: game.phase,
            playerCount: game.playerCount || 0,
            maxPlayers: 8,
            mapSize: `${game.mapWidth}x${game.mapHeight}`,
          });
        }
      }
    }

    return res.status(200).json({ lobbies });
  } catch (err) {
    console.error('Failed to list lobbies:', err);
    return res.status(500).json({ error: 'Internal Server Error' });
  }
}
