const actions = {create:'新增计划',plan:'修改计划',redeem:'登记已赎回',receive:'登记已到账',buy:'登记已买入南方'};
let rotationBook;
let bookCurrent=false;

function fundsInBook() {
  if (!rotationBook) return null;
  return rotationBook.batches.reduce((sum,b)=>({
    received:sum.received+b.received, bought:sum.bought+b.bought
  }),{received:0,bought:0});
}

function batchState(b) {
  if (!b.redeemed) return '计划中';
  if (!b.received) return '已赎回 · 待到账';
  if (!b.bought) return '已到账 · 待买入';
  return b.received===b.bought ? '已买入南方' : '已部分买入南方';
}

function bookOptions(batchNo) {
  if (!batchNo) return ['create'];
  const b=rotationBook.batches[batchNo-1];
  if (!b) return [];
  if (!b.redeemed) return ['plan','redeem'];
  const options=[];
  if (b.received<b.redeemed) options.push('receive');
  if (b.bought<b.received) options.push('buy');
  return options;
}

function updateEntryActions() {
  const form=el('batchForm');
  const options=bookOptions(Number(form.batch.value));
  form.actionType.replaceChildren(...options.map(value=>new Option(actions[value],value)));
  form.querySelector('button').disabled=!!pendingEntry || !bookCurrent || !options.length;
  updateAmountHint();
}

function updateAmountHint() {
  const form=el('batchForm'), b=rotationBook?.batches[Number(form.batch.value)-1];
  const action=form.actionType.value;
  const max=action==='buy' ? b.received-b.bought : action==='receive' ? b.redeemed-b.received : 99999999999;
  form.amount.max=(max/100).toFixed(2);
  el('amountHint').textContent=({create:'填写本批计划转入南方的金额。',plan:'赎回前可修改本批计划金额。',
    redeem:'填写平台确认的本批赎回总额。',receive:'填写本次实际到账净额，可分次登记。',
    buy:'填写本次用该批换仓款实际支付的金额，可分次登记。'})[action] || '本批已无可登记金额。';
}

function showBook(book) {
  const previous=rotationBook;
  bookCurrent=true;
  rotationBook=book;
  const form=el('batchForm');
  form.hidden=false;
  el('bookNote').textContent='每批按实际金额登记。先确认富国款项到账，再登记买入南方。';
  if (previous?.events.length===book.events.length) {
    form.querySelector('button').disabled=!!pendingEntry || !form.actionType.value;
    return;
  }
  const selected=form.batch.value;
  form.batch.replaceChildren(new Option('新增一批','0'),...book.batches.map((b,i)=>new Option('第 '+(i+1)+' 批 · '+batchState(b),String(i+1))));
  form.batch.value=selected && Number(selected)<=book.batches.length ? selected : '0';
  updateEntryActions();
  const list=el('batchList');
  list.replaceChildren();
  if (!book.batches.length) list.append(text('p','暂无批次，可在下方填写第一批计划金额。'));
  book.batches.forEach((b,i)=>{
    const card=document.createElement('section');
    card.append(text('strong','第 '+(i+1)+' 批 · '+batchState(b)),
      text('p','计划 '+money(b.planned)+'　已赎回 '+money(b.redeemed)),
      text('p','净到账 '+money(b.received)+'　已买入 '+money(b.bought)),
      text('p','本批可用 '+money(b.received-b.bought)));
    const details=document.createElement('details');
    details.append(text('summary','本批流水'));
    for (const e of book.events.filter(e=>e.batch===i+1)) details.append(text('p',displayTime(e.at)+'　'+actions[e.action]+'　'+money(e.cents)));
    card.append(details);
    list.append(card);
  });
}

