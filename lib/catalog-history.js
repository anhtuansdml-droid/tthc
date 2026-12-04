import { procedureCode } from './google-sheet-catalog.js';

const fields = [
  ['ten', 'Tên thủ tục'],
  ['linhVuc', 'Lĩnh vực'],
  ['coQuanChuTri', 'Cơ quan công bố'],
  ['coQuanThucHien', 'Cơ quan thực hiện'],
  ['cap', 'Cấp thực hiện'],
  ['mucDichVu', 'Mức dịch vụ công'],
  ['trangThai', 'Trạng thái']
];

const normalize = value => String(value ?? '').normalize('NFC').trim().replace(/\s+/g, ' ');
const folded = value => normalize(value).normalize('NFD').replace(/\p{M}/gu, '')
  .replace(/đ/gi, 'd').toLowerCase();
const repealed = procedure => /^(?:(?:da|bi) )?bai bo$/.test(folded(procedure.trangThai));
const entry = (row, code) => ({ code, name: row.ten, field: row.linhVuc, status: row.trangThai });

function fieldValue(row, key) {
  return normalize(key === 'mucDichVu' ? row.mucDichVu || row.mucDo : row[key]);
}

function comparable(value, key) {
  if (key === 'cap') return value.split(',').map(part => folded(part)).sort().join(',');
  return value.toLocaleLowerCase('vi-VN');
}

export function compareCatalogs(before, after) {
  const groups = { added: [], changed: [], repealed: [], removed: [] };
  const key = row => procedureCode(row.ma).toUpperCase();
  const previous = new Map(before.map(row => [key(row), row]));
  const current = new Map(after.map(row => [key(row), row]));

  for (const [code, row] of current) {
    const old = previous.get(code);
    if (repealed(row) && (!old || !repealed(old))) {
      groups.repealed.push(entry(row, code));
    } else if (!old) {
      groups.added.push(entry(row, code));
    } else {
      const changes = fields.flatMap(([key, label]) => {
        const from = fieldValue(old, key);
        const to = fieldValue(row, key);
        return comparable(from, key) === comparable(to, key) ? [] : [{ label, from, to }];
      });
      if (changes.length) groups.changed.push({ ...entry(row, code), changes });
    }
  }

  for (const [code, row] of previous) {
    if (!current.has(code) && !repealed(row)) groups.removed.push(entry(row, code));
  }

  for (const group of Object.values(groups)) {
    group.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'vi') || a.code.localeCompare(b.code));
  }
  return groups;
}
