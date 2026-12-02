import { prepareSheetSnapshot, readSnapshot } from './sync.js';
import { catalogStats, fetchSheetCatalog, SHEET_SOURCE_NAME } from '../lib/google-sheet-catalog.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET') return res.status(405).json({ ok: false });
  try {
    if (req.query?.action === 'check') {
      const [source, current] = await Promise.all([fetchSheetCatalog(), readSnapshot()]);
      const check = prepareSheetSnapshot(source, current).meta;
      const live = current?.meta;
      return res.status(200).json({
        ok: true,
        upToDate: live?.mode === 'google-sheet' && check.added === 0 && check.removed === 0 && check.changed === 0,
        source: check.source,
        sourceUpdatedAt: check.sourceUpdatedAt,
        sourceTotal: check.total,
        publishedTotal: current?.procedures.length || 0,
        publishedMode: live?.mode,
        added: check.added,
        removed: check.removed,
        changed: check.changed
      });
    }
    const data = await fetchSheetCatalog();
    return res.status(200).json({
      ok: true,
      ...data,
      ...catalogStats(data.rows),
      sourceData: SHEET_SOURCE_NAME,
      fetchedAt: new Date().toISOString()
    });
  } catch (error) {
    return res.status(502).json({ ok: false, message: error.message });
  }
}
