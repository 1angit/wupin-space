(() => {
'use strict';

/* =========================================================
   工具
   ========================================================= */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const uid = () => crypto.randomUUID();
const money = n => '¥' + Math.round(n).toLocaleString('en-US');
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const snap = v => Math.round(v / 10) * 10;
const SPACE = { w: 820, h: 700 };


function hueOf(str) {
  if (!str) return 205;
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 37 + str.charCodeAt(i) * 7) % 360;
  return h;
}
const hueOfItem = it => hueOf((it.tags && it.tags[0]) || it.name);
const money0 = n => '¥' + Math.round(n).toLocaleString('en-US');
function areaText(c) { const m2 = (c.w * c.h) / 10000; return m2.toFixed(m2 < 10 ? 2 : 1) + '㎡'; }
function toast(msg, actLabel, fn) {
  const t = $('#toast');
  t.innerHTML = '';
  const sp = document.createElement('span'); sp.textContent = msg; t.appendChild(sp);
  if (actLabel) {
    const b = document.createElement('button'); b.textContent = actLabel;
    b.onclick = () => { t.classList.remove('on'); fn && fn(); };
    t.appendChild(b);
  }
  t.classList.add('on');
  clearTimeout(t._tm); t._tm = setTimeout(() => t.classList.remove('on'), actLabel ? 5200 : 1900);
}

let state;
const ui = { view: 'plan', cid: null, tags: new Set(), sizeBy: 'value', q: '', sort: 'price', statusFilter: '', batch: false, sel: new Set() };

let revision=0, owner='', base=null, dirty=false, busy=false, ready=false, pendingKey='', lastSaved='';
const mark=(msg,warn=false)=>{
  const b=$('#cloud');
  b.textContent=msg;
  b.style.color=warn?'var(--accent)':'var(--text-2)';
};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function normalData(data) {
  const key=s=>typeof s==='string' && /^[a-zA-Z0-9_-]{1,100}$/.test(s);
  const containers=data.containers.map(c=>{
    if(!key(c.id)||![c.x,c.y,c.w,c.h,c.hue].every(Number.isFinite)) throw Error();
    return {id:c.id,name:String(c.name||'未命名区域'),x:c.x,y:c.y,w:c.w,h:c.h,hue:c.hue};
  });
  const items=data.items.map(i=>{
    if(!key(i.id)||(i.cid!=null&&!key(i.cid))) throw Error();
    return {id:i.id,cid:i.cid||null,name:String(i.name||'未命名物品'),price:Number.isFinite(+i.price)?+i.price:0,
      tags:Array.isArray(i.tags)?i.tags.map(String):[],icon:String(i.icon||'📦'),status:String(i.status||'在用'),buyDate:String(i.buyDate||'')};
  });
  for(const arr of [containers,items]) if(new Set(arr.map(r=>r.id)).size!==arr.length) throw Error();
  return {space:{...SPACE},containers,items};
}
function reconcile(before,local,remote) {
  const result={space:{...SPACE}};
  for (const k of ['containers','items']) {
    const [a,b,c]=[before,local,remote].map(d=>new Map(d[k].map(x=>[x.id,x])));
    const merged=new Map(c);
    for(const id of new Set([...a.keys(),...b.keys()])) {
      if(same(a.get(id),b.get(id))) continue;
      if(!same(a.get(id),c.get(id))&&!same(b.get(id),c.get(id))) return null;
      if(!b.has(id)) merged.delete(id);
      else merged.set(id,b.get(id));
    }
    result[k]=Array.from(merged.values());
  }
  if(result.items.some(i=>i.cid&&!result.containers.some(c=>c.id===i.cid))) return null;
  return result;
}
function persist(){
  try {
    if(dirty) localStorage.setItem(pendingKey,JSON.stringify({revision,sha,base,data:JSON.parse(lastSaved)}));
    else localStorage.removeItem(pendingKey);
  } catch {}
}
function save(){
  if(!ready) return;
  const value=JSON.stringify(normalData(state));
  if(value===lastSaved) return;
  lastSaved=value;
  dirty=true;
  persist();
  mark('同步中…');
  syncCloud();
}
const repo='1angit/wupin-data';
const api='https://api.github.com/repos/'+repo;
const sessionKey='wupin.session.1';
let token='', sha='', paused=false;
function authError(err){
  return ['401','403','404','private','format'].includes(err.message);
}
function showGate(msg=''){
  $('#gate').hidden=false;
  $('#issue').textContent=msg;
  $('#issue').hidden=!msg;
  for(const e of $$('.topact,.tabs,.app,#bnav')) e.inert=true;
}
async function github(path,body) {
  if(!token.startsWith('github_pat_')) throw Error('format');
  const headers={'Authorization':'Bearer '+token,'Accept':'application/vnd.github+json'};
  const options={headers,cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(20000)};
  if(body) {
    options.method='PUT';
    options.body=JSON.stringify(body);
    headers['Content-Type']='application/json';
  }
  const res=await fetch(api+path,options);
  if(!res.ok) {
    if(res.headers.get('X-RateLimit-Remaining')==='0')throw Error('429');
    throw Error(String(res.status));
  }
  return res.json();
}
async function checkRepo(){
  const info=await github('');
  if(!info.private || info.full_name.toLowerCase()!==repo) throw Error('private');
}
async function request(body) {
  const path='/contents/inventory.json';
  if(body){
    await checkRepo();
    const bytes=new TextEncoder().encode(JSON.stringify({revision:body.revision+1,data:body.data},null,2)+'\n');
    if(bytes.length>980000) throw Error('413');
    let binary='';
    for(let i=0;i<bytes.length;i+=16384)binary+=String.fromCharCode(...bytes.subarray(i,i+16384));
    try{
      const result=await github(path,{message:'更新物品清单',content:btoa(binary),sha});
      sha=result.content.sha;
      return {revision:body.revision+1};
    }catch(e){if(e.message!=='409')throw e}
  }
  const file=await github(path);
  if(file.encoding!=='base64')throw Error('413');
  const obj=JSON.parse(new TextDecoder().decode(b64dec(file.content.replace(/\s/g,''))));
  if(!Number.isSafeInteger(obj.revision)||obj.revision<1) throw Error('bad');
  return {owner:repo,revision:obj.revision,data:obj.data,sha:file.sha,conflict:!!body};
}
function problem(e){
  return ({'401':'令牌无效或已过期，请重新填写。','format':'请使用 github_pat_ 开头的细粒度令牌。','403':'请确认令牌对 wupin-data 拥有 Contents 读写权限。','404':'无法访问清单，请确认令牌已勾选 wupin-data。','429':'请求较频繁，请稍后重试。','private':'数据仓库的私有状态无法确认，已停止同步。','413':'清单超出同步容量，请先导出备份。'})[e.message]||'连接失败，请检查网络后再试。';
}
function lock(e){
  paused=true;
  token='';
  try {sessionStorage.removeItem(sessionKey)} catch{}
  showGate(problem(e));
  mark('未连接',true);
}
function editing(){
  return drag || popEl || !$('#overlay').hidden || ui.batch ||
    document.activeElement?.matches('input,select,textarea') ||
    ['#addName','#addTags','#addPrice'].some(s=>ui.view==='detail'&&$(s)?.value);
}
function receive(server){
  if(server.sha===sha||!server.data||editing()) return false;
  const remote=normalData(server.data);
  let next=remote;
  if(dirty) {
    const local=JSON.parse(lastSaved);
    next=reconcile(base,local,remote);
    if(!next) {
      if(document.hidden) return false;
      const useLocal=confirm('两台设备修改了同一条记录。点「确定」保留这台设备的整份清单并覆盖云端，点「取消」使用云端清单。未采用的版本可通过撤销恢复。');
      next=useLocal?local:remote;
      undoStack=[JSON.stringify(useLocal?remote:local)];
    } else undoStack=[];
  } else undoStack=[];
  revision=server.revision;
  sha=server.sha;
  base=remote;
  state=structuredClone(next);
  lastSaved=JSON.stringify(state);
  dirty=!same(next,remote);
  persist();
  if(ui.cid&&!cById(ui.cid)){ui.cid=null;ui.view='plan'}
  ui.sel.clear();
  renderAll();
  return true;
}
async function syncCloud(){
  if(!ready||busy||paused) return;
  busy=true;
  let deferred=false;
  try {
    if(!dirty) {
      const reply=await request();
      if(reply.owner!==owner) throw Error('401');
      if(reply.sha!==sha) deferred=!receive(reply);
    }
    while(dirty&&!deferred) {
      const sent=lastSaved;
      const reply=await request({owner,revision,data:JSON.parse(sent)});
      if(reply.conflict) deferred=!receive(reply);
      else {
        revision=reply.revision;
        base=JSON.parse(sent);
        dirty=sent!==lastSaved;
        persist();
      }
    }
    mark(deferred?'待同步':'已同步',deferred);
  } catch(e) {
    if(authError(e)) lock(e); else {mark(e.message==='413'?'容量超限':dirty?'未同步':'连接中断',true);if(e.message==='413')toast(problem(e))}
  } finally {busy=false}
}
async function startCloud(){
  if(busy||!token) return;
  busy=true;
  paused=true;
  $('#connect').disabled=true;
  $('#connect').textContent='连接中…';
  $('#issue').hidden=true;
  try{
    await checkRepo();
    if(!ready){
      const reply=await request();
      owner=reply.owner;
      revision=reply.revision;
      sha=reply.sha;
      base=normalData(reply.data);
      const prefix='inventory.pending.github.'+owner+'.';
      pendingKey=prefix+crypto.randomUUID();
      state=structuredClone(base);
      try {
        const old=Object.keys(localStorage).find(k=>k.startsWith(prefix));
        if(old) {
          const pending=JSON.parse(localStorage.getItem(old));
          const data=normalData(pending.data);
          if(!same(data,base)&&pending.sha){
            const before=normalData(pending.base);
            state=data; base=before; revision=pending.revision; sha=pending.sha; dirty=true;
          }
          pendingKey=old;
        }
      }catch{}
      lastSaved=JSON.stringify(state);
      persist();
      renderAll();
      ready=true;
      checkHash();
    }
    try {sessionStorage.setItem(sessionKey,token)}catch{}
    paused=false;
    $('#pass').value='';
    $('#gate').hidden=true;
    for(const e of $$('.topact,.tabs,.app,#bnav')) e.inert=false;
    mark(dirty?'待同步':'已同步',dirty);
  }catch(e){lock(e)}
  finally{
    busy=false;
    $('#connect').disabled=false;
    $('#connect').textContent='打开私有清单';
  }
  if(!paused)syncCloud();
}
function refreshCloud(){
  if(!document.hidden&&ready&&!paused)syncCloud();
}
function disconnect(){
  if(dirty||busy)return toast('请等同步完成再退出');
  try{sessionStorage.removeItem(sessionKey)}catch{}
  token='';
  location.reload();
}
const cById = id => state.containers.find(c => c.id === id);
const STASH = ['想买', '待处理'];
const inStash = it => STASH.indexOf(it.status) >= 0;
const itemsOf = cid => state.items.filter(i => i.cid === cid && !inStash(i));
const ownedItems = () => state.items.filter(i => !inStash(i));
const stashItems = s => state.items.filter(i => i.status === s);
const sumPrice = arr => arr.reduce((s, i) => s + (+i.price || 0), 0);
const matchTag = it => ui.tags.size === 0 || it.tags.some(t => ui.tags.has(t));

/* =========================================================
   矩形分割（squarified treemap）
   ========================================================= */
function squarify(list, x, y, w, h) {
  const total = list.reduce((s, i) => s + i.weight, 0) || 1;
  const nodes = list.map(i => ({ ...i, _a: i.weight / total * w * h })).sort((a, b) => b._a - a._a);
  const out = [];
  let cx = x, cy = y, cw = w, ch = h, row = [], i = 0;
  const worst = (r, side) => {
    const s = r.reduce((a, n) => a + n._a, 0);
    const mx = Math.max(...r.map(n => n._a)), mn = Math.min(...r.map(n => n._a));
    if (s <= 0 || mn <= 0 || side <= 0) return Infinity;
    return Math.max(side * side * mx / (s * s), (s * s) / (side * side * mn));
  };
  while (i < nodes.length) {
    const side = Math.min(cw, ch);
    if (side <= 0.4 || i >= nodes.length) break;
    let cur = [nodes[i]], j = i + 1;
    while (j < nodes.length) {
      const nxt = cur.concat(nodes[j]);
      if (worst(nxt, side) <= worst(cur, side)) { cur = nxt; j++; } else break;
    }
    const s = cur.reduce((a, n) => a + n._a, 0);
    if (cw >= ch) {
      const rw = s / ch;
      let yy = cy;
      cur.forEach(n => {
        const rh = rw > 0 ? n._a / rw : 0;
        out.push({ ...n, x: cx, y: yy, w: rw, h: rh });
        yy += rh;
      });
      cx += rw; cw -= rw;
    } else {
      const rh = s / cw;
      let xx = cx;
      cur.forEach(n => {
        const rw2 = rh > 0 ? n._a / rh : 0;
        out.push({ ...n, x: xx, y: cy, w: rw2, h: rh });
        xx += rw2;
      });
      cy += rh; ch -= rh;
    }
    row = []; i = j;
  }
  // 剩余放不下的极小项：等分最后一条
  for (; i < nodes.length; i++) out.push({ ...nodes[i], x: cx, y: cy, w: 0, h: 0 });
  return out;
}

function weights(items) {
  if (ui.sizeBy === 'count') return items.map(() => ({ weight: 1 }));
  const pos = items.filter(i => i.price > 0);
  if (!pos.length) return items.map(() => ({ weight: 1 }));
  const avg = pos.reduce((s, i) => s + i.price, 0) / pos.length;
  return items.map(i => ({ weight: i.price > 0 ? i.price : avg * 0.10 }));
}

/* =========================================================
   左侧栏
   ========================================================= */
function renderRail() {
  const owned = ownedItems();
  const total = sumPrice(owned);
  const wishN = stashItems('想买').length, pendN = stashItems('待处理').length;
  $('#tstats').innerHTML = `<b class="num">${owned.length}</b> 件 · <b class="num">${money0(total)}</b>` +
    (wishN + pendN ? ` <em style="font-style:normal;color:var(--text-3);font-size:11px">｜想买 ${wishN}</em>` : '');
  $('#vtotal').textContent = money0(total);
  $('#vcount').textContent = state.containers.length + ' 个区域';
  $('#cnum').textContent = state.containers.length + ' 个';

  const cs = state.containers.slice().sort((a, b) => sumPrice(itemsOf(b.id)) - sumPrice(itemsOf(a.id)));
  const sum = total || 1;
  $('#vbar').innerHTML = cs.map(c => {
    const v = sumPrice(itemsOf(c.id));
    return `<i style="--h:${c.hue};width:${Math.max(0.6, v / sum * 100)}%" title="${esc(c.name)} ${money0(v)}"></i>`;
  }).join('');

  $('#clist').innerHTML = cs.map(c => {
    const its = itemsOf(c.id);
    const v = sumPrice(its);
    const p = Math.round(v / sum * 100);
    return `<button class="citem ${ui.cid === c.id && ui.view === 'detail' ? 'on' : ''}" data-cid="${c.id}" style="--h:${c.hue};--p:${p}%">
      <span class="cdot"></span>
      <span class="cname">${esc(c.name)}<em>${its.length} 件 · ${areaText(c)}</em></span>
      <span class="cval">${v ? money0(v) : '—'}</span>
    </button>`;
  }).join('') || `<div class="hint">还没有区域，在右侧空白处拖拽即可框选。</div>`;

  $('#stashlist').innerHTML = STASH.map(s => {
    const arr = stashItems(s), v = sumPrice(arr);
    const on = ui.statusFilter === s && ui.view === 'list';
    return `<button class="stashbtn ${on ? 'on' : ''}" data-stash="${s}">
      <span class="si">${s === '想买' ? '🛍' : '📤'}</span>
      <span>${s === '想买' ? '想买清单' : '待断舍离'}</span>
      <b>${arr.length}${v ? ' · ' + money0(v) : ''}</b></button>`;
  }).join('');

  const tagMap = new Map();
  state.items.forEach(i => (i.tags || []).forEach(t => tagMap.set(t, (tagMap.get(t) || 0) + 1)));
  const tags = Array.from(tagMap.entries()).sort((a, b) => b[1] - a[1]);
  $('#taglist').innerHTML = tags.map(([t, n]) =>
    `<button class="chip ${ui.tags.has(t) ? 'on' : ''}" data-tag="${esc(t)}" style="--h:${hueOf(t)}"><i></i>${esc(t)}<span class="num" style="opacity:.5">${n}</span></button>`
  ).join('') || `<span class="hint">还没有标签</span>`;

  $('#railhint').innerHTML = ui.tags.size
    ? `已选标签：${Array.from(ui.tags).map(t => '#' + esc(t)).join(' ')} — 仅高亮相关物品，其他变暗。<br><button class="chip" id="clearTags" style="margin-top:8px">清除筛选</button>`
    : `空白处拖拽 = 新建区域，拖动可移动，右下角可缩放。<br>「想买」「待断舍离」放在暂存区，不占空间。`;
}

/* =========================================================
   空间图
   ========================================================= */
function renderPlan() {
  const v = $('#vPlan');
  const cs = state.containers.slice().sort((a, b) => (b.w * b.h) - (a.w * a.h));
  v.innerHTML = `
    <div class="viewhd">
      <h2>空间图</h2>
      <span class="pill">画布 <b class="num">${(SPACE.w / 100).toFixed(1)} × ${(SPACE.h / 100).toFixed(1)} m</b></span>
      <span class="pill">区域 <b class="num">${state.containers.length}</b></span>
      <span class="pill">物品 <b class="num">${ownedItems().length}</b></span>
      <span class="pill">总价 <b class="num">${money0(sumPrice(ownedItems()))}</b></span>
      <div style="flex:1"></div>
      <div class="seg" id="planZoom">
        ${[1, 1.5, 2].map(z => `<button data-z="${z}" class="${ui.planZoom === z ? 'on' : ''}">${z}×</button>`).join('')}
      </div>
    </div>
    <div class="plan-scroll"><div class="planwrap" style="${ui.planZoom > 1 ? `width:${ui.planZoom * 100}%;max-width:none` : ''}"><div class="plan" id="plan">
      ${state.containers.length ? '' : `<div class="plan-empty">在空白处按住并拖拽<br>框出一个区域，比如「客厅」「沙发」「床」</div>`}
    </div></div></div>`;

  const plan = $('#plan');
  cs.forEach(c => plan.appendChild(makeTile(c)));
  const hint = document.createElement('div');
  hint.className = 'plan-hint';
  hint.textContent = '空白处拖拽 = 新建区域 · 1 格 = 20cm';
  plan.appendChild(hint);
  $$('#planZoom button').forEach(b => b.onclick = () => {
    ui.planZoom = +b.dataset.z;
    renderPlan();
    const sc = $('.plan-scroll');
    if (sc && ui.planZoom > 1) sc.scrollLeft = (sc.scrollWidth - sc.clientWidth) / 2;
  });
  bindPlan(plan);
}

function makeTile(c) {
  const el = document.createElement('div');
  el.className = 'tile' + (ui.cid === c.id && ui.view === 'detail' ? ' on' : '');
  el.dataset.cid = c.id;
  el.style.cssText = `left:${c.x / SPACE.w * 100}%;top:${c.y / SPACE.h * 100}%;width:${c.w / SPACE.w * 100}%;height:${c.h / SPACE.h * 100}%;--h:${c.hue}`;
  const its = itemsOf(c.id);
  const val = its.reduce((s, i) => s + i.price, 0);
  el.innerHTML = `<div class="mosaic"></div>
    <div class="tile-head"><span class="tile-name">${esc(c.name)}</span><span class="tile-meta">${its.length ? its.length + '件 · ' + money0(val) : '空区域'}</span></div>
    <div class="tile-grip" title="拖拽缩放"></div>`;

  // 缩略图 mosaic
  const box = el.querySelector('.mosaic');
  if (its.length) {
    const ws = weights(its);
    const nodes = its.map((it, k) => ({ ...it, weight: ws[k].weight }));
    const gap = 0.6;
    squarify(nodes, 0, 0, c.w, c.h).forEach(b => {
      if (b.w <= 0.5 || b.h <= 0.5) return;
      const d = document.createElement('i');
      d.className = 'mb';
      d.style.cssText = `left:${(b.x + gap) / c.w * 100}%;top:${(b.y + gap) / c.h * 100}%;width:${Math.max(0, b.w - gap * 2) / c.w * 100}%;height:${Math.max(0, b.h - gap * 2) / c.h * 100}%;--h:${hueOfItem(b)}`;
      box.appendChild(d);
    });
  }
  return el;
}

let drag = null;
function toCm(e, plan) {
  const r = plan.getBoundingClientRect();
  return {
    x: clamp((e.clientX - r.left) / r.width * SPACE.w, 0, SPACE.w),
    y: clamp((e.clientY - r.top) / r.height * SPACE.h, 0, SPACE.h)
  };
}
function bindPlan(plan) {
  plan.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    const tile = e.target.closest('.tile');
    const grip = e.target.closest('.tile-grip');
    const p = toCm(e, plan);
    plan.setPointerCapture(e.pointerId);
    if (tile) {
      const c = cById(tile.dataset.cid);
      if (!c) return;
      if (grip) drag = { mode: 'resize', c, el: tile, sx: p.x, sy: p.y, o: { w: c.w, h: c.h } };
      else drag = { mode: 'move', c, el: tile, sx: p.x, sy: p.y, o: { x: c.x, y: c.y }, moved: false, t0: Date.now() };
      tile.style.cursor = grip ? 'nwse-resize' : 'grabbing';
    } else {
      drag = { mode: 'create', sx: p.x, sy: p.y, el: null };
      const g = document.createElement('div');
      g.className = 'ghost';
      g.style.cssText = `left:${p.x / SPACE.w * 100}%;top:${p.y / SPACE.h * 100}%;width:0;height:0`;
      plan.appendChild(g);
      drag.el = g;
    }
  });

  plan.addEventListener('pointermove', e => {
    if (!drag) return;
    const p = toCm(e, plan);
    const { c, el } = drag;
    if (drag.mode === 'create') {
      const x = Math.min(drag.sx, p.x), y = Math.min(drag.sy, p.y);
      const w = Math.abs(p.x - drag.sx), h = Math.abs(p.y - drag.sy);
      el.style.cssText = `left:${x / SPACE.w * 100}%;top:${y / SPACE.h * 100}%;width:${w / SPACE.w * 100}%;height:${h / SPACE.h * 100}%`;
      el.textContent = `${Math.round(w)}×${Math.round(h)}cm`;
      drag.rect = { x, y, w, h };
    } else if (drag.mode === 'move') {
      const dx = p.x - drag.sx, dy = p.y - drag.sy;
      if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
      c.x = clamp(snap(drag.o.x + dx), 0, SPACE.w - c.w);
      c.y = clamp(snap(drag.o.y + dy), 0, SPACE.h - c.h);
      el.style.left = c.x / SPACE.w * 100 + '%';
      el.style.top = c.y / SPACE.h * 100 + '%';
    } else if (drag.mode === 'resize') {
      c.w = clamp(snap(drag.o.w + (p.x - drag.sx)), 30, SPACE.w - c.x);
      c.h = clamp(snap(drag.o.h + (p.y - drag.sy)), 30, SPACE.h - c.y);
      el.style.width = c.w / SPACE.w * 100 + '%';
      el.style.height = c.h / SPACE.h * 100 + '%';
    }
  });

  plan.addEventListener('pointerup', e => {
    if (!drag) return;
    const d = drag; drag = null;
    if (d.mode === 'create') {
      const r = d.rect;
      d.el && d.el.remove();
      if (r && r.w >= 40 && r.h >= 40) {
        openContainerModal(null, { x: snap(r.x), y: snap(r.y), w: snap(r.w), h: snap(r.h) });
      }
    } else {
      d.el.style.cursor = 'grab';
      suppressClick = (d.mode === 'resize') || !!d.moved;
      setTimeout(() => suppressClick = false, 90);
      save(); renderRail();
    }
  });

  // 点击（未拖动）进入区域详情
  plan.addEventListener('click', e => {
    if (suppressClick) return;
    const tile = e.target.closest('.tile');
    if (!tile) return;
    ui.cid = tile.dataset.cid; ui.view = 'detail'; renderAll();
  });
}
let suppressClick = false;

