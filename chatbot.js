(() => {
  const panel=document.getElementById('tthcChatPanel');
  const launcher=document.getElementById('tthcChatLauncher');
  const close=document.getElementById('tthcChatClose');
  const messages=document.getElementById('tthcChatMessages');
  const input=document.getElementById('tthcChatInput');
  const send=document.getElementById('tthcChatSend');
  if(!panel||!launcher||!messages||!input||!send)return;

  const API='/api/chat';
  const recentQuestions = [];
  const followUpQuestions = [
    ['Giấy tờ', 'Cần những giấy tờ gì?'],
    ['Thời hạn', 'Bao lâu có kết quả?'],
    ['Phí, lệ phí', 'Phí, lệ phí là bao nhiêu?'],
    ['Cách nộp', 'Nộp ở đâu?']
  ];
  let currentProcedureCode = '';
  let procedures = [], dragMoved = false;
  const groups=[
    {words:['khai sinh','mới sinh','sinh con','đẻ','trẻ sơ sinh'],terms:['khai sinh','trẻ em']},
    {words:['khai tử','người mất','qua đời','tử vong'],terms:['khai tử','tử']},
    {words:['kết hôn','lấy vợ','lấy chồng','đám cưới'],terms:['kết hôn','hôn nhân']},
    {words:['hộ kinh doanh','mở cửa hàng','mở quán','đăng ký kinh doanh','buôn bán','tạp hóa'],terms:['hộ kinh doanh','đăng ký kinh doanh']},
    {words:['xây nhà','xây dựng','xin phép xây dựng'],terms:['xây dựng','giấy phép xây dựng']},
    {words:['đất','sổ đỏ','sổ hồng','đất đai','chuyển nhượng đất','tặng cho đất','sang tên đất'],terms:['đất đai','đăng ký đất đai','chuyển nhượng','tặng cho']},
    {words:['an toàn thực phẩm','vệ sinh an toàn thực phẩm','giấy chứng nhận an toàn thực phẩm'],terms:['an toàn thực phẩm']},
    {words:['trợ cấp','người cao tuổi','người già','bảo trợ xã hội','khuyết tật','hộ nghèo','chế độ'],terms:['trợ cấp','bảo trợ xã hội','người cao tuổi','khuyết tật','hộ nghèo']},
    {words:['căn cước','cccd','thẻ căn cước','định danh'],terms:['căn cước','định danh']},
    {words:['thường trú','tạm trú','cư trú','chuyển hộ khẩu','nhập khẩu'],terms:['cư trú','thường trú','tạm trú']},
    {words:['chứng thực','sao y','bản sao','công chứng'],terms:['chứng thực','sao y']},
    {words:['hộ tịch'],terms:['hộ tịch']},
    {words:['người có công','thương binh','liệt sĩ'],terms:['người có công','liệt sĩ','thương binh']}
  ];

  const norm=v=>String(v||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').replace(/[^a-z0-9.]+/g,' ').trim();
  const esc=v=>String(v??'').replace(/[&<>'\"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','\"':'&quot;'}[c]));
  function portalLink(item) {
    if (item.linkStatus === 'khop' && item.linkType === 'nop_ho_so' && item.trangThai !== 'Đang thử nghiệm') {
      try {
        const url = new URL(item.url);
        if (url.protocol === 'https:' && /(^|\.)dichvucong\.gov\.vn$/i.test(url.hostname)) {
          return { url: url.href, label: 'Nộp hồ sơ trực tuyến' };
        }
      } catch (_) {}
    }
    return {
      url: 'https://dichvucong.gov.vn/tim-kiem-thu-tuc-hanh-chinh?' + new URLSearchParams({ keyword: item.ma || '' }),
      label: 'Tra cứu trên Cổng DVCQG'
    };
  }

  function questionButton(label, question, code) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'tthc-suggest';
    button.textContent = label;
    button.addEventListener('click', () => ask(question, code));
    return button;
  }

  function addMessage(text, who = 'bot', results = [], mode = '', topicCode = '', showFeesLink = false) {
    const box=document.createElement('div');
    box.className='tthc-msg '+who;
    box.textContent=text;
    if (mode) {
      const source = document.createElement('small');
      source.className = 'tthc-msg-source';
      source.textContent = mode === 'openai' ? 'Trả lời bằng OpenAI' : 'Tra cứu danh mục TTHC';
      box.appendChild(source);
    }
    if (showFeesLink) {
      const fees = document.createElement('a');
      fees.className = 'tthc-chat-fees';
      fees.href = '/phi-le-phi.html';
      fees.target = '_blank';
      fees.rel = 'noopener';
      fees.textContent = 'Xem bảng phí, lệ phí Mường Lay';
      box.appendChild(fees);
    }
    if(results.length){
      const list=document.createElement('div');
      list.className='tthc-results';
      results.slice(0,3).forEach(r=>{
        const card=document.createElement('div');
        card.className='tthc-result';
        const link = portalLink(r);
        card.innerHTML = '<b>' + esc(r.ten || '') + '</b><small>'
          + esc([r.ma, r.linhVuc, r.mucDichVu || 'Chưa cập nhật', r.trangThai === 'Đang thử nghiệm' ? r.trangThai : ''].filter(Boolean).join(' · '))
          + '</small><div class="tthc-result-actions"><a class="tthc-submit" href="' + esc(link.url)
          + '" target="_blank" rel="noopener noreferrer">' + link.label
          + '</a><button type="button" class="tthc-detail">Xem chi tiết</button></div>';
        card.querySelector('.tthc-detail').onclick = () => {
          const item = (window.procedures || procedures).find(procedure => procedure.ma === r.ma) || r;
          close.click();
          window.showDetail?.(item);
        };
        if (!topicCode) card.appendChild(questionButton('Hỏi về hồ sơ', 'Cần những giấy tờ gì?', r.ma));
        list.appendChild(card);
      });
      box.appendChild(list);
    }
    if (topicCode) {
      const followUps = document.createElement('div');
      followUps.className = 'tthc-chat-followups';
      for (const [label, question] of followUpQuestions) followUps.appendChild(questionButton(label, question, topicCode));
      box.appendChild(followUps);
    }
    messages.appendChild(box);
    messages.scrollTop=messages.scrollHeight;
    return box;
  }

  async function loadData(){
    if(procedures.length)return;
    if (typeof window.loadTthcCatalog === 'function') {
      try {
        procedures = window.procedures?.length ? window.procedures : await window.loadTthcCatalog();
        return;
      } catch (_) {}
    }
    for(const u of ['data/tthc-live.json','data/tthc_430_2026-10-20.json','data/tthc.json']){
      try{
        const r=await fetch(u,{cache:'no-store'});
        if (r.ok) {
          const data = await r.json();
          const rows = Array.isArray(data) ? data : data.procedures;
          if (Array.isArray(rows) && rows.length) { procedures = rows; return; }
        }
      }catch(e){}
    }
  }

  function findCandidates(q){
    const nq=norm(q),active=groups.filter(g=>g.words.some(w=>nq.includes(norm(w)))),tokens=nq.split(/\s+/).filter(x=>x.length>2);
    return procedures.map(p=>{
      const text=norm([p.ma,p.ten,p.linhVuc,p.coQuanChuTri,p.coQuanThucHien,p.mucDichVu].join(' '));
      let score=0;
      tokens.forEach(t=>{if(text.includes(t))score+=1});
      active.forEach(g=>g.terms.forEach(t=>{if(text.includes(norm(t)))score+=8}));
      return{p,score};
    }).filter(x=>x.score>0).sort((a,b)=>b.score-a.score).slice(0,12).map(x=>x.p);
  }

  async function askServer(q, procedureCode){
    const response = await fetch(API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: q, procedureCode, previousQuestion: recentQuestions.join('\n').slice(-1000) }),
      signal: AbortSignal.timeout(20000)
    });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const data = await response.json();
    return {
      text: data.message || '', results: Array.isArray(data.results) ? data.results : [], mode: data.mode,
      topicCode: data.topicCode || '', showFeesLink: data.showFeesLink === true
    };
  }

  function fallback(q){
    const results=findCandidates(q).slice(0,3);
    if(results.length)return{text:'Tôi tìm thấy một số thủ tục có thể phù hợp. Anh/chị chọn thủ tục gần nhất để xem chi tiết:',results};
    return{text:'Tôi chưa xác định được thủ tục phù hợp. Anh/chị hãy nói rõ việc muốn làm, ví dụ: “đăng ký khai sinh cho con”, “mở hộ kinh doanh”, “sang tên sổ đỏ” hoặc “chứng thực giấy tờ”.',results:[]};
  }

  async function ask(question = input.value, procedureCode = currentProcedureCode) {
    const q = question.trim();
    if (!q || send.disabled) return;
    input.value='';
    addMessage(q,'user');
    send.disabled=true;
    send.textContent='…';
    const loading=addMessage('Đang xử lý câu hỏi…','bot');
    let out;
    try{
      out=await askServer(q, procedureCode);
      if(!out.text)throw new Error('AI không trả lời');
    }catch(e){
      console.warn('AI server unavailable, fallback:',e);
      await loadData();
      out = { ...fallback(q), mode: 'local' };
    }
    loading.remove();
    recentQuestions.push(q);
    if (recentQuestions.length > 2) recentQuestions.shift();
    currentProcedureCode = out.topicCode || '';
    addMessage(out.text, 'bot', out.results, out.mode, currentProcedureCode, out.showFeesLink);
    send.disabled=false;
    send.textContent='GỬI';
    if (panel.classList.contains('show')) input.focus();
  }

  function keepInViewport(){
    const r=launcher.getBoundingClientRect(),pad=8;
    let x=Math.max(pad,Math.min(r.left,window.innerWidth-r.width-pad));
    let y=Math.max(pad,Math.min(r.top,window.innerHeight-r.height-pad));
    launcher.style.left=x+'px';launcher.style.top=y+'px';launcher.style.right='auto';launcher.style.bottom='auto';
  }

  function positionPanel(){
    if(!panel.classList.contains('show'))return;
    if (window.innerWidth <= 900) {
      const viewport = window.visualViewport;
      panel.style.left = (viewport?.offsetLeft || 0) + 'px';
      panel.style.top = (viewport?.offsetTop || 0) + 'px';
      panel.style.width = viewport ? viewport.width + 'px' : '100%';
      panel.style.height = viewport ? viewport.height + 'px' : '100dvh';
      return;
    }
    const r=launcher.getBoundingClientRect(),pw=Math.min(430,window.innerWidth-28),ph=Math.min(680,window.innerHeight-110),gap=12,pad=10;
    let left=r.left+Math.min(r.width/2,pw/2)-pw/2;
    left=Math.max(pad,Math.min(left,window.innerWidth-pw-pad));
    let top=r.top-ph-gap;
    if(top<pad)top=Math.min(window.innerHeight-ph-pad,r.bottom+gap);
    top=Math.max(pad,Math.min(top,window.innerHeight-ph-pad));
    panel.style.left=left+'px';panel.style.top=top+'px';panel.style.right='auto';panel.style.bottom='auto';panel.style.width=pw+'px';panel.style.height=ph+'px';
  }

  function saveLauncherPosition(){try{localStorage.setItem('tthc-chat-position',JSON.stringify({left:launcher.style.left,top:launcher.style.top}))}catch(e){}}
  function restoreLauncherPosition(){try{const p=JSON.parse(localStorage.getItem('tthc-chat-position')||'null');if(p&&p.left&&p.top){launcher.style.left=p.left;launcher.style.top=p.top;launcher.style.right='auto';launcher.style.bottom='auto';keepInViewport();}}catch(e){}}

  let drag={active:false,startX:0,startY:0,startLeft:0,startTop:0};
  launcher.addEventListener('pointerdown',e=>{
    if(e.button!==undefined&&e.button!==0)return;
    const r=launcher.getBoundingClientRect();
    drag={active:true,startX:e.clientX,startY:e.clientY,startLeft:r.left,startTop:r.top};
    dragMoved=false;launcher.classList.add('dragging');launcher.setPointerCapture?.(e.pointerId);e.preventDefault();
  });
  launcher.addEventListener('pointermove',e=>{
    if(!drag.active)return;
    const dx=e.clientX-drag.startX,dy=e.clientY-drag.startY;
    if(Math.abs(dx)>4||Math.abs(dy)>4)dragMoved=true;
    let x=drag.startLeft+dx,y=drag.startTop+dy,pad=8;
    x=Math.max(pad,Math.min(x,window.innerWidth-launcher.offsetWidth-pad));
    y=Math.max(pad,Math.min(y,window.innerHeight-launcher.offsetHeight-pad));
    launcher.style.left=x+'px';launcher.style.top=y+'px';launcher.style.right='auto';launcher.style.bottom='auto';
    positionPanel();
  });
  function endDrag(){if(!drag.active)return;drag.active=false;launcher.classList.remove('dragging');keepInViewport();saveLauncherPosition();positionPanel()}
  launcher.addEventListener('pointerup',endDrag);launcher.addEventListener('pointercancel',endDrag);
  let assistantOpener;
  window.openTthcAssistant = opener => {
    assistantOpener = opener;
    panel.classList.add('show');
    positionPanel();
    if (window.innerWidth > 900) input.focus();
    else close.focus({ preventScroll: true });
  };
  launcher.addEventListener('click', e => {
    if (dragMoved) {
      e.preventDefault();
      dragMoved = false;
      return;
    }
    window.openTthcAssistant(launcher);
  });
  close.onclick = () => {
    panel.classList.remove('show');
    assistantOpener?.focus({ preventScroll: true });
  };
  send.onclick = () => ask();
  input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();ask()}};
  document.querySelectorAll('.tthc-suggest').forEach(b=>b.addEventListener('click',()=>{input.value=b.dataset.q||b.textContent.trim();ask()}));
  window.addEventListener('resize', () => {
    if (window.innerWidth > 900) keepInViewport();
    positionPanel();
  });
  window.visualViewport?.addEventListener('resize', positionPanel);
  window.visualViewport?.addEventListener('scroll', positionPanel);
  if (window.innerWidth > 900) restoreLauncherPosition();
  addMessage('Xin chào! 👋 Tôi là Trợ lý TTHC Mường Lay. Anh/chị cần làm thủ tục gì? Tôi có thể hướng dẫn tra cứu giấy tờ, thời hạn và cách nộp dựa trên danh mục đang niêm yết.');
  loadData();
})();
