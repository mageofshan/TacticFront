import { GameManager } from '../server/GameManager.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  try {
    const { map, hostName, seed, factions, mapSize } = req.body || {};

    // Create game statelessly
    const gameManager = new GameManager();
    const result = await gameManager.createGame({
      mapKey: map || 'small',
      seed: seed,
      hostName: hostName || 'Host',
      factions: factions,
      mapSize: mapSize
    });

    return res.status(201).json({
      gameId: result.gameId,
      mapSize: `${result.state.mapWidth}x${result.state.mapHeight}`,
      factions: result.state.factions ? Object.keys(result.state.factions).length : 0,
    });
  } catch (err) {
    console.error('Failed to create game:', err);
    return res.status(503).json({ error: err.message });
  }
}
