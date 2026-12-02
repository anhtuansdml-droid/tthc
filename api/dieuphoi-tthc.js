import { readSnapshot } from './sync.js';
import { catalogStats } from '../lib/google-sheet-catalog.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') return res.status(204).end();
  try {
    const snapshot = await readSnapshot();
    const rows = snapshot?.procedures;
    const meta = snapshot?.meta;
    if (!rows?.length) throw new Error('Chưa có danh mục TTHC.');
    return res.status(200).json({
      ok: true,
      source: meta?.source,
      sourceData: meta?.sourceData || meta?.source,
      fetchedAt: meta?.syncedAt,
      sourceUpdatedAt: meta?.sourceUpdatedAt,
      ...catalogStats(rows),
      newCount: meta?.added || 0,
      changed: meta?.changed || 0,
      removed: meta?.removed || 0,
      sourceCount: 1,
      sourceErrors: 0,
      rows
    });
  } catch (error) {
    return res.status(502).json({ ok: false, message: error.message });
  }
}
