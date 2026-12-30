// Manual review uses published daily returns, including distribution adjustments.
async function reviewJSON(url) {
  const response = await fetch(url, requestOptions());
  if (!response.ok) throw Error('数据源暂不可用');
  return response.json();
}

async function fundHistory(code) {
  const params = new URLSearchParams({FCODE:code, pageIndex:'1', pageSize:'45',
    plat:'Iphone', product:'EFund', version:'6.6.0', deviceid:'Wap', t:String(Date.now())});
  const data = await reviewJSON('https://fundmobapi.eastmoney.com/FundMNewApi/FundMNHisNetList?'+params);
  if (!Array.isArray(data.Datas) || !data.Datas.length) throw Error('缺少基金净值');
  const rows = [...data.Datas].sort((a,b)=>b.FSRQ.localeCompare(a.FSRQ));
  const latest = rows[0];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(latest.FSRQ) || latest.FSRQ>chinaStamp().slice(0,10) ||
      !Number.isFinite(Number(latest.DWJZ)) || Number(latest.DWJZ)<=0) throw Error('净值无效');
  return {latest:{day:latest.FSRQ, nav:Number(latest.DWJZ)}, rates:new Map(rows.map(r=>[r.FSRQ,r.JZZZL]))};
}

async function marketBars(code, field) {
  const path='/appstock/app/fqkline/get?param='+code+',day,,,165,qfq&t='+Date.now();
  let raw;
  try {
    raw=await reviewJSON('https://ifzq.gtimg.cn'+path);
  } catch {
    raw=await reviewJSON('https://web.ifzq.gtimg.cn'+path);
  }
  const rows = raw.data?.[code]?.[field];
  if (!Array.isArray(rows) || rows.some((b,i)=>!Array.isArray(b) || !/^\d{4}-\d{2}-\d{2}$/.test(b[0]) || (i && b[0]<=rows[i-1][0]))) throw Error('交易日期不完整');
  return rows;
}

function compound(history, days) {
  let factor=1;
  for (const day of days) {
    const raw=history.rates.get(day), rate=Number(raw);
    if (raw==null || String(raw).trim()==='' || !Number.isFinite(rate) || Math.abs(rate)>=100) return null;
    factor *= 1+rate/100;
  }
  return (factor-1)*100;
}

function assessReview(fg,south,market,bars,quote) {
  const result = {fg:fg?.latest, south:south?.latest, checked:chinaStamp()};
  if (!market) return result;
  const dates=market.map(b=>b[0]);
  if (fg && south) {
    const commonEnd=fg.latest.day < south.latest.day ? fg.latest.day : south.latest.day;
    const days=dates.filter(d=>d<=commonEnd).slice(-20);
    if (days.length===20 && days.at(-1)===commonEnd) {
      const a=compound(fg,days), b=compound(south,days);
      if (a!==null && b!==null) result.returns={day:commonEnd,fg:a,south:b};
    }
  }
  if (!quote) return result;
  result.quoteDay=quote.stamp.slice(0,10);
  const prior=dates.filter(d=>d<result.quoteDay).slice(-120);
  result.priorDay=prior.at(-1);
  const etf=bars?.filter(b=>b[0]<result.quoteDay).slice(-120);
  if (prior.length===120 && etf?.length===120 && etf.every((b,i)=>b[0]===prior[i] && Number.isFinite(+b[2]) && +b[2]>0)
      && Number(quote.previousClose)>0 && Math.abs(+etf.at(-1)[2]/quote.previousClose-1)<=0.015) {
    result.peak=Math.max(...etf.map(b=>+b[2]));
  }
  return result;
}

async function manualReview(data, quotes) {
  const [fg,south,market,bars,received]=await Promise.allSettled([
    fundHistory('100032'),fundHistory('008163'),marketBars('sh000001','day'),marketBars('sh515450','qfqday'),quotes
  ]);
  const quote=received.value?.has('sh515450') ? data.rows.find(r=>r.code==='sh515450') : null;
  return assessReview(fg.value,south.value,market.value,bars.value,quote);
}

function showManualReview(panel,r,quote) {
  for (const [name,item] of [['富国',r.fg],['南方',r.south]]) {
    panel.append(text('p',name+'最新公布单位净值　'+(item ? item.nav.toFixed(4)+' 元（'+item.day+'）' : '本次未取得')));
  }
  const sameQuote = r.peak && quote?.stamp.slice(0,10)===r.quoteDay;
  let pricePass, spreadPass;
  if (sameQuote) {
    const dd=Math.max(0,100*(1-quote.price/r.peak));
    pricePass=dd+1e-9>=5;
    panel.append(text('p','南方回撤 · '+(pricePass?'已达到':'未达到')+'　'+dd.toFixed(2)+'% / 目标 5%'+
      (pricePass?'':'，还差 '+(5-dd).toFixed(2)+' 个百分点')+'。'),
      text('small','目标 ETF '+quote.price.toFixed(3)+' 元 · 复核价 ≤ '+(r.peak*.95).toFixed(4)+' 元 · 报价 '+displayTime(quote.stamp)));
  } else panel.append(text('p','南方回撤 · 待核实，当期报价或 120 日基准不完整。'));
  const ret=r.returns;
  if (ret) {
    const spread=ret.fg-ret.south;
    spreadPass=spread>=0;
    panel.append(text('p','富国近 20 日相对收益 · '+(spreadPass?'已达到':'未达到')+'　富国 '+ret.fg.toFixed(2)+'%，南方 '+ret.south.toFixed(2)+'%，'+
      (spreadPass?'领先或持平，差值 ':'还差 ')+Math.abs(spread).toFixed(2)+' 个百分点。'),text('small','共同净值截止日 '+ret.day));
  } else panel.append(text('p','相对收益 · 待核实，缺少同一窗口内完整的 20 个交易日涨幅。'));
  const aligned=ret && r.fg.day===r.south.day && sameQuote && ret.day>=r.priorDay && ret.day<=r.quoteDay;
  panel.append(text('p',!aligned?'综合判定待核实，请检查报价、净值日期及两项数据是否齐全。':
    pricePass && spreadPass?'两项均达到，可复核本批费用及到账日。':'尚未同时达到换仓条件。'),
    text('small','手动查询 '+displayTime(r.checked)+' · 正式筛选以今日回执为准。'));
}
