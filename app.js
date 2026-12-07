const DATA_SOURCE_URL = "https://dichvucong.gov.vn/";
const DATA_SOURCE_NAME = "Cổng Dịch vụ công Quốc gia";
const DVCQG_BASE_URL = "https://dichvucong.gov.vn/thu-tuc-hanh-chinh/";
const DVCQG_SEARCH_URL = "https://dichvucong.gov.vn/tim-kiem-thu-tuc-hanh-chinh";
const CONFIG_STORAGE_KEY = "tthc_muong_lay_visible_fields_v1";

let procedures = [];
let filteredProcedures = [];
let visibleFields = new Set();

const searchInput = document.getElementById("searchInput");
const fieldContainer = document.getElementById("fieldContainer");
const totalCount = document.getElementById("totalCount");
const fullCount = document.getElementById("fullCount");
const partialCount = document.getElementById("partialCount");
const modal = document.getElementById("detailModal");
const modalBody = document.getElementById("modalBody");
const configModal = document.getElementById("configModal");
const configFieldList = document.getElementById("configFieldList");
const configSearch = document.getElementById("configSearch");
const configAgency = document.getElementById("configAgency");
const configSelectAll = document.getElementById("configSelectAll");

document.addEventListener("DOMContentLoaded", async () => {
  updateClock();
  setInterval(updateClock, 1000);
  setupTheme();
  setupSourceLink();
  setupModal();
  setupConfig();
  await loadData();
  setupSearch();
  applySiteConfig();
});

function updateClock() {
  const clock = document.getElementById("clock");
  if (!clock) return;
  const now = new Date();
  const date = now.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });
  const time = now.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
  const weekday = now.toLocaleDateString("vi-VN", { weekday: "long" });
  const display = `${weekday.charAt(0).toUpperCase() + weekday.slice(1)}, ${date}\n${time}`;
  if (clock.dataset.clockDisplay !== display) clock.dataset.clockDisplay = display;
}

function setupSourceLink() {
  const sourceLink = document.getElementById("sourceLink");
  if (!sourceLink) return;
  sourceLink.href = DATA_SOURCE_URL;
  sourceLink.textContent = DATA_SOURCE_NAME;
}

function isTrialProcedure(item) {
  return normalize(item?.trangThai || "").replace(/đ/g, "d") === "dang thu nghiem";
}

function isNoOnlineService(item) {
  const service = normalize(`${item?.mucDichVu || ""} ${item?.mucDo || ""}`);
  return service.includes("chua cung cap dvc") || service.includes("chua cung cap dich vu cong");
}

async function loadData() {
  try {
    const [oldResponse, newResponse, agencyResponse] = await Promise.all([
      fetch("data/tthc.json", { cache: "no-store" }),
      fetch("data/tthc_430_2026-10-20.json", { cache: "no-store" }),
      fetch("data/tthc-agency-reference-20261119.json", { cache: "no-store" }).catch(() => null)
    ]);
    if (!oldResponse.ok) throw new Error(`Không tải được data/tthc.json: HTTP ${oldResponse.status}`);
    if (!newResponse.ok) throw new Error(`Không tải được dữ liệu TTHC: HTTP ${newResponse.status}`);
    const oldData = await oldResponse.json();
    const newData = await newResponse.json();
    if (!Array.isArray(oldData) || !Array.isArray(newData)) throw new Error("Dữ liệu TTHC không đúng định dạng mảng JSON");

    // Đối chiếu cơ quan chủ trì theo mã TTHC từ danh mục đã lưu. Không tự gán
    // một bộ/ngành cho những thủ tục chưa có thông tin nguồn đáng tin cậy.
    let agencyByCode = {};
    if (agencyResponse?.ok) {
      try { agencyByCode = (await agencyResponse.json())?.agencyByCode || {}; }
      catch (err) { console.warn("Không đọc được bảng tham chiếu cơ quan chủ trì:", err); }
    }
    const oldByCode = new Map();
    oldData.forEach(item => { if (item && item.ma) oldByCode.set(String(item.ma).trim(), item); });
    procedures = newData.map(item => {
      const code = String(item.ma || "").trim();
      const oldItem = oldByCode.get(code) || {};
      const noOnlineService = isNoOnlineService(item);
      const dvcqgId = noOnlineService ? "" : String(item.dvcqgId || item.dvcqg_id || oldItem.dvcqgId || "").trim();
      const sourceUrl = String(item.url || oldItem.url || "").trim();
      return {
        ...oldItem,
        ...item,
        ma: code,
        coQuanChuTri: String(item.coQuanChuTri || oldItem.coQuanChuTri || agencyByCode[code] || "").trim(),
        dvcqgId,
        url: sourceUrl || buildDvcqgUrl(dvcqgId),
        noOnlineService
      };
    }).filter(item => item.ma);

    window.procedures = procedures;
    loadVisibleFields();
    filteredProcedures = [...procedures];
    updateStatistics();
    setupConfigOptions();
    renderFields();
  } catch (error) {
    console.error("Lỗi tải dữ liệu:", error);
    if (fieldContainer) fieldContainer.innerHTML = `<div style="background:#fff;padding:25px;border-radius:10px;color:#c40000;font-weight:bold">Không tải được dữ liệu TTHC.<br><br>${escapeHtml(error.message)}</div>`;
  }
}