/* =========================================================
   详情（容器内 treemap）
   ========================================================= */
function renderDetail() {
  const c = cById(ui.cid);
  if (!c) { ui.view = 'plan'; return renderPlan(); }
  const v = $('#vDetail');
  const its = itemsOf(c.id);
  const val = its.reduce((s, i) => s + i.price, 0);
  const tags = Array.from(new Set(its.flatMap(i => i.tags)));

  v.innerHTML = `
    <div class="viewhd">
      <button class="btn" id="btnBack">← 返回空间</button>
      <h2><span class="dotmark" style="--h:${c.hue}"></span>${esc(c.name)}</h2>
      <span class="pill">尺寸 <b class="num">${Math.round(c.w)}×${Math.round(c.h)}cm</b></span>
      <span class="pill">面积 <b class="num">${areaText(c)}</b></span>
      <span class="pill">物品 <b class="num">${its.length}</b></span>
      <span class="pill">总价 <b class="num">${money0(val)}</b></span>
      <div style="flex:1"></div>
      <button class="btn" id="btnEditC">编辑区域</button>
      <button class="btn btn--danger" id="btnDelC">删除</button>
    </div>
    <div class="detail-grid">
      <div class="card tm-card">
        <div class="tm-toolbar">
          <div class="seg" id="segSize">
            <button data-v="value" class="${ui.sizeBy === 'value' ? 'on' : ''}">按价格</button>
            <button data-v="count" class="${ui.sizeBy === 'count' ? 'on' : ''}">按数量</button>
          </div>
          <span class="pill">方块面积 ∝ ${ui.sizeBy === 'value' ? '价格' : '数量'}</span>
          <span class="pill" id="tmHidden" hidden style="border-color:color-mix(in srgb,var(--accent) 40%,transparent)"></span>
          <div style="flex:1"></div>
          ${tags.slice(0, 6).map(t => `<button class="chip ${ui.tags.has(t) ? 'on' : ''}" data-tag="${esc(t)}" style="--h:${hueOf(t)}"><i></i>${esc(t)}</button>`).join('')}
        </div>
        <div id="treemap"></div>
      </div>
      <div class="card insp">
        <h4>添加物品</h4>
        <form class="addform" id="addForm">
          <div class="addrow">
            <button type="button" class="icobtn" id="addIcon">📦</button>
            <input id="addName" placeholder="物品名称" required>
            <input id="addPrice" type="number" min="0" step="1" placeholder="价格" class="w78">
          </div>
          <div class="addrow">
            <input id="addTags" placeholder="标签，空格分隔">
            <button class="btn btn--primary" type="submit">加入</button>
          </div>
        </form>
        <h4>本区物品 · ${its.length}</h4>
        <div class="ilist" id="ilist">
          ${its.slice().sort((a, b) => b.price - a.price).map(i => {
            const on = ui.tags.size > 0;
            const hit = matchTag(i);
            return `<div class="irow ${on ? (hit ? 'hit' : 'dim') : ''}" data-iid="${i.id}">
              <span class="iico">${esc(i.icon)}</span>
              <span><b>${esc(i.name)}</b><em>${i.tags.map(t => '#' + esc(t)).join(' ') || '—'}</em></span>
              <span class="iprice">${i.price ? money0(i.price) : '¥0'}</span>
              <span class="iact"><button class="mini" data-act="edit">✎</button><button class="mini" data-act="del">✕</button></span>
            </div>`;
          }).join('') || `<div class="hint">还没有物品，用上面的表单加入第一件。</div>`}
        </div>
      </div>
    </div>`;

  $('#btnBack').onclick = () => { ui.view = 'plan'; renderAll(); };
  $('#btnEditC').onclick = () => openContainerModal(c);
  $('#btnDelC').onclick = () => {
    if (!confirm(`删除「${c.name}」及其 ${its.length} 件物品？`)) return;
    state.items = state.items.filter(i => i.cid !== c.id);
    state.containers = state.containers.filter(x => x.id !== c.id);
    ui.view = 'plan'; ui.cid = null; save(); renderAll(); toast('已删除区域', '撤销', undo);
  };
  $$('#segSize button').forEach(b => b.onclick = () => { ui.sizeBy = b.dataset.v; renderAll(); });
  $$('#vDetail [data-tag]').forEach(b => b.onclick = () => toggleTag(b.dataset.tag));

  // 添加表单
  let addIconVal = '📦';
  $('#addIcon').onclick = e => openEmojiPicker(e.currentTarget, ic => { addIconVal = ic; $('#addIcon').textContent = ic; });
  $('#addForm').onsubmit = e => {
    e.preventDefault();
    const name = $('#addName').value.trim();
    if (!name) return;
    const price = Math.max(0, parseFloat($('#addPrice').value) || 0);
    const tags = $('#addTags').value.split(/[\s,，]+/).filter(Boolean);
    state.items.push({ id: uid(), cid: c.id, name, price, tags, icon: addIconVal, status:'在用', buyDate:'' });
    save(); renderAll(); toast('已加入 ' + name);
    const nm = $('#addName'); if (nm) nm.focus();
  };

  // 物品行操作
  $$('#ilist .irow').forEach(row => {
    const it = state.items.find(x => x.id === row.dataset.iid);
    row.onclick = ev => {
      const act = ev.target.closest('[data-act]');
      if (act && act.dataset.act === 'del') {
        if (!confirm('删除「' + it.name + '」？')) return;
        state.items = state.items.filter(x => x.id !== it.id);
        save(); renderAll(); toast('已删除', '撤销', undo);
        return;
      }
      openItemModal(it);
    };
  });

  requestAnimationFrame(renderTreemap);
}

