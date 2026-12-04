import { procedureCode } from './lib/google-sheet-catalog.js';

const text = value => String(value ?? '').trim().replace(/\s+/g, ' ');
export const fold = value => text(value).normalize('NFD').replace(/\p{M}/gu, '')
  .replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const titleKey = value => fold(value).replace(/^thu tuc /, '');
const codeKey = value => procedureCode(value).toUpperCase();
const aliases = new Map([
  ['Thay đổi, cải chính, bổ sung thông tin hộ tịch, xác định lại dân tộc (Đối với việc bổ sung thông tin hộ tịch)', '1.004859'],
  ['Đăng ký kết hôn (Trường hợp cần xác minh)', '1.000894'],
  ['Đăng ký lại khai sinh (Trường hợp cần xác minh)', '1.004884'],
  ['Cấp Giấy xác nhận tình trạng hôn nhân (Trường hợp cần xác minh)', '1.004873'],
  ['Đăng ký lại khai tử', '1.005461']
].map(([name, code]) => [titleKey(name), code]));

const birthTitle = 'Đăng ký khai sinh, đăng ký thường trú, cấp thẻ bảo hiểm y tế cho trẻ em dưới 6 tuổi';
const birthLink = 'https://vpcp.dichvucong.gov.vn/p/home/dvc-chi-tiet-thu-tuc-nganh-doc.html?ma_thu_tuc=2.002621';
const deathTitle = 'Đăng ký khai tử, xóa đăng ký thường trú, giải quyết mai táng phí, tử tuất';
const deathLink = 'https://vpcp.dichvucong.gov.vn/p/home/dvc-chi-tiet-thu-tuc-hanh-chinh.html?ma_thu_tuc=2.002622';
const portalEntries = [
  { code: '2.002621', name: birthTitle, aliases: ['Liên thông thủ tục hành chính về ' + birthTitle.toLowerCase()], level: 'full', link: birthLink },
  { code: '2.002622', name: deathTitle, aliases: [], level: 'review', link: deathLink }
];

export const levelLabels = {
  full: 'Toàn trình', partial: 'Một phần', review: 'Cần rà soát', unavailable: 'Chưa cung cấp DVC trực tuyến'
};

export const maxRows = 100000;
const headers = {
  id: ['ma ho so', 'ma ho so tthc', 'so ho so', 'so tiep nhan', 'ma tiep nhan'],
  code: ['ma tthc', 'ma thu tuc', 'ma thu tuc hanh chinh', 'ma dvc', 'ma dich vu cong'],
  name: ['ten tthc', 'ten thu tuc', 'ten thu tuc hanh chinh', 'thu tuc', 'thu tuc hanh chinh'],
  level: ['muc do', 'muc do dvc', 'muc do dich vu cong', 'muc do truc tuyen', 'muc dich vu cong', 'muc do dich vu cong truc tuyen', 'loai dich vu cong'],
  number: ['stt', 'so thu tu']
};

function levelOf(value) {
  const key = fold(value).replace(/^(?:dich vu cong(?: truc tuyen)?|truc tuyen|dvc(?: truc tuyen)?) /, '');
  if (key === 'toan trinh') return 'full';
  if (key === 'mot phan') return 'partial';
  if (/^(?:chua|khong) cung cap(?: dvc| dich vu cong)?(?: truc tuyen)?$/.test(key)) return 'unavailable';
  return '';
}

function columnsIn(grid) {
  for (const [index, row] of grid.slice(0, 70).entries()) {
    const labels = row.map(fold);
    const columns = Object.fromEntries(Object.entries(headers).map(([key, values]) => [
      key, labels.findIndex(label => values.includes(label))
    ]));
    if (columns.id >= 0 && [columns.name, columns.code, columns.level].some(column => column >= 0)) {
      return { index, ...columns };
    }
  }
  return null;
}

