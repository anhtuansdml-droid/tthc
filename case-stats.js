import { fold, levelLabels } from './case-stats-data.js?v=20261204-cases';

const fmt = new Intl.NumberFormat('vi-VN');
const percent = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });
const levels = ['full', 'partial', 'review', 'unavailable'];
const sources = { file: 'Có trong tệp', website: 'Danh mục website', portal: 'Cổng DVC Quốc gia', manual: 'Đã điều chỉnh' };
const pageSize = 12;
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char]);

function runWorker(buffer, catalog, signal) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./case-stats-worker.js?v=20261204-cases', import.meta.url));
    const timeout = setTimeout(() => finish(new Error('Tệp mất quá nhiều thời gian để đọc. Hãy tách nhỏ và thử lại.')), 30000);
    const abort = () => finish(new DOMException('Đã dừng đọc tệp', 'AbortError'));
    function finish(error, result) {
      clearTimeout(timeout);
      signal.removeEventListener('abort', abort);
      worker.terminate();
      if (error) reject(error);
      else resolve(result);
    }
    signal.addEventListener('abort', abort, { once: true });
    worker.onerror = () => finish(new Error('Không khởi động được bộ đọc Excel. Hãy làm mới trang và thử lại.'));
    worker.onmessage = ({ data }) => finish(data.error ? new Error(data.error) : null, data.result);
    worker.postMessage({ buffer, catalog }, [buffer]);
  });
}