function buildDvcqgUrl(dvcqgId) {
  const id = String(dvcqgId || "").trim();
  return id ? DVCQG_BASE_URL + encodeURIComponent(id) : "";
}
function buildDvcqgSearchUrl(item) {
  const params = new URLSearchParams();
  if (item?.ma) params.set("keyword", String(item.ma).trim());
  else if (item?.ten) params.set("keyword", String(item.ten).trim());
  return params.toString() ? `${DVCQG_SEARCH_URL}?${params}` : DVCQG_SEARCH_URL;
}
function updateStatistics() {
  const total = procedures.length;
  const full = procedures.filter(item => normalize(item.mucDichVu) === "toan trinh").length;
  const partial = procedures.filter(item => normalize(item.mucDichVu) === "mot phan").length;
  if (totalCount) totalCount.textContent = total;
  if (fullCount) fullCount.textContent = full;
  if (partialCount) partialCount.textContent = partial;
  const trialCount = procedures.filter(isTrialProcedure).length;
  const catalogNote = document.getElementById("catalogNote");
  if (catalogNote) {
    catalogNote.hidden = trialCount === 0;
    catalogNote.textContent = trialCount ? "Danh mục gồm " + trialCount + " thủ tục đang thử nghiệm." : "";
  }
}
function getFieldNames(items=procedures) { return [...new Set(items.map(item=>item.linhVuc||"Chưa xác định"))].sort((a,b)=>a.localeCompare(b,"vi")); }
function getFieldsForDisplay(list) { return list.filter(item=>visibleFields.has(item.linhVuc||"Chưa xác định")); }
function renderFields(list=filteredProcedures) {
  if (!fieldContainer) return;
  const groups = new Map();
  for (const item of getFieldsForDisplay(list)) {
    const field = item.linhVuc || "Chưa xác định";
    if (!groups.has(field)) groups.set(field, []);
    groups.get(field).push(item);
  }
  const fields = [...groups].sort(([a], [b]) => a.localeCompare(b, "vi"));
  if (!fields.length) {
    fieldContainer.innerHTML = '<div class="empty-state">Không có lĩnh vực nào đang được cấu hình hiển thị.</div>';
    return;
  }
  fieldContainer.innerHTML = fields.map(([field, items], index) => {
    const agency = getMainAgency(items);
    const agencyLabel = agency.kind === "lead" ? "Cơ quan chủ trì" : "Cơ quan thực hiện";
    const preview = String(items.find(item => String(item.ten || "").trim())?.ten || "").trim();
    const titleId = `catalog-field-title-${index}`;
    return `<button type="button" class="catalog-field-card" data-field="${escapeAttribute(field)}"
        aria-labelledby="${titleId} catalog-field-action-${index}"
        aria-describedby="catalog-field-count-${index} catalog-field-agency-${index}">
      <span class="catalog-field-header">
        <span class="catalog-field-icon" aria-hidden="true"></span>
        <span class="catalog-field-count" id="catalog-field-count-${index}">${items.length} thủ tục</span>
      </span>
      <span class="catalog-field-title" id="${titleId}">${escapeHtml(field)}</span>
      <span class="catalog-field-agency" id="catalog-field-agency-${index}" title="${escapeAttribute(agency.title)}">
        <span class="catalog-field-label">${agencyLabel}</span>
        <span>${escapeHtml(agency.text)}</span>
      </span>
      ${preview ? `<span class="catalog-field-preview">
        <span class="catalog-field-label">Thủ tục trong lĩnh vực</span>
        <span class="catalog-field-preview-name" title="${escapeAttribute(preview)}">${escapeHtml(preview)}</span>
      </span>` : ""}
      <span class="catalog-field-action" id="catalog-field-action-${index}">
        Xem thủ tục <span aria-hidden="true">→</span>
      </span>
    </button>`;
  }).join("");
  fieldContainer.querySelectorAll(".catalog-field-card").forEach(card => {
    card.addEventListener("click", () => showFieldProcedures(card.dataset.field));
  });
}
function getMainAgency(items) {
  const official = new Map();
  for (const item of items) {
    let agency = String(item.coQuanChuTri || "").trim();
    if (!agency || /^(?:chưa cập nhật|chưa xác định)$/i.test(agency)) continue;
    // Hai tên trong danh mục nguồn là cùng Bộ Xây dựng sau sắp xếp bộ máy.
    if (/^bộ xây dựng\b/i.test(agency)) agency = "Bộ Xây dựng";
    if (/^bộ công thương$/i.test(agency)) agency = "Bộ Công Thương";
    official.set(agency, (official.get(agency)||0) + 1);
  }
  if (official.size) {
    const ordered = [...official.entries()].sort((a,b)=>b[1]-a[1] || a[0].localeCompare(b[0],"vi")).map(row=>row[0]);
    return {kind:"lead",text:ordered.join("; "),title:"Cơ quan chủ trì: "+ordered.join("; ")};
  }
  const executing = [...new Set(items.map(item=>String(item.coQuanThucHien||"").trim()).filter(Boolean))];
  return {kind:"execute",text:executing.join("; ") || "Chưa xác định cơ quan thực hiện",title:"Cơ quan thực hiện theo danh mục: "+(executing.join("; ")||"Chưa có thông tin")};
}
function showFieldProcedures(field){
  const items=getFieldsForDisplay(filteredProcedures).filter(item=>(item.linhVuc||"Chưa xác định")===field);
  const title=document.getElementById("contentTitle");
  if(title) title.innerHTML=`<span>${escapeHtml(field)} — ${items.length} thủ tục</span> <button type="button" class="stat-back-btn field-back-btn" id="fieldBackBtn">← QUAY LẠI</button>`;
  fieldContainer.innerHTML=`<div class="procedure-list">${items.map((item,index)=>procedureHtml(item,index)).join("")}</div>`;
  document.querySelectorAll(".procedure-item").forEach(el=>el.addEventListener("click",()=>showDetail(items[Number(el.dataset.index)])));

  const back=document.getElementById("fieldBackBtn");
  back?.focus();
  if(back) back.addEventListener("click",()=>{
    filteredProcedures=[...procedures];
    if(searchInput) searchInput.value="";
    if(title) title.textContent="DANH SÁCH LĨNH VỰC";
    renderFields();
    const card = [...fieldContainer.querySelectorAll(".catalog-field-card")]
      .find(button => button.dataset.field === field);
    card?.focus();
  });
}
function procedureHtml(item,index){const noOnlineService=isNoOnlineService(item);const s=normalize(item.mucDichVu);const type=s==="toan trinh"?"full":s==="mot phan"?"partial":"none";const label=noOnlineService?"CHƯA CUNG CẤP DỊCH VỤ CÔNG":(item.mucDichVu||"Chưa cập nhật");return `<div class="procedure-item" data-index="${index}"><div class="procedure-code">${escapeHtml(item.ma||"")}</div><div class="procedure-name">${escapeHtml(item.ten||"")}</div><div class="procedure-meta">${isTrialProcedure(item) ? '<span class="badge">Đang thử nghiệm</span>' : ""}<span class="badge ${type}">${escapeHtml(label)}</span><span class="badge">${escapeHtml(item.coQuanChuTri||item.coQuanThucHien||"Chưa có thông tin cơ quan")}</span></div></div>`;}

