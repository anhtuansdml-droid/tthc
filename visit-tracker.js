/* Ghi nhận một lượt truy cập cho mỗi phiên trình duyệt. */
(() => {
  const key = 'tthc_visit_session_20261023';
  if (window.tthcVisitRecorded) return;
  try {
    if (sessionStorage.getItem(key)) return;
    window.tthcVisitRecorded = fetch('/api/visits', { method: 'POST', cache: 'no-store', keepalive: true })
      .then(response => { if (response.ok) sessionStorage.setItem(key, '1'); })
      .catch(() => {});
  } catch (_) {}
})();
