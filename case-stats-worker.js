self.onmessage = async ({ data: { buffer, catalog } }) => {
  try {
    importScripts('/vendor/sheetjs/xlsx.full.min.js');
    const { analyzeWorkbook, maxRows } = await import('./case-stats-data.js?v=20261204-cases');
    let workbook;
    try {
      workbook = XLSX.read(buffer, {
        type: 'array', sheetRows: maxRows + 71, cellDates: false,
        cellFormula: false, cellHTML: false, bookVBA: false
      });
    } catch {
      throw new Error('Không đọc được tệp Excel. Hãy kiểm tra định dạng, mật khẩu hoặc xuất lại tệp.');
    }
    self.postMessage({ result: analyzeWorkbook(workbook, XLSX, catalog) });
  } catch (error) {
    self.postMessage({ error: error.message || 'Không xử lý được tệp.' });
  }
};
