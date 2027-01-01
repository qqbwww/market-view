const el = id => document.getElementById(id);
const text = (tag, value) => { const n=document.createElement(tag); n.textContent=value; return n; };
const bytes = value => Uint8Array.from(atob(value),c=>c.charCodeAt(0));
let key;
// Keep the access key in the URL fragment; browsers do not send it to the host.
async function unlock() {
  let hash=location.hash.slice(1);
  try { if(!hash)hash=localStorage.getItem('watch-access')||''; }catch{}
  if(!/^[0-9a-f]{64}$/.test(hash)) throw Error('请从飞书「红利观察台」群打开专属链接。');
  key=await crypto.subtle.importKey('raw',Uint8Array.from(hash.match(/../g),s=>parseInt(s,16)),{name:'AES-GCM'},false,['decrypt']);
}
async function snapshot(file='snapshot.json') {
  const r=await fetch(file+'?t='+Date.now(),{cache:'no-store',signal:AbortSignal.timeout(10000)});
  if(!r.ok) throw Error('云端快照暂时不可用，请稍后刷新。');
  const data=await r.json();
  const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(data.iv)},key,bytes(data.data));
  try{if(location.hash)localStorage.setItem('watch-access',location.hash.slice(1));}catch{}
  return JSON.parse(new TextDecoder().decode(plain));
}
const money = cents => (cents / 100).toLocaleString('zh-CN', {minimumFractionDigits:2, maximumFractionDigits:2}) + ' 元';
const displayTime = stamp => stamp.slice(0, 19).replace('T', ' ');
const checks = {rotation:'富国换南方', tiers:'南方分档', stocks:'个股'};

function showToday(data, instant = new Date()) {
  const china = new Date(instant.getTime() + 8 * 3600000);
  const day = china.toISOString().slice(0, 10);
  const minute = china.getUTCHours() * 60 + china.getUTCMinutes();
  const current = data.session?.date === day ? data.session : null;
  const done = Object.keys(checks).filter(id => current?.completed?.[id]).length;
  const messages = data.events.filter(e => e.at.slice(0, 10) === day).length;
  const hasQuote = data.rows.some(r => r.stamp.slice(0, 10) === day);
  const known = data.calendar?.date === day;
  const closed = [0,6].includes(china.getUTCDay()) || (known && !data.calendar.open);
  let title;
  if (done === 3) title = '3 项已完成 · ' + (messages ? '飞书已接受 ' + messages + ' 条提醒' : '无新提醒');
  else if (closed) title = '今日休市';
  else if (minute < 885) title = '等待 14:45 筛选';
  else if (minute < 895) title = '筛选窗口内 · 已收到 ' + done + '/3 项回执';
  else title = done ? '筛选回执不完整 · ' + done + '/3 项完成' : '缺少今日筛选回执';
  const heading = text('strong', title);
  if (!closed && minute >= 895 && done < 3) heading.className = 'warn';
  const panel = el('today');
  panel.replaceChildren(heading, text('p', day + ' · 北京时间'));
  if (!closed && !known && !hasQuote) panel.append(text('small','今日开市状态待核实，休市日无需筛选。'));
  if (!closed) {
    const list = document.createElement('ul');
    for (const [id, name] of Object.entries(checks)) {
      const item = current?.completed?.[id];
      const state = item ? item.end.slice(11,19) + ' 完成' : current?.failed?.[id] ? '未完成' : '暂无当日回执';
      list.append(text('li', name + '　' + state));
    }
    panel.append(list);
  }
  if (messages && done < 3) panel.append(text('p','今日飞书已接受 ' + messages + ' 条提醒。'));
  if (!current && data.session) panel.append(text('small','上次回执日期 ' + data.session.date));
}