async function loadBook() {
  try {
    const book=await snapshot('rotation-book.json');
    if (!Array.isArray(book.events) || !Array.isArray(book.batches)) throw Error();
    if (rotationBook && book.events.length<rotationBook.events.length) throw Error();
    showBook(book);
  } catch {
    bookCurrent=false;
    el('bookNote').textContent='换仓账本暂未同步，请点「立即刷新数据」重试。';
    el('batchForm').querySelector('button').disabled=true;
  }
}

const bookAPI='https://api.github.com/repos/qqbwww/dividend-rotation-watch/issues';
const tokenKey='dividend-watch:book-token';
const pendingKey='dividend-watch:pending-entry';
let bookToken='', pendingEntry=null, checking=false, sending=false;
try {
  bookToken=sessionStorage.getItem(tokenKey) || localStorage.getItem(tokenKey) || '';
  pendingEntry=JSON.parse(localStorage.getItem(pendingKey) || 'null');
} catch {}

function credentialsChanged() {
  el('authStatus').textContent=bookToken?'本机写入授权已设置':'首次登记 · 设置写入授权';
}
function rememberPending(value) {
  pendingEntry=value;
  try {
    if (value) localStorage.setItem(pendingKey,JSON.stringify(value));
    else localStorage.removeItem(pendingKey);
  } catch {}
  el('recheckBook').hidden=!value;
  el('batchForm').querySelector('[type=submit]').disabled=!!value || !bookCurrent || !el('batchForm').actionType.value;
}
async function githubJSON(url, token, body) {
  const options={method:body?'POST':'GET',cache:'no-store',redirect:'error',credentials:'omit',
    referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000),
    headers:{Accept:'application/vnd.github+json', Authorization:'Bearer '+token}};
  if (body) {
    options.headers['Content-Type']='application/json';
    options.body=JSON.stringify(body);
  }
  const response=await fetch(url,options);
  if (!response.ok) throw Object.assign(Error('GitHub 请求失败'),{status:response.status});
  return response.json();
}

async function connectBook() {
  const input=el('bookToken'), token=input.value.trim();
  if (!token.startsWith('github_pat_')) {
    el('authMessage').textContent='请填入仅用于此私有仓库的细粒度令牌。';
    return;
  }
  el('connectBook').disabled=true;
  try {
    const account=await githubJSON('https://api.github.com/user',token);
    if (account.login!=='qqbwww') throw Error('账号不匹配');
    await githubJSON(bookAPI+'?per_page=1',token);
    bookToken=token;
    localStorage.removeItem(tokenKey);
    sessionStorage.removeItem(tokenKey);
    (el('rememberBook').checked?localStorage:sessionStorage).setItem(tokenKey,token);
    input.value='';
    credentialsChanged();
    el('authMessage').textContent='已连接，可在下方保存登记。';
    el('bookAuth').open=false;
    if (pendingEntry) checkEntry();
  } catch {
    el('authMessage').textContent='连接失败。请检查网络、令牌有效期、账号和私有仓库权限。';
  } finally { el('connectBook').disabled=false; }
}

