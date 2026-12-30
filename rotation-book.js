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
  form.querySelector('button').disabled=!bookCurrent || !options.length;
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
    form.querySelector('button').disabled=!form.actionType.value;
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

function submitEntry(event) {
  event.preventDefault();
  const form=event.currentTarget;
  if (!bookCurrent || !form.reportValidity()) return;
  const action=form.actionType.value, selected=Number(form.batch.value);
  const cents=Math.round(form.amount.valueAsNumber*100);
  const batch=action==='create' ? rotationBook.batches.length+1 : selected;
  const command={version:rotationBook.events.length,batch,action,cents};
  const params=new URLSearchParams({title:'富国换南方 · 资金登记',body:'第 '+batch+' 批 · '+actions[action]+' · '+money(cents)+'\n\n'+JSON.stringify(command)});
  window.open('https://github.com/qqbwww/dividend-rotation-watch/issues/new?'+params,'_blank','noopener,noreferrer');
  el('entryHelp').textContent='请在 GitHub 点 Create / 创建以确认。返回后点「立即刷新数据」，以本批流水为准。';
}