let lastTmSize = '';
function renderTreemap() {
  const box = $('#treemap');
  if (!box) return;
  const c = cById(ui.cid);
  if (!c) return;
  const r = box.getBoundingClientRect();
  if (r.width < 20 || r.height < 20) return;
  const key = Math.round(r.width) + 'x' + Math.round(r.height) + ui.sizeBy + ui.tags.size;
  if (key === lastTmSize) return;
  lastTmSize = key;

  const pillH = $('#tmHidden');
  if (pillH) pillH.hidden = true;
  const its = itemsOf(c.id);
  box.innerHTML = '';
  if (!its.length) {
    box.innerHTML = `<div style="position:absolute;inset:0;display:grid;place-items:center;color:var(--text-3);font-size:12.5px">这里还空着 — 用右侧表单添加物品</div>`;
    return;
  }
  const ws = weights(its);
  const nodes = its.map((it, k) => ({ ...it, weight: ws[k].weight }));
  const gap = 2.5;
  const layout = squarify(nodes, 0, 0, r.width, r.height);
  const frag = document.createDocumentFragment();
  let skipped = 0;
  layout.forEach(b => {
    if (b.w < 4 || b.h < 4) { skipped++; return; }
    const w = b.w - gap * 2, h = b.h - gap * 2;
    if (w <= 1 || h <= 1) return;
    const d = document.createElement('div');
    const on = ui.tags.size > 0;
    const hit = matchTag(b);
    const big = w > 168 && h > 116;
    d.className = 'tb' + (big ? ' big' : '') + (on ? (hit ? ' hit' : ' dim') : '');
    d.style.cssText = `left:${b.x + gap}px;top:${b.y + gap}px;width:${w}px;height:${h}px;--h:${hueOfItem(b)}`;
    if (big) {
      const icoSize = clamp(Math.min(w, h) * 0.34, 30, 84);
      const nameSize = clamp(Math.min(w, h) * 0.075, 13, 20);
      d.innerHTML = `<span class="ti2" style="font-size:${icoSize}px">${esc(b.icon)}</span>
        <span class="tn2" style="font-size:${nameSize}px">${esc(b.name)}</span>
        <span class="tp2">${b.price ? money0(b.price) : '¥0'}</span>`;
    } else {
      const showName = w > 62 && h > 40;
      const showPrice = showName && h > 60;
      const icoSize = clamp(Math.min(w, h) * 0.3, 11, 30);
      d.innerHTML = `<span class="ti" style="font-size:${icoSize}px">${esc(b.icon)}</span>
        ${showName ? `<span class="tn">${esc(b.name)}</span>` : ''}
        ${showPrice ? `<span class="tp">${b.price ? money0(b.price) : '¥0'}</span>` : ''}`;
    }
    d.title = `${b.name}｜${money0(b.price)}${b.tags.length ? '｜#' + b.tags.join(' #') : ''}`;
    d.onclick = () => openItemModal(b);
    frag.appendChild(d);
  });
  box.appendChild(frag);
  if (pillH) {
    if (skipped) {
      pillH.hidden = false;
      pillH.textContent = `另有 ${skipped} 件太小未显示`;
      pillH.title = layout.filter(b => b.w < 4 || b.h < 4).map(b => b.name).join('、');
    } else pillH.hidden = true;
  }
}
window.addEventListener('resize', () => { lastTmSize = ''; if (ui.view === 'detail') renderTreemap(); });

