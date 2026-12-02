import sync from './sync.js';

export default function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false });
  req.query = { action: 'sheet' };
  return sync(req, res);
}
