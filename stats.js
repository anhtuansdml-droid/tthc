(() => {
  const trigger = document.getElementById('statsBtn');
  const modal = document.getElementById('statsModal');
  if (!trigger || !modal) return;

  const close = document.getElementById('statsClose');
  const catalogTab = document.getElementById('statsCatalogTab');
  const visitsTab = document.getElementById('statsVisitsTab');
  const casesTab = document.getElementById('statsCasesTab');
  const body = document.getElementById('statsBody');
  const categories = {
    added: 'Thêm mới',
    changed: 'Sửa đổi',
    repealed: 'Bãi bỏ',
    removed: 'Không còn niêm yết'
  };
  const number = new Intl.NumberFormat('vi-VN');
  const date = new Intl.DateTimeFormat('vi-VN', {
    dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh'
  });
  const fmt = value => number.format(value ?? 0);
  const time = value => value && Number.isFinite(Date.parse(value)) ? date.format(new Date(value)) : 'Chưa có';
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
  const normalize = value => String(value).normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();
  const perPage = 20;

  let request;
  let mode;
  let casePanel;
  let history;
  let traffic;
  let filter = 'all';
  let search = '';
  let resultPage = 1;

  function metric(label, value, style = '') {
    return `<div class="stats-metric ${style}"><span>${label}</span><strong>${value == null ? '—' : fmt(value)}</strong></div>`;
  }

  async function data(url, signal) {
    const response = await fetch(url, { signal });
    const payload = await response.json();
    if (!response.ok || !payload.ok) {
      const error = new Error(payload.message || 'Không tải được dữ liệu.');
      error.checkedAt = payload.checkedAt;
      throw error;
    }
    return payload;
  }

  async function load(view, options = {}) {
    request?.abort();
    const controller = new AbortController();
    request = controller;
    mode = view;
    catalogTab.setAttribute('aria-pressed', String(view === 'catalog'));
    visitsTab.setAttribute('aria-pressed', String(view === 'visits'));
    casesTab.setAttribute('aria-pressed', String(view === 'cases'));
    body.setAttribute('aria-busy', 'true');
    body.innerHTML = '<p class="stats-message" role="status">Đang tải thống kê…</p>';

    try {
      if (view === 'cases') {
        if (!casePanel) {
          const { createCaseStatsPanel } = await import('./case-stats.js?v=20261204-cases');
          if (controller.signal.aborted) return;
          casePanel = createCaseStatsPanel();
        }
        body.replaceChildren(casePanel.element);
      } else if (view === 'visits') {
        if (window.tthcVisitRecorded) await window.tthcVisitRecorded;
        const stats = await data('/api/visits', controller.signal);
        if (controller.signal.aborted) return;
        traffic = stats;
        renderTraffic();
      } else {
        const params = new URLSearchParams({ view: 'statistics', ...options });
        const stats = await data('/api/dieuphoi-tthc?' + params, controller.signal);
        if (controller.signal.aborted) return;
        history = stats;
        filter = 'all';
        search = '';
        resultPage = 1;
        renderHistory();
        if (options.revision || options.page) document.getElementById('statsRevision').focus({ preventScroll: true });
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      const visitsUnavailable = view === 'visits';
      const checked = visitsUnavailable && error.checkedAt ? `<p class="stats-note">Kiểm tra lúc ${escape(time(error.checkedAt))} (giờ Việt Nam)</p>` : '';
      body.innerHTML = `<div class="stats-message" role="status"><h3>${{ cases: 'Chưa mở được công cụ thống kê hồ sơ', visits: 'Chưa xác minh được lượt truy cập hôm nay', catalog: 'Chưa tải được lịch sử danh mục' }[view]}</h3><p>${escape(error.message)}</p>${checked}<button class="stats-action" type="button" id="statsRetry">Thử lại</button></div>`;
      document.getElementById('statsRetry').onclick = () => load(view, options);
    } finally {
      if (!controller.signal.aborted) body.removeAttribute('aria-busy');
    }
  }

  function renderHistory() {
    const { selected, revisions, page, hasMore, anchor } = history;
    const { stats, groups, previous } = selected;
    const totalChanges = Object.values(groups ?? {}).reduce((sum, group) => sum + group.length, 0);
    body.innerHTML = `
      <div class="stats-toolbar">
        <div class="stats-period">
          <label for="statsRevision">Kỳ cập nhật danh mục</label>
          <select id="statsRevision">${revisions.map(item => `<option value="${escape(item.id)}" ${item.id === selected.id ? 'selected' : ''}>${escape(time(item.date))}</option>`).join('')}</select>
          ${page > 1 ? '<button class="stats-action" id="statsNewer" type="button">Kỳ gần hơn</button>' : ''}
          ${hasMore ? '<button class="stats-action" id="statsOlder" type="button">Kỳ cũ hơn</button>' : ''}
        </div>
        <button class="stats-action" id="statsRefresh" type="button">Xem kỳ mới nhất</button>
      </div>
      <p class="stats-note">${selected.source ? escape(selected.source) + ' · ' : ''}Danh mục lưu lúc ${escape(time(selected.date))}${previous ? ' · So với mốc ' + escape(time(previous.date)) : ''}</p>

      <div class="stats-metrics stats-overview">
        ${metric('Tổng thủ tục', stats.total, 'stats-primary')}
        ${metric('Toàn trình', stats.full)}
        ${metric('Một phần', stats.partial)}
        ${metric('Đang thử nghiệm', stats.testing)}
      </div>

      <section class="stats-records" aria-labelledby="statsChangesTitle">
        <div class="stats-section-head"><h3 id="statsChangesTitle">Thay đổi danh mục</h3>
          ${totalChanges ? '<button class="stats-action" id="statsExport" type="button">Tải CSV</button>' : ''}</div>
        <div class="stats-metrics">${Object.entries(categories).map(([key, label]) => metric(label, groups?.[key].length, 'stats-' + key)).join('')}</div>
        ${groups ? `<p class="stats-note">Mục sửa đổi ghi các trường dữ liệu niêm yết đã thay đổi. Mục bãi bỏ cần có trạng thái bãi bỏ từ nguồn. Các mã biến mất được ghi ở mục Không còn niêm yết.</p>` : ''}
        ${totalChanges ? `
          <div class="stats-filters">
            <label>Nhóm thay đổi<select id="statsFilter"><option value="all">Tất cả (${fmt(totalChanges)})</option>${Object.entries(categories).map(([key, label]) => `<option value="${key}">${label} (${fmt(groups[key].length)})</option>`).join('')}</select></label>
            <label>Tìm thủ tục<input id="statsSearch" type="search" placeholder="Nhập mã, tên hoặc lĩnh vực"></label>
          </div>
          <div id="statsResults"></div>`
          : `<p class="stats-note">${groups ? 'Kỳ này không phát sinh thay đổi ở các trường theo dõi.' : 'Đây là danh mục lưu sớm nhất. Chưa có bản trước đó để đối chiếu.'}</p>`}
      </section>`;

    document.getElementById('statsRevision').onchange = event => load('catalog', { anchor, page, revision: event.target.value });
    document.getElementById('statsRefresh').onclick = () => load('catalog');
    document.getElementById('statsNewer')?.addEventListener('click', () => load('catalog', { anchor, page: page - 1 }));
    document.getElementById('statsOlder')?.addEventListener('click', () => load('catalog', { anchor, page: page + 1 }));
    if (!totalChanges) return;

    document.getElementById('statsFilter').onchange = event => {
      filter = event.target.value;
      resultPage = 1;
      renderRows();
    };
    document.getElementById('statsSearch').oninput = event => {
      search = normalize(event.target.value.trim());
      resultPage = 1;
      renderRows();
    };
    document.getElementById('statsExport').onclick = exportChanges;
    renderRows();
  }

  function visibleRows() {
    return Object.entries(history.selected.groups).flatMap(([category, items]) =>
      filter === 'all' || category === filter ? items
        .filter(item => normalize([item.code, item.name, item.field].join(' ')).includes(search))
        .map(item => ({ ...item, category })) : []
    );
  }

  function renderRows() {
    const rows = visibleRows();
    const start = (resultPage - 1) * perPage;
    const container = document.getElementById('statsResults');
    document.getElementById('statsExport').disabled = !rows.length;
    container.innerHTML = rows.length ? `
      <div class="stats-list">${rows.slice(start, start + perPage).map(item => {
        const summary = `<span class="stats-row-main"><strong>${escape(item.name)}</strong><small>${escape(item.code)} · ${escape(item.field || 'Chưa xác định lĩnh vực')}${item.status ? ' · ' + escape(item.status) : ''}</small></span><span class="stats-tag stats-${item.category}">${categories[item.category]}</span>`;
        return item.changes ? `
          <details class="stats-row"><summary>${summary}</summary>
            <dl class="stats-comparison">${item.changes.map(change => `
              <div><dt>${escape(change.label)}</dt><dd><span><b>Trước</b> ${escape(change.from || 'Chưa có')}</span><span><b>Sau</b> ${escape(change.to || 'Chưa có')}</span></dd></div>`).join('')}
            </dl>
          </details>` : `<div class="stats-row stats-row-static">${summary}</div>`;
      }).join('')}</div>
      <div class="stats-pagination"><span role="status">${fmt(start + 1)}–${fmt(Math.min(start + perPage, rows.length))} / ${fmt(rows.length)} thủ tục</span>
        <div><button class="stats-action" id="statsPrev" type="button" ${start === 0 ? 'disabled' : ''}>Trang trước</button>
        <button class="stats-action" id="statsNext" type="button" ${start + perPage >= rows.length ? 'disabled' : ''}>Trang sau</button></div>
      </div>` : '<p class="stats-note" role="status">Không tìm thấy thủ tục phù hợp.</p>';

    for (const [id, step] of [['statsPrev', -1], ['statsNext', 1]]) {
      document.getElementById(id)?.addEventListener('click', () => {
        resultPage += step;
        renderRows();
        const next = document.getElementById(id);
        (next?.disabled ? document.querySelector('.stats-pagination button:not(:disabled)') : next)?.focus({ preventScroll: true });
      });
    }
  }

  function exportChanges() {
    const cell = value => {
      const text = String(value ?? '');
      return '"' + (/^[\s]*[=+@-]|^[\t\r\n]/.test(text) ? "'" : '') + text.replace(/"/g, '""') + '"';
    };
    const rows = visibleRows().flatMap(item => (item.changes || [{}]).map(change => [
      time(history.selected.date), categories[item.category], item.code, item.name, item.field,
      item.status, change.label, change.from, change.to
    ]));
    const headers = ['Kỳ cập nhật', 'Nhóm', 'Mã TTHC', 'Tên TTHC', 'Lĩnh vực', 'Trạng thái', 'Nội dung', 'Trước', 'Sau'];
    const csv = '\uFEFF' + [headers, ...rows].map(row => row.map(cell).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'Bien_dong_TTHC_Muong_Lay_' + history.selected.id.slice(0, 8) + '.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function renderTraffic() {
    const { today, yesterday, last7, last30, total, daily, updatedAt } = traffic;
    const max = Math.max(1, ...daily.map(item => item.count));
    body.innerHTML = `
      <div class="stats-section-head"><h3>Lượt truy cập website</h3><button class="stats-action" id="statsVisitsRefresh" type="button">Làm mới</button></div>
      <p class="stats-note">Ghi nhận theo phiên trình duyệt, tính theo giờ Việt Nam. Cập nhật ${escape(time(updatedAt))}.</p>
      <div class="stats-metrics stats-traffic">
        ${metric('Hôm nay', today, 'stats-primary')}${metric('Hôm qua', yesterday)}
        ${metric('7 ngày gần nhất', last7)}${metric('30 ngày gần nhất', last30)}${metric('Tổng lượt', total)}
      </div>
      <section class="stats-records">
        <h3>Lượt truy cập 30 ngày gần nhất</h3>
        <div class="stats-chart" aria-hidden="true">${daily.map(item => `<div title="${escape(item.date)} · ${fmt(item.count)} lượt"><span style="height:${Math.max(2, item.count / max * 100)}%"></span></div>`).join('')}</div>
        <details class="stats-daily"><summary>Xem số liệu theo ngày</summary>
          <table><thead><tr><th scope="col">Ngày</th><th scope="col">Lượt truy cập</th></tr></thead>
          <tbody>${[...daily].reverse().map(item => `<tr><td>${escape(item.date.split('-').reverse().join('/'))}</td><td>${fmt(item.count)}</td></tr>`).join('')}</tbody></table>
        </details>
      </section>`;
    document.getElementById('statsVisitsRefresh').onclick = () => load('visits');
  }

  function dismiss() {
    request?.abort();
    casePanel?.reset();
    modal.classList.remove('show');
    modal.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('stats-open');
    trigger.focus();
  }

  trigger.onclick = () => {
    modal.classList.add('show');
    modal.setAttribute('aria-hidden', 'false');
    document.body.classList.add('stats-open');
    modal.scrollTop = 0;
    close.focus({ preventScroll: true });
    load(location.hash === '#thong-ke-ho-so' ? 'cases' : 'catalog');
  };
  catalogTab.onclick = () => { if (mode !== 'catalog') load('catalog'); };
  visitsTab.onclick = () => { if (mode !== 'visits') load('visits'); };
  casesTab.onclick = () => { if (mode !== 'cases') load('cases'); };
  close.onclick = dismiss;
  if (location.hash === '#thong-ke-ho-so') trigger.click();
  modal.addEventListener('click', event => { if (event.target === modal) dismiss(); });
  modal.addEventListener('keydown', event => {
    if (event.key === 'Escape') dismiss();
    if (event.key !== 'Tab') return;
    const focusable = [...modal.querySelectorAll('button:not(:disabled), input, select, summary')]
      .filter(element => element.getClientRects().length);
    const target = event.shiftKey ? focusable[focusable.length - 1] : focusable[0];
    const boundary = event.shiftKey ? focusable[0] : focusable[focusable.length - 1];
    if (document.activeElement === boundary && target) {
      event.preventDefault();
      target.focus();
    }
  });
})();