/* =========================================================
   清单
   ========================================================= */
function renderList() {
  const v = $('#vList');
  const scoped = ui.statusFilter ? state.items.filter(i => i.status === ui.statusFilter) : state.items;
  const title = ui.statusFilter === '想买' ? '想买清单' : ui.statusFilter === '待处理' ? '待断舍离'
    : ui.statusFilter ? ui.statusFilter + '的物品' : '物品清单';
  v.innerHTML = `
    <div class="viewhd"><h2>${title}</h2>
      <span class="pill">共 <b class="num">${scoped.length}</b> 件</span>
      <span class="pill">${ui.statusFilter ? '合计' : '合计（含暂存）'} <b class="num">${money0(sumPrice(scoped))}</b></span>
    </div>
    <div class="listbar">
      <input type="search" id="qInput" placeholder="搜索名称 / 标签" value="${esc(ui.q)}">
      <select id="sortSel" style="width:auto">
        <option value="price" ${ui.sort === 'price' ? 'selected' : ''}>价格从高到低</option>
        <option value="priceAsc" ${ui.sort === 'priceAsc' ? 'selected' : ''}>价格从低到高</option>
        <option value="name" ${ui.sort === 'name' ? 'selected' : ''}>按名称</option>
        <option value="cid" ${ui.sort === 'cid' ? 'selected' : ''}>按区域</option>
        <option value="date" ${ui.sort === 'date' ? 'selected' : ''}>按购入日期</option>
      </select>
      <div style="flex:1"></div>
      ${ui.statusFilter === '想买' ? `<button class="btn" id="btnAddWish">+ 加一件想买</button>` : ''}
      <button class="btn" id="btnBatch">${ui.batch ? '退出批量' : '批量选择'}</button>
      <button class="btn" id="btnCsv2">导出 CSV</button>
    </div>
    <div class="statuschips">${['全部', '在用', '闲置', '想买', '待处理'].map(s => {
      const k = s === '全部' ? '' : s;
      const n = k ? state.items.filter(i => i.status === k).length : state.items.length;
      return `<button class="chip ${ui.statusFilter === k ? 'on' : ''}" data-st="${k}" style="--h:${k ? hueOf(k) : 200}"><i></i>${s}<span class="num" style="opacity:.5">${n}</span></button>`;
    }).join('')}</div>
    <div class="tbl">
      <div class="thead"><span style="display:grid;place-items:center">${ui.batch ? '<input type="checkbox" id="ckAll">' : ''}</span><span>物品</span><span>区域</span><span style="text-align:right">价格</span><span>标签</span><span></span></div>
      <div id="listBody"></div>
    </div>`;
  $('#qInput').oninput = e => { ui.q = e.target.value; renderListBody(); };
  $('#sortSel').onchange = e => { ui.sort = e.target.value; renderListBody(); };
  $('#btnCsv2').onclick = exportCSV;
  $('#btnBatch').onclick = () => { ui.batch = !ui.batch; ui.sel.clear(); renderAll(); };
  if ($('#btnAddWish')) $('#btnAddWish').onclick = () => openItemModal(null, true, { status: '想买', cid: null });
  if ($('#ckAll')) $('#ckAll').onclick = e => {
    if (e.target.checked) filteredList().forEach(i => ui.sel.add(i.id)); else ui.sel.clear();
    renderListBody();
  };
  $$('.statuschips [data-st]').forEach(b => b.onclick = () => { ui.statusFilter = b.dataset.st; ui.sel.clear(); renderAll(); });
  renderListBody();
}

