import crypto from 'node:crypto';
import { catalogStats, fetchSheetCatalog, procedureCode, SHEET_SOURCE_NAME } from '../lib/google-sheet-catalog.js';

const LIVE_PATH='data/tthc-live.json';
const DVC_DETAIL_BASE='https://dichvucong.gov.vn/thu-tuc-hanh-chinh/';

function json(res,status,body){return res.status(status).json(body)}
function norm(v){return String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim()}
function bearerToken(req) {
 const authorization = req.headers?.authorization || '';
 return authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
}
function isCron(req) {
 const secret = process.env.CRON_SECRET;
 return Boolean(secret && bearerToken(req) === secret);
}
function tokenValid(req) {
 if (isCron(req)) return true;
 const password = process.env.ADMIN_PASSWORD;
 const parts = bearerToken(req).split('.');
 if (!password || parts.length !== 3 || parts[0] !== 'admin') return false;
 const expires = Number(parts[1]);
 if (!Number.isFinite(expires) || expires < Date.now()) return false;
 const expected = crypto.createHmac('sha256', password).update('admin.' + parts[1]).digest('base64url');
 const supplied = Buffer.from(parts[2]);
 return supplied.length === expected.length && crypto.timingSafeEqual(supplied, Buffer.from(expected));
}
function githubSettings(){
 const token=String(process.env.GITHUB_TOKEN||'').trim();
 if(!token)throw new Error('Chưa cấu hình GITHUB_TOKEN trên Vercel.');
 return {token,repo:String(process.env.GITHUB_REPO||'anhtuansdml-droid/tthc').trim(),branch:'main'};
}
async function githubCatalogRequest(path, query, accept = 'application/vnd.github+json') {
 const { token, repo } = githubSettings();
 const url = new URL('https://api.github.com/repos/' + repo + '/' + path);
 url.search = new URLSearchParams(query);
 return fetch(url, {
  cache: 'no-store',
  headers: {
   Authorization: 'Bearer ' + token, Accept: accept, 'X-GitHub-Api-Version': '2022-11-28',
   'User-Agent': 'TTHC-Muong-Lay-Sync'
  }
 });
}

export async function listCatalogRevisions(page, anchor) {
 const { branch } = githubSettings();
 const response = await githubCatalogRequest('commits', { path: LIVE_PATH, sha: anchor || branch, per_page: 12, page });
 if (!response.ok) throw new Error('Không đọc được lịch sử danh mục (HTTP ' + response.status + ').');
 const revisions = (await response.json()).map(item => ({ id: item.sha, date: item.commit.committer.date }));
 return { revisions, hasMore: /rel="next"/.test(response.headers.get('link') || '') };
}

