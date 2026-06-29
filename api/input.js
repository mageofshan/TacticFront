import { GameManager } from '../../server/GameManager.js';
import Pusher from 'pusher';

// Initialize Pusher (environment variables would be set in Vercel)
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
    const { gameId, clientId, action, actionData } = req.body;

    if (!gameId || !clientId || !action) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    const gameManager = new GameManager();

    // Process the input and update Vercel KV
    const result = await gameManager.handleInput(gameId, clientId, action, actionData);

    if (result.success) {
      // Broadcast the state change to all clients in the game via Pusher
      await pusher.trigger(`presence-game-${gameId}`, 'game-update', {
        action: action,
        data: result.broadcastData,
        updatedState: result.stateDelta
      });

      return res.status(200).json({ success: true });
    } else {
      return res.status(400).json({ error: result.error || 'Invalid action' });
    }
  } catch (err) {
    console.error('Failed to handle input:', err);
    return res.status(500).json({ error: 'Internal Server Error' });
  }
}
