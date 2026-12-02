(() => {
  const originalFetch = window.fetch.bind(window);
  let livePromise;

  const cardStyle = document.createElement('style');
  cardStyle.textContent = `
    .field-card{min-height:245px;padding:18px 16px 66px}
    .field-card:before{width:54px;height:54px;font-size:29px;margin-bottom:13px}
    .field-name{font-size:20px;line-height:1.28;min-height:52px;font-weight:900}
    .field-count{font-size:16px;padding:6px 10px;right:12px;top:16px}
    .field-agency{margin-top:10px;min-height:44px;font-size:15px;line-height:1.35;color:#3f4f63;font-weight:800;display:block}
    .field-agency:before{content:'Thuộc: ';color:#a90000;font-weight:900}
    .field-card:after{left:16px;right:16px;bottom:13px;height:42px;font-size:16px}
    @media(max-width:1000px){.field-card{min-height:235px}.field-name{font-size:19px}.field-agency{font-size:14px}}
    @media(max-width:700px){.field-card{min-height:225px;padding-bottom:62px}.field-name{font-size:18px}.field-agency{font-size:14px}}
    @media(max-width:480px){.field-card{min-height:210px}.field-name{font-size:18px}}
  `;
  document.head.appendChild(cardStyle);

  const canonicalCode = value => String(value || '').trim().replace(
    /^(\d+)\.((?:\d{3}\.)?\d{1,6})(?=\.|$)/,
    (_, prefix, digits) => prefix + '.' + digits.replace('.', '').padEnd(6, '0')
  );

  async function fetchSnapshot() {
    for (const endpoint of ['/api/sync?action=data', '/data/tthc-live.json']) {
      try {
        const response = await originalFetch(endpoint, { cache: 'no-store' });
        if (!response.ok) continue;
        const body = await response.json();
        if (Array.isArray(body.procedures) && body.procedures.length) return body;
      } catch (error) {
        console.warn('Không đọc được danh mục tại ' + endpoint, error);
      }
    }
    throw new Error('Không tải được danh mục TTHC Mường Lay.');
  }

  async function fetchReview() {
    try {
      const response = await originalFetch('/data/tthc-dvcqg-review-20261119.json', { cache: 'no-store' });
      return response.ok ? await response.json() : null;
    } catch {
      return null;
    }
  }

  async function readCatalog() {
    const [snapshot, reviewData] = await Promise.all([fetchSnapshot(), fetchReview()]);
    const reviews = new Map((reviewData?.results || []).map(row => [canonicalCode(row.ma), row]));
    const rows = snapshot.procedures.map(item => {
      const review = reviews.get(canonicalCode(item.ma));
      if (!review || item.trangThai === 'Đang thử nghiệm') return item;
      return {
        ...item,
        dvcqgId: item.dvcqgId || review.dvcqgId || '',
        dvcqgDetailUrl: review.url || '',
        dvcqgSearchUrl: review.searchUrl || '',
        dvcqgCheckStatus: review.status,
        dvcqgCheckLabel: review.label,
        dvcqgName: review.tenDVCQG || ''
      };
    });
    window.tthcLiveData = rows;
    window.tthcMaster = rows;
    window.tthcSyncMeta = { ...snapshot.meta, rows, portalReview: reviewData?.meta || null };
    return rows;
  }

  function loadLiveData(force = false) {
    if (force || !livePromise) {
      livePromise = readCatalog().catch(error => {
        livePromise = null;
        throw error;
      });
    }
    return livePromise;
  }

  window.fetch = async function(input, init) {
    const url = typeof input === 'string' ? input : input?.url || '';
    if (/\bdata\/tthc(?:_430_2026-10-20|_428_[^/?]*)?\.json(?:[?#]|$)/.test(url)) {
      try {
        const data = await loadLiveData();
        return new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } });
      } catch (error) {
        console.warn(error);
      }
    }
    return originalFetch(input, init);
  };

  window.loadTthcCatalog = loadLiveData;
  window.syncTthcFromDieuPhoi = () => loadLiveData(true);
  loadLiveData().catch(() => {});
})();
