(() => {
'use strict';

/* =========================================================
   工具
   ========================================================= */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const uid = () => crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint32Array(3)),n=>n.toString(36)).join('');
const money = n => '¥' + (+n).toLocaleString('zh-CN',{maximumFractionDigits:2});
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const snap = v => Math.round(v / 10) * 10;
const SPACE = { w: 820, h: 700 };
const sp = () => (state && state.space) ? state.space : SPACE;
const KEY = 'inventory.space.v1';

function hueOf(str) {
  if (!str) return 205;
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 37 + str.charCodeAt(i) * 7) % 360;
  return h;
}
const hueOfItem = it => hueOf((it.tags && it.tags[0]) || it.name);
const money0 = n => '¥' + (+n).toLocaleString('zh-CN',{maximumFractionDigits:2});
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
const ui = { view: 'plan', cid: null, tags: new Set(), sizeBy: 'value', q: '', sort: 'price', statusFilter: '', batch: false, sel: new Set(), planZoom: 1, planMode: 'view', focus: null, tagMore: false, tagMoreList: false };


const statuses=['在用','闲置','想买','待处理','已出'];
const dayText=(d=new Date())=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const isDate=s=>typeof s==='string' && /^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const elapsed=s=>isDate(s)?Math.floor((Date.parse(dayText())-Date.parse(s))/86400000):0;
const idle180=i=>i.status==='闲置'&&elapsed(i.idleSince)>=180;
const tagSet=a=>[...new Set(a.map(t=>String(t).trim()).filter(Boolean))];
function amount(value){
  const s=String(value??'').trim().normalize('NFKC').replace(/^[¥￥]\s*/,'');
  if(!s)return 0;
  if(!/^(?:\d{1,10}|\d{1,3}(?:,\d{3}){1,2})(?:\.\d{1,2})?$/.test(s))return NaN;
  return Number(s.replaceAll(',',''));
}
function readFields(prefix,status) {
  const p=$('#'+prefix+'Price'),d=$('#'+prefix+'Date'),price=amount(p.value);
  if(!Number.isFinite(price)){toast('请输入非负金额，最多两位小数');p.focus();return}
  if(d.validity.badInput||d.value>dayText()){toast('购入日期不能晚于今天');d.focus();return}
  const income=$('#'+prefix+'Income');
  const recovery=income.value.trim()?amount(income.value):null;
  if(status==='已出'&&recovery!==null&&!Number.isFinite(recovery)){toast('请检查回收金额');income.focus();return}
  return {price,buyDate:d.value, recovery:status==='已出'?recovery:null};
}
function saleField(prefix,d){
  return `<div class="field" id="${prefix}Sale" ${d.status==='已出'?'':'hidden'}><label for="${prefix}Income">实际回收金额（元）</label><input id="${prefix}Income" inputmode="decimal" placeholder="未记录" value="${esc(d.recovery??'')}"></div>`;
}
function normalizeData(d){
  const id=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(v);
  const fail=()=>{throw Error('清单格式不正确')};
  if(!d||!Array.isArray(d.items)||!Array.isArray(d.containers))fail();
  const space={w:d.space?.w??SPACE.w,h:d.space?.h??SPACE.h};
  if(![space.w,space.h].every(v=>Number.isFinite(v)&&v>=300&&v<=3000))fail();
  const regions=new Set(),ids=new Set();
  const containers=d.containers.map(c=>{
    if(!id(c?.id)||regions.has(c.id)||![c.x,c.y,c.h,c.w,c.hue].every(Number.isFinite)||c.h<=0||c.w<=0)fail();
    regions.add(c.id);
    const w=Math.min(c.w,space.w),h=Math.min(c.h,space.h);
    return {id:c.id,name:String(c.name||'未命名区域'),x:clamp(c.x,0,space.w-w),y:clamp(c.y,0,space.h-h),w,h,hue:c.hue};
  });
  const items=d.items.map(i=>{
    if(!id(i?.id)||ids.has(i.id)||typeof i.name!=='string'||!i.name.trim()||(i.tags!=null&&!Array.isArray(i.tags)))fail();
    ids.add(i.id);
    const status=i.status||'在用',price=Number(i.price??0);
    if(!statuses.includes(status)||!Number.isFinite(price)||price<0||(i.buyDate&&!isDate(i.buyDate)))fail();
    const item={id:i.id,name:i.name,price,status,cid:STASH.includes(status)||!regions.has(i.cid)?null:i.cid,tags:tagSet(i.tags||[]),icon:String(i.icon||'📦'),buyDate:i.buyDate||''};
    if(status==='闲置'&&isDate(i.idleSince))item.idleSince=i.idleSince;
    if(status==='已出'&&i.recovery!=null){if(!Number.isFinite(i.recovery)||i.recovery<0)fail();item.recovery=i.recovery}
    return item;
  });
  return {space,containers,items};
}
const KEY_U='inventory.undo.v4';
let undoStack=[],lastCommit='',previousStatus=new Map();
function remember(){
  lastCommit=JSON.stringify(state);
  previousStatus=new Map(state.items.map(i=>[i.id,i.status]));
}
function record(undoing){
  for(const i of state.items){
    i.status=i.status||'在用';i.buyDate=i.buyDate||'';
    i.tags=tagSet(i.tags||[]);
    if(inStash(i))i.cid=null;
    if(i.status!=='已出'||i.recovery==null)delete i.recovery;
    if(i.status!=='闲置')delete i.idleSince;
    else if(!undoing&&previousStatus.get(i.id)!=='闲置'&&!i.idleSince)i.idleSince=dayText();
  }
  if(lastCommit===JSON.stringify(state))return false;
  if(!undoing&&lastCommit)undoStack.push(lastCommit);
  let size=0;
  while(undoStack.length>50)undoStack.shift();
  for(let n=undoStack.length-1;n>=0;n--){
    size+=undoStack[n].length;
    if(size>900000&&n<undoStack.length-1){undoStack.splice(0,n+1);break}
  }
  return true;
}
function undo(){
  const raw=undoStack.pop();
  if(!raw)return toast('没有可撤销的操作');
  state=JSON.parse(raw);
  closeModal();closePop();ui.sel.clear();ui.batch=false;
  save(true);renderAll();toast(`已撤销 · 还剩 ${undoStack.length} 步`);
}
document.addEventListener('keydown',e=>{
  if((e.metaKey||e.ctrlKey)&&!e.shiftKey&&e.key.toLowerCase()==='z'&&overlay.hidden&&
    !e.target.closest?.('input,textarea,select,[contenteditable]')&&state&&!$('#gate:not([hidden])')){
    e.preventDefault();undo();
  }
});

function deviceLabel() {
  const ua = navigator.userAgent;
  if (/iPad|Tablet/i.test(ua)) return '平板';
  if (/Mobile|Android|iPhone/i.test(ua)) return '移动端';
  return '电脑';
}

let revision=0, owner='', base=null, dirty=false, busy=false, ready=false, pendingKey='', lastSaved='';
const mark=(msg,warn=false)=>{
  const b=$('#cloud');
  b.textContent=msg;
  b.style.color=warn?'var(--accent)':'var(--text-2)';
};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

function reconcile(before,local,remote) {
  const result={};
  function pick(a,b,c,what){
    if(same(a,b))return c;
    if(same(a,c)||same(b,c))return b;
    if(a&&b&&c&&typeof a==='object'&&!Array.isArray(a)){
      const obj={};
      for(const key of new Set([...Object.keys(a),...Object.keys(b),...Object.keys(c)])){
        const v=pick(a[key],b[key],c[key],what);
        if(v!==undefined)obj[key]=v;
      }
      return obj;
    }
    if(document.hidden)throw Error('defer');
    const decision=confirm('两端都改动了「'+what+'」。确定保留本机的冲突值，取消采用云端的冲突值。其他修改将自动合并。');
    return decision?b:c;
  }
  result.space=pick(before.space,local.space,remote.space,'画布尺寸');
  for(const k of ['containers','items']){
    const [a,b,c]=[before,local,remote].map(d=>new Map(d[k].map(i=>[i.id,i])));
    result[k]=[];
    for(const id of new Set([...c.keys(),...b.keys()])){
      const entry=pick(a.get(id),b.get(id),c.get(id),(b.get(id)||c.get(id)).name);
      if(entry)result[k].push(entry);
    }
  }
  return normalizeData(result);
}