function readRecords(workbook, sheetJs) {
  const records = new Map();
  let duplicates = 0;
  let withoutId = 0;
  let matchingSheets = 0;
  let scanned = 0;

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet?.['!ref']) continue;
    const range = sheetJs.utils.decode_range(sheet['!fullref'] || sheet['!ref']);
    if (range.e.r - range.s.r + 1 > maxRows + 70 || range.e.c - range.s.c > 150) {
      throw new Error('Bảng Excel vượt 100.000 dòng hoặc có quá nhiều cột. Hãy tách nhỏ trước khi chọn tệp.');
    }
    const grid = sheetJs.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: '', blankrows: false });
    const columns = columnsIn(grid);
    if (!columns) continue;
    matchingSheets++;
    scanned += grid.length - columns.index - 1;
    if (scanned > maxRows) throw new Error('Tổng số dòng cần đọc vượt 100.000. Hãy tách thành nhiều tệp.');

    for (const row of grid.slice(columns.index + 1)) {
      const id = text(row[columns.id]).toUpperCase();
      const name = text(row[columns.name]);
      const code = codeKey(row[columns.code]);
      const rawLevel = text(row[columns.level]);
      if (!id || headers.id.includes(fold(id)) || /^(?:tong(?: cong| so)?|cong|total)(?: |$)/.test(fold(id))) {
        if (!id && /^\d+$/.test(text(row[columns.number])) && (name || code)) withoutId++;
        continue;
      }

      const existing = records.get(id);
      if (existing) {
        duplicates++;
        const values = [
          ['name', name, titleKey], ['code', code, codeKey], ['rawLevel', rawLevel, levelOf]
        ];
        for (const [field, next, normalize] of values) {
          if (!existing[field]) existing[field] = next;
          else if (next && (normalize(existing[field]) || fold(existing[field])) !== (normalize(next) || fold(next))) existing.conflict = true;
        }
      } else {
        records.set(id, { name, code, rawLevel });
      }
    }
  }

  if (!matchingSheets) throw new Error('Không tìm thấy bảng có cột Mã hồ sơ và ít nhất một cột Tên TTHC, Mã TTHC hoặc Mức độ dịch vụ công.');
  if (!records.size) throw new Error('Không tìm thấy dòng hồ sơ có mã trong tệp.');
  return { records, duplicates, withoutId, matchingSheets };
}

function indexBy(rows, getKey) {
  const map = new Map();
  for (const item of rows) {
    const key = getKey(item);
    if (!key) continue;
    const candidates = map.get(key) || [];
    candidates.push(item);
    map.set(key, candidates);
  }
  return map;
}

function match(record, byCode, byName, byService) {
  const name = titleKey(record.name);
  const rows = record.code ? (byCode.get(record.code) || byService.get(record.code))
    : byName.get(name) || byCode.get(aliases.get(name));
  if (rows?.length) {
    const levels = new Set(rows.map(row => levelOf(row.mucDichVu || row.mucDo) || 'review'));
    const level = levels.size === 1 ? levels.values().next().value : 'review';
    const codes = [...new Set(rows.map(row => row.ma).filter(Boolean))];
    return { level, code: codes.length === 1 ? codes[0] : '', source: 'website',
      note: levels.size > 1 ? 'Tên này khớp nhiều thủ tục có mức độ khác nhau.' : '' };
  }

  const portal = portalEntries.find(item => record.code ? item.code === record.code
    : [item.name, ...item.aliases].some(title => titleKey(title) === name));
  if (portal) {
    return { level: portal.level, code: portal.code, link: portal.link, source: 'portal',
      note: portal.level === 'review' ? 'Chưa xác minh mức công bố riêng của Mường Lay cho dịch vụ liên thông này.' : '' };
  }
  return { level: 'review', code: record.code, source: '', note: 'Chưa tìm thấy mã hoặc tên tương ứng.' };
}

export function analyzeWorkbook(workbook, sheetJs, catalog) {
  const { records, duplicates, withoutId, matchingSheets } = readRecords(workbook, sheetJs);
  const byCode = indexBy(catalog, row => codeKey(row.ma));
  const byName = indexBy(catalog, row => titleKey(row.ten));
  const byService = indexBy(catalog, row => codeKey(row.maThucHien));
  const groups = new Map();

  for (const record of records.values()) {
    const reference = match(record, byCode, byName, byService);
    const fromFile = levelOf(record.rawLevel);
    const same = !fromFile || reference.level === 'review' || reference.level === fromFile;
    const level = record.conflict ? 'review' : fromFile || reference.level;
    const source = record.conflict ? '' : fromFile ? 'file' : reference.source;
    const note = record.conflict ? 'Cùng mã hồ sơ xuất hiện với thông tin khác nhau.' :
      same ? reference.note : 'Danh mục đối chiếu ghi ' + levelLabels[reference.level].toLowerCase() + '.';
    const name = record.name || 'Tệp không có tên thủ tục';
    const code = reference.code || record.code;
    const key = JSON.stringify([titleKey(name), code, level, source, note]);
    if (!groups.has(key)) groups.set(key, { name, code, level, source, note, link: reference.link, count: 0 });
    groups.get(key).count++;
  }

  return {
    total: records.size, duplicates, withoutId, matchingSheets,
    groups: [...groups.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'vi'))
  };
}