function showRotation(r, quote, manual) {
  const panel = el('rotation');
  panel.replaceChildren(text('small','富国 100032 → 南方 008163 · 场内价格参考 515450'));
  if (manual) { showManualReview(panel,manual,quote); return; }
  if (!r || !quote) {
    panel.append(text('p','行情或同期净值缺失，暂无法复核。'));
    return;
  }
  const aligned = quote.stamp.slice(0,10) === r.quote_date;
  const target = r.trigger_price;
  const dd = Math.max(0, 100 * (1 - quote.price / (target / 0.95)));
  const spread = r.fg - r.south;
  const pricePass = dd + 1e-9 >= 5;
  const unmet = [];
  if (!pricePass) unmet.push('南方回撤不足 5%');
  if (spread < 0) unmet.push('富国同期收益落后');
  panel.append(text('p', !aligned ? '行情与云端基准跨日，等待基准更新' :
    unmet.length ? '待满足 · ' + unmet.join('、') : '两项均已达到，可复核本批费用及到账日'),
    text('p','目标 ETF 报 ' + quote.price.toFixed(3) + ' 元，回撤' + (aligned ? ' ' : '估算 ') + dd.toFixed(2) + '%。复核价 ≤ ' + target.toFixed(4) + ' 元，' +
      (pricePass ? '已达价。' : '还需下跌 ' + (quote.price-target).toFixed(4) + ' 元。')),
    text('small','报价 ' + displayTime(quote.stamp) + ' · 120 日高点基准对应行情日 ' + r.quote_date),
    text('p','近 20 个交易日收益：富国 ' + r.fg.toFixed(2) + '%，南方 ' + r.south.toFixed(2) + '%。富国' +
      (spread >= 0 ? '领先或持平，差值 ' : '还差 ') + Math.abs(spread).toFixed(2) + ' 个百分点。'),
    text('small','净值截至 ' + r.date + '。此卡按所示数据复核，正式筛选结果见今日回执。'));
}

function showFunding(f, updated) {
  const panel = el('funding');
  panel.replaceChildren();
  if (!f) {
    panel.append(text('p','资金分账待同步。'));
    return;
  }
  const cash = f.cash_remaining_cents;
  const available = fund => fund.received_cents - fund.spent_cents;
  const rotation=fundsInBook();
  const total = cash === null || !rotation || !bookCurrent ? null : cash + available(f.bond) + rotation.received-rotation.bought;
  panel.append(text('strong',total === null ? '可用总额待同步' : '已确认可用 ' + money(total)),
    text('p','备用现金 · 计划 ' + money(f.cash_plan_cents) + (cash === null ? '，余额待核实' : '，已用 ' + money(f.cash_plan_cents-cash) + '，剩余 ' + money(cash))),
    text('p','拟转债基 · 计划 ' + money(f.bond.planned_cents) + '，已登记到账 ' + money(f.bond.received_cents) + '，可用 ' + money(available(f.bond))),
    text('p', rotation ? '富国换仓款 · 已到账 '+money(rotation.received)+'，已买南方 '+money(rotation.bought)+'，可用 '+money(rotation.received-rotation.bought)+(bookCurrent?'':'（上次账本）') : '富国换仓款 · 等待账本'),
    text('small','富国持仓参考 ' + money(f.rotation.holding_cents) + '（' + f.rotation.holding_date + ' 截图）。可用额仅计已确认余额；现有分档提醒使用备用现金。账面快照 ' + displayTime(updated)));
}

function dividendRow(basis) {
  const row = document.createElement('tr');
  const cell = document.createElement('td');
  cell.colSpan = 4;
  cell.className = 'dividend-basis';
  row.append(cell);
  if (!basis) {
    cell.textContent = '分红依据待同步';
    return row;
  }
  cell.append(text('strong', basis.year + ' 年度 · 每股含税现金分红 ' + basis.amount + ' 元'),
    text('p', '目标股息率 ' + basis.yield_pct + '%　·　' + basis.amount + ' ÷ ' + basis.yield_pct + '% → ' + basis.price + ' 元'));
  if (basis.plan) {
    const p = basis.plan;
    const flag = text('p', '待复核 · ' + p.period + ' 报告期 · ' + p.stage +
      (p.amount === null ? '，每股金额待披露' : '，本期每股 ' + p.amount + ' 元') +
      (p.notice ? '（公告 ' + p.notice + '）' : ''));
    flag.className = 'warn';
    cell.append(flag);
  }
  cell.append(text('small', (basis.unavailable ? '本次查询失败' : basis.plan ? '新方案尚未纳入复核价' : '本次查询未见新方案') +
    (basis.checked ? ' · 上次查得数据 ' + displayTime(basis.checked) : '')));
  const sources = [[basis.source, basis.interim_source ? '末期公告' : '基准公告'],[basis.interim_source,'中期公告'],[basis.plan_url,'分红记录']];
  for (const [url, label] of sources) {
    if (!url) continue;
    const link = text('a',label);
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    cell.append(link);
  }
  return row;
}

