import { listCatalogRevisions, readSnapshot } from './sync.js';
import { compareCatalogs } from '../lib/catalog-history.js';
import { catalogStats } from '../lib/google-sheet-catalog.js';

const revisionId = /^[a-f0-9]{40}$/;

async function readHistory(query) {
  const page = Number(query.page ?? 1);
  const anchor = query.anchor || '';
  const selectedId = query.revision || '';
  if (!Number.isInteger(page) || page < 1 || page > 1000
    || (anchor && !revisionId.test(anchor)) || (selectedId && !revisionId.test(selectedId))) return null;

  const { revisions, hasMore } = await listCatalogRevisions(page, anchor);
  const index = selectedId ? revisions.findIndex(item => item.id === selectedId) : 0;
  const selected = revisions[index];
  if (!selected) return null;

  let previous = revisions[index + 1];
  const historyAnchor = anchor || revisions[0].id;
  if (!previous && hasMore) previous = (await listCatalogRevisions(page + 1, historyAnchor)).revisions[0];

  const [snapshot, baseline] = await Promise.all([
    readSnapshot(selected.id),
    previous ? readSnapshot(previous.id) : null
  ]);
  if (!snapshot) return null;
  const stats = catalogStats(snapshot.procedures);
  return {
    ok: true,
    page,
    hasMore,
    anchor: historyAnchor,
    revisions,
    selected: {
      ...selected,
      date: snapshot.meta?.syncedAt || selected.date,
      source: snapshot.meta?.mode === 'manual-import' ? 'Tệp do quản trị viên tải lên' : snapshot.meta?.sourceData,
      sourceUpdatedAt: snapshot.meta?.sourceUpdatedAt,
      stats,
      previous: baseline ? { date: baseline.meta?.syncedAt || previous.date, total: baseline.procedures.length } : null,
      groups: baseline ? compareCatalogs(baseline.procedures, snapshot.procedures) : null
    }
  };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET') return res.status(405).json({ ok: false });

  try {
    if (req.query?.view === 'statistics') {
      const history = await readHistory(req.query);
      if (!history) return res.status(404).json({ ok: false, message: 'Không tìm thấy kỳ cập nhật.' });
      res.setHeader('Vercel-CDN-Cache-Control', 'max-age=60, stale-while-revalidate=120');
      return res.status(200).json(history);
    }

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
