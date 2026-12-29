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
async function snapshot() {
  const r=await fetch('snapshot.json?t='+Date.now(),{cache:'no-store',signal:AbortSignal.timeout(10000)});
  if(!r.ok) throw Error('云端快照暂时不可用，请稍后刷新。');
  const data=await r.json();
  const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(data.iv)},key,bytes(data.data));
  try{if(location.hash)localStorage.setItem('watch-access',location.hash.slice(1));}catch{}
  return JSON.parse(new TextDecoder().decode(plain));
}
function show(data) {
  el('rows').replaceChildren();
  for(const s of data.rows.filter(s=>s.target!==null)){
    const row=document.createElement('tr');
    const title=text('td',s.name);title.append(text('small',s.code.slice(2)));
    const price=text('td',s.price.toFixed(2));price.append(text('small',s.stamp.slice(5,16).replace('T',' ')));
    const gap=text('td',s.price<=s.target?'已达价':((1-s.target/s.price)*100).toFixed(1)+'%');
    if(s.price<=s.target)gap.className='hit';
    row.append(title,price,text('td',s.target.toFixed(2)),gap);el('rows').append(row);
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
  el('rotation').replaceChildren(text('p','南方目标 ETF　'+s.price.toFixed(3)+' 元 · '+s.stamp.slice(0,16).replace('T',' ')));
  if(r) el('rotation').append(text('p','云端参考价 ≤ '+r.trigger_price.toFixed(3)+' 元（行情日 '+r.quote_date+'，此前 120 日高点回撤 5%）'),
    text('p','截至 '+r.date+' 的近20日收益：富国 '+r.fg.toFixed(2)+'%，南方 '+r.south.toFixed(2)+'%。复核还需富国同期收益不低于南方。'));
  else el('rotation').append(text('p','本次换仓数据缺失，等待有效净值。'));
  const receipt = data.session;
  const checks = {stocks:'个股', tiers:'南方分档', rotation:'富国换南方'};
  el('sessionReceipt').textContent = receipt ? receipt.date + '　' + Object.entries(checks).map(([id, label]) => {
    const completed = receipt.completed[id];
    return label + ' ' + (completed ? completed.end.slice(11,19) + ' 完成' : receipt.failed?.[id] ? '未完成' : '待核实');
  }).join(' · ') : '暂无正式筛选回执。';
  el('historyNote').textContent=data.events.length?'仅列飞书接口已接受的策略提醒。':'从本页上线起，暂无已发送的策略提醒。';
  el('events').replaceChildren(...data.events.map(e=>{const n=text('li',e.message);n.prepend(text('small',e.at.slice(0,19).replace('T',' ')+'　'));return n;}));
  el('content').hidden=false;
}
async function refresh(){
  const btn=el('reload');btn.disabled=true;
  try{
    const data=await snapshot();show(data);
    let count=0;try {
      const resp=await fetch('https://qt.gtimg.cn/q='+data.rows.map(s=>s.code).join(',')+'&t='+Date.now(),{signal:AbortSignal.timeout(5500),referrerPolicy:'no-referrer'});
      if(!resp.ok)throw Error();
      const raw=new TextDecoder('gb18030').decode(await resp.arrayBuffer());
      for(const m of raw.matchAll(/v_(\w+)="([^"]*)"/g)){
        const s=data.rows.find(s=>s.code===m[1]), f=m[2].split('~');
        if(!s||f[2]!==s.code.slice(2)||!/^\d{14}$/.test(f[30])||!(Number(f[3])>0))continue;
        const stamp=f[30].replace(/(....)(..)(..)(..)(..)(..)/,'$1-$2-$3T$4:$5:$6+08:00');
        if(Date.parse(stamp)<Date.parse(s.stamp))continue;
        s.price=Number(f[3]);s.stamp=stamp;count++;
      }
      show(data);
    }catch{}
    el('status').textContent=(count===data.rows.length?'行情已刷新':count?'部分行情使用快照':'行情源暂不可用，显示云端快照')+' · 云端快照 '+data.updated.slice(0,16).replace('T',' ');
  }catch{el('status').textContent='无法加载或解密最新快照，请检查网络并从飞书专属入口重试。';}
  finally{btn.disabled=false;}
}
unlock().then(()=>{el('reload').hidden=false;el('reload').onclick=refresh;refresh();setInterval(()=>{if(!document.hidden&&!el('reload').disabled)refresh();},60000);}).catch(e=>el('status').textContent=e.message);