let decisions=[];
function renderDecision() {
  const row=decisions.find(item=>item.day===el('decisionDay').value);
  const panel=el('decisionRecord');
  panel.replaceChildren();
  if (!row) { panel.append(text('p','暂无尾盘判断记录。')); return; }
  const titles={accepted:'两项达标 · 飞书已接受',below:'筛选完成 · 条件未同时达到',
    missed:'错过窗口 · 未取得本轮判断',unavailable:'窗口截止 · 缺少有效数据',
    unconfirmed:'曾触发 · 飞书未确认接收'};
  panel.append(text('strong',titles[row.status]),text('p','云端记录时间 '+displayTime(row.at)+'（北京时间）'));
  const r=row.result;
  if (r) {
    panel.append(text('p','南方回撤 '+r.drawdown.toFixed(2)+'%（目标 ≥ 5%） · ETF '+r.price.toFixed(3)+' 元，前 120 日高点 '+r.peak.toFixed(3)+' 元。'),
      text('small','报价 '+displayTime(r.quote_time)),
      text('p','近 20 日富国 '+r.fg.toFixed(2)+'%，南方 '+r.south.toFixed(2)+'%。富国减南方 '+(r.spread>=0?'+':'')+r.spread.toFixed(2)+' 个百分点（目标 ≥ 0）。'),
      text('small','共同净值日 '+r.date+' · 富国 '+r.nav.toFixed(4)+' 元 / 南方 '+r.south_nav.toFixed(4)+' 元'));
  }
  if (/^\d+$/.test(row.run)) {
    const link=text('a','查看该次云端运行');
    link.href='https://github.com/qqbwww/dividend-rotation-watch/actions/runs/'+row.run;
    link.target='_blank';link.rel='noopener noreferrer';
    const line=document.createElement('p');
    line.append(link);panel.append(line);
  }
}
function showDecisions(items) {
  const selected=el('decisionDay'), previous=selected.value, latest=decisions[0]?.day;
  decisions=items || [];
  selected.replaceChildren(...decisions.map(d=>new Option(d.day,d.day)));
  if (previous!==latest && decisions.some(d=>d.day===previous)) selected.value=previous;
  selected.disabled=!decisions.length;
  renderDecision();
}
el('decisionDay').onchange=renderDecision;

function show(data) {
  el('rows').replaceChildren();
  for(const s of data.rows.filter(s=>s.target!==null)){
    const row=document.createElement('tr');
    const title=text('td',s.name);title.append(text('small',s.code.slice(2)));
    const price=text('td',s.price.toFixed(2));price.append(text('small',s.stamp.slice(5,16).replace('T',' ')));
    const gap=text('td',s.price<=s.target?'已达价':((1-s.target/s.price)*100).toFixed(1)+'%');
    if(s.price<=s.target)gap.className='hit';
    row.append(title,price,text('td',s.target.toFixed(2)),gap);el('rows').append(row, dividendRow(data.dividends?.[s.code]));
  }
  const r=data.rotation, s=data.rows.find(s=>s.code==='sh515450');
  const panel=el('tiers'), plan=data.south;
  panel.replaceChildren();
  if(plan){
    const dd=Math.max(0,100*(1-s.price/plan.peak));
    panel.append(text('strong','当前回撤 '+dd.toFixed(2)+'%'),text('p','剩余现金预算 '+plan.cash.toLocaleString('zh-CN',{minimumFractionDigits:2})+' 元'));
    const reached=plan.levels.filter(x=>s.price<=x.price);
    const next=plan.levels.find(x=>x.percent>Math.max(plan.notified,...reached.map(y=>y.percent)));
    if(reached.length)panel.append(text('p','当前报价已达 '+reached[reached.length-1].percent+'% 档'));
    panel.append(text('p',plan.cash===0?'本轮现金已用完':next?'下一档 '+next.percent+'% · '+next.price.toFixed(3)+' 元 · 参考金额 '+Math.min(plan.cash,next.amount).toLocaleString('zh-CN')+' 元':'本轮已达最深档'),
      text('small','120 日高点 '+plan.peak.toFixed(3)+' 元（按 '+plan.date+' 行情日计算）；目标 ETF 报价 '+s.stamp.slice(5,16).replace('T',' ')+'。仅本地确认实际买入后扣款。'));
    if(s.stamp.slice(0,10)!==plan.date)panel.append(text('small',' 新交易日基准待云端更新，当前为估算。'));
  }else panel.append(text('p','等待有效回撤及预算快照。'));
  showToday(data);
  showDecisions(data.rotation_history);
  showRotation(r,s,data.manualReview);
  showFunding(data.funding,data.updated);
  el('historyNote').textContent=data.events.length?'仅列飞书接口已接受的策略提醒。':'从本页上线起，暂无已发送的策略提醒。';
  el('events').replaceChildren(...data.events.map(e=>{const n=text('li',e.message);n.prepend(text('small',e.at.slice(0,19).replace('T',' ')+'　'));return n;}));
  el('content').hidden=false;
}
let lastView;