function showDetail(item){
  if(!modal||!modalBody||!item)return;
  const noOnlineService=isNoOnlineService(item), onlineUrl=noOnlineService?"":String(item.url||"").trim() || buildDvcqgUrl(item.dvcqgId), searchUrl=noOnlineService?"":buildDvcqgSearchUrl(item);
  modalBody.innerHTML=`<div class="detail-title">${escapeHtml(item.ten||"")}</div><div class="detail-grid">${detailRow("Mã TTHC",item.ma)}${detailRow("Lĩnh vực",item.linhVuc)}${detailRow("Cơ quan chủ trì",item.coQuanChuTri)}${detailRow("Cơ quan thực hiện",item.coQuanThucHien)}${detailRow("Mã cơ quan",item.maCoQuan)}${detailRow("Mức dịch vụ",noOnlineService?"CHƯA CUNG CẤP DỊCH VỤ CÔNG":item.mucDichVu)}${detailRow("Cấp thực hiện",item.cap)}${detailRow("Loại TTHC",item.loai)}${detailRow("Mức độ",item.mucDo)}${detailRow("Trạng thái",item.trangThai)}${detailRow("Nguồn dữ liệu",item.nguon||"Danh sách TTHC")}${detailRow("Mã thực hiện",item.maThucHien)}</div>${noOnlineService?'<div class="detail-note">CHƯA CUNG CẤP DỊCH VỤ CÔNG</div>':onlineUrl?`<a class="online-btn" href="${escapeAttribute(onlineUrl)}" target="_blank" rel="noopener noreferrer">${item.linkStatus==="khop"&&item.linkType==="tra_cuu"?"TRA CỨU THỦ TỤC TRÊN CỔNG DVCQG":"CHỌN DỊCH VỤ CÔNG TRỰC TUYẾN"}</a>`:`<div class="detail-note">Chưa xác định được mã liên kết chi tiết trên Cổng DVCQG.</div>`}${!noOnlineService?`<a class="online-btn" style="margin-top:10px;background:#444" href="${escapeAttribute(searchUrl)}" target="_blank" rel="noopener noreferrer">TRA CỨU TRÊN CỔNG DVC QUỐC GIA</a>`:""}`;
  modal.classList.add("show");
}
function detailRow(label,value){return `<div class="detail-label">${escapeHtml(label)}</div><div class="detail-value">${escapeHtml(value||"Chưa cập nhật")}</div>`;}
function setupSearch(){
  if(!searchInput)return;
  const panel=document.getElementById("searchSuggestions");
  let shownResults=[];
  const hideSuggestions=()=>{if(panel)panel.hidden=true;searchInput.setAttribute("aria-expanded","false");};
  const showSuggestions=(items,keyword)=>{
    if(!panel)return;
    shownResults=items.slice(0,8);
    if(!items.length){
      panel.innerHTML='<div class="search-suggestions-empty">Không tìm thấy thủ tục phù hợp.</div>';
    }else{
      panel.innerHTML=shownResults.map((item,index)=>'<button type="button" class="search-suggestion" role="option" aria-selected="false" data-suggestion-index="'+index+'"><span class="search-suggestion-code">'+escapeHtml(item.ma||"Mã chưa cập nhật")+'</span><span class="search-suggestion-main"><strong>'+escapeHtml(item.ten||"Chưa có tên thủ tục")+'</strong><small>'+escapeHtml((item.linhVuc||item.coQuanChuTri||"Thủ tục hành chính") + (isTrialProcedure(item) ? " · Đang thử nghiệm" : ""))+'</small></span><span class="search-suggestion-arrow" aria-hidden="true">↗</span></button>').join("")+
        (items.length>shownResults.length?'<div class="search-suggestions-footer">Đang hiển thị '+shownResults.length+' trong '+items.length+' kết quả phù hợp</div>':'');
    }
    panel.hidden=false;
    searchInput.setAttribute("aria-expanded","true");
    searchInput.setAttribute("aria-activedescendant","");
    panel.querySelectorAll(".search-suggestion").forEach(button=>button.addEventListener("click",()=>{
      const selected=shownResults[Number(button.dataset.suggestionIndex)];
      hideSuggestions();
      searchInput.blur();
      if(selected)showDetail(selected);
    }));
  };
  searchInput.addEventListener("input",()=>{
    const keyword=normalize(searchInput.value);
    if(!keyword){
      hideSuggestions();
      filteredProcedures=[...procedures];updateStatistics();renderFields();
      const title=document.getElementById("contentTitle");if(title)title.textContent="DANH SÁCH LĨNH VỰC";
      return;
    }
    filteredProcedures=procedures.filter(item=>normalize(`${item.ma||""} ${item.ten||""} ${item.linhVuc||""} ${item.coQuanChuTri||""} ${item.coQuanThucHien||""}`).includes(keyword));
    showSuggestions(filteredProcedures,keyword);
    updateStatistics();renderFields(filteredProcedures);
    const title=document.getElementById("contentTitle");if(title)title.textContent=`KẾT QUẢ TÌM KIẾM — ${filteredProcedures.length} thủ tục`;
  });
  searchInput.addEventListener("keydown",event=>{
    if(event.key==="ArrowDown"&&!panel?.hidden){event.preventDefault();panel.querySelector(".search-suggestion")?.focus();}
    if(event.key==="Escape")hideSuggestions();
  });
  document.addEventListener("click",event=>{
    if(!event.target.closest(".ml-hero-search, .ml-quick button, [data-search-query]"))hideSuggestions();
  });
}
function setupModal(){const close=document.getElementById("modalClose");if(close)close.addEventListener("click",()=>modal?.classList.remove("show"));if(modal)modal.addEventListener("click",e=>{if(e.target===modal)modal.classList.remove("show")});document.addEventListener("keydown",e=>{if(e.key==="Escape")modal?.classList.remove("show")});}
function setupTheme(){const button=document.getElementById("themeBtn"),saved=localStorage.getItem("tthc_theme");if(saved==="dark")document.body.classList.add("dark");if(button)button.addEventListener("click",()=>{document.body.classList.toggle("dark");localStorage.setItem("tthc_theme",document.body.classList.contains("dark")?"dark":"light")});}
function loadVisibleFields(){const saved=localStorage.getItem(CONFIG_STORAGE_KEY),all=getFieldNames(procedures);if(!saved){visibleFields=new Set(all);return;}try{const parsed=JSON.parse(saved);visibleFields=new Set(all.filter(f=>parsed.includes(f)));if(!visibleFields.size)visibleFields=new Set(all);}catch{visibleFields=new Set(all);}}
function setupConfig(){const open=document.getElementById("configBtn"),close=document.getElementById("configClose"),cancel=document.getElementById("configCancel"),save=document.getElementById("configSave");if(open)open.addEventListener("click",()=>{renderConfigFieldList();configModal?.classList.add("show")});if(close)close.addEventListener("click",()=>configModal?.classList.remove("show"));if(cancel)cancel.addEventListener("click",()=>configModal?.classList.remove("show"));if(save)save.addEventListener("click",()=>{const checked=[...document.querySelectorAll(".config-field-checkbox:checked")].map(i=>i.value);visibleFields=new Set(checked);localStorage.setItem(CONFIG_STORAGE_KEY,JSON.stringify([...visibleFields]));configModal?.classList.remove("show");renderFields(filteredProcedures)});if(configSearch)configSearch.addEventListener("input",renderConfigFieldList);if(configAgency)configAgency.addEventListener("change",renderConfigFieldList);if(configSelectAll)configSelectAll.addEventListener("change",()=>document.querySelectorAll(".config-field-checkbox").forEach(i=>i.checked=configSelectAll.checked));}
function setupConfigOptions(){if(!configAgency)return;const agencies=[...new Set(procedures.map(x=>x.coQuanChuTri).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"vi"));configAgency.innerHTML='<option value="">-- Tất cả Cơ quan chủ trì --</option>'+agencies.map(a=>`<option value="${escapeAttribute(a)}">${escapeHtml(a)}</option>`).join("");}
function renderConfigFieldList(){if(!configFieldList)return;const q=normalize(configSearch?.value||""),agency=configAgency?.value||"";const fields=getFieldNames(procedures).filter(f=>!q||normalize(f).includes(q)).filter(f=>!agency||procedures.some(x=>(x.linhVuc||"Chưa xác định")==f&&x.coQuanChuTri===agency));configFieldList.innerHTML=fields.map(f=>`<label class="config-field-item"><input class="config-field-checkbox" type="checkbox" value="${escapeAttribute(f)}" ${visibleFields.has(f)?"checked":""}><span>${escapeHtml(f)}</span><b>${procedures.filter(x=>(x.linhVuc||"Chưa xác định")==f).length}</b></label>`).join("");}
function normalize(value){return String(value??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();}
function escapeHtml(value){return String(value??"").replace(/[&<>'"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));}
function escapeAttribute(value){return escapeHtml(value);}
window.procedures=procedures;
window.updateStatistics=updateStatistics;
window.renderFields=renderFields;

async function applySiteConfig(){
  try{
    const r=await fetch('/api/admin?public=1',{cache:'no-store'});
    if(!r.ok)return;
    const c=await r.json();
    const h=c.header||{},f=c.footer||{},d=c.display||{};
    const logo=document.querySelector('.header-title .logo img');
    if(logo&&h.logo)logo.src=h.logo;
    const promoLogo=document.querySelector('.tthc-promo-logo');
    if(promoLogo&&h.logo)promoLogo.src=h.logo;
    const miniLogo=document.querySelector('.tthc-promo-mini-logo');
    if(miniLogo&&h.logo)miniLogo.src=h.logo;
    const pano=document.querySelector('.header-pano');
    if(pano&&h.background)pano.style.backgroundImage=`url("${String(h.background).replace(/"/g,'\\"')}")`;
    const title=document.querySelector('.header-title h1');if(title&&h.title)title.textContent=h.title;
    const subtitle=document.querySelector('.header-title p');if(subtitle&&h.subtitle)subtitle.textContent=h.subtitle;
    const slogan=document.querySelector('.header-slogan');if(slogan&&h.slogan)slogan.textContent=h.slogan;
    if(title&&h.titleColor)title.style.color=h.titleColor;
    if(subtitle&&h.subtitleColor)subtitle.style.color=h.subtitleColor;
    if(slogan&&h.sloganColor)slogan.style.color=h.sloganColor;
    const footerTitle=document.querySelector('.footer-banner-title');if(footerTitle&&f.title)footerTitle.textContent=f.title;
    const footerSubs=document.querySelectorAll('.footer-banner-sub');if(footerSubs[0]&&f.subtitle)footerSubs[0].textContent=f.subtitle;
    const footerSource=document.querySelector('.footer-banner-source');if(footerSource){if(f.sourceText)footerSource.textContent=f.sourceText;if(f.sourceUrl)footerSource.href=f.sourceUrl;}
    const author=document.querySelector('.footer-banner-author');if(author&&f.author)author.innerHTML=`Tác giả: <strong>${escapeHtml(f.author)}</strong><br>${escapeHtml(f.unit||'')}`;
    const footer=document.querySelector('.footer-banner');if(footer&&f.background)footer.style.backgroundImage=`url("${String(f.background).replace(/"/g,'\\"')}")`;
    const stats=document.querySelector('.statistics');if(stats)stats.style.display=d.showStats===false?'none':'';
    const clock=document.getElementById('clock');if(clock)clock.style.display=d.showClock===false?'none':'';
    const grid=document.querySelector('.field-grid');if(grid&&Number(d.columns)>=2&&Number(d.columns)<=4)grid.style.gridTemplateColumns=`repeat(${Number(d.columns)},minmax(0,1fr))`;
  }catch(e){console.warn('Không áp dụng được site config:',e)}
}