function filteredList() {
  const q = ui.q.trim().toLowerCase();
  let list = state.items.filter(i => {
    if (ui.statusFilter && i.status !== ui.statusFilter) return false;
    if (!q) return true;
    return i.name.toLowerCase().includes(q) || (i.tags || []).some(t => t.toLowerCase().includes(q));
  });
  const st = {
    price: (a, b) => b.price - a.price,
    priceAsc: (a, b) => a.price - b.price,
    name: (a, b) => a.name.localeCompare(b.name, 'zh'),
    cid: (a, b) => (cById(a.cid)?.name || '').localeCompare(cById(b.cid)?.name || '', 'zh') || b.price - a.price,
    date: (a, b) => (b.buyDate || '').localeCompare(a.buyDate || '') || b.price - a.price
  };
  list.sort(st[ui.sort] || st.price);
  return list;
}

function renderListBody() {
  const body = $('#listBody');
  if (!body) return;
  const list = filteredList();
  const on = ui.tags.size > 0;
  body.innerHTML = list.map(i => {
    const c = cById(i.cid);
    const hit = matchTag(i), sel = ui.sel.has(i.id);
    const badge = i.status && i.status !== '在用'
      ? `<em class="stat ${i.status === '想买' ? 's-buy' : i.status === '闲置' ? 's-idle' : 's-out'}">${esc(i.status)}</em>` : '';
    return `<div class="trow ${on ? (hit ? 'hit' : 'dim') : ''} ${sel ? 'sel' : ''}" data-iid="${i.id}">
      <span class="tico">${ui.batch ? `<input type="checkbox" class="ck" ${sel ? 'checked' : ''}>` : esc(i.icon)}</span>
      <span class="tname">${esc(i.name)}${badge}</span>
      <span class="tcid" style="--h:${c ? c.hue : 200}"><i></i>${esc(c ? c.name : (i.status === '想买' ? '想买' : i.status === '待处理' ? '待处理' : '未归属'))}</span>
      <span class="tprice">${i.price ? money0(i.price) : '—'}</span>
      <span class="ttags">${(i.tags || []).map(t => `<em class="tt">${esc(t)}</em>`).join('')}</span>
      <span class="tact">${ui.batch ? '' : `<button class="mini" data-act="edit">✎</button><button class="mini" data-act="del">✕</button>`}</span>
    </div>`;
  }).join('') || `<div style="padding:30px;text-align:center;color:var(--text-3);font-size:12.5px">没有匹配的物品</div>`;

  $$('#listBody .trow').forEach(row => {
    const it = state.items.find(x => x.id === row.dataset.iid);
    row.onclick = ev => {
      if (ui.batch) {
        if (ui.sel.has(it.id)) ui.sel.delete(it.id); else ui.sel.add(it.id);
        renderListBody(); return;
      }
      const act = ev.target.closest('[data-act]');
      if (act && act.dataset.act === 'del') {
        if (!confirm('删除「' + it.name + '」？')) return;
        state.items = state.items.filter(x => x.id !== it.id);
        save(); renderAll(); toast('已删除', '撤销', undo);
        return;
      }
      openItemModal(it);
    };
  });
  renderBatchBar();
}

function renderBatchBar() {
  const old = $('#batchbar'); if (old) old.remove();
  if (!ui.batch || !ui.sel.size) return;
  const b = document.createElement('div');
  b.id = 'batchbar'; b.className = 'batchbar';
  b.innerHTML = `<span class="cnt">已选 ${ui.sel.size} 项</span>
    <button data-b="move">移动到…</button>
    <button data-b="tag">打标签</button>
    <button data-b="status">改状态</button>
    <button data-b="del" class="danger">删除</button>
    <button data-b="exit">退出</button>`;
  document.body.appendChild(b);
  b.onclick = ev => {
    const k = ev.target.closest('[data-b]')?.dataset.b;
    if (!k) return;
    const ids = Array.from(ui.sel);
    if (k === 'exit') { ui.batch = false; ui.sel.clear(); renderAll(); return; }
    if (k === 'move') return openMoveModal(ids);
    if (k === 'tag') return openTagApplyModal(ids);
    if (k === 'status') return openStatusApplyModal(ids);
    if (k === 'del') {
      if (!confirm(`删除选中的 ${ids.length} 件物品？`)) return;
      state.items = state.items.filter(i => !ui.sel.has(i.id));
      ui.sel.clear(); save(); renderAll(); toast('已批量删除', '撤销', undo);
    }
  };
}

/* =========================================================
   弹窗
   ========================================================= */
const overlay = $('#overlay'), modalBox = $('#modalBox');
function openModal(html) { modalBox.innerHTML = html; overlay.hidden = false; }
function closeModal() { overlay.hidden = true; modalBox.innerHTML = ''; }
overlay.addEventListener('click', e => { if (e.target === overlay) closeModal(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeModal(); closePop(); } });

const HUES = [38, 20, 150, 188, 214, 268, 330, 0];

function openContainerModal(c, rect) {
  const isNew = !c;
  const data = c || { name: '', hue: HUES[state.containers.length % HUES.length], ...rect };
  openModal(`
    <h3>${isNew ? '新建区域' : '编辑区域'}</h3>
    <div class="field"><label>名称</label><input id="mName" value="${esc(data.name)}" placeholder="客厅 / 沙发 / 床 / 桌子…"></div>
    <div class="field"><label>尺寸（厘米）</label>
      <div class="grid2">
        <input id="mW" type="number" min="30" step="10" value="${Math.round(data.w || 100)}">
        <input id="mH" type="number" min="30" step="10" value="${Math.round(data.h || 100)}">
      </div>
    </div>
    <div class="field"><label>颜色</label>
      <div class="swatches" id="sw">${HUES.map(h => `<button class="sw ${h === data.hue ? 'on' : ''}" data-h="${h}" style="background:hsl(${h} 55% 58%)"></button>`).join('')}</div>
    </div>
    <div class="modal-foot">
      ${isNew ? '' : `<button class="btn btn--danger" id="mDel">删除区域</button>`}
      <span class="sp"></span>
      <button class="btn" id="mCancel">取消</button>
      <button class="btn btn--primary" id="mSave">${isNew ? '创建' : '保存'}</button>
    </div>`);
  let hue = data.hue;
  $$('#sw .sw').forEach(b => b.onclick = () => { hue = +b.dataset.h; $$('#sw .sw').forEach(x => x.classList.toggle('on', x === b)); });
  $('#mCancel').onclick = closeModal;
  if (!isNew) $('#mDel').onclick = () => {
    const its = itemsOf(c.id);
    if (!confirm(`删除「${c.name}」及其 ${its.length} 件物品？`)) return;
    state.items = state.items.filter(i => i.cid !== c.id);
    state.containers = state.containers.filter(x => x.id !== c.id);
    ui.cid = null; ui.view = 'plan'; save(); closeModal(); renderAll();
  };
  $('#mSave').onclick = () => {
    const name = $('#mName').value.trim() || '未命名区域';
    const w = clamp(+$('#mW').value || 100, 30, SPACE.w);
    const h = clamp(+$('#mH').value || 100, 30, SPACE.h);
    if (isNew) {
      snapshot();
      const nc = { id: uid(), name, hue, x: data.x, y: data.y, w: Math.min(w, SPACE.w - data.x), h: Math.min(h, SPACE.h - data.y) };
      state.containers.push(nc);
      ui.cid = nc.id; ui.view = 'detail';
    } else {
      c.name = name; c.hue = hue; c.w = w; c.h = h;
      c.x = clamp(c.x, 0, SPACE.w - w); c.y = clamp(c.y, 0, SPACE.h - h);
    }
    save(); closeModal(); renderAll();
    if (isNew) toast('区域已创建，开始放东西吧');
  };
  setTimeout(() => $('#mName')?.focus(), 40);
}