function keepNewer(data, previous) {
  if (!previous) return;
  if (previous.manualReview && (!data.rotation || previous.manualReview.checked>=data.updated)) data.manualReview=previous.manualReview;
  for (const row of data.rows) {
    const old = previous.rows.find(item => item.code === row.code);
    if (old && old.stamp > row.stamp) Object.assign(row, {price:old.price, stamp:old.stamp});
    const basis = data.dividends?.[row.code], prior = previous.dividends?.[row.code];
    if (basis && prior && basis.year === prior.year && basis.amount === prior.amount && prior.checked > (basis.checked || '')) {
      basis.checked = prior.checked;
      basis.plan = prior.plan;
    }
  }
}

const requestOptions = () => ({cache:'no-store', credentials:'omit', referrerPolicy:'no-referrer', signal:AbortSignal.timeout(8000)});
const chinaStamp = () => new Date(Date.now()+8*3600000).toISOString().slice(0,19)+'+08:00';

async function pullQuotes(data) {
  const resp = await fetch('https://qt.gtimg.cn/q='+data.rows.map(s=>s.code).join(',')+'&t='+Date.now(), requestOptions());
  if (!resp.ok) throw Error();
  const raw = new TextDecoder('gb18030').decode(await resp.arrayBuffer());
  const received = new Set();
  for (const match of raw.matchAll(/v_(\w+)="([^"]*)"/g)) {
    const row = data.rows.find(s=>s.code===match[1]), fields=match[2].split('~');
    const price = Number(fields[3]);
    if (!row || fields[2]!==row.code.slice(2) || !/^\d{14}$/.test(fields[30]) || !Number.isFinite(price) || price<=0) continue;
    const stamp = fields[30].replace(/(....)(..)(..)(..)(..)(..)/,'$1-$2-$3T$4:$5:$6+08:00');
    if (!Number.isFinite(Date.parse(stamp)) || Date.parse(stamp)>Date.now()+90000 || stamp<row.stamp) continue;
    Object.assign(row,{price,stamp,previousClose:Number(fields[4])});
    received.add(row.code);
  }
  return received;
}

