import { BlobNotFoundError, BlobPreconditionFailedError, BlobStoreSuspendedError, head, put } from '@vercel/blob';

const FILE = 'analytics/visits.json';
const formatDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit'
});
const dateKey = date => formatDay.format(date);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

function clean(data) {
  if (!data?.days || typeof data.days !== 'object' || Array.isArray(data.days)) {
    throw new Error('Dữ liệu truy cập sai định dạng.');
  }
  const days = {};
  for (const [key, value] of Object.entries(data.days)) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(key) && Number.isSafeInteger(Number(value)) && Number(value) >= 0) {
      days[key] = Number(value);
    }
  }
  return { days, updatedAt: data.updatedAt || null };
}

async function readData() {
  let blob;
  try {
    blob = await head(FILE, { abortSignal: AbortSignal.timeout(4500) });
  } catch (error) {
    if (error instanceof BlobNotFoundError) return { data: { days: {}, updatedAt: null } };
    throw error;
  }

  const url = new URL(blob.url);
  url.searchParams.set('v', blob.etag);
  const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(4500) });
  if (!response.ok) {
    if (response.status === 403 && (await response.text()).trim() === 'Your store is blocked') {
      throw new BlobStoreSuspendedError();
    }
    throw new Error('Không đọc được tệp truy cập (HTTP ' + response.status + ').');
  }
  if (response.headers.get('etag') !== blob.etag) throw new BlobPreconditionFailedError();
  return { data: clean(await response.json()), etag: blob.etag };
}

async function recordVisit() {
  const key = dateKey(new Date());
  for (let attempt = 0; attempt < 5; attempt++) {
    let existing;
    try {
      existing = await readData();
      const { data, etag } = existing;
      data.days[key] = (data.days[key] || 0) + 1;
      data.updatedAt = new Date().toISOString();
      await put(FILE, JSON.stringify(data), {
        access: 'public',
        addRandomSuffix: false,
        allowOverwrite: Boolean(etag),
        ...etag && { ifMatch: etag },
        contentType: 'application/json; charset=utf-8',
        abortSignal: AbortSignal.timeout(4500)
      });
      return data.days[key];
    } catch (error) {
      const existingFile = existing && !existing.etag && /already exists/i.test(error.message);
      if ((!existingFile && !(error instanceof BlobPreconditionFailedError)) || attempt === 4) throw error;
      await pause(30 * 2 ** attempt + Math.random() * 30);
    }
  }
}

function summary({ days, updatedAt }) {
  const now = Date.now();
  const keys = Array.from({ length: 30 }, (_, index) => dateKey(new Date(now - index * 86400000)));
  const sum = values => values.reduce((total, value) => total + value, 0);
  const counts = keys.map(date => Number(days[date]) || 0);
  return {
    ok: true,
    today: counts[0],
    yesterday: counts[1],
    last7: sum(counts.slice(0, 7)),
    last30: sum(counts),
    total: sum(Object.values(days)),
    daily: keys.map((date, index) => ({ date, count: counts[index] })).reverse(),
    updatedAt
  };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  try {
    if (req.method === 'GET') {
      const totals = summary((await readData()).data);
      res.setHeader('Vercel-CDN-Cache-Control', 'max-age=30');
      return res.status(200).json(totals);
    }
    if (req.method !== 'POST') return res.status(405).json({ ok: false, message: 'Phương thức không được hỗ trợ.' });
    if (req.headers?.['sec-fetch-site'] === 'cross-site') return res.status(403).json({ ok: false });
    const today = await recordVisit();
    return res.status(200).json({ ok: true, today });
  } catch (error) {
    console.error('VISITS_API_ERROR', error);
    const paused = error instanceof BlobStoreSuspendedError;
    return res.status(503).json({
      ok: false,
      today: null,
      checkedAt: new Date().toISOString(),
      message: paused
        ? 'Kho lưu lượt truy cập trên Vercel đang tạm dừng. Website hiện chưa ghi nhận được lượt mới vào kho.'
        : 'Website hiện chưa đọc được số liệu lượt truy cập.'
    });
  }
}