function openItemModal(it, isNew, preset) {
  const fresh = !it;
  const d = it || Object.assign({ id: uid(), cid: null, name: '', price: 0, tags: [], icon: '📦', status: '在用', buyDate: '' }, preset || {});
  openModal(`
    <h3>${fresh ? '新增物品' : '编辑物品'}</h3>
    <div class="field"><label>名称</label><input id="mName" value="${esc(d.name)}" placeholder="输入物品名称"></div>
    <div class="grid2">
      <div class="field"><label>价格（元）</label><input id="mPrice" type="number" min="0" step="1" value="${d.price || 0}"></div>
      <div class="field"><label>状态</label><select id="mStatus">${['在用', '闲置', '想买', '待处理'].map(x => `<option ${d.status === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
    </div>
    <div class="grid2">
      <div class="field"><label>所属区域</label>
        <select id="mCid"><option value="">— 不放进空间（暂存）—</option>${state.containers.map(c => `<option value="${c.id}" ${c.id === d.cid ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
      </div>
      <div class="field"><label>购入日期</label><input id="mDate" type="date" value="${d.buyDate || ''}"></div>
    </div>
    <div class="field"><label>标签（空格分隔）</label><input id="mTags" value="${esc((d.tags || []).join(' '))}" placeholder="数码 衣物 洗护…"></div>
    <div class="field"><label>图标</label>
      <div class="iconpick"><button class="icobtn" id="mIcon">${esc(d.icon)}</button><span class="hint">点击更换卡通图标</span></div>
    </div>
    <div class="hint" id="mPerDay" style="margin-bottom:2px"></div>
    <div class="modal-foot">
      <button class="btn btn--danger" id="mDel" ${fresh ? 'style="display:none"' : ''}>删除</button>
      <span class="sp"></span>
      <button class="btn" id="mCancel">取消</button>
      <button class="btn btn--primary" id="mSave">保存</button>
    </div>`);
  let icon = d.icon;
  const perDay = () => {
    const dt = $('#mDate').value, pr = parseFloat($('#mPrice').value) || 0;
    const box = $('#mPerDay');
    if (!dt || !pr) { box.textContent = ''; return; }
    const days = Math.max(1, Math.round((Date.now() - new Date(dt + 'T00:00:00').getTime()) / 86400000));
    box.textContent = `已持有 ${days} 天 · 日均 ¥${(pr / days).toFixed(2)}`;
  };
  $('#mDate').oninput = perDay; $('#mPrice').oninput = perDay; perDay();
  $('#mIcon').onclick = e => openEmojiPicker(e.currentTarget, ic => { icon = ic; $('#mIcon').textContent = ic; });
  $('#mCancel').onclick = closeModal;
  $('#mDel').onclick = () => {
    if (!confirm('删除「' + d.name + '」？')) return;
    state.items = state.items.filter(x => x.id !== d.id);
    save(); closeModal(); renderAll(); toast('已删除', '撤销', undo);
  };
  $('#mSave').onclick = () => {
    const name = $('#mName').value.trim();
    if (!name) return toast('先给物品起个名字');
    const cid = $('#mCid').value || null;
    let status = $('#mStatus').value;
    if (cid && status !== '闲置') status = '在用';
    const data = {
      name,
      price: Math.max(0, parseFloat($('#mPrice').value) || 0),
      cid, status,
      buyDate: $('#mDate').value || '',
      tags: $('#mTags').value.split(/[\s,，]+/).filter(Boolean),
      icon
    };
    if (fresh) state.items.push(Object.assign({ id: uid() }, data));
    else { snapshot(); Object.assign(it, data); }
    save(); closeModal(); renderAll(); toast(fresh ? '已添加' : '已保存');
  };
  setTimeout(() => $('#mName')?.select(), 40);
}

/* ===== 批量：移动 / 打标签 / 改状态 ===== */
function openMoveModal(ids) {
  openModal(`<h3>移动 ${ids.length} 件物品</h3>
    <div class="field"><label>目标</label>
      <select id="mvSel">
        <option value="">暂存区 · 想买</option>
        <option value="__pend">暂存区 · 待断舍离</option>
        ${state.containers.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}
      </select>
    </div>
    <p class="hint" style="margin-bottom:14px">移到区域 = 状态改为「在用」；移到暂存区则不占空间。</p>
    <div class="modal-foot"><span class="sp"></span><button class="btn" id="mvCancel">取消</button><button class="btn btn--primary" id="mvGo">移动</button></div>`);
  $('#mvCancel').onclick = closeModal;
  $('#mvGo').onclick = () => {
    snapshot();
    const v = $('#mvSel').value;
    ids.forEach(id => {
      const it = state.items.find(x => x.id === id); if (!it) return;
      if (v === '') it.status = '想买';
      else if (v === '__pend') it.status = '待处理';
      else { it.cid = v; it.status = '在用'; }
    });
    ui.sel.clear(); ui.batch = false; save(); closeModal(); renderAll();
    toast(`已移动 ${ids.length} 件`, '撤销', undo);
  };
}

function openStatusApplyModal(ids) {
  openModal(`<h3>修改 ${ids.length} 件物品的状态</h3>
    <div class="field"><label>状态</label><select id="stSel">${['在用', '闲置', '想买', '待处理'].map(x => `<option>${x}</option>`).join('')}</select></div>
    <p class="hint" style="margin-bottom:14px">选「想买 / 待处理」会从空间图移出，进入暂存区。</p>
    <div class="modal-foot"><span class="sp"></span><button class="btn" id="stCancel">取消</button><button class="btn btn--primary" id="stGo">应用</button></div>`);
  $('#stCancel').onclick = closeModal;
  $('#stGo').onclick = () => {
    snapshot();
    const v = $('#stSel').value;
    ids.forEach(id => { const it = state.items.find(x => x.id === id); if (it) it.status = v; });
    ui.sel.clear(); ui.batch = false; save(); closeModal(); renderAll(); toast(`已改为「${v}」`, '撤销', undo);
  };
}

function openTagApplyModal(ids) {
  openModal(`<h3>给 ${ids.length} 件物品打标签</h3>
    <div class="field"><label>标签（空格分隔）</label><input id="tgIn" placeholder="数码 常用"></div>
    <div class="field"><label>方式</label><div class="seg" id="tgMode"><button class="on" data-m="add">追加</button><button data-m="set">替换</button></div></div>
    <div class="modal-foot"><span class="sp"></span><button class="btn" id="tgCancel">取消</button><button class="btn btn--primary" id="tgGo">应用</button></div>`);
  let mode = 'add';
  $$('#tgMode button').forEach(b => b.onclick = () => { mode = b.dataset.m; $$('#tgMode button').forEach(x => x.classList.toggle('on', x === b)); });
  $('#tgCancel').onclick = closeModal;
  $('#tgGo').onclick = () => {
    const tags = $('#tgIn').value.split(/[\s,，]+/).filter(Boolean);
    if (!tags.length) return toast('先输入标签');
    snapshot();
    ids.forEach(id => {
      const it = state.items.find(x => x.id === id); if (!it) return;
      it.tags = mode === 'set' ? Array.from(new Set(tags)) : Array.from(new Set([...(it.tags || []), ...tags]));
    });
    ui.sel.clear(); ui.batch = false; save(); closeModal(); renderAll(); toast('标签已更新', '撤销', undo);
  };
  setTimeout(() => $('#tgIn')?.focus(), 40);
}

/* ===== 标签管理：改名 / 合并 / 删除 ===== */
function openTagMgr() {
  const map = new Map();
  state.items.forEach(i => (i.tags || []).forEach(t => map.set(t, (map.get(t) || 0) + 1)));
  const tags = Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  if (!tags.length) return toast('还没有标签');
  openModal(`<h3>标签管理</h3>
    <p class="hint" style="margin-bottom:12px">改名会同步改到所有物品；改成已有名字 = 合并；清空名字 = 删除该标签（✕ 可一键清空）。</p>
    <div id="tmList" style="max-height:46vh;overflow:auto">${tags.map(([t, n]) => `
      <div class="tagrow"><input data-old="${esc(t)}" value="${esc(t)}"><span class="hint" style="font-size:11px">${n} 件</span><button class="mini" data-clear="1">✕</button></div>`).join('')}</div>
    <div class="modal-foot"><span class="sp"></span><button class="btn" id="tmCancel">取消</button><button class="btn btn--primary" id="tmSave">保存</button></div>`);
  $$('#tmList [data-clear]').forEach(b => b.onclick = () => { b.parentElement.querySelector('input').value = ''; });
  $('#tmCancel').onclick = closeModal;
  $('#tmSave').onclick = () => {
    const map2 = {};
    let changed = false;
    $$('#tmList input').forEach(inp => {
      const o = inp.dataset.old.trim(), v = inp.value.trim();
      if (o && v !== o) { map2[o] = v; changed = true; }
    });
    if (!changed) { closeModal(); return toast('没有改动'); }
    snapshot();
    state.items.forEach(i => {
      if (!i.tags || !i.tags.length) return;
      const out = [];
      i.tags.forEach(t => {
        const n = Object.prototype.hasOwnProperty.call(map2, t) ? map2[t] : t;
        if (n && out.indexOf(n) < 0) out.push(n);
      });
      i.tags = out;
    });
    save(); closeModal(); renderAll(); toast('标签已更新', '撤销', undo);
  };
}

/* Emoji 选择器 */
const EMOJIS = '📱 🔲 🎧 🔌 🔋 💻 🖥 ⌨️ 🖱 📷 💡 💨 🕯 🪔 🪫 📐 📏 ✂️ 🖊 🖍 🏷 📎 🔗 🧷 📿 🎀 🧸 🛏 🛌 💤 🪑 🛋 🚪 🪟 🧹 🧺 🧻 🗑 🪣 🧽 🛍 📦 🗄 🪝 🪜 🧊 🍚 🥄 🥢 🍵 🥛 🍱 🔪 🥔 🧂 🫘 🍹 🥚 🍞 🫖 🍳 🫙 🧴 💧 🧖 🧼 🛁 🫧 💆 🪮 💇 👀 🧪 👓 ✨ 🎨 💄 🥤 🪥 🦷 💅 🩹 🦟 👕 👔 🧥 🎽 👖 👗 🩳 🧘 🩱 💻 👜 👝 👛 👟 👙 🔘 🧦 🩲 🩴 🛡 🎓 🪪 🚗 💳 📒 📕 📗 📘 📙 📖 📚 📔 📓 🧾 📝'.split(' ');

let popEl = null;
function closePop() { if (popEl) { popEl.remove(); popEl = null; } }
function openEmojiPicker(anchor, cb) {
  closePop();
  const r = anchor.getBoundingClientRect();
  const pop = document.createElement('div');
  pop.className = 'emoji-pop';
  pop.innerHTML = `<div class="eg">${EMOJIS.map(e => `<button data-e="${e}">${e}</button>`).join('')}</div>
    <div class="elabel">或自定义</div>
    <input class="einput" id="emoInput" placeholder="粘贴任意 emoji 后回车" maxlength="4">`;
  document.body.appendChild(pop);
  const top = Math.min(r.bottom + 8, innerHeight - pop.offsetHeight - 12);
  const left = Math.min(r.left, innerWidth - pop.offsetWidth - 12);
  pop.style.top = Math.max(10, top) + 'px';
  pop.style.left = Math.max(10, left) + 'px';
  popEl = pop;
  pop.onclick = e => {
    const b = e.target.closest('[data-e]');
    if (b) { cb(b.dataset.e); closePop(); }
  };
  setTimeout(() => {
    const inp = $('#emoInput');
    if (inp) inp.onkeydown = ev => { if (ev.key === 'Enter' && inp.value.trim()) { cb(inp.value.trim()); closePop(); } };
  }, 0);
  setTimeout(() => document.addEventListener('click', function h(ev) {
    if (popEl && !popEl.contains(ev.target)) { closePop(); document.removeEventListener('click', h); }
  }), 0);
}

/* =========================================================
   导出 / 导入
   ========================================================= */
function download(name, text, type) {
  const blob = new Blob([text], { type: type || 'text/plain;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}
function stamp() {
  const d = new Date(), p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`;
}
function exportJSON() {
  const payload = {
    app: '物品空间', version: 1, exportedAt: new Date().toISOString(),
    space: SPACE, containers: state.containers, items: state.items
  };
  download(`物品空间-${stamp()}.json`, JSON.stringify(payload, null, 2), 'application/json');
  toast('JSON 已导出');
}
function exportCSV() {
  const rows = [['区域', '物品', '价格', '状态', '购入日期', '标签', '图标', '区域宽cm', '区域高cm']];
  const order = state.containers.slice().sort((a, b) => a.name.localeCompare(b.name, 'zh'));
  order.forEach(c => {
    itemsOf(c.id).slice().sort((a, b) => b.price - a.price).forEach(i => {
      rows.push([c.name, i.name, i.price, i.status || '在用', i.buyDate || '', (i.tags || []).join(' '), i.icon, c.w, c.h]);
    });
  });
  STASH.forEach(s => stashItems(s).slice().sort((a, b) => b.price - a.price).forEach(i => {
    rows.push([s === '想买' ? '（想买）' : '（待处理）', i.name, i.price, i.status, i.buyDate || '', (i.tags || []).join(' '), i.icon, '', '']);
  }));
  const csv = '\ufeff' + rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n');
  download(`物品清单-${stamp()}.csv`, csv, 'text/csv;charset=utf-8');
  toast('CSV 已导出');
}

function mergeData(d) {
  const cMap = Object.create(null);
  let addC = 0, updC = 0, addI = 0, updI = 0;
  (d.containers || []).forEach(c => {
    let local = state.containers.find(x => x.id === c.id) || state.containers.find(x => x.name === c.name);
    if (local) {
      Object.assign(local, { name: c.name, x: c.x, y: c.y, w: c.w, h: c.h, hue: c.hue });
      cMap[c.id] = local.id; updC++;
    } else {
      const nc = Object.assign({}, c, { id: uid() });
      state.containers.push(nc); cMap[c.id] = nc.id; addC++;
    }
  });
  (d.items || []).forEach(i => {
    const cid = i.cid ? (cMap[i.cid] || (cById(i.cid) ? i.cid : null)) : null;
    let local = state.items.find(x => x.id === i.id);
    if (!local) local = state.items.find(x => x.name === i.name && Math.abs((+x.price || 0) - (+i.price || 0)) < 0.01 && (x.cid || null) === cid);
    if (local) {
      const merged = Object.assign({}, i);
      merged.id = local.id;
      merged.cid = cid;
      merged.tags = Array.from(new Set([...(local.tags || []), ...(i.tags || [])]));
      merged.buyDate = [local.buyDate, i.buyDate].filter(Boolean).sort()[0] || '';
      merged.status = i.status || local.status || '在用';
      Object.assign(local, merged); updI++;
    } else {
      state.items.push({
        id: uid(), cid, name: i.name, price: +i.price || 0,
        tags: Array.isArray(i.tags) ? i.tags.slice() : [],
        icon: i.icon || '📦', status: i.status || '在用', buyDate: i.buyDate || ''
      });
      addI++;
    }
  });
  ui.cid = null; ui.view = 'plan'; ui.statusFilter = ''; ui.sel.clear(); ui.batch = false;
  save(); renderAll();
  return { addC, updC, addI, updI };
}

function chooseImport(d, src) {
  try { d=normalData(d); } catch { return toast('数据格式不对'); }
  if (!d || !Array.isArray(d.containers) || !Array.isArray(d.items)) return toast('数据格式不对');
  openModal(`<h3>导入数据</h3>
    <p class="hint" style="margin-bottom:12px">来源：${esc(src)} · ${d.items.length} 件物品 / ${d.containers.length} 个区域（当前清单有 ${state.items.length} 件）</p>
    <div class="imopt">
      <button data-m="merge"><b>合并</b><span>保留现有物品，补充新物品。同一件以导入内容为准，标签合并。</span></button>
      <button data-m="replace"><b>覆盖</b><span>用这份数据替换云端清单，所有设备都会同步更新。</span></button>
    </div>
    <div class="modal-foot"><span class="sp"></span><button class="btn" id="imCancel">取消</button></div>`);
  $('#imCancel').onclick = closeModal;
  $$('.imopt [data-m]').forEach(b => b.onclick = () => {
    snapshot();
    if (b.dataset.m === 'replace') {
      applyData(d); closeModal(); toast(`已覆盖：${d.items.length} 件`, '撤销', undo);
    } else {
      const r = mergeData(d); closeModal();
      toast(`合并完成：新增 ${r.addI} 件 / 更新 ${r.updI} 件`, '撤销', undo);
    }
  });
}

function importJSON(file) {
  const fr = new FileReader();
  fr.onload = () => {
    try {
      const d = JSON.parse(fr.result);
      if (!d.containers || !d.items) throw new Error('格式不对');
      chooseImport(d, 'JSON 文件');
    } catch (e) { toast('导入失败：文件格式不正确'); }
  };
  fr.readAsText(file);
}

$('#btnExport').onclick = e => {
  const r = e.currentTarget.getBoundingClientRect();
  closePop();
  const m = document.createElement('div');
  m.className = 'menu';
  m.innerHTML = `
    <button data-a="sync-out">复制同步码</button>
    <button data-a="sync-in">粘贴同步码导入</button>
    <button data-a="share">复制带数据的分享链接</button>
    <hr>
    <button data-a="newitem">+ 新增物品</button>
    <button data-a="tags">标签管理（改名 / 合并）</button>
    <hr>
    <button data-a="json">导出 JSON 备份</button>
    <button data-a="csv">导出 CSV 清单</button>
    <button data-a="import">导入 JSON 文件</button>
    <hr>
    <button data-a="undo">撤销上一步</button>
    <button data-a="exit">退出登录</button>
    <button data-a="clear" style="color:var(--danger)">清空全部数据</button>`;
  document.body.appendChild(m);
  m.style.top = (r.bottom + 8) + 'px';
  m.style.left = Math.min(r.left, innerWidth - 200) + 'px';
  popEl = m;
  m.onclick = async ev => {
    const a = ev.target.closest('[data-a]')?.dataset.a;
    closePop();
    if (a === 'json') exportJSON();
    if (a === 'csv') exportCSV();
    if (a === 'import') $('#fileInput').click();
    if (a === 'undo') undo();
    if (a === 'newitem') openItemModal(null, true);
    if (a === 'tags') openTagMgr();
    if (a === 'sync-in') openSyncIn();
    if (a === 'sync-out') {
      toast('正在生成同步码…');
      const code = await packData();
      if (await copyText(code)) toast(`同步码已复制（${code.length} 字符），到另一端选「粘贴同步码导入」`);
      else codeModal('同步码', code, '长按或全选下方文本复制，到另一端「粘贴同步码导入」。');
    }
    if (a === 'share' && confirm('链接会包含整份清单，任何获得链接的人都可以解码查看。继续复制？')) {
      const code = await packData();
      const url = location.origin + location.pathname + '#s=' + encodeURIComponent(code);
      if (await copyText(url)) toast('带数据的链接已复制，另一台打开会自动提示导入');
      else codeModal('分享链接', url, '复制后在另一台设备浏览器打开，会提示导入这份数据。');
    }
    if (a === 'exit') disconnect();
    if (a === 'clear') { if (confirm('清空全部区域与物品？所有设备将同步清空。')) { snapshot(); state = { space: { ...SPACE }, containers: [], items: [] }; save(); ui.cid = null; ui.view = 'plan'; renderAll(); toast('已清空', '撤销', undo); } }
  };
  setTimeout(() => document.addEventListener('click', function h(ev) {
    if (popEl && !popEl.contains(ev.target)) { closePop(); document.removeEventListener('click', h); }
  }), 0);
};
$('#fileInput').onchange = e => { if (e.target.files[0]) importJSON(e.target.files[0]); e.target.value = ''; };


/* =========================================================
   同步：同步码 / 带数据链接 / 撤销
   ========================================================= */
function b64enc(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64dec(str) {
  const t = str.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(t.padEnd(Math.ceil(t.length / 4) * 4, '='));
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8;
}
async function packData() {
  const json = JSON.stringify({ v: 1, containers: state.containers, items: state.items });
  const bytes = new TextEncoder().encode(json);
  if (window.CompressionStream) {
    try {
      const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
      const buf = new Uint8Array(await new Response(stream).arrayBuffer());
      return 'G' + b64enc(buf);
    } catch (e) { }
  }
  return 'R' + b64enc(bytes);
}
async function unpackData(raw) {
  const code = String(raw).trim().replace(/\s/g, '');
  if (!code) throw new Error('empty');
  if (code[0] === '{') return JSON.parse(code);
  const flag = code[0], body = code.slice(1);
  const u8 = b64dec(body);
  let json;
  if (flag === 'G') {
    const stream = new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'));
    json = await new Response(stream).text();
  } else {
    json = new TextDecoder().decode(u8);
  }
  const d = JSON.parse(json);
  if (!Array.isArray(d.containers) || !Array.isArray(d.items)) throw new Error('bad');
  return d;
}
function applyData(d) {
  state.containers = (d.containers || []).map(c => Object.assign({}, c));
  state.items = (d.items || []).map(i => Object.assign({ tags: [], icon: '📦', status: '在用', buyDate: '', price: 0 }, i));
  ui.cid = null; ui.view = 'plan'; ui.statusFilter = ''; ui.sel.clear(); ui.batch = false;
  save(); renderAll();
}
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true; } catch (e) { }
  try {
    const ta = document.createElement('textarea');
    ta.value = t; ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
    document.body.appendChild(ta); ta.focus(); ta.select();
    const ok = document.execCommand('copy'); ta.remove(); return ok;
  } catch (e) { return false; }
}
function codeModal(title, code, tip) {
  openModal(`<h3>${title}</h3>
    <div class="field"><textarea id="codeBox" rows="6" readonly>${esc(code)}</textarea></div>
    <p class="hint" style="margin-bottom:12px">${tip}</p>
    <div class="modal-foot"><span class="sp"></span>
      <button class="btn" id="codeCopy">复制</button>
      <button class="btn btn--primary" id="codeOk">关闭</button></div>`);
  $('#codeCopy').onclick = async () => { (await copyText(code)) ? toast('已复制') : toast('请长按文本框手动复制'); };
  $('#codeOk').onclick = closeModal;
}
function openSyncIn() {
  openModal(`<h3>粘贴同步码导入</h3>
    <div class="field"><textarea id="syncIn" rows="6" placeholder="粘贴另一端生成的同步码"></textarea></div>
    <p class="hint" style="margin-bottom:12px">下一步可选择「合并」或「覆盖」，源数据不会被改动。</p>
    <div class="modal-foot"><span class="sp"></span>
      <button class="btn" id="syncCancel">取消</button>
      <button class="btn btn--primary" id="syncGo">下一步</button></div>`);
  $('#syncCancel').onclick = closeModal;
  $('#syncGo').onclick = async () => {
    try {
      const d = await unpackData($('#syncIn').value);
      closeModal();
      chooseImport(d, '同步码');
    } catch (e) { toast('同步码无法识别，请检查是否复制完整'); }
  };
  setTimeout(() => $('#syncIn')?.focus(), 50);
}

let undoStack = [];
function snapshot() {
  try {
    undoStack.push(JSON.stringify(state));
    if (undoStack.length > 15) undoStack.shift();
  } catch (e) { }
}
function undo() {
  const s0 = undoStack.pop();
  if (!s0) return toast('没有可撤销的操作');
  state = JSON.parse(s0);
  save(); renderAll(); toast('已撤销');
}
document.addEventListener('click', e => {
  if (e.target.closest('[data-act="del"], #mDel, #btnDelC')) snapshot();
}, true);
document.addEventListener('keydown', e => {
  if (ready && !paused && !e.target.matches('input,textarea') && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
});

/* =========================================================
   全局交互
   ========================================================= */
function toggleTag(t) {
  if (ui.tags.has(t)) ui.tags.delete(t); else ui.tags.add(t);
  renderAll();
}
$('#clist').addEventListener('click', e => {
  const b = e.target.closest('.citem');
  if (!b) return;
  ui.cid = b.dataset.cid; ui.view = 'detail'; renderAll();
});
$('#taglist').addEventListener('click', e => {
  const b = e.target.closest('[data-tag]');
  if (b) toggleTag(b.dataset.tag);
});
$('#stashlist').addEventListener('click', e => {
  const b = e.target.closest('[data-stash]');
  if (!b) return;
  ui.statusFilter = b.dataset.stash; ui.view = 'list';
  ui.batch = false; ui.sel.clear(); setSheet(false); renderAll();
});
$('#btnTagMgr').onclick = openTagMgr;
document.addEventListener('click', e => {
  if (e.target.id === 'clearTags') { ui.tags.clear(); renderAll(); }
});
$('#tabPlan').onclick = () => { ui.view = 'plan'; renderAll(); };
$('#tabList').onclick = () => { ui.statusFilter = ''; ui.view = 'list'; renderAll(); };
$('#btnAddArea').onclick = () => {
  // 放在空白处：找一块没被占用的位置
  const w = 240, h = 180;
  let spot = { x: 30, y: 30 };
  for (let y = 20; y < SPACE.h - h; y += 20) {
    for (let x = 20; x < SPACE.w - w; x += 20) {
      const hit = state.containers.some(c => !(x + w < c.x || x > c.x + c.w || y + h < c.y || y > c.y + c.h));
      if (!hit) { spot = { x, y }; y = SPACE.h; break; }
    }
  }
  openContainerModal(null, { ...spot, w, h });
};
$('#btnTheme').onclick = () => {
  const cur = document.documentElement.dataset.theme;
  document.documentElement.dataset.theme = cur === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem('inventory.theme', document.documentElement.dataset.theme); } catch (e) { }
  lastTmSize = '';
  renderAll();
};
try {
  const t = localStorage.getItem('inventory.theme');
  if (t) document.documentElement.dataset.theme = t;
} catch (e) { }

/* =========================================================
   主渲染
   ========================================================= */
function renderAll() {
  renderRail();
  $('#vPlan').hidden = ui.view !== 'plan';
  $('#vDetail').hidden = ui.view !== 'detail';
  $('#vList').hidden = ui.view !== 'list';
  $('#tabPlan').classList.toggle('on', ui.view !== 'list');
  $('#tabList').classList.toggle('on', ui.view === 'list');
  lastTmSize = '';
  if (ui.view === 'plan') renderPlan();
  else if (ui.view === 'detail') renderDetail();
  else renderList();
  if (typeof syncNav === 'function') syncNav();
}


/* ===== 移动端底部导航 ===== */
const sheetOpen = () => $('.rail').classList.contains('open');
function setSheet(v) { $('.rail').classList.toggle('open', v); syncNav(); }
function syncNav() {
  $$('#bnav button').forEach(b => {
    const k = b.dataset.nav;
    b.classList.toggle('on', (k === 'plan' && ui.view !== 'list') || (k === 'list' && ui.view === 'list') || (k === 'rail' && sheetOpen()));
  });
}
$$('#bnav button').forEach(b => b.onclick = () => {
  const k = b.dataset.nav;
  if (k === 'rail') { setSheet(!sheetOpen()); return; }
  setSheet(false);
  ui.view = k; renderAll();
});
document.addEventListener('click', e => {
  if (!sheetOpen()) return;
  if (e.target.closest('.rail')) return;
  if (e.target.closest('#bnav')) return;
  setSheet(false);
});


for(const el of $$('.topact,.tabs,.app,#bnav')) el.inert=true;
$('#cloud').onclick=refreshCloud;
window.addEventListener('online',refreshCloud);
window.addEventListener('focus',refreshCloud);
document.addEventListener('visibilitychange',refreshCloud);
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
setInterval(refreshCloud,15000);
$('#access').onsubmit=e=>{
  e.preventDefault();
  if(busy)return;
  token=$('#pass').value.trim();
  startCloud();
};
try{token=sessionStorage.getItem(sessionKey)||''}catch{}
if(token)startCloud();

/* ===== 带数据链接：#s=… 自动询问导入 ===== */
function checkHash() {
  const m = location.hash.match(/[#&]s=([^&]+)/);
  if (!m) return;
  const clean = () => history.replaceState(null, '', location.pathname);
  setTimeout(async () => {
    try {
      const d = await unpackData(decodeURIComponent(m[1]));
      clean();
      toast('收到一份分享数据');
      chooseImport(d, '分享链接');
    } catch (e) { clean(); toast('链接里的数据无法解析'); }
  }, 260);
}

})();