export async function readSnapshot(ref = githubSettings().branch) {
 const path = 'contents/' + LIVE_PATH;
 const response = await githubCatalogRequest(path, { ref }, 'application/vnd.github.object+json');
 if (response.status === 404) return null;
 if (!response.ok) throw new Error('Không đọc được bộ danh mục lưu trên GitHub (HTTP ' + response.status + ').');
 const item = await response.json();
 let data;
 if (item.encoding === 'base64') {
  data = JSON.parse(Buffer.from(item.content, 'base64').toString('utf8'));
 } else {
  const raw = await githubCatalogRequest(path, { ref }, 'application/vnd.github.raw+json');
  if (!raw.ok) throw new Error('Không đọc được nội dung danh mục (HTTP ' + raw.status + ').');
  data = await raw.json();
 }
 if (Array.isArray(data)) return { sha: item.sha, procedures: data, meta: { ok: true, total: data.length, mode: 'legacy' } };
 if (!data || !Array.isArray(data.procedures)) throw new Error('Bản danh mục GitHub bị lỗi cấu trúc, không tự ghi đè.');
 return { ...data, sha: item.sha };
}
function key(v){return norm(v).replace(/[^a-z0-9]+/g,'')}
function first(obj,aliases){const ks=Object.keys(obj||{});const wanted=aliases.map(key);const k=ks.find(x=>wanted.includes(key(x)));return k===undefined?'':obj[k]}
function mapRow(row,old={}){const ma=String(first(row,['MaTTHC','Mã TTHC','Ma TTHC','code','ma','MaThuTuc','Ma thu tuc'])||old.ma||'').trim();const ten=String(first(row,['TenTTHC','Tên TTHC','Ten TTHC','Tên thủ tục hành chính','procedureName','name','ten'])||old.ten||'').trim();const uuid=String(first(row,['DVCQGId','UUID','DVCQG ID','dvcqgId','formalityUuid','formalityUUID'])||old.dvcqgId||'').trim();const agency=String(first(row,['TenCQTH','Tên CQTH','Cơ quan thực hiện','Co quan thuc hien','executingAgencies','executingAgency','coQuanThucHien'])||old.coQuanThucHien||'').trim();const agencyCode=String(first(row,['MaCQTH','Mã CQTH','Mã cơ quan','Ma co quan','departmentCode','maCoQuan'])||old.maCoQuan||'').trim();const mucDo=String(first(row,['MucDo','Mức độ','Muc do','Mức độ dịch vụ công','Dịch vụ công','DVC','serviceLevel','onlineLevel','mucDichVu'])||old.mucDichVu||old.mucDo||'Chưa cung cấp DVC').trim();return {...old,ma,ten,linhVuc:String(first(row,['LinhVuc','Lĩnh vực','Linh vuc','categoryName','category'])||old.linhVuc||'Chưa xác định').trim(),coQuanChuTri:String(first(row,['CoQuanChuTri','Cơ quan chủ trì','Co quan chu tri','departmentPromulgate'])||old.coQuanChuTri||'').trim(),cap:String(first(row,['CapThucHien','Cấp thực hiện','Cap thuc hien','executionLevel','level','cap'])||old.cap||'Cấp Xã').trim(),loai:String(first(row,['LoaiTTHC','Loại thủ tục','Loai thu tuc','procedureType','type','loai'])||old.loai||'TTHC Tiêu chuẩn').trim(),mucDo:String(first(row,['MucDo','Mức độ','Muc do','serviceType'])||old.mucDo||mucDo).trim(),maThucHien:String(first(row,['MaThucHien','Mã thực hiện','Ma thuc hien','executionCode'])||old.maThucHien||ma).trim(),coQuanThucHien:agency||old.coQuanThucHien||'UBND phường Mường Lay',maCoQuan:agencyCode||old.maCoQuan||'H18.111',mucDichVu:mucDo,dvcqgId:uuid,url:String(first(row,['CitizenURL','Citizen Url','URL','url','Link'])||old.url||(uuid?DVC_DETAIL_BASE+encodeURIComponent(uuid):'')).trim(),trangThai:String(first(row,['TrangThai','Trạng thái','Trang thai','status'])||old.trangThai||'Chính thức').trim(),nguon:'Dữ liệu Điều phối DVC - CSV Điện Biên'}}
function stats(data, extra = {}) {
 return { ok: true, syncedAt: new Date().toISOString(), ...catalogStats(data), ...extra };
}
async function saveLive(data, meta, sha) {
 const { token, repo, branch } = githubSettings();
 const url = 'https://api.github.com/repos/' + repo + '/contents/' + LIVE_PATH;
 const headers = {
  Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json',
  'Content-Type': 'application/json', 'X-GitHub-Api-Version': '2022-11-28',
  'User-Agent': 'TTHC-Muong-Lay-Sync'
 };
 const snapshot = { version: 2, meta, procedures: data };
 const payload = {
  message: 'Cap nhat danh muc TTHC Muong Lay - ' + data.length + ' thu tuc',
  branch,
  content: Buffer.from(JSON.stringify(snapshot, null, 2) + '\n').toString('base64')
 };
 if (sha) payload.sha = sha;
 const response = await fetch(url, { method: 'PUT', headers, body: JSON.stringify(payload) });
 const result = await response.json().catch(() => ({}));
 if (response.status === 409) throw new Error('Danh mục vừa được cập nhật ở phiên khác. Vui lòng thử lại.');
 if (!response.ok) throw new Error('Không lưu được danh mục vào GitHub: ' + (result.message || 'HTTP ' + response.status));
 return result.commit?.sha || '';
}
function normalizeImportedRows(rows){
 if(!Array.isArray(rows)||rows.length>5000)throw new Error('File không có mảng TTHC hợp lệ hoặc vượt 5.000 dòng.');
 const found=new Map();
 for(let i=0;i<rows.length;i++){
  const row=mapRow(rows[i],{});
  if(!row.ma||!row.ten)throw new Error('Dòng '+(i+1)+' thiếu mã hoặc tên TTHC. Không thay thế dữ liệu cũ.');
  if(found.has(row.ma))throw new Error('Mã TTHC bị trùng trong file: '+row.ma+'. Hãy sửa trước khi tải.');
  found.set(row.ma,row);
 }
 if(found.size<20)throw new Error('Danh mục có '+found.size+' thủ tục; cần ít nhất 20 thủ tục để thay toàn bộ.');
 return [...found.values()];
}
async function importCatalog(rows,sourceName='Danh mục do quản trị viên tải lên',confirmReplace=false){
 const snapshot=await readSnapshot();
 const oldData=snapshot?.procedures||[];
 const oldMap=new Map(oldData.map(x=>[x.ma,x]));
 // Dữ liệu tệp mới chưa được xác minh đường dẫn: không công bố QR/link từ Excel
 // cho đến khi đối chiếu mã và tên TTHC với Cổng DVCQG.
 const data=normalizeImportedRows(rows).map(item=>{
  const previous=oldMap.get(item.ma);
  if(previous&&norm(previous.ten)===norm(item.ten)){
   for(const key of ['linhVuc','coQuanChuTri','coQuanThucHien','maCoQuan','cap','mucDichVu','mucDo']){
    if((!item[key]||item[key]==='Chưa xác định'||item[key]==='Chưa cung cấp DVC')&&previous[key])item[key]=previous[key];
   }
  }
  if(item.mucDichVu==='Chưa cung cấp DVC'&&!String(rows.find(x=>String(x.ma||'').trim()===item.ma)?.mucDichVu||'').trim()&&!String(rows.find(x=>String(x.ma||'').trim()===item.ma)?.mucDo||'').trim()){
   item.mucDichVu='Chưa xác định mức dịch vụ công';
   item.mucDo=item.mucDichVu;
  }
  return {...item,url:'',dvcqgId:'',urlNopHoSo:'',linkStatus:'chua_xac_minh',linkType:'',linkCheckedAt:''};
 });
 const newCodes=new Set(data.map(x=>x.ma));
 const removed=oldData.filter(x=>!newCodes.has(x.ma));
 if(oldData.length>=20&&removed.length/oldData.length>0.25&&!confirmReplace)throw new Error('File sẽ loại '+removed.length+'/'+oldData.length+' TTHC cũ (>25%). Cần xác nhận đặc biệt để tránh mất danh mục.');
 const keys=['ten','linhVuc','coQuanThucHien','cap','mucDo','mucDichVu','trangThai'];
 const changed=data.filter(x=>oldMap.has(x.ma)&&keys.some(k=>String(x[k]??'')!==String(oldMap.get(x.ma)[k]??''))).length;
 const catalogHash=crypto.createHash('sha256').update(JSON.stringify(data.map(x=>[x.ma,x.ten]))).digest('hex');
 const meta=stats(data,{mode:'manual-import',source:String(sourceName).slice(0,200),added:data.filter(x=>!oldMap.has(x.ma)).length,removed:removed.length,changed,catalogHash,verified:false,linked:0,verification:'Chưa đối chiếu Cổng DVCQG'});
 const commit=await saveLive(data,meta,snapshot?.sha);
 return {...meta,commit};
}