async function checkEntry() {
  if (!pendingEntry || checking || sending) return;
  checking=true;
  try {
    const p=pendingEntry;
    if (!p.issue && bookToken) {
      const url=new URL(bookAPI);
      url.search=new URLSearchParams({state:'all',creator:'qqbwww',per_page:'100',since:p.since});
      const matches=await githubJSON(url,bookToken);
      const found=matches.find(i=>i.body?.includes(p.id));
      if (found) rememberPending({...p,issue:found.number});
      else {
        el('entryHelp').textContent='尚未查到这笔请求。可重新核对，或重试同一笔登记。';
        el('recheckBook').textContent='重试同一笔登记';
        return;
      }
    }
    if (!pendingEntry.issue) {
      el('entryHelp').textContent='请连接本机写入授权，以核对上次提交。';
      return;
    }
    const issue=pendingEntry.issue;
    await loadBook();
    const saved=rotationBook?.events.find(e=>e.issue===issue || e.request_id===pendingEntry.id);
    if (saved) {
      rememberPending(null);
      const form=el('batchForm');
      form.batch.value=String(saved.batch);
      updateEntryActions();
      form.amount.value='';
      const batch=rotationBook.batches[saved.batch-1];
      el('entryHelp').textContent='已保存 · 第 '+saved.batch+' 批可用 '+money(batch.received-batch.bought)+'，本批流水已更新。';
      if (lastView) showFunding(lastView.funding,lastView.updated);
      return;
    }
    if (bookToken) {
      const comments=await githubJSON(bookAPI+'/'+issue+'/comments?per_page=30',bookToken);
      if (comments.some(c=>c.user.login==='github-actions[bot]' && c.body.startsWith('请先刷新观察台核对流水'))) {
        rememberPending(null);
        el('entryHelp').textContent='云端处理失败。请刷新并核对本批流水，再按最新余额登记。';
        return;
      }
    }
    el('entryHelp').textContent='云端已收到登记，正在等待账本回执…';
  } catch {
    el('entryHelp').textContent='回执暂未取得，已保留待核对记录。';
  } finally { checking=false; }
}

async function sendEntry() {
  if (sending || !bookToken || !pendingEntry) return;
  sending=true;
  const p=pendingEntry;
  try {
    const body='第 '+p.command.batch+' 批 · '+actions[p.command.action]+' · '+money(p.command.cents)+'\n登记编号 '+p.id+'\n\n'+JSON.stringify(p.command);
    const issue=await githubJSON(bookAPI,bookToken,{title:'富国换南方 · 资金登记',body});
    rememberPending({...p,issue:issue.number});
    el('entryHelp').textContent='云端已收到，正在同步余额和流水…';
  } catch (error) {
    if ([400,401,403,404,410,422].includes(error.status)) {
      rememberPending(null);
      el('bookAuth').open=true;
      el('entryHelp').textContent='提交被拒绝，请检查令牌有效期与 Issues 写权限。';
    } else {
      el('entryHelp').textContent='提交结果待核对，正在查询云端回执。';
    }
  } finally { sending=false; }
  checkEntry();
}

function submitEntry(event) {
  event.preventDefault();
  const form=event.currentTarget;
  if (pendingEntry || !bookCurrent || !form.reportValidity()) return;
  if (!bookToken) {
    el('bookAuth').open=true;
    el('bookToken').focus();
    el('entryHelp').textContent='首次保存需连接本机写入授权，已填写的金额会保留。';
    return;
  }
  const action=form.actionType.value;
  const id=crypto.randomUUID();
  const command={request_id:id,version:rotationBook.events.length,
    batch:action==='create'?rotationBook.batches.length+1:Number(form.batch.value),
    action,cents:Math.round(form.amount.valueAsNumber*100)};
  rememberPending({id,since:new Date(Date.now()-60000).toISOString(),command});
  el('entryHelp').textContent='正在提交…';
  sendEntry();
}

function initBookSave() {
  credentialsChanged();
  rememberPending(pendingEntry);
  el('connectBook').onclick=connectBook;
  el('forgetBook').onclick=()=>{
    bookToken='';
    localStorage.removeItem(tokenKey);
    sessionStorage.removeItem(tokenKey);
    el('bookToken').value='';
    credentialsChanged();
    el('authMessage').textContent='已清除本机授权。';
  };
  el('recheckBook').onclick=async()=>{
    if (sending || checking || !pendingEntry) return;
    if (!bookToken && !pendingEntry.issue) { el('bookAuth').open=true;return; }
    const retry=el('recheckBook').textContent==='重试同一笔登记';
    el('recheckBook').textContent='重新核对登记';
    await checkEntry();
    if (retry && pendingEntry && !pendingEntry.issue && el('recheckBook').textContent==='重试同一笔登记') sendEntry();
  };
  setInterval(()=>{if (!document.hidden && pendingEntry) checkEntry();},6500);
}