export function createCaseStatsPanel() {
  const element = document.createElement('section');
  element.className = 'case-stats';
  element.innerHTML = `
    <div class="case-import">
      <div>
        <h3>Thống kê hồ sơ từ Excel</h3>
        <p>Chọn tệp xuất danh sách hồ sơ để đếm theo mức dịch vụ công.</p>
      </div>
      <div class="case-drop">
        <div class="case-file-mark" aria-hidden="true">ⅹ</div>
        <div><strong>Kéo thả tệp Excel vào đây</strong><small>.xls hoặc .xlsx · Tối đa 15 MB</small></div>
        <button type="button" class="case-pick">Chọn tệp Excel</button>
        <input type="file" class="case-file" accept=".xls,.xlsx" hidden>
      </div>
      <p class="case-privacy">Tệp được đọc trên thiết bị của anh/chị. Kết quả chỉ hiển thị số hồ sơ theo từng thủ tục.</p>
      <p class="case-status" role="status" aria-live="polite" hidden></p>
    </div>
    <div class="case-result" hidden></div>`;

  const q = selector => element.querySelector(selector);
  const input = q('.case-file');
  const picker = q('.case-pick');
  const drop = q('.case-drop');
  const output = q('.case-result');
  const status = q('.case-status');
  let controller;
  let result;
  let keyword = '';
  let filter = 'all';
  let page = 1;
  let adjustments = new Map();

  function showStatus(message, kind = '') {
    status.textContent = message;
    status.dataset.kind = kind;
    status.hidden = !message;
  }

  async function openFile(file) {
    controller?.abort();
    controller = new AbortController();
    const { signal } = controller;
    result = null;
    drop.classList.remove('case-reading');
    element.removeAttribute('aria-busy');
    output.hidden = true;
    output.replaceChildren();
    if (!/\.xlsx?$/i.test(file.name) || !file.size || file.size > 15 * 1024 * 1024) {
      showStatus('Chọn tệp .xls hoặc .xlsx có dữ liệu và dung lượng tối đa 15 MB.', 'error');
      return;
    }

    element.setAttribute('aria-busy', 'true');
    drop.classList.add('case-reading');
    showStatus('Đang đọc tệp và đối chiếu danh mục…', 'loading');
    try {
      const [buffer, catalog] = await Promise.all([
        file.arrayBuffer(),
        (window.loadTthcCatalog?.() ?? Promise.resolve([])).catch(() => [])
      ]);
      if (signal.aborted) return;
      const data = await runWorker(buffer, catalog.map(({ ma, maThucHien, ten, mucDichVu, mucDo }) => ({
        ma, maThucHien, ten, mucDichVu, mucDo
      })), signal);
      if (signal.aborted) return;

      result = { ...data, name: file.name, hasCatalog: catalog.length > 0 };
      adjustments = new Map();
      keyword = '';
      filter = 'all';
      page = 1;
      showStatus('Đã đọc xong ' + fmt.format(result.total) + ' hồ sơ.', 'success');
      renderResult();
    } catch (error) {
      if (!signal.aborted) showStatus(error.message || 'Không xử lý được tệp.', 'error');
    } finally {
      if (!signal.aborted) {
        drop.classList.remove('case-reading');
        element.removeAttribute('aria-busy');
      }
    }
  }

  function renderResult() {
    const warnings = [
      result.duplicates ? fmt.format(result.duplicates) + ' dòng trùng mã đã được gộp.' : '',
      result.withoutId ? fmt.format(result.withoutId) + ' dòng thiếu mã hồ sơ được bỏ qua.' : '',
      !result.hasCatalog ? 'Chưa tải được danh mục website. Có thể rà soát kết quả và mở lại tệp sau.' : ''
    ].filter(Boolean);

    output.hidden = false;
    output.innerHTML = `
      <div class="case-heading">
        <div><h3>Kết quả phân loại</h3><p class="case-filename">${escape(result.name)} · ${fmt.format(result.matchingSheets)} bảng tính</p></div>
        <button type="button" class="stats-action" id="caseClear">Xóa kết quả</button>
      </div>
      <div class="case-metrics"></div>
      <section class="case-breakdown" aria-labelledby="caseDetails">
        <h3 id="caseDetails">Chi tiết theo thủ tục</h3>
        <p class="stats-note">Ưu tiên mức ghi trong tệp nếu có, sau đó đối chiếu danh mục. Kết quả thể hiện mức của thủ tục, không xác định cách từng hồ sơ đã được nộp.</p>
        ${warnings.length ? '<p class="case-warning">' + warnings.join(' ') + '</p>' : ''}
        <div class="case-tools">
          <label>Tìm thủ tục<input type="search" id="caseSearch" placeholder="Nhập tên hoặc mã TTHC"></label>
          <label>Nhóm hồ sơ<select id="caseFilter"><option value="all">Tất cả</option>${levels.map(level => `<option value="${level}">${levelLabels[level]}</option>`).join('')}</select></label>
        </div>
        <div class="case-rows"></div>
      </section>`;

    q('#caseClear').onclick = () => {
      reset();
      picker.focus();
    };
    q('#caseSearch').oninput = event => {
      keyword = fold(event.target.value);
      page = 1;
      renderRows();
    };
    q('#caseFilter').onchange = event => {
      filter = event.target.value;
      page = 1;
      renderRows();
    };
    renderMetrics(true);
    renderRows();
  }

  let animation = 0;
  function renderMetrics(animate = false) {
    cancelAnimationFrame(animation);
    const counts = { full: 0, partial: 0, review: 0, unavailable: 0 };
    for (const [index, group] of result.groups.entries()) counts[adjustments.get(index) ?? group.level] += group.count;
    const share = count => count * 100 / result.total;
    const shown = levels.filter(level => level !== 'unavailable' || counts.unavailable > 0);
    const metrics = [['Tổng hồ sơ', result.total, 'total'], ...shown.map(level => [levelLabels[level], counts[level], level])];
    const panel = q('.case-metrics');
    panel.innerHTML = `
      <div class="case-cards">${metrics.map(([label, count, key], order) => `
        <div class="case-card case-${key}${animate ? ' case-enter' : ''}" style="--case-order:${order}">
          <span>${label}</span>
          <strong aria-label="${fmt.format(count)}" data-count="${count}">${fmt.format(count)}</strong>
          <small>${key === 'total' ? 'Hồ sơ theo mã duy nhất' : percent.format(share(count)) + '% tổng hồ sơ'}</small>
        </div>`).join('')}</div>
      <div class="case-ratio${animate ? ' case-sweep' : ''}" aria-hidden="true">
        ${shown.filter(level => counts[level] > 0).map(level => `<span class="case-${level}" style="--case-share:${share(counts[level])}%"></span>`).join('')}
      </div>`;

    if (!animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const counters = [...panel.querySelectorAll('[data-count]')];
    let start;
    const increment = now => {
      start ??= now;
      const t = Math.min(1, (now - start) / 660);
      for (const node of counters) node.textContent = fmt.format(Math.round(Number(node.dataset.count) * (1 - (1 - t) ** 3)));
      if (t < 1) animation = requestAnimationFrame(increment);
    };
    animation = requestAnimationFrame(increment);
  }

  function renderRows(focusIndex) {
    const entries = result.groups.flatMap((group, index) => {
      const level = adjustments.get(index) ?? group.level;
      if (filter !== 'all' && filter !== level) return [];
      if (!fold(group.name + ' ' + group.code).includes(keyword)) return [];
      return [{ ...group, index, level, source: adjustments.has(index) ? 'manual' : group.source }];
    });
    page = Math.min(page, Math.max(1, Math.ceil(entries.length / pageSize)));
    const offset = (page - 1) * pageSize;
    const container = q('.case-rows');

    container.innerHTML = entries.length ? `
      <div class="case-list">${entries.slice(offset, offset + pageSize).map(row => `
        <article class="case-row">
          <div class="case-row-name">
            <strong>${escape(row.name)}</strong>
            <small>${[row.code, sources[row.source]].filter(Boolean).map(escape).join(' · ')}${row.link ? ' · <a href="' + escape(row.link) + '" target="_blank" rel="noopener noreferrer">Xem nguồn</a>' : ''}</small>
            ${row.note ? '<small>' + escape(row.note) + '</small>' : ''}
          </div>
          <div class="case-row-count"><strong>${fmt.format(row.count)}</strong><small>hồ sơ</small></div>
          <label class="case-row-level case-${row.level}">
            <span class="case-sr-only">Phân loại ${escape(row.name)}</span>
            <select data-group="${row.index}">${levels.map(level => `<option value="${level}" ${level === row.level ? 'selected' : ''}>${levelLabels[level]}</option>`).join('')}</select>
          </label>
        </article>`).join('')}</div>
      <div class="stats-pagination"><span role="status">${fmt.format(offset + 1)}–${fmt.format(Math.min(offset + pageSize, entries.length))} / ${fmt.format(entries.length)} nhóm</span><div>
        <button type="button" class="stats-action" id="casePrev" ${page === 1 ? 'disabled' : ''}>Trang trước</button>
        <button type="button" class="stats-action" id="caseNext" ${offset + pageSize >= entries.length ? 'disabled' : ''}>Trang sau</button>
      </div></div>` : '<p class="stats-note" role="status">Không tìm thấy nhóm hồ sơ phù hợp.</p>';

    container.onchange = event => {
      const index = Number(event.target.dataset.group);
      if (!Number.isInteger(index)) return;
      const choice = event.target.value;
      if (choice === result.groups[index].level) adjustments.delete(index);
      else adjustments.set(index, choice);
      renderMetrics();
      renderRows(index);
    };
    if (focusIndex !== undefined) (container.querySelector('[data-group="' + focusIndex + '"]') || q('#caseFilter')).focus();
    for (const [id, delta] of [['casePrev', -1], ['caseNext', 1]]) {
      q('#' + id)?.addEventListener('click', () => {
        page += delta;
        renderRows();
        (q('#' + id + ':not(:disabled)') || container.querySelector('.stats-pagination button:not(:disabled)'))?.focus();
      });
    }
  }

  function reset() {
    controller?.abort();
    cancelAnimationFrame(animation);
    input.value = '';
    result = null;
    output.hidden = true;
    output.replaceChildren();
    element.removeAttribute('aria-busy');
    drop.classList.remove('case-reading');
    adjustments.clear();
    showStatus('');
  }

  picker.onclick = () => input.click();
  input.onchange = () => {
    const file = input.files[0];
    input.value = '';
    if (file) openFile(file);
  };
  drop.ondragover = event => {
    event.preventDefault();
    drop.classList.add('case-dragging');
  };
  drop.ondragleave = event => {
    if (!drop.contains(event.relatedTarget)) drop.classList.remove('case-dragging');
  };
  drop.ondrop = event => {
    event.preventDefault();
    drop.classList.remove('case-dragging');
    const files = event.dataTransfer.files;
    if (files.length === 1) openFile(files[0]);
    else showStatus('Chọn một tệp Excel mỗi lần.', 'error');
  };

  return { element, reset };
}