export function prepareSheetSnapshot(source, current) {
 const previous = current?.procedures || [];
 const previousByCode = new Map(previous.map(row => [procedureCode(row.ma), row]));
 const nextCodes = new Set(source.rows.map(row => row.ma));
 const removed = [...previousByCode.keys()].filter(code => !nextCodes.has(code)).length;
 if (current?.meta?.mode === 'google-sheet' && previous.length >= 20 && removed > previous.length * 0.25) {
  throw new Error('Google Sheets thiếu hơn 25% mã đang niêm yết. Danh mục hiện tại được giữ để đối chiếu.');
 }

 let added = 0;
 let changed = 0;
 const procedures = source.rows.map(row => {
  const old = previousByCode.get(row.ma);
  if (!old) added++;
  else if (Object.keys(row).some(key => row[key] !== old[key])) changed++;
  const sameName = old && norm(old.ten).replace(/\s+/g, ' ') === norm(row.ten).replace(/\s+/g, ' ');
  const keepLinks = sameName && norm(row.trangThai) === 'chinh thuc';
  return {
   ...old,
   ...row,
   loai: old?.loai || '',
   dvcqgId: keepLinks ? old.dvcqgId || '' : '',
   url: keepLinks ? old.url || '' : '',
   urlNopHoSo: keepLinks ? old.urlNopHoSo || '' : '',
   linkStatus: keepLinks ? old.linkStatus || 'chua_xac_minh' : 'chua_xac_minh',
   linkType: keepLinks ? old.linkType || '' : '',
   linkCheckedAt: keepLinks ? old.linkCheckedAt || '' : ''
  };
 });
 const catalogHash = crypto.createHash('sha256')
  .update(JSON.stringify(procedures.map(row => [row.ma, row.ten]).sort(([a], [b]) => a.localeCompare(b))))
  .digest('hex');
 const meta = stats(procedures, {
  mode: 'google-sheet',
  source: source.source,
  sourceData: SHEET_SOURCE_NAME,
  sourceUpdatedAt: source.sourceUpdatedAt,
  added, removed, changed, catalogHash
 });
 return { version: 2, meta, procedures };
}