function persist(){
  try {
    if(dirty) localStorage.setItem(pendingKey,JSON.stringify({revision,sha,base,data:JSON.parse(lastSaved)}));
    else localStorage.removeItem(pendingKey);
    $('#saveAlert').hidden=true;
  }catch{
    $('#saveAlert').hidden=!dirty;
    $('#saveMsg').textContent='本机暂存失败，等待同步时请勿关闭。';
  }
}
function save(undoing=false){
  if(!ready||!record(undoing))return;
  remember();
  const value=JSON.stringify(normalizeData(state));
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
    const bytes=new TextEncoder().encode(JSON.stringify({revision:body.revision+1,data:body.data})+'\n');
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
  const remote=normalizeData(server.data);
  let next=remote;
  if(dirty) {
    const local=JSON.parse(lastSaved);
    next=reconcile(base,local,remote);
    undoStack=[];
  } else undoStack=[];
  revision=server.revision;
  sha=server.sha;
  base=remote;
  state=structuredClone(next);
  lastSaved=JSON.stringify(state);remember();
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
      if(reply.sha!==sha&&reply.revision>=revision) deferred=!receive(reply);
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
      base=normalizeData(reply.data);
      const prefix='inventory.pending.github.'+owner+'.';
      pendingKey=prefix+crypto.randomUUID();
      state=structuredClone(base);
      try {
        const old=Object.keys(localStorage).find(k=>k.startsWith(prefix));
        if(old) {
          const pending=JSON.parse(localStorage.getItem(old));
          const data=normalizeData(pending.data);
          if(!same(data,base)&&pending.sha){
            const before=normalizeData(pending.base);
            state=data; base=before; revision=pending.revision; sha=pending.sha; dirty=true;
          }
          pendingKey=old;
        }
      }catch{}
      lastSaved=JSON.stringify(state);remember();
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
const STASH = ['想买', '待处理', '已出'];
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
  const raw = items.map(i => i.price > 0 ? i.price : avg * 0.10);
  const total = raw.reduce((a, b) => a + b, 0) || 1;
  const floor = total * 0.013;               // 每块至少占 1.3%，避免小件消失
  const boosted = raw.map(v => Math.max(v, floor));
  const k = total / boosted.reduce((a, b) => a + b, 0);
  return boosted.map(v => ({ weight: v * k }));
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
  const loose=owned.filter(i=>!i.cid);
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
  }).join('') || `<div class="hint">还没有区域</div>`;

  if(loose.length){
    $('#clist').insertAdjacentHTML('beforeend','<button class="citem" id="unplaced"><span></span><span class="cname">未分区<em>'+loose.length+' 件</em></span><span class="cval">'+money0(sumPrice(loose))+'</span></button>');
    $('#unplaced').onclick=()=>{ui.statusFilter='';ui.q='未分区';ui.tags.clear();ui.sel.clear();ui.view='list';setSheet(false);renderAll()};
    const bar=document.createElement('i');bar.style.cssText='--h:235;width:'+(sumPrice(loose)/sum*100)+'%';bar.title='未分区';$('#vbar').appendChild(bar);
  }
  $('#stashlist').innerHTML = STASH.map(s => {
    const arr=stashItems(s),v=s==='已出'?arr.reduce((n,i)=>n+(i.recovery??0),0):sumPrice(arr);
    const on = ui.statusFilter === s && ui.view === 'list';
    const nm = s === '想买' ? '想买清单' : s === '待处理' ? '待断舍离' : '已出（实际回收）';
    const ic = s === '想买' ? '🛍' : s === '待处理' ? '📤' : '💴';
    return `<button class="stashbtn ${on ? 'on' : ''}" data-stash="${s}">
      <span class="si">${ic}</span><span>${nm}</span>
      <b>${arr.length}${v ? ' · ' + money0(v) : ''}</b></button>`;
  }).join('');

  const tagMap = new Map();
  state.items.forEach(i => (i.tags || []).forEach(t => tagMap.set(t, (tagMap.get(t) || 0) + 1)));
  const allTags = Array.from(tagMap.entries()).sort((a, b) => b[1] - a[1]);
  const shown=ui.tagMore?allTags:allTags.filter(([t],k)=>k<12||ui.tags.has(t));
  $('#taglist').innerHTML = (shown.map(([t, n]) =>
    `<button class="chip ${ui.tags.has(t) ? 'on' : ''}" data-tag="${esc(t)}" style="--h:${hueOf(t)}"><i></i>${esc(t)}<span class="num" style="opacity:.5">${n}</span></button>`
  ).join('') || `<span class="hint">还没有标签</span>`)
    + (allTags.length > 12 ? `<button class="chip" id="tagMore" style="--h:200">${ui.tagMore ? '收起' : '更多 ' + (allTags.length - 12)}</button>` : '');

  const mm = state.meta || {};
  const ml = $('#metaline');
  if(ml)ml.textContent=''; if (ml && mm.updatedAt) {
    const d = new Date(mm.updatedAt), p = n => String(n).padStart(2, '0');
    ml.textContent = `最后修改 ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())} · ${mm.device || '电脑'}`;
  }
  $('#railhint').innerHTML = ui.tags.size
    ? `已选标签：${Array.from(ui.tags).map(t => '#' + esc(t)).join(' ')}<br><button class="chip" id="clearTags" style="margin-top:8px">清除筛选</button>`
    : `切换到「框选」可新建、移动和调整区域。`;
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
      <span class="pill">画布 <b class="num">${(sp().w / 100).toFixed(1)} × ${(sp().h / 100).toFixed(1)} m</b></span>
      <span class="pill">区域 <b class="num">${state.containers.length}</b></span>
      <span class="pill">物品 <b class="num">${ownedItems().length}</b></span>
      <span class="pill">总价 <b class="num">${money0(sumPrice(ownedItems()))}</b></span>
      <div style="flex:1"></div>
      <div class="seg" id="planMode">
        <button data-mode="view" class="${ui.planMode === 'view' ? 'on' : ''}">查看</button>
        <button data-mode="draw" class="${ui.planMode === 'draw' ? 'on' : ''}">框选</button>
      </div>
      <div class="zoomgrp">
        <button class="zbtn" id="zOut">−</button>
        <button class="zval" id="zVal">${Math.round(ui.planZoom * 100)}%</button>
        <button class="zbtn" id="zIn">＋</button>
      </div>
      <button class="btn" id="zFit">适应</button>
    </div>
    <div class="plan-scroll"><div class="planwrap" style="${ui.planZoom !== 1 ? `width:${ui.planZoom * 100}%;max-width:none` : ''}"><div class="plan" id="plan">
      ${state.containers.length ? '' : `<div class="plan-empty"><b>先框出一个区域</b><br>切到「框选」，在空白处按住拖拽<br>比如「客厅」「沙发」「床」<div class="pe-acts"><button class="btn" id="peDemo">新建区域</button></div></div>`}
    </div></div></div>`;

  const plan = $('#plan');
  plan.classList.add('mode-' + ui.planMode);
  plan.style.aspectRatio=sp().w+'/'+sp().h;
  plan.style.backgroundSize=(2000/sp().w)+'% '+(2000/sp().h)+'%,100% 100%';
  plan.parentNode.style.setProperty('--ratio',sp().w/sp().h);
  $('#zVal').onclick=()=>$('#zFit').click();
  cs.forEach(c => plan.appendChild(makeTile(c)));
  const hint = document.createElement('div');
  hint.className = 'plan-hint';
  hint.textContent = ui.planMode === 'draw' ? '拖拽空白处 = 新建区域 · 1 格 = 20cm' : '点区域查看 · 双指缩放';
  plan.appendChild(hint);
  $$('#planMode button').forEach(b => b.onclick = () => {
    ui.planMode = b.dataset.mode; renderPlan();
  });
  const setZ = z => {
    ui.planZoom = clamp(Math.round(z * 100) / 100, 0.6, 3);
    renderPlan();
  };
  const zIn = $('#zIn'), zOut = $('#zOut'), zFit = $('#zFit');
  if (zIn) zIn.onclick = () => setZ(ui.planZoom * 1.25);
  if (zOut) zOut.onclick = () => setZ(ui.planZoom / 1.25);
  if (zFit) zFit.onclick = () => { ui.planZoom = 1; renderPlan(); const sc = $('.plan-scroll'); if (sc) { sc.scrollLeft = 0; sc.scrollTop = 0; } };
  if($('#peDemo'))$('#peDemo').onclick=()=>$('#btnAddArea').click();
  plan.onwheel = e => {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault(); setZ(ui.planZoom * (e.deltaY > 0 ? 0.92 : 1.08));
  };
  bindPlan(plan);
}

function makeTile(c) {
  const el = document.createElement('div');
  el.className = 'tile' + (ui.cid === c.id && ui.view === 'detail' ? ' on' : '');
  el.dataset.cid = c.id;
  el.setAttribute('role','button'); el.tabIndex=0; el.setAttribute('aria-label',c.name);
  el.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();el.click()}};
  el.style.cssText = `left:${c.x / sp().w * 100}%;top:${c.y / sp().h * 100}%;width:${c.w / sp().w * 100}%;height:${c.h / sp().h * 100}%;--h:${c.hue}`;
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
    x: clamp((e.clientX - r.left) / r.width * sp().w, 0, sp().w),
    y: clamp((e.clientY - r.top) / r.height * sp().h, 0, sp().h)
  };
}
function bindPlan(plan) {
  const sc = plan.closest('.plan-scroll');
  const pts = new Map();
  let pinch0 = null, downTile = null;

  const cancelDrag = () => {
    if (drag && drag.mode === 'create' && drag.el && !drag.el.classList.contains('ghost-done')) drag.el.remove();
    if (drag && drag.el && (drag.mode === 'move' || drag.mode === 'resize')) drag.el.style.cursor = 'grab';
    if(drag?.o){
      Object.assign(drag.c,drag.o); for(const ch of drag.childs||[]){ch.c.x=ch.ox;ch.c.y=ch.oy}
      for(const c of state.containers){
        const el=plan.querySelector('[data-cid="'+c.id+'"]');if(!el)continue;
        Object.assign(el.style,{left:c.x/sp().w*100+'%',top:c.y/sp().h*100+'%',width:c.w/sp().w*100+'%',height:c.h/sp().h*100+'%'})
      }
    }
    drag=null;downTile=null;
  };

  plan.addEventListener('pointerdown', e => {
    if(e.target.closest('button'))return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2) {
      cancelDrag();
      const [a, b] = Array.from(pts.values());
      pinch0 = { d: Math.hypot(a.x - b.x, a.y - b.y), z: ui.planZoom };
      return;
    }
    if (pts.size > 2) return;

    const tile = e.target.closest('.tile');
    const grip = e.target.closest('.tile-grip');
    downTile = tile;

    // 查看模式：任何拖动都是平移画布（移动区域请切到「框选」）
    if (ui.planMode === 'view') {
      drag = { mode: 'pan', sx: e.clientX, sy: e.clientY, sl: sc ? sc.scrollLeft : 0, st: sc ? sc.scrollTop : 0 };
      try { plan.setPointerCapture(e.pointerId); } catch (err) { }
      return;
    }

    const p = toCm(e, plan);
    try { plan.setPointerCapture(e.pointerId); } catch (err) { }
    if (tile) {
      const c = cById(tile.dataset.cid);
      if (!c) return;
      if (grip) drag = { mode: 'resize', c, el: tile, sx: p.x, sy: p.y, o: { w: c.w, h: c.h } };
      else {
        // 中心点落在本区域内的其他区域 = 子区域，一起移动
        const childs = state.containers.filter(x => x.id !== c.id
          && x.x + x.w / 2 > c.x && x.x + x.w / 2 < c.x + c.w
          && x.y + x.h / 2 > c.y && x.y + x.h / 2 < c.y + c.h)
          .map(x => ({ c: x, ox: x.x, oy: x.y, el: plan.querySelector(`.tile[data-cid="${x.id}"]`) }));
        drag = { mode: 'move', c, el: tile, sx: p.x, sy: p.y, o: { x: c.x, y: c.y }, moved: false, childs };
      }
      tile.style.cursor = grip ? 'nwse-resize' : 'grabbing';
    } else {
      drag = { mode: 'create', sx: p.x, sy: p.y, sx0: e.clientX, sy0: e.clientY, el: null };
      const g = document.createElement('div');
      g.className = 'ghost';
      g.style.cssText = `left:${p.x / sp().w * 100}%;top:${p.y / sp().h * 100}%;width:0;height:0`;
      plan.appendChild(g);
      drag.el = g;
    }
  });

  plan.addEventListener('pointermove', e => {
    if (pts.has(e.pointerId)) pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    // 双指缩放
    if (pts.size === 2 && pinch0) {
      const [a, b] = Array.from(pts.values());
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch0.d > 0) {
        const z = clamp(pinch0.z * (d / pinch0.d), 0.6, 3);
        const zr = Math.round(z * 100) / 100;
        if (Math.abs(zr - ui.planZoom) > 0.02) { ui.planZoom = zr; schedulePlanRender(); }
      }
      return;
    }
    if (!drag) return;

    if (drag.mode === 'pan') {
      if (!sc) return;
      if (Math.abs(e.clientX - drag.sx) + Math.abs(e.clientY - drag.sy) > 4) drag.moved = true;
      sc.scrollLeft = drag.sl - (e.clientX - drag.sx);
      sc.scrollTop = drag.st - (e.clientY - drag.sy);
      return;
    }

    const p = toCm(e, plan);
    const { c, el } = drag;
    if (drag.mode === 'create') {
      const x = Math.min(drag.sx, p.x), y = Math.min(drag.sy, p.y);
      const w = Math.abs(p.x - drag.sx), h = Math.abs(p.y - drag.sy);
      el.style.cssText = `left:${x / sp().w * 100}%;top:${y / sp().h * 100}%;width:${w / sp().w * 100}%;height:${h / sp().h * 100}%`;
      el.textContent = `${Math.round(w)}×${Math.round(h)}cm`;
      drag.rect = { x, y, w, h };
    } else if (drag.mode === 'move') {
      const dx = p.x - drag.sx, dy = p.y - drag.sy;
      if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
      c.x = clamp(snap(drag.o.x + dx), 0, sp().w - c.w);
      c.y = clamp(snap(drag.o.y + dy), 0, sp().h - c.h);
      el.style.left = c.x / sp().w * 100 + '%';
      el.style.top = c.y / sp().h * 100 + '%';
      (drag.childs || []).forEach(({ c: ch, ox, oy, el: ce }) => {
        ch.x = clamp(snap(ox + dx), 0, sp().w - ch.w);
        ch.y = clamp(snap(oy + dy), 0, sp().h - ch.h);
        if (ce) { ce.style.left = ch.x / sp().w * 100 + '%'; ce.style.top = ch.y / sp().h * 100 + '%'; }
      });
    } else if (drag.mode === 'resize') {
      c.w = clamp(snap(drag.o.w + (p.x - drag.sx)), 30, sp().w - c.x);
      c.h = clamp(snap(drag.o.h + (p.y - drag.sy)), 30, sp().h - c.y);
      el.style.width = c.w / sp().w * 100 + '%';
      el.style.height = c.h / sp().h * 100 + '%';
    }
  });

  const endPointer = e => {
    pts.delete(e.pointerId);
    if (pts.size < 2) pinch0 = null;
    if (!drag) return;
    const d = drag; drag = null;
    if (d.mode === 'pan') {
      if (d.moved) { suppressClick = true; setTimeout(() => suppressClick = false, 90); }
      return;
    }
    if (d.mode === 'create') {
      const r = d.rect;
      if (d.el) d.el.remove();
      const moved = r && Math.abs(r.w) >= 45 && Math.abs(r.h) >= 45
        && Math.hypot(e.clientX - d.sx0, e.clientY - d.sy0) > 16;
      if (moved) openContainerModal(null, { x: snap(r.x), y: snap(r.y), w: snap(r.w), h: snap(r.h) });
      return;
    }
    d.el.style.cursor = 'grab';
    suppressClick = (d.mode === 'resize') || !!d.moved;
    setTimeout(() => suppressClick = false, 90);
    save(); renderRail();
  };
  plan.addEventListener('pointerup', endPointer);
  plan.addEventListener('pointercancel', e => { pts.delete(e.pointerId); pinch0 = null; cancelDrag(); });

  // 点击（未拖动）进入区域详情
  plan.addEventListener('click', e => {
    if (suppressClick){downTile=null;return;}
    const tile = e.target.closest('.tile') || downTile;
    downTile = null;
    if (!tile) return;
    ui.cid = tile.dataset.cid; ui.view = 'detail'; renderAll();
  });
}

let planRaf = 0;
function schedulePlanRender() {
  if (planRaf) return;
  planRaf=requestAnimationFrame(()=>{
    planRaf=0;
    const wrap=$('.planwrap');if(!wrap||ui.view!=='plan')return;
    wrap.style.width=ui.planZoom*100+'%';wrap.style.maxWidth=ui.planZoom===1?'':'none';
    $('#zVal').textContent=Math.round(ui.planZoom*100)+'%';
  });
}

/* 飞到某个区域：按可视区算出合适倍率并居中 */
function flyTo(c, z) {
  if (!c) return;
  const sc0 = $('.plan-scroll');
  const zz = z || clamp(Math.min(sp().w / c.w, sp().h / c.h) * 0.82, 1, 3);
  ui.planZoom = Math.round(zz * 100) / 100;
  ui.planMode = 'view';
  renderPlan();
  const sc = $('.plan-scroll'), plan = $('#plan');
  if (!sc || !plan) return;
  const pw = plan.offsetWidth, ph = plan.offsetHeight;
  sc.scrollLeft = (c.x + c.w / 2) / sp().w * pw - sc.clientWidth / 2;
  sc.scrollTop = (c.y + c.h / 2) / sp().h * ph - sc.clientHeight / 2;
  const tile = plan.querySelector(`.tile[data-cid="${c.id}"]`);
  if (tile) { tile.classList.add('on'); setTimeout(() => tile.classList.remove('on'), 1400); }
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
      <button class="btn" id="btnLocate">在空间图定位</button>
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
            <input id="addPrice" type="text" inputmode="decimal" placeholder="价格" class="w78">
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
              <span class="iact"><button class="mini" data-act="edit" aria-label="完整编辑">✎</button><button class="mini" data-act="del" aria-label="删除">✕</button></span>
            </div>`;
          }).join('') || `<div class="hint">还没有物品，用上面的表单加入第一件。</div>`}
        </div>
      </div>
    </div>`;

  $('#btnBack').onclick = () => { ui.view = 'plan'; renderAll(); };
  $('#btnEditC').onclick = () => openContainerModal(c);
  $('#btnLocate').onclick = () => { ui.view = 'plan'; renderAll(); flyTo(c); };
  $('#btnDelC').onclick = () => {
    ask('删除区域', `「${c.name}」及其中 ${its.length} 件物品会一起删除，可用 Ctrl / ⌘ + Z 撤销。`).then(ok => {
      if (!ok) return;
      state.items=state.items.filter(i=>i.cid!==c.id||inStash(i));for(const i of state.items)if(i.cid===c.id)i.cid=null;
      state.containers = state.containers.filter(x => x.id !== c.id);
      ui.view = 'plan'; ui.cid = null; save(); renderAll(); toast('已删除区域', '撤销', undo);
    });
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
    const price=amount($('#addPrice').value);if(!Number.isFinite(price))return toast('请输入非负金额，最多两位小数');
    const tags = $('#addTags').value.split(/[\s,，]+/).filter(Boolean);
    state.items.push({ id: uid(), cid: c.id, name, price, tags,status:'在用',buyDate:'',icon: addIconVal });
    save(); renderAll(); toast('已加入 ' + name);
    const nm = $('#addName'); if (nm) nm.focus();
  };

  // 物品行操作
  const byId=new Map(state.items.map(i=>[i.id,i]));
  $$('#ilist .irow').forEach(row => {
    const it = byId.get(row.dataset.iid);
    row.onclick = ev => {
      const act = ev.target.closest('[data-act]');
      if(act?.dataset.act==='edit')return openItemModal(it);
      if (act && act.dataset.act === 'del') {
        ask('删除物品', `「${it.name}」将被移除，可用 Ctrl / ⌘ + Z 撤销。`).then(ok => {
          if (!ok) return;
          state.items = state.items.filter(x => x.id !== it.id);
          save(); renderAll(); toast('已删除', '撤销', undo);
        });
        return;
      }
      openQSheet(it);
    };
  });

  requestAnimationFrame(renderTreemap);
}

let lastTmSize = '';
function renderTreemap() {
  if(ui.view!=='detail')return;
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
    box.innerHTML = `<div style="position:absolute;inset:0;display:grid;place-items:center;color:var(--text-3);font-size:12.5px">
      <div style="text-align:center">
        <div style="margin-bottom:12px">「${esc(c.name)}」还空着</div>
        <button class="btn btn--primary" id="tmAdd">+ 添加第一件</button>
        <button class="btn" id="tmMoveIn" style="margin-left:6px">从其他区域移入</button>
      </div></div>`;
    const a1 = $('#tmAdd'), a2 = $('#tmMoveIn');
    if (a1) a1.onclick = () => { const f = $('#addName'); if (f) f.focus(); };
    if (a2) a2.onclick = () => openMoveInModal(c);
    return;
  }
  const ws = weights(its);
  const nodes = its.map((it, k) => ({ ...it, weight: ws[k].weight }));
  const gap = 2.5;
  const layout = squarify(nodes, 0, 0, r.width, r.height);
  const frag = document.createDocumentFragment();
  let skipped = 0;
  const skippedItems = [];
  layout.forEach(b => {
    if (b.w <= 6 || b.h <= 6) { skipped++; return; }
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
    // 用真实对象，避免改到副本
    const real = state.items.find(x => x.id === b.id);
    let longT = 0, longDone = false;
    d.addEventListener('pointerdown', () => {
      longDone = false;
      longT = setTimeout(() => { longDone = true; if (navigator.vibrate) navigator.vibrate(12); openQSheet(real); }, 480);
    });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(t => d.addEventListener(t, () => clearTimeout(longT)));
    d.onclick = () => { if (longDone) { longDone = false; return; } openQSheet(real); };
    frag.appendChild(d);
  });
  box.appendChild(frag);
  layout.forEach(b => { if (b.w <= 6 || b.h <= 6) skippedItems.push(b); });
  if (pillH) {
    if (skipped) {
      pillH.hidden = false;
      pillH.textContent = `另有 ${skipped} 件太小 · 点开查看`;
      pillH.style.cursor = 'pointer';
      pillH.onclick = () => openSmallList(skippedItems);
    } else pillH.hidden = true;
  }
}
window.addEventListener('resize', () => { lastTmSize = ''; if (ui.view === 'detail') renderTreemap(); });

/* =========================================================
   清单
   ========================================================= */
function renderList() {
  const v = $('#vList');

  const title = ui.statusFilter === '想买' ? '想买清单' : ui.statusFilter === '待处理' ? '待断舍离'
    : ui.statusFilter === '已出' ? '已出' : ui.statusFilter ? ui.statusFilter + '的物品' : '物品清单';
  v.innerHTML = `
    <div class="viewhd"><h2>${title}</h2>
      <span class="pill" id="summary" aria-live="polite"></span>
      <button id="clearList" class="lnk" hidden>清空筛选</button>

    </div>
    <div class="listbar">
      <input type="search" id="qInput" aria-label="搜索清单" placeholder="物品、区域、标签或价格区间" value="${esc(ui.q)}">
      <select id="sortSel" aria-label="排序" style="width:auto">
        <option value="price" ${ui.sort === 'price' ? 'selected' : ''}>价格从高到低</option>
        <option value="priceAsc" ${ui.sort === 'priceAsc' ? 'selected' : ''}>价格从低到高</option>
        <option value="name" ${ui.sort === 'name' ? 'selected' : ''}>按名称</option>
        <option value="cid" ${ui.sort === 'cid' ? 'selected' : ''}>按区域</option>
        <option value="date" ${ui.sort === 'date' ? 'selected' : ''}>按购入日期</option>
      </select>
      <div style="flex:1"></div>
      <button class="btn btn--primary" id="newListItem">+ 新增物品</button>
      <button class="btn" id="btnBatch">${ui.batch ? '退出批量' : '批量选择'}</button>
      <button class="btn" id="btnCsv2">导出结果</button>
    </div>
    <div class="statuschips" id="listTags">${(() => {
      const m = new Map();
      state.items.forEach(i => (i.tags || []).forEach(t => m.set(t, (m.get(t) || 0) + 1)));
      const arr = Array.from(m.entries()).sort((a, b) => b[1] - a[1]);
      const show=ui.tagMoreList?arr:arr.filter(([t],k)=>k<12||ui.tags.has(t));
      return show.map(([t, n]) => `<button class="chip ${ui.tags.has(t) ? 'on' : ''}" data-ltag="${esc(t)}" style="--h:${hueOf(t)}"><i></i>${esc(t)}<span class="num" style="opacity:.45">${n}</span></button>`).join('')
        + (arr.length > 12 ? `<button class="chip" id="tagMoreList" style="--h:200">${ui.tagMoreList ? '收起' : '更多 ' + (arr.length - 12)}</button>` : '');
    })()}</div>
    <div class="statuschips">${['全部', '在用', '闲置', '想买', '待处理', '已出'].map(s => {
      const k = s === '全部' ? '' : s;
      const n = k ? state.items.filter(i => i.status === k).length : state.items.length;
      return `<button class="chip ${ui.statusFilter === k ? 'on' : ''}" data-st="${k}" style="--h:${k ? hueOf(k) : 200}"><i></i>${s}<span class="num" style="opacity:.5">${n}</span></button>`;
    }).join('')}</div>
    <div class="tbl">
      <div class="thead"><span style="display:grid;place-items:center">${ui.batch ? '<input type="checkbox" id="ckAll" aria-label="全选筛选结果">' : ''}</span><span>物品</span><span>区域</span><span style="text-align:right">价格</span><span>标签</span><span></span></div>
      <div id="listBody"></div>
    </div>`;
  let qT = 0;
  $('#qInput').oninput = e => {
    ui.q = e.target.value;ui.sel.clear();$('#batchbar')?.remove();
    clearTimeout(qT);
    qT = setTimeout(renderListBody, 160);
  };
  $('#sortSel').onchange = e => { ui.sort = e.target.value; renderListBody(); };
  $('#btnCsv2').onclick = ()=>exportCSV(filteredList());
  $('#clearList').onclick=()=>{ui.q='';ui.tags.clear();ui.statusFilter='';ui.sel.clear();renderAll();$('#qInput')?.focus()};
  $('#newListItem').onclick=()=>openItemModal(null,true,{status:ui.statusFilter||'在用',tags:[...ui.tags]});
  $('#btnBatch').onclick = () => { ui.batch = !ui.batch; ui.sel.clear(); renderAll(); };

  if ($('#ckAll')) $('#ckAll').onclick = e => {
    if (e.target.checked) filteredList().forEach(i => ui.sel.add(i.id)); else ui.sel.clear();
    renderListBody();
  };
  $$('.statuschips [data-st]').forEach(b => b.onclick = () => { ui.statusFilter = b.dataset.st; ui.sel.clear(); renderAll(); });
  $$('#listTags [data-ltag]').forEach(b => b.onclick = () => { toggleTag(b.dataset.ltag); });
  renderListBody();
}

function priceTest(q) {
  let m = q.match(/^([<>]=?)\s*(\d+(?:\.\d+)?)$/);
  if (m) {
    const op = m[1], v = +m[2];
    return p => op === '>' ? p > v : op === '>=' ? p >= v : op === '<' ? p < v : p <= v;
  }
  m = q.match(/^(\d+(?:\.\d+)?)\s*[-~]\s*(\d+(?:\.\d+)?)$/);
  if (m) { const [a,b]=[+m[1],+m[2]].sort((a,b)=>a-b); return p => p >= a && p <= b; }
  return null;
}
function filteredList() {
  const q = ui.q.trim().toLowerCase();
  const pt = priceTest(q);
  let list = state.items.filter(i => {
    if (ui.statusFilter && i.status !== ui.statusFilter) return false;
    if (ui.tags.size && !matchTag(i)) return false;
    if (!q) return true;
    if(q==='未分区')return !i.cid&&!inStash(i);
    if (pt) return pt(i.price || 0);
    return (cById(i.cid)?.name||'').toLowerCase().includes(q)||i.name.toLowerCase().includes(q) || (i.tags || []).some(t => t.toLowerCase().includes(q));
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
  if (!body||ui.view!=='list') return;
  const list = filteredList();
  const fk=JSON.stringify([ui.q,ui.statusFilter,[...ui.tags],ui.sort]);
  if(ui.filterKey!==fk){ui.limit=60;ui.filterKey=fk}
  const visible=new Set(list.map(i=>i.id));
  for(const id of ui.sel)if(!visible.has(id))ui.sel.delete(id);
  $('#summary').textContent='共 '+list.length+' 件 · '+(ui.statusFilter==='已出'?'回收 '+money0(list.reduce((n,i)=>n+(i.recovery??0),0)):'合计 '+money0(sumPrice(list)));
  $('#clearList').hidden=!(ui.q||ui.statusFilter||ui.tags.size);
  $('#btnCsv2').disabled=!list.length;
  const ck=$('#ckAll');
  if(ck){ck.checked=list.length>0&&ui.sel.size===list.length;ck.indeterminate=ui.sel.size>0&&!ck.checked;ck.disabled=!list.length;ck.title='全选筛选结果，包括未加载的物品'}

  const on = ui.tags.size > 0;
  const rowHtml = i => {
    const c = cById(i.cid);
    const hit = matchTag(i), sel = ui.sel.has(i.id);
    const badge = i.status && i.status !== '在用'
      ? `<em class="stat ${i.status === '想买' ? 's-buy' : i.status === '闲置' ? 's-idle' : 's-out'}">${i.status}</em>` : '';
    return `<div class="trow ${on ? (hit ? 'hit' : 'dim') : ''} ${sel ? 'sel' : ''}" data-iid="${i.id}">
      <span class="tico">${ui.batch ? `<input type="checkbox" class="ck" ${sel ? 'checked' : ''}>` : esc(i.icon)}</span>
      <span class="tname">${esc(i.name)}${badge}</span>
      <span class="tcid" style="--h:${c ? c.hue : 200}"><i></i>${esc(c ? c.name : (i.status === '想买' ? '想买' : i.status === '待处理' ? '待处理' : i.status === '已出' ? '已出' : '未归属'))}</span>
      <span class="tprice">${i.price ? money0(i.price) : '—'}</span>
      <span class="ttags">${(i.tags || []).map(t => `<em class="tt">${esc(t)}</em>`).join('')}</span>
      <span class="tact">${ui.batch ? '' : (i.status === '想买' ? `<button class="mini" aria-label="已买到" data-act="buy" title="已买到">✓</button>` : '') + (i.status === '待处理' ? `<button class="mini" aria-label="标记已出" data-act="out" title="标记已出">💴</button>` : '') + `<button class="mini" data-act="edit" aria-label="完整编辑">✎</button><button class="mini" data-act="del" aria-label="删除">✕</button>`}</span>
    </div>`;
  };
  const CHUNK = 60;
  body.innerHTML = list.slice(0, ui.limit).map(rowHtml).join('')
    || `<div style="padding:30px;text-align:center;color:var(--text-3);font-size:12.5px">没有匹配的物品</div>`;
  if (list.length > ui.limit) {
    let idx = ui.limit;
    const more = document.createElement('button');
    more.className = 'morebar';
    more.textContent = `还有 ${list.length - CHUNK} 件 · 点击加载`;
    more.onclick = () => {
      const next = list.slice(idx, idx + CHUNK);
      idx += CHUNK;ui.limit=idx;
      more.insertAdjacentHTML('beforebegin', next.map(rowHtml).join(''));
      bindRows();
      if (idx >= list.length) more.remove();
      else more.textContent = `还有 ${list.length - idx} 件 · 点击加载`;
    };
    body.appendChild(more);
  }

  bindRows();
  renderBatchBar();
}

function bindRows() {
  const byId=new Map(state.items.map(i=>[i.id,i]));
  $$('#listBody .trow').forEach(row => {
    if (row.dataset.bound) return;
    row.dataset.bound = '1';
    row.tabIndex=0;
    row.onkeydown=e=>{if(e.target===row&&['Enter',' '].includes(e.key)){e.preventDefault();row.click()}};

    const it = byId.get(row.dataset.iid);
    if (!it) return;
    row.onclick = ev => {
      if (ui.batch) {
        if (ui.sel.has(it.id)) ui.sel.delete(it.id); else ui.sel.add(it.id);
        renderListBody(); return;
      }
      const act = ev.target.closest('[data-act]');
      if(act?.dataset.act==='edit')return openItemModal(it);
      if (act && act.dataset.act === 'buy') { openQSheet(it, '在用'); return; }
      if (act && act.dataset.act === 'out') { openQSheet(it, '已出'); return; }
      if (act && act.dataset.act === 'del') {
        ask('删除物品', `「${it.name}」将被移除，可用 Ctrl / ⌘ + Z 撤销。`).then(ok => {
          if (!ok) return;
          state.items = state.items.filter(x => x.id !== it.id);
          save(); renderAll(); toast('已删除', '撤销', undo);
        });
        return;
      }
      openQSheet(it);
    };
  });
}

function renderBatchBar() {
  const old = $('#batchbar'); if (old) old.remove();
  if (!ui.batch||ui.view!=='list') return;
  const b = document.createElement('div');
  b.id = 'batchbar'; b.className = 'batchbar';
  if (!ui.sel.size) {
    const nAll = filteredList().length;
    b.innerHTML = `<span class="cnt">点行多选</span>
      <button data-b="all">全选 ${nAll} 件</button>
      <button data-b="zero">选 0 元物品</button>
      <button data-b="idle">选闲置满 180 天</button>
      <button data-b="exit">退出</button>`;
  } else {
    b.innerHTML = `<span class="cnt">已选 ${ui.sel.size} 项</span>
      <button data-b="move">移动到…</button>
      <button data-b="tag">打标签</button>
      <button data-b="status">改状态</button>
      <button data-b="del" class="danger">删除</button>
      <button data-b="exit">退出</button>`;
  }
  document.body.appendChild(b);
  b.onclick = ev => {
    const k = ev.target.closest('[data-b]')?.dataset.b;
    if (!k) return;
    const ids = Array.from(ui.sel);
    if (k === 'exit') { ui.batch = false; ui.sel.clear(); renderAll(); return; }
    if (k === 'all') { filteredList().forEach(i => ui.sel.add(i.id)); renderListBody(); return; }
    if (k === 'zero') { filteredList().filter(i => !i.price).forEach(i => ui.sel.add(i.id)); renderListBody(); return; }
    if (k === 'idle') {
      filteredList().filter(idle180).forEach(i=>ui.sel.add(i.id));
      if(!ui.sel.size)toast('没有已记录闲置满 180 天的物品');


      renderListBody(); return;
    }
    if (k === 'move') return openMoveModal(ids);
    if (k === 'tag') return openTagApplyModal(ids);
    if (k === 'status') return openStatusApplyModal(ids);
    if (k === 'del') {
      ask('批量删除', `选中 ${ids.length} 件物品将被移除，可用 Ctrl / ⌘ + Z 撤销。`).then(ok => {
        if (!ok) return;
        const drop=new Set(ids);state.items=state.items.filter(i=>!drop.has(i.id));
        ui.sel.clear(); save(); renderAll(); toast('已批量删除', '撤销', undo);
      });
    }
  };
}

/* =========================================================
   弹窗
   ========================================================= */
const overlay = $('#overlay'), modalBox = $('#modalBox');
function openModal(html){
  closePop();modalBox.innerHTML=html;modalBox.scrollTop=0;overlay.hidden=false;
  modalBox.setAttribute('role','dialog');modalBox.setAttribute('aria-modal','true');
  modalBox.setAttribute('aria-label',$('h3',modalBox)?.textContent||'物品详情');
  for(const el of $$('.app,.topbar,#bnav,#batchbar'))el.inert=true;
  modalBox.tabIndex=-1;modalBox.focus({preventScroll:true});
}
function closeModal(){
  if(askResolve){const cancel=askResolve;askResolve=null;return cancel(false)}
  const moved=$('#miList');
  overlay.hidden=true;modalBox.innerHTML='';
  for(const el of $$('.app,.topbar,#bnav,#batchbar'))el.inert=false;
  if(moved)renderAll();
}
let askResolve = null;
function ask(title, text, okLabel, danger) {
  return new Promise(res => {
    openModal(`<h3>${esc(title)}</h3>
      <p class="hint" style="margin-bottom:4px;line-height:1.6">${esc(text || '')}</p>
      <div class="modal-foot"><span class="sp"></span>
        <button class="btn" id="askNo">取消</button>
        <button class="btn ${danger === false ? 'btn--primary' : 'btn--danger'}" id="askYes">${esc(okLabel || '删除')}</button></div>`);
    const done = v => { if (askResolve) { askResolve = null; } closeModal(); res(v); };
    askResolve = done;
    $('#askNo').onclick = () => done(false);
    $('#askYes').onclick = () => done(true);
    $('#askNo')?.focus();
  });
}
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
    ask('删除区域', `「${c.name}」及其中 ${its.length} 件物品会一起删除，可用 Ctrl / ⌘ + Z 撤销。`).then(ok => {
      if (!ok) return;
      state.items=state.items.filter(i=>i.cid!==c.id||inStash(i));for(const i of state.items)if(i.cid===c.id)i.cid=null;
      state.containers = state.containers.filter(x => x.id !== c.id);
      ui.cid = null; ui.view = 'plan'; save(); closeModal(); renderAll();
    });
  };
  $('#mSave').onclick = () => {
    const name = $('#mName').value.trim() || '未命名区域';
    const w = clamp(+$('#mW').value || 100, 30, sp().w);
    const h = clamp(+$('#mH').value || 100, 30, sp().h);
    if (isNew) {

      const nc = { id: uid(), name, hue, x: data.x, y: data.y, w: Math.min(w, sp().w - data.x), h: Math.min(h, sp().h - data.y) };
      state.containers.push(nc);
      ui.cid = nc.id; ui.view = 'detail';
    } else {
      c.name = name; c.hue = hue; c.w = w; c.h = h;
      c.x = clamp(c.x, 0, sp().w - w); c.y = clamp(c.y, 0, sp().h - h);
    }
    save(); closeModal(); renderAll();
    if (isNew) toast('区域已创建，开始放东西吧');
  };
  setTimeout(() => $('#mName')?.focus(), 40);
}

function openItemModal(it, isNew, preset) {
  const fresh = !it;
  const d = it ? {...it,...preset} : Object.assign({ id: uid(), cid: null, name: '', price: 0, tags: [], icon: '📦', status: '在用', buyDate: '' }, preset || {});
  openModal(`
    <h3>${fresh ? '新增物品' : '编辑物品'}</h3>
    <div class="field"><label>名称</label><input id="mName" value="${esc(d.name)}" placeholder="输入物品名称"></div>
    <div class="grid2">
      <div class="field"><label>价格（元）</label><input id="mPrice" type="text" inputmode="decimal" value="${d.price || 0}"></div>
      <div class="field"><label>状态</label><select id="mStatus">${statuses.map(x => `<option ${d.status === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
    </div>
    <div class="grid2">
      <div class="field"><label>所属区域</label>
        <select id="mCid"><option value="">未分区</option>${state.containers.map(c => `<option value="${c.id}" ${c.id === d.cid ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
      </div>
      <div class="field"><label>购入日期</label><input id="mDate" type="date" value="${d.buyDate || ''}"></div>
    </div>
    ${saleField('m',d)}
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
  const statusChange=()=>{
    const stash=STASH.includes($('#mStatus').value);
    $('#mCid').disabled=stash;
    if(stash)$('#mCid').value='';
    $('#mSale').hidden=$('#mStatus').value!=='已出';
  };
  $('#mDate').max=dayText();$('#mStatus').onchange=statusChange;statusChange();
  let icon = d.icon;
  const perDay = () => {
    const dt = $('#mDate').value, pr = amount($('#mPrice').value);
    const box = $('#mPerDay');
    if (!dt || !pr) { box.textContent = ''; return; }
    const days = Math.max(1,elapsed(dt)+1);
    box.textContent = `已持有 ${days} 天 · 日均 ¥${(pr / days).toFixed(2)}`;
  };
  $('#mDate').oninput = perDay; $('#mPrice').oninput = perDay; perDay();
  $('#mIcon').onclick = e => openEmojiPicker(e.currentTarget, ic => { icon = ic; $('#mIcon').textContent = ic; });
  $('#mCancel').onclick = closeModal;
  $('#mDel').onclick = () => {
    ask('删除物品', `「${d.name}」将被移除，可用 Ctrl / ⌘ + Z 撤销。`).then(ok => {
      if (!ok) return;
      state.items = state.items.filter(x => x.id !== d.id);
      save(); closeModal(); renderAll(); toast('已删除', '撤销', undo);
    });
  };
  $('#mSave').onclick = () => {
    const name = $('#mName').value.trim();
    if (!name) return toast('先给物品起个名字');
    const cid = $('#mCid').value || null;
    const status=$('#mStatus').value, fields=readFields('m',status);if(!fields)return;

    const data = {
      name,
      ...fields,
      cid, status,
      buyDate: $('#mDate').value || '',
      tags: $('#mTags').value.split(/[\s,，]+/).filter(Boolean),
      icon
    };
    if(fresh){
      const added={id:uid(),...data};
      state.items.push(added);
      if(ui.view==='list'&&!filteredList().includes(added)){
        ui.q='';ui.tags.clear();ui.statusFilter='';ui.sel.clear();
      }
      if(ui.view==='list')ui.limit=Math.max(ui.limit||60,Math.ceil((filteredList().indexOf(added)+1)/60)*60);
    }
    else {  Object.assign(it, data); }
    save(); closeModal(); renderAll(); toast(fresh ? '已添加' : '已保存');
  };
  setTimeout(() => $('#mName')?.select(), 40);
}

/* ===== 从其他区域移入 ===== */
function openMoveInModal(c) {
  const pool = () => state.items.filter(i => i.cid !== c.id && i.status !== '已出');
  openModal(`<h3>移入「${esc(c.name)}」</h3>
    <div class="field"><input id="miQ" placeholder="搜索物品 / 标签"></div>
    <p class="hint" style="margin-bottom:10px">点一条即移入，可连续点；移入后状态变为「在用」。</p>
    <div class="ilist" id="miList" style="max-height:46vh;overflow:auto"></div>
    <div class="modal-foot"><span class="sp"></span><button class="btn" id="miClose">完成</button></div>`);

  const draw = () => {
    const q = ($('#miQ').value || '').trim().toLowerCase();
    const list = pool().filter(i => !q || i.name.toLowerCase().includes(q) || (i.tags || []).some(t => t.toLowerCase().includes(q)));
    $('#miList').innerHTML = list.map(i => {
      const cc = cById(i.cid);
      return `<div class="irow" data-mid="${i.id}">
        <span class="iico">${esc(i.icon)}</span>
        <span><b>${esc(i.name)}</b><em>${cc ? esc(cc.name) : '暂存区'}</em></span>
        <span class="iprice">${i.price ? money0(i.price) : '¥0'}</span><span class="iact">+</span></div>`;
    }).join('') || `<div class="hint" style="padding:14px">没有可移入的物品</div>`;
    $$('#miList .irow').forEach(row => row.onclick = () => {
      const it = state.items.find(x => x.id === row.dataset.mid);
      if (!it) return;
      if(row.dataset.done)return;
      it.cid = c.id; it.status = '在用';
      save(); row.style.opacity = '.35'; row.dataset.done = '1';
      toast(`「${it.name}」已移入`, '撤销', undo);
      lastTmSize = '';
    });
  };
  $('#miQ').oninput = draw;
  $('#miClose').onclick=closeModal;
  draw();
}

/* ===== 点方块 / 行的快速编辑 ===== */
function openQSheet(it, preset) {
  const statuses = ['在用', '闲置', '想买', '待处理', '已出'];
  let cid = (preset === '已出' || preset === '想买') ? null : (it.cid || null);
  let status = preset || it.status || '在用';
  const subLabel = () => {
    const c = cById(cid);
    const where = c ? c.name : (status === '想买' ? '想买清单' : status === '待处理' ? '待断舍离' : status === '已出' ? '已出' : '未归属');
    return where + ' · ' + status;
  };
  openModal(`
    <div class="qs-head"><span class="qs-ico">${esc(it.icon)}</span>
      <div><b>${esc(it.name)}</b><em id="qsSub">${esc(subLabel())}</em></div></div>
    <div class="grid2">
      <div class="field"><label>价格（元）</label><input id="qsPrice" type="text" inputmode="decimal" value="${it.price || 0}"></div>
      <div class="field"><label>购入日期</label><input id="qsDate" type="date" value="${it.buyDate || ''}"></div>
    </div>
    <div class="field"><label>状态</label><div class="seg" id="qsStatus">
      ${statuses.map(x => `<button data-s="${x}" class="${status === x ? 'on' : ''}">${x}</button>`).join('')}</div></div>
    ${saleField('qs',{...it,status})}
    <div class="field"><label>移动到</label><div class="qs-areas" id="qsAreas">
      ${state.containers.map(cc => `<button data-c="${cc.id}" style="--h:${cc.hue}" class="${cid === cc.id ? 'on' : ''}">${esc(cc.name)}</button>`).join('')}
      <button data-c="" class="${!cid ? 'on' : ''}">未分区</button></div></div>
    <div class="modal-foot">
      <button class="btn" id="qsMore">完整编辑</button>
      ${it.cid ? '<button class="btn" id="qsLocate">定位</button>' : ''}
      <span class="sp"></span>
      <button class="btn" id="qsClose">关闭</button>
      <button class="btn btn--primary" id="qsSave">保存</button>
    </div>`);
  const refresh = () => { const el = $('#qsSub'); if (el) el.textContent = subLabel(); };
  $$('#qsStatus button').forEach(b => b.onclick = () => {
    status = b.dataset.s;
    if(STASH.includes(status)){cid=null;$$('#qsAreas button').forEach(x=>x.classList.toggle('on',!x.dataset.c))}
    $('#qsSale').hidden=status!=='已出';
    $$('#qsStatus button').forEach(x => x.classList.toggle('on', x === b));
    refresh();
  });
  $$('#qsAreas button').forEach(b => b.onclick = () => {
    cid = b.dataset.c || null;
    if(cid&&status!=='闲置')status='在用';$('#qsSale').hidden=status!=='已出';

    $$('#qsStatus button').forEach(x => x.classList.toggle('on', x.dataset.s === status));
    $$('#qsAreas button').forEach(x => x.classList.toggle('on', x === b));
    refresh();
  });
  $('#qsClose').onclick = closeModal;
  const ql = $('#qsLocate');
  if (ql) ql.onclick = () => {
    const cc = cById(it.cid);
    closeModal();
    if (!cc) return;
    ui.view = 'plan'; ui.cid = cc.id; renderAll(); flyTo(cc);
    toast('已定位到 ' + cc.name);
  };
  $('#qsDate').max=dayText();
  $('#qsMore').onclick=()=>{
    const fields=readFields('qs',status);if(!fields)return;
    openItemModal(it,false,{...fields,status,cid});
  };
  $('#qsSave').onclick=()=>{
    const fields=readFields('qs',status);if(!fields)return;
    Object.assign(it,fields,{status,cid});
    save();closeModal();renderAll();toast('已保存','撤销',undo);
  };

  if(!matchMedia('(pointer: coarse)').matches)setTimeout(()=>$('#qsPrice')?.select(),40);
}

function openSmallList(list) {
  if (!list || !list.length) return;
  openModal(`<h3>太小没画出来的 ${list.length} 件</h3>
    <p class="hint" style="margin-bottom:10px">点一条即可快速改价 / 改状态 / 移动。</p>
    <div class="ilist" style="max-height:52vh;overflow:auto">
      ${list.slice().sort((a, b) => b.price - a.price).map(i => `<div class="irow" data-qid="${i.id}">
        <span class="iico">${esc(i.icon)}</span>
        <span><b>${esc(i.name)}</b><em>${(i.tags || []).map(t => '#' + esc(t)).join(' ') || '—'}</em></span>
        <span class="iprice">${i.price ? money0(i.price) : '¥0'}</span>
        <span class="iact"></span></div>`).join('')}
    </div>
    <div class="modal-foot"><span class="sp"></span><button class="btn" id="smClose">关闭</button></div>`);
  $$('#modalBox .irow[data-qid]').forEach(row => row.onclick = () => {
    const it = state.items.find(x => x.id === row.dataset.qid);
    if (it) { closeModal(); setTimeout(() => openQSheet(it), 60); }
  });
  $('#smClose').onclick = closeModal;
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
    <div class="field"><label>状态</label><select id="stSel">${statuses.map(x => `<option>${x}</option>`).join('')}</select></div>
    <p class="hint" style="margin-bottom:14px">选「想买 / 待处理 / 已出」会从空间图移出，进入暂存区。</p>
    <div class="modal-foot"><span class="sp"></span><button class="btn" id="stCancel">取消</button><button class="btn btn--primary" id="stGo">应用</button></div>`);
  $('#stCancel').onclick = closeModal;
  $('#stGo').onclick = () => {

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

    ids.forEach(id => {
      const it = state.items.find(x => x.id === id); if (!it) return;
      it.tags = mode === 'set' ? Array.from(new Set(tags)) : Array.from(new Set([...(it.tags || []), ...tags]));
    });
    ui.sel.clear(); ui.batch = false; save(); closeModal(); renderAll(); toast('标签已更新', '撤销', undo);
  };
  setTimeout(() => $('#tgIn')?.focus(), 40);
}

function openStats() {
  const owned = ownedItems();
  const total = sumPrice(owned);
  const year = new Date().getFullYear();
  const thisYear = state.items.filter(i => (i.buyDate || '').slice(0, 4) === String(year));
  const dated = owned.filter(i => i.buyDate);
  const idle = state.items.filter(i => i.status === '闲置');
  const idleLong=idle.filter(idle180);
  const wish = stashItems('想买'), pend = stashItems('待处理'), out = stashItems('已出');
  const avg = owned.length ? total / owned.length : 0;
  const top = owned.slice().sort((a, b) => b.price - a.price).slice(0, 5);
  const byArea = state.containers.map(c => ({ c, v: sumPrice(itemsOf(c.id)) })).sort((a, b) => b.v - a.v);
  const loose=owned.filter(i=>!i.cid);
  if(loose.length)byArea.push({c:{name:'未分区'},v:sumPrice(loose)});
  openModal(`<h3>数据概览</h3>
    <div class="statgrid">
      <div><b>${owned.length}</b><span>持有物品（件）</span></div>
      <div><b>${money0(total)}</b><span>持有总价</span></div>
      <div><b>${money0(avg)}</b><span>平均单价</span></div>
      <div><b>${dated.length}/${owned.length}</b><span>填了购入日期</span></div>
      <div><b>${thisYear.length} 件 · ${money0(sumPrice(thisYear))}</b><span>${year} 年购入</span></div>
      <div><b>${idleLong.length} 件</b><span>闲置满 180 天</span></div>
      <div><b>${wish.length} 件 · ${money0(sumPrice(wish))}</b><span>想买（预估）</span></div>
      <div><b>${out.length} 件 · ${money0(out.reduce((a,i)=>a+(i.recovery??0),0))}</b><span>已出（实际回收）</span></div>
    </div>
    <div class="field"><label>最贵 5 件</label>
      <div class="hint" style="line-height:1.9">${top.map((i, k) => `${k + 1}. ${esc(i.name)} — ${money0(i.price)}`).join('<br>') || '—'}</div>
    </div>
    <div class="field"><label>区域占比</label>
      <div class="hint" style="line-height:1.9">${byArea.map(a => `${esc(a.c.name)} — ${money0(a.v)}（${total ? Math.round(a.v / total * 100) : 0}%）`).join('<br>') || '—'}</div>
    </div>
    <p class="hint">待处理 ${pend.length} 件 · 闲置起始日未知 ${idle.filter(i=>!i.idleSince).length} 件 · 未填回收金额 ${out.filter(i=>i.recovery==null).length} 件</p>
    <div class="modal-foot"><span class="sp"></span><button class="btn" id="stClose">关闭</button></div>`);
  $('#stClose').onclick = closeModal;
}

/* ===== 画布尺寸 ===== */
function openSpaceModal() {
  openModal(`<h3>画布尺寸</h3>
    <p class="hint" style="margin-bottom:12px">当前 ${(sp().w / 100).toFixed(2)} × ${(sp().h / 100).toFixed(2)} m。放大后原有区域位置不变，可以直接往外画。</p>
    <div class="grid2">
      <div class="field"><label>宽（米）</label><input id="spW" type="text" inputmode="decimal" value="${(sp().w / 100).toFixed(2)}"></div>
      <div class="field"><label>高（米）</label><input id="spH" type="text" inputmode="decimal" value="${(sp().h / 100).toFixed(2)}"></div>
    </div>
    <p class="hint" style="margin-bottom:12px">缩小时超出边界的区域会被裁到边界内。</p>
    <div class="modal-foot"><span class="sp"></span><button class="btn" id="spCancel">取消</button><button class="btn btn--primary" id="spSave">保存</button></div>`);
  $('#spCancel').onclick = closeModal;
  $('#spSave').onclick = () => {
    const w=Math.round(Number($('#spW').value)*100);
    const h=Math.round(Number($('#spH').value)*100);
    if(![w,h].every(x=>x>=300&&x<=3000))return toast('宽和高都应在 3 至 30 米之间');

    state.space = { w, h };
    state.containers.forEach(c => {
      c.w = Math.min(c.w, w); c.h = Math.min(c.h, h);
      c.x = clamp(c.x, 0, w - c.w); c.y = clamp(c.y, 0, h - c.h);
    });
    save(); closeModal(); renderAll(); toast(`画布已改为 ${(w / 100).toFixed(1)} × ${(h / 100).toFixed(1)} m`, '撤销', undo);
  };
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
    const map2 = Object.create(null);
    let changed = false;
    $$('#tmList input').forEach(inp => {
      const o = inp.dataset.old.trim(), v = inp.value.trim();
      if (o && v !== o) { map2[o] = v; changed = true; }
    });
    if (!changed) { closeModal(); return toast('没有改动'); }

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
    app: '物品空间', version: 3, exportedAt: new Date().toISOString(),
    space: sp(), meta: state.meta || {}, containers: state.containers, items: state.items
  };
  download(`物品空间-${stamp()}.json`, JSON.stringify(payload, null, 2), 'application/json');
  toast('JSON 已导出');
}

function exportCSV(selection) {
  const scope=Array.isArray(selection)?selection:state.items;
  const rows=[['区域','物品','价格','状态','购入日期','标签','图标','区域x','区域y','区域宽cm','区域高cm','闲置开始','实际回收金额']];
  for(const i of scope){
    const c=inStash(i)?null:cById(i.cid);
    rows.push([c?.name||(inStash(i)?i.status:'未分区'),i.name,i.price,i.status,i.buyDate,i.tags.join(' '),i.icon,c?.x,c?.y,c?.w,c?.h,i.idleSince,i.recovery]);
  }
  const cell=v=>{
    let t=String(v??'');
    if(typeof v==='string'&&/^\s*[=+\-@]/.test(t))t="'"+t;
    return '"'+t.replaceAll('"','""')+'"';
  };
  download(`物品清单-${stamp()}.csv`,'\ufeff'+rows.map(row=>row.map(cell).join(',')).join('\r\n'),'text/csv;charset=utf-8');
  toast(`已导出 ${scope.length} 件`);
}

function mergePlan(d){
  const result=structuredClone(state);
  const mapping=new Map(),claimed=new Set(),used=new Set(),changed=[];
  let addC=0,updC=0,addI=0,updI=0;
  for(const c of d.containers){
    const local=state.containers.find(x=>x.id===c.id)||state.containers.find(x=>x.name===c.name&&!claimed.has(x.id)&&!d.containers.some(other=>other.id===x.id));
    mapping.set(c.id,local?.id||c.id);
    if(local){
      claimed.add(local.id);
      Object.assign(result.containers.find(x=>x.id===local.id),c,{id:local.id});updC++;
    }else{result.containers.push({...c});addC++}
  }
  const incomingIds=new Set(d.items.map(i=>i.id));
  for(const i of d.items){
    const cid=mapping.get(i.cid)||null;
    const local=state.items.find(x=>x.id===i.id)||state.items.find(x=>!used.has(x.id)&&!incomingIds.has(x.id)&&x.name===i.name&&x.price===i.price&&x.cid===cid&&x.status===i.status&&x.buyDate===i.buyDate);
    if(!local){result.items.push({...i,cid});addI++;continue}
    used.add(local.id);updI++;
    const item={...i,id:local.id,cid,tags:tagSet([...local.tags,...i.tags])};
    const diff=Object.entries({name:'名称',price:'价格',status:'状态',buyDate:'日期',tags:'标签',cid:'区域',recovery:'回收金额',idleSince:'闲置开始',icon:'图标'}).filter(([k])=>JSON.stringify(local[k])!==JSON.stringify(item[k])).map(([k,s])=>s);
    if(diff.length)changed.push({name:i.name,f:diff.join('、')});
    result.items[result.items.findIndex(x=>x.id===local.id)]=item;
  }
  result.space={w:Math.max(sp().w,d.space.w),h:Math.max(sp().h,d.space.h)};
  return {result,addC,updC,addI,updI,changed};
}
function mergeData(d) {
  const merged=mergePlan(d);
  applyData(merged.result);
  return merged;
}
function previewMerge(d){return mergePlan(d)}

function chooseImport(d, src) {
  try{d=normalizeData(d)}catch{return toast('清单格式有误，未导入')}
  const pv = previewMerge(d);
  const list = pv.changed.slice(0, 6);
  openModal(`<h3>导入数据</h3>
    <p class="hint" style="margin-bottom:10px">来源：${esc(src)} · ${d.items.length} 件 / ${d.containers.length} 个区域（本机 ${state.items.length} 件）</p>
    <div class="imstat">
      <span><b>${pv.addI}</b>件新增</span>
      <span><b>${pv.updI}</b>件更新</span>
      <span><b>${pv.changed.length}</b>件内容有差异</span>
    </div>
    ${list.length ? `<div class="imchg">${list.map(c => `<div><b>${esc(c.name)}</b><em>${esc(c.f)}</em></div>`).join('')}${pv.changed.length > list.length ? `<div class="hint">还有 ${pv.changed.length - list.length} 项…</div>` : ''}</div>` : ''}
    <div class="imopt">
      <button data-m="merge"><b>合并（推荐）</b><span>现有物品保留，来源里新增的补进来；同一件物品以来源为准，标签取并集。</span></button>
      <button data-m="replace"><b>覆盖</b><span>这份清单将替换云端数据，所有设备都会同步更新。</span></button>
    </div>
    <div class="modal-foot"><span class="sp"></span><button class="btn" id="imCancel">取消</button></div>`);
  $('#imCancel').onclick = closeModal;
  $$('.imopt [data-m]').forEach(b => b.onclick = () => {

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
    <button data-a="sync-out">复制同步码（移动端 ⇄ 电脑）</button>
    <button data-a="sync-in">粘贴同步码导入</button>
    <button data-a="share">复制带数据的分享链接</button>
    <hr>
    <button data-a="newitem">+ 新增物品</button>
    <button data-a="stats">数据概览（时间 / 回收）</button>
    <button data-a="space">画布尺寸…</button>
    <button data-a="tags">标签管理（改名 / 合并）</button>
    <hr>
    <button data-a="json">导出 JSON 备份</button>
    <button data-a="csv">导出全部 CSV</button>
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
    if (a === 'stats') openStats();
    if (a === 'space') openSpaceModal();
    if (a === 'tags') openTagMgr();
    if (a === 'sync-in') openSyncIn();
    if (a === 'sync-out') {
      toast('正在生成同步码…');
      const code = await packData();
      if (await copyText(code)) toast(`同步码已复制（${code.length} 字符），到另一端选「粘贴同步码导入」`);
      else codeModal('同步码', code, '长按或全选下方文本复制，到另一端「粘贴同步码导入」。');
    }
    if(a==='share'&&confirm('链接含整份清单，获得链接的人可读取内容。确认复制？')) {
      const code = await packData();
      const url = location.href.split('#')[0] + '#s=' + encodeURIComponent(code);
      if (await copyText(url)) toast('带数据的链接已复制，另一台打开会自动提示导入');
      else codeModal('分享链接', url, '复制后在另一台设备浏览器打开，会提示导入这份数据。');
    }
    if(a==='exit')disconnect();
    if (a === 'clear') {
      ask('清空全部数据', '所有设备的清单都将清空，请先导出备份。','确认清空').then(ok => {
        if (!ok) return;
         state = { space: { ...sp() }, containers: [], items: [], meta: state.meta };
        save(); ui.cid = null; ui.view = 'plan'; renderAll(); toast('已清空', '撤销', undo);
      });
    }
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
  const json = JSON.stringify({ v: 4, space:sp(), containers: state.containers, items: state.items });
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
  const source=String(raw).trim();if(source.startsWith('{'))return JSON.parse(source);const code=source.replace(/\s/g,'');
  if (!code) throw new Error('empty');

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
  state=normalizeData(d);ui.tags.clear();ui.q='';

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
    } catch (e) {
      const msg = /empty/.test(e.message) ? '还没粘贴内容'
        : /bad/.test(e.message) ? '数据格式不对，请确认是「物品空间」的同步码'
          : '识别失败：可能只复制了一部分。请重新「复制同步码」（自动全选），或用 JSON 备份导入';
      toast(msg);
    }
  };
  setTimeout(() => $('#syncIn')?.focus(), 50);
}

function toggleTag(t) {
  ui.sel.clear();
  if (ui.tags.has(t)) ui.tags.delete(t); else ui.tags.add(t);
  renderAll();
}
$('#clist').addEventListener('click', e => {
  const b = e.target.closest('.citem');
  if (!b) return;
  setSheet(false); ui.cid = b.dataset.cid; ui.view = 'detail'; renderAll();
});
$('#taglist').addEventListener('click', e => {
  const b = e.target.closest('[data-tag]');
  if (b) toggleTag(b.dataset.tag);
});
$('#stashlist').addEventListener('click', e => {
  const b = e.target.closest('[data-stash]');
  if (!b) return;
  ui.q='';ui.tags.clear();ui.statusFilter = b.dataset.stash; ui.view = 'list';
  ui.batch = false; ui.sel.clear(); setSheet(false); renderAll();
});
$('#btnTagMgr').onclick = openTagMgr;
document.addEventListener('click', e => {
  if (e.target.id === 'clearTags') { ui.sel.clear();ui.tags.clear(); renderAll(); }
  if (e.target.id === 'tagMore') { ui.tagMore = !ui.tagMore; renderRail(); }
  if (e.target.id === 'tagMoreList') { ui.tagMoreList = !ui.tagMoreList; renderAll(); }
});
$('#tabPlan').onclick = () => { ui.view = 'plan'; renderAll(); };
$('#tabList').onclick = () => { ui.statusFilter = ''; ui.view = 'list'; renderAll(); };
$('#btnAddArea').onclick = () => {
  // 放在空白处：找一块没被占用的位置
  const w = 240, h = 180;
  let spot = { x: 30, y: 30 };
  for (let y = 20; y < sp().h - h; y += 20) {
    for (let x = 20; x < sp().w - w; x += 20) {
      const hit = state.containers.some(c => !(x + w < c.x || x > c.x + c.w || y + h < c.y || y > c.y + c.h));
      if (!hit) { spot = { x, y }; y = sp().h; break; }
    }
  }
  openContainerModal(null, { ...spot, w, h });
};
const THEME_KEY = 'inventory.theme2';
function themePref() {
  try { return localStorage.getItem(THEME_KEY) || 'auto'; } catch (e) { return 'auto'; }
}
function applyTheme() {
  const pref = themePref();
  const dark = pref === 'auto' ? matchMedia('(prefers-color-scheme: dark)').matches : pref === 'dark';
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const btn = $('#btnTheme');
  if (btn) {
    btn.textContent = pref === 'auto' ? '◐' : pref === 'dark' ? '☾' : '☀';
    btn.title = pref === 'auto' ? '跟随系统（点击切换）' : pref === 'dark' ? '深色（点击切换）' : '浅色（点击切换）';
  }
  lastTmSize = '';
}
$('#btnTheme').onclick = () => {
  const order = ['auto', 'dark', 'light'];
  const next = order[(order.indexOf(themePref()) + 1) % order.length];
  try { localStorage.setItem(THEME_KEY, next); } catch (e) { }
  applyTheme(); renderAll();
  toast(next === 'auto' ? '跟随系统' : next === 'dark' ? '深色模式' : '浅色模式');
};
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (themePref() === 'auto') { applyTheme(); renderAll(); } });
applyTheme();

/* =========================================================
   主渲染
   ========================================================= */
function renderAll() {
  if(!state)return;
  if(ui.view==='detail'&&!cById(ui.cid)){ui.view='plan';ui.cid=null}
  if(ui.view!=='list'){ui.batch=false;ui.sel.clear();$('#batchbar')?.remove()}
  if(ui.view!==ui.lastView){$('.stage').scrollTop=0;ui.lastView=ui.view}
  for(const t of ui.tags)if(!state.items.some(i=>i.tags.includes(t)))ui.tags.delete(t);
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
  if(k==='list'&&ui.view!=='list')ui.statusFilter=''; ui.view = k; renderAll();
});
document.addEventListener('click', e => {
  if (!sheetOpen()) return;
  if (e.target.closest('.rail')) return;
  if (e.target.closest('#bnav')) return;
  setSheet(false);
});

$('#saveExport').onclick=exportJSON;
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
