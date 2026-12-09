export const WARD_CODE = 'H18.111';
export const SHEET_SOURCE_NAME = 'Google Sheets - Danh mục TTHC Mường Lay';

const publishedCsv = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vQk2DNzNnpsDR4wTrzBjoy7aKtDKDeubqvnyBdlJstAzxobagxsvSo8kJX2TI9dXHlBMbUjO2htStuw/pub?gid=226385689&single=true&output=csv';
const sheetUrl = 'https://docs.google.com/spreadsheets/d/1O5WjjKak9-GoLAnY3Y7T6u5UBve81MNozOgAiYMAL24';
const sheetGid = '1382509592';
export const sheetSources = [
  { url: publishedCsv, csv: publishedCsv, timeoutMs: 30_000 },
  { url: sheetUrl + '/edit?gid=' + sheetGid, csv: sheetUrl + '/gviz/tq?tqx=out:csv&gid=' + sheetGid }
];

const trim = value => String(value ?? '').trim();
const normalizeHeader = value => trim(value).toLowerCase().normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/[^a-z0-9]/g, '');

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const csv = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < csv.length; i++) {
    const character = csv[i];
    if (quoted) {
      if (character !== '"') cell += character;
      else if (csv[i + 1] === '"') {
        cell += '"';
        i++;
      } else {
        quoted = false;
      }
    } else if (character === '"') {
      quoted = true;
    } else if (character === ',' || character === '\n') {
      row.push(cell);
      cell = '';
      if (character === '\n') {
        rows.push(row);
        row = [];
      }
    } else if (character !== '\r') {
      cell += character;
    }
  }
  if (quoted) throw new Error('Dữ liệu CSV chưa đầy đủ.');
  if (cell || row.length) rows.push([...row, cell]);
  return rows;
}

export function procedureCode(value) {
  return trim(value).replace(/^(\d+)\.((?:\d{3}\.)?\d{1,6})(?=\.|$)/, (_, prefix, digits) =>
    prefix + '.' + digits.replace('.', '').padEnd(6, '0'));
}

function governmentUrl(value) {
  if (!value) return '';
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : 'https://' + value);
    if (!['https:', 'http:'].includes(url.protocol) || !url.hostname.endsWith('.gov.vn') || url.username || url.password) return '';
    url.protocol = 'https:';
    return url.href;
  } catch {
    return '';
  }
}

function sourceTimestamp(headers) {
  const stamp = headers.find(header => /^Cập nhật lúc/i.test(header));
  const parts = stamp?.match(/(\d{2}:\d{2}:\d{2})\s+ngày\s+(\d{2})\/(\d{2})\/(\d{4})/i);
  return parts ? parts[4] + '-' + parts[3] + '-' + parts[2] + 'T' + parts[1] + '+07:00' : null;
}

export function readSheetCatalog(text) {
  const [head = [], ...rows] = parseCsv(text);
  const headers = head.map(trim);
  const columns = new Map(headers.map((header, index) => [normalizeHeader(header), index]));
  for (const key of ['matthc', 'tentthc', 'macqth', 'mucdo', 'trangthai']) {
    if (!columns.has(key)) throw new Error('Google Sheets thiếu cột bắt buộc: ' + key + '.');
  }
  const catalog = new Map();

  for (const row of rows) {
    const field = key => trim(row[columns.get(key)]);
    if (field('macqth').toUpperCase() !== WARD_CODE) continue;

    const ma = procedureCode(field('matthc'));
    const ten = field('tentthc');
    const mucDo = field('mucdo');
    const trangThai = field('trangthai');
    if (row.length !== headers.length || !/^\d+\.\d{6}(?:\.[A-Z0-9]+)*$/i.test(ma) || !ten || !mucDo || !trangThai) {
      throw new Error('Dòng Mường Lay không đủ dữ liệu hoặc sai mã TTHC: ' + (field('stt') || ma || 'không rõ STT') + '.');
    }

    const procedure = {
      ma,
      ten,
      linhVuc: field('linhvuc') || 'Chưa xác định',
      coQuanChuTri: field('coquancongbo'),
      coQuanThucHien: field('tencqth') || 'UBND phường Mường Lay',
      maCoQuan: WARD_CODE,
      cap: field('capthuchien'),
      mucDichVu: mucDo,
      mucDo,
      trangThai,
      maThucHien: procedureCode(field('madvc')),
      tenDVC: field('tendvc'),
      loaiHeThong: field('loaihethong'),
      urlDichVuCong: governmentUrl(field('citizenurl')),
      nguon: SHEET_SOURCE_NAME
    };
    const previous = catalog.get(ma);
    if (previous && JSON.stringify(previous) !== JSON.stringify(procedure)) {
      throw new Error('Google Sheets có dữ liệu khác nhau cho cùng mã ' + ma + '.');
    }
    catalog.set(ma, procedure);
  }

  if (catalog.size < 20) {
    throw new Error('Google Sheets chỉ có ' + catalog.size + ' thủ tục hợp lệ cho mã ' + WARD_CODE + '.');
  }
  return { rows: [...catalog.values()], sourceUpdatedAt: sourceTimestamp(headers) };
}

export function chooseSheetCatalog(catalogs) {
  if (!catalogs.length) throw new Error('Không đọc được danh mục Mường Lay từ hai nguồn Google Sheets.');
  return [...catalogs].sort((a, b) => (Date.parse(b.sourceUpdatedAt) || 0) - (Date.parse(a.sourceUpdatedAt) || 0))[0];
}

export async function fetchSheetCatalog() {
  const results = await Promise.allSettled(sheetSources.map(async source => {
    const response = await fetch(source.csv, {
      signal: AbortSignal.timeout(source.timeoutMs ?? 10_000),
      headers: { Accept: 'text/csv' }
    });
    if (!response.ok) throw new Error('Google Sheets HTTP ' + response.status);
    return { ...readSheetCatalog(await response.text()), source: source.url };
  }));
  const catalogs = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : []);
  if (!catalogs.length) {
    const errors = results.map(result => result.reason?.message || 'Lỗi truy cập');
    throw new Error('Không đọc được hai nguồn Google Sheets. ' + errors.join(' / '));
  }
  return chooseSheetCatalog(catalogs);
}

export function catalogStats(rows) {
  const count = (key, value) => rows.filter(row => normalizeHeader(row[key]) === value).length;
  const full = count('mucDichVu', 'toantrinh');
  const partial = count('mucDichVu', 'motphan');
  const online = row => ['toantrinh', 'motphan'].includes(normalizeHeader(row.mucDichVu));
  const withinLevel = (row, level) => String(row.cap ?? '').split(',').some(part => normalizeHeader(part) === level);
  return {
    total: rows.length,
    full,
    partial,
    official: count('trangThai', 'chinhthuc'),
    testing: count('trangThai', 'dangthunghiem'),
    noOnline: rows.filter(row => normalizeHeader(row.mucDichVu).startsWith('chuacungcap')).length,
    commune: rows.filter(row => withinLevel(row, 'capxa')).length,
    province: rows.filter(row => withinLevel(row, 'captinh')).length,
    dvcTotal: full + partial,
    dvcCommune: rows.filter(row => online(row) && withinLevel(row, 'capxa')).length,
    dvcProvince: rows.filter(row => online(row) && withinLevel(row, 'captinh')).length
  };
}