async function syncNow(automatic) {
 const current = await readSnapshot();
 const existing = current?.meta;
 if (automatic && existing?.mode === 'manual-import') {
  return { ...existing, warning: 'Đang dùng danh mục tải lên. Chọn Đồng bộ ngay để tiếp tục cập nhật từ Google Sheets.' };
 }

 const source = await fetchSheetCatalog();
 if (existing?.sourceUpdatedAt && (Date.parse(source.sourceUpdatedAt) || 0) < Date.parse(existing.sourceUpdatedAt)) {
  throw new Error('Bản Google Sheets đang đọc cũ hơn danh mục hiện tại. Đã giữ phiên bản mới hơn.');
 }
 const next = prepareSheetSnapshot(source, current);
 const { meta, procedures } = next;
 if (existing?.mode === 'google-sheet' && existing.sourceUpdatedAt === meta.sourceUpdatedAt
   && meta.added === 0 && meta.removed === 0 && meta.changed === 0) {
  return { ...existing, added: 0, removed: 0, changed: 0 };
 }
 const commit = await saveLive(procedures, meta, current?.sha);
 return { ...meta, commit };
}

export default async function handler(req, res) {
 res.setHeader('Cache-Control', 'no-store');
 try {
  const action = req.query?.action || '';
  if (req.method === 'GET' && (action === 'data' || action === 'status')) {
   const snapshot = await readSnapshot();
   if (action === 'status') return json(res, 200, snapshot?.meta || { ok: true, syncedAt: null, total: 0 });
   if (!snapshot) return json(res, 404, { ok: false, message: 'Chưa có danh mục TTHC.' });
   return json(res, 200, { ok: true, procedures: snapshot.procedures, meta: snapshot.meta });
  }
  const automatic = req.method === 'GET' && !action && isCron(req);
  if (!automatic && (req.method !== 'POST' || !tokenValid(req))) {
   return json(res, 401, { ok: false, message: 'Không có quyền đồng bộ.' });
  }
  if (action === 'import') {
   return json(res, 200, await importCatalog(req.body?.procedures, req.body?.sourceName, req.body?.confirmReplace === true));
  }
  return json(res, 200, await syncNow(automatic));
 } catch (error) {
  console.error('SYNC_ERROR', error);
  return json(res, 500, { ok: false, message: error.message });
 }
}
