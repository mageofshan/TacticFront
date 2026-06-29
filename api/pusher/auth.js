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

  // Pusher sends form data: socket_id, channel_name. 
  // We can also extract custom query parameters if passed in connection options.
  const { socket_id, channel_name, clientId } = req.body;

  if (!socket_id || !channel_name) {
    return res.status(400).send('Missing socket_id or channel_name');
  }

  try {
    const presenceData = {
      user_id: clientId || `user_${Math.random().toString(36).substring(2, 10)}`,
      user_info: {
        name: 'Player',
      }
    };

    const authResponse = pusher.authorizeChannel(socket_id, channel_name, presenceData);
    return res.status(200).json(authResponse);
  } catch (err) {
    console.error('Pusher auth error:', err);
    return res.status(500).send('Authentication failed');
  }
}