async function pullDividends(data) {
  const bases = Object.entries(data.dividends || {});
  if (!bases.length) return 0;
  const symbols = bases.map(([symbol])=>'"'+symbol.slice(2)+'"').join(',');
  const year = Math.min(...bases.map(([,b])=>b.year));
  const params = new URLSearchParams({reportName:'RPT_SHAREBONUS_DET',
    columns:'SECURITY_CODE,REPORT_DATE,PRETAX_BONUS_RMB,ASSIGN_PROGRESS,NOTICE_DATE,PLAN_NOTICE_DATE',
    filter:'(SECURITY_CODE in ('+symbols+'))(REPORT_DATE>=\''+year+'-01-01\')',pageSize:'500',_t:String(Date.now())});
  const response = await fetch('https://datacenter-web.eastmoney.com/api/data/v1/get?'+params,requestOptions());
  if (!response.ok) throw Error();
  const {result} = await response.json();
  if (!Array.isArray(result?.data) || Number(result.pages)!==1) throw Error();
  let count = 0;
  for (const [symbol,basis] of bases) {
    const records = result.data.filter(r=>r.SECURITY_CODE===symbol.slice(2));
    const annual = records.filter(r=>Number(r.REPORT_DATE.slice(0,4))===basis.year);
    if (!annual.some(r=>r.REPORT_DATE.slice(5,10)==='12-31')) continue;
    const revised = Math.abs(annual.reduce((sum,r)=>sum+Number(r.PRETAX_BONUS_RMB || 0)/10,0)-Number(basis.amount))>1e-8;
    const plans = records.filter(r=>Number(r.REPORT_DATE.slice(0,4))>basis.year || (revised && annual.includes(r)));
    const order = p=>p.period+' '+p.notice;
    for (const r of plans) {
      const plan = {period:r.REPORT_DATE.slice(0,10),stage:r.ASSIGN_PROGRESS,
        notice:(r.NOTICE_DATE || r.PLAN_NOTICE_DATE || '').slice(0,10),
        amount:r.PRETAX_BONUS_RMB==null ? null : String(Number((Number(r.PRETAX_BONUS_RMB)/10).toFixed(8)))};
      if (!basis.plan || order(plan)>=order(basis.plan)) basis.plan=plan;
    }
    basis.checked=chinaStamp();
    basis.unavailable=false;
    count++;
  }
  return count;
}

async function refresh(manual=false) {
  const btn=el('reload');
  if (btn.disabled) return;
  btn.disabled=true;
  btn.textContent='刷新中…';
  const status=el('status');
  status.textContent='正在读取云端快照和行情…';
  try {
    let data, snapshotOK=true;
    try {
      [data]=await Promise.all([snapshot(),loadBook()]);
      keepNewer(data,lastView);
    } catch {
      if (!lastView) throw Error();
      data=lastView;
      snapshotOK=false;
    }
    show(data);
    const quoteRequest=pullQuotes(data);
    const [quotes,plans,review]=await Promise.allSettled([quoteRequest,manual ? pullDividends(data) : null,
      manual ? manualReview(data,quoteRequest) : null]);
    if (manual) data.manualReview=review.value || {checked:chinaStamp()};
    lastView=data;
    show(data);
    const counts = ['行情 '+(quotes.value?.size || 0)+'/'+data.rows.length];
    if (manual) counts.push('分红记录 '+(plans.value || 0)+'/'+Object.keys(data.dividends || {}).length);
    if (manual) counts.push('基金净值 '+[data.manualReview.fg,data.manualReview.south].filter(Boolean).length+'/2');
    status.textContent='北京时间 '+chinaStamp().slice(11,19)+' 查询完成 · '+counts.join('，')+
      ' 项取得数据。未取到的项目沿用上次数据。账本及筛选记录来自'+
      (snapshotOK?'云端快照 ':'上次快照 ')+displayTime(data.updated)+'。';
  } catch {
    status.textContent='快照加载失败，请从飞书专属入口打开后重试。';
  } finally {
    btn.disabled=false;
    btn.textContent='立即刷新数据';
  }
}
el('batchForm').batch.onchange=updateEntryActions;
el('batchForm').actionType.onchange=updateAmountHint;
el('batchForm').onsubmit=submitEntry;
const estimate = el('estimate');
estimate.onsubmit = event => event.preventDefault();
estimate.oninput = () => {
  const [gross,fee,entry] = ['gross','fee','entry'].map(name => Math.round(100 * estimate.elements[name].valueAsNumber));
  el('net').textContent = estimate.checkValidity() && gross > fee + entry
    ? '预计转入净额 ' + money(gross-fee-entry) : '请核对本批金额与费用。';
};
unlock().then(()=>{initBookSave();el('reload').hidden=false;el('reload').onclick=()=>refresh(true);refresh();setInterval(()=>{if(!document.hidden&&!el('reload').disabled)refresh();},60000);}).catch(e=>el('status').textContent=e.message);
