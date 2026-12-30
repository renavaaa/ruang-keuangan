// Review prototype: financial data lives only in memory, never in localStorage.
const money=n=>new Intl.NumberFormat('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0}).format(n);
const escapeHTML=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let tab='home';
let transactions=[{id:1,date:'2026-12-01',name:'Gaji bulanan',category:'Gaji',type:'income',amount:8500000},{id:2,date:'2026-12-02',name:'Belanja bulanan',category:'Rumah tangga',type:'expense',amount:650000},{id:3,date:'2026-12-03',name:'Transportasi',category:'Transportasi',type:'expense',amount:200000}];
let goals=[{id:1,name:'Dana darurat',target:30000000,saved:18000000},{id:2,name:'Liburan Jepang',target:25000000,saved:5000000}];
let stocks=[{id:1,code:'BBCA',lots:10,price:9000,fee:13500,last:9500},{id:2,code:'TLKM',lots:20,price:3000,fee:9000,last:2850}];
let openingBalance=0;
let budgets={};
let envelopes={wajib:[{id:11,name:'Kos',amount:1500000,day:1},{id:12,name:'Listrik & air',amount:300000,day:10}],investAmount:1000000};
let allocations=[];
let transfers=[];
let recurring=[{id:21,name:'Kos',category:'Wajib',type:'expense',amount:1500000,day:1,envelope:'wajib',wajibId:11,startMonth:'2026-12',lastRun:null,active:true}];
let borosThresholds={hemat:50,boros:80};
let sales=[];
let dividends=[];
let reportMonth=new Date().toISOString().slice(0,7);
let livePrices={},liveStatus='idle',liveError='',liveAt=0;
const INDICES=[['^JKSE','IHSG'],['^JKLQ45','LQ45']];
const num=n=>new Intl.NumberFormat('id-ID',{maximumFractionDigits:2}).format(n);
const main=document.querySelector('main');
main.querySelectorAll(':scope > :not(header)').forEach(e=>e.remove());
main.insertAdjacentHTML('beforeend',`<div class="workspace-label"><span class="status-dot"></span> Ruang pribadi <span class="demo-tag">DEMO INTERAKTIF</span></div><aside class="demo">Data contoh · Perubahan hanya berlaku selama halaman ini terbuka. Google Sheets dan AI belum terhubung.</aside><div id="view"></div><footer>Dirancang untuk keputusan yang lebih tenang.<br><button class="text-button" id="connection">Status koneksi & penyimpanan</button> · <button class="text-button" id="backup-download">Unduh cadangan</button> · <button class="text-button" id="backup-restore">Pulihkan cadangan</button> · <a class="text-button" href="privacy.html" style="text-decoration:none">Kebijakan privasi</a><input type="file" id="backup-file" accept="application/json,.json" hidden></footer><div id="unsaved-bar" class="unsaved-bar" hidden><span>Perubahan belum disimpan</span><button class="primary" id="unsaved-save">Simpan ke Sheets</button></div><nav class="bottom-nav" aria-label="Navigasi utama">${[['home','⌂','Beranda'],['transactions','↔','Transaksi'],['goals','◎','Tabungan'],['stocks','↗','Saham'],['report','▤','Laporan'],['mentor','✦','Mentor']].map(([id,icon,title])=>`<button data-tab="${id}"><span>${icon}</span>${title}</button>`).join('')}</nav><dialog id="editor"><div id="dialog-content"></div></dialog><div id="toast" role="status"><span id="toast-msg"></span><button type="button" id="toast-undo" hidden>Urungkan</button></div>`);
const view=document.querySelector('#view'),dialog=document.querySelector('#editor');
function totals(){const income=transactions.filter(t=>t.type==='income').reduce((s,t)=>s+t.amount,0),expense=transactions.filter(t=>t.type==='expense').reduce((s,t)=>s+t.amount,0);return {income,expense,balance:openingBalance+income-expense};}
// Uses the live quote when available, otherwise the saved manual price.
function livePrice(a){const q=livePrices[a.code];return q&&Number.isFinite(q.price)&&q.price>0?q.price:a.last;}
function changeText(q){if(!q||!Number.isFinite(q.changePercent))return '';const up=q.changePercent>=0;return `<span class="${up?'positive':''}">${up?'+':''}${q.changePercent.toFixed(2)}%</span>`;}
async function refreshPrices(){
 if(liveStatus==='loading')return;
 const codes=[...new Set(stocks.map(s=>s.code).filter(c=>/^[A-Z]{4}$/.test(c)))];
 liveStatus='loading';liveError='';render();
 try{
   const query=[...codes,...INDICES.map(i=>i[0])].join(',');
   const r=await fetch('/api/quotes?tickers='+encodeURIComponent(query),{cache:'no-store'});
   const data=await r.json();
   if(!r.ok)throw new Error(typeof data.error==='string'?data.error:'Harga pasar tidak tersedia');
   const map={};(data.prices||[]).forEach(q=>{if(q&&!q.error&&Number.isFinite(q.price))map[q.ticker]=q;});
   livePrices=map;liveStatus='ready';liveAt=Date.now();
 }catch(e){liveStatus='error';liveError=e.message||'Gagal memuat harga pasar';}
 if(tab==='stocks')render();
}
// Mentor chat: history stays in memory; each request carries a compact snapshot of the user's data.
let chat=[],chatBusy=false;
const formatAnswer=t=>escapeHTML(t).split(/\n{2,}/).map(p=>`<p>${p.replace(/\n/g,'<br>')}</p>`).join('');
function chatHTML(){
 if(!chat.length)return '<div class="assistant-message"><span class="icon">✦</span><div><strong>Halo! Mau meninjau apa hari ini?</strong><p class="muted">Tanya soal arus kas, tabungan, atau portofolio saham. Angka diambil dari data keuanganmu.</p></div></div>';
 return chat.map(m=>m.role==='user'?`<p class="user-message">${escapeHTML(m.text)}</p>`:`<div class="answer"><span class="eyebrow">MENTOR</span>${formatAnswer(m.text)}</div>`).join('')+(chatBusy?'<div class="answer"><span class="eyebrow">MENTOR</span><p class="muted">Sedang menganalisis…</p></div>':'');
}
function renderChat(){const el=document.querySelector('#messages');if(el)el.innerHTML=chatHTML();}
function mentorContext(){
 const t=totals();
 const goalText=goals.map(g=>`- ${g.name}: ${money(g.saved)} dari ${money(g.target)}`).join('\n')||'- (belum ada)';
 const stockText=stocks.map(s=>`- ${s.code}: ${s.lots} lot, beli ${money(s.price)}/lembar, harga kini ${money(livePrice(s))}`).join('\n')||'- (belum ada)';
 const b=envelopeBalances(),bo=borosStats(new Date().toISOString().slice(0,7));
 const envText=`Amplop: Wajib ${money(b.wajib)}, Investasi ${money(b.invest)}, Bulanan ${money(b.monthly)}. Boros bulan ini: ${bo.pct===null?'belum ada data':Math.round(bo.pct)+'% ('+bo.label+')'}.`;
 const tradeText=`Saham terjual: laba terealisasi ${money(sales.reduce((s,x)=>s+x.profit,0))} dari ${sales.length} penjualan; dividen diterima ${money(dividends.reduce((s,x)=>s+x.amount,0))} dari ${dividends.length} kali.`;
 return `Saldo kas: ${money(t.balance)} (saldo awal ${money(openingBalance)}, pemasukan ${money(t.income)}, pengeluaran ${money(t.expense)}).\n${envText}\n${tradeText}\nTujuan tabungan:\n${goalText}\nSaham:\n${stockText}`;
}
async function sendMentor(text){
 text=String(text||'').trim();
 if(!text||chatBusy)return;
 chat.push({role:'user',text});chatBusy=true;renderChat();
 const input=document.querySelector('#mentor-input');if(input)input.value='';
 try{
   const r=await fetch('/api/mentor',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({messages:chat.map(m=>({role:m.role,text:m.text})),context:mentorContext()})});
   const data=await r.json();
   if(!r.ok)throw new Error(typeof data.error==='string'?data.error:'Mentor tidak dapat dihubungi.');
   chat.push({role:'assistant',text:data.reply});
 }catch(e){chat.push({role:'assistant',text:'Maaf, terjadi kendala: '+e.message});}
 chatBusy=false;renderChat();
}
function heading(k,title,subtitle,button=''){return `<div class="page-heading"><div><p class="eyebrow">${k}</p><h1>${title}</h1><p class="muted">${subtitle}</p></div>${button}</div>`;}
function transactionRows(list){return list.length?list.map(t=>`<li><span class="transaction-icon">${t.type==='income'?'↙':'↗'}</span><div><strong>${escapeHTML(t.name)}</strong><small>${escapeHTML(t.category)} · ${t.date}</small></div><div class="row-value"><strong class="${t.type==='income'?'positive':''}">${t.type==='income'?'+':'−'}${money(t.amount)}</strong><button class="text-button" data-edit="${t.id}">Edit</button><button class="text-button" data-delete="${t.id}" aria-label="Hapus ${escapeHTML(t.name)}">Hapus</button></div></li>`).join(''):'<p class="empty">Belum ada transaksi yang cocok.</p>';}
function goalCards(){return goals.map(g=>`<article class="card"><div class="section-title"><span class="goal-icon">◎</span><span class="pill-neutral">${Math.round(g.saved/g.target*100)}%</span></div><h3>${escapeHTML(g.name)}</h3><progress value="${g.saved}" max="${g.target}" aria-label="Progres ${escapeHTML(g.name)}"></progress><div class="split"><strong>${money(g.saved)}</strong><span class="muted">${money(g.target)}</span></div><p class="muted small">${g.saved>=g.target?'Target tercapai!':'Sisa '+money(g.target-g.saved)}</p><button class="secondary full" data-fund="${g.id}">Perbarui saldo tujuan</button><div class="card-actions"><button class="text-button" data-goal-edit="${g.id}">Edit tujuan</button><button class="text-button" data-goal-delete="${g.id}">Hapus</button></div></article>`).join('');}
// Envelope splitting: rules are remembered; salaries are divided wajib -> invest -> monthly.
const envOf=t=>['wajib','invest','monthly'].includes(t.envelope)?t.envelope:'monthly';
const envSpent=(env,month)=>transactions.filter(t=>t.type==='expense'&&envOf(t)===env&&(!month||(t.date||'').slice(0,7)===month)).reduce((s,t)=>s+t.amount,0);
function wajibPaid(item,month){return transactions.filter(t=>t.type==='expense'&&envOf(t)==='wajib'&&(t.date||'').slice(0,7)===month&&(t.wajibId===item.id||(!t.wajibId&&(t.name||'').trim().toLowerCase()===(item.name||'').trim().toLowerCase()))).reduce((s,t)=>s+t.amount,0);}
function dueSoon(todayISO){
 const m=todayISO.slice(0,7),td=+todayISO.slice(8,10);
 return (envelopes.wajib||[]).map(w=>{const paid=wajibPaid(w,m);return {...w,paid,left:Math.max(0,w.amount-paid),dueDay:Math.min(28,Math.max(1,w.day||1))};})
  .filter(w=>w.left>0).map(w=>({...w,diff:w.dueDay-td})).filter(w=>w.diff<=7).sort((a,b2)=>a.diff-b2.diff);
}
function dueReminderHTML(todayISO){
 const items=dueSoon(todayISO);if(!items.length)return '';
 const rows=items.map(w=>{const lbl=w.diff<0?'Lewat '+-w.diff+' hari':w.diff===0?'Hari ini':w.diff===1?'Besok':w.diff+' hari lagi';return `<div><strong>${escapeHTML(w.name)}</strong> — sisa ${money(w.left)}, jatuh tempo tgl ${w.dueDay} (${lbl}) <button class="text-button" data-wajib-pay="${w.id}">Catat bayar</button></div>`;}).join('');
 return `<div class="due-reminder"><strong>Pengingat pos wajib:</strong>${rows}</div>`;
}
function envelopeBalances(){
 const sumA=f=>allocations.reduce((s,a)=>s+f(a),0),tr=transfers.reduce((s,t)=>s+t.amount,0);
 return {wajib:sumA(a=>a.wajib)-envSpent('wajib'),invest:sumA(a=>a.invest)+tr-envSpent('invest'),monthly:sumA(a=>a.monthly)-tr-envSpent('monthly')};
}
function borosStats(month){
 const alloc=allocations.find(a=>a.month===month);
 const before=m=>(m||'')<month;
 const carry=allocations.filter(a=>before(a.month)).reduce((s,a)=>s+a.monthly,0)-transactions.filter(t=>t.type==='expense'&&envOf(t)==='monthly'&&before((t.date||'').slice(0,7))).reduce((s,t)=>s+t.amount,0)-transfers.filter(t=>before((t.date||'').slice(0,7))).reduce((s,t)=>s+t.amount,0);
 const denom=carry+(alloc?alloc.monthly:0),spent=envSpent('monthly',month);
 const pct=denom>0?spent/denom*100:null;
 const th=borosThresholds||{hemat:50,boros:80};
 const label=pct===null?'—':pct<th.hemat?'Hemat':pct<=th.boros?'Normal':'Boros';
 return {alloc,carry,denom,spent,pct,label};
}
function monthlyThrough(month){
 const upto=(s)=>(s||'')<=month;
 return allocations.filter(a=>upto(a.month)).reduce((s,a)=>s+a.monthly,0)
  -transfers.filter(t=>upto((t.date||'').slice(0,7))).reduce((s,t)=>s+t.amount,0)
  -transactions.filter(t=>t.type==='expense'&&envOf(t)==='monthly'&&upto((t.date||'').slice(0,7))).reduce((s,t)=>s+t.amount,0);
}
function trendData(endMonth){
 const months=[];let m=endMonth;
 for(let i=0;i<6;i++){months.unshift(m);m=monthAdd(m,-1);}
 const rows=months.map(mo=>{
  const list=transactions.filter(t=>(t.date||'').slice(0,7)===mo);
  return {month:mo,income:list.filter(t=>t.type==='income').reduce((s,t)=>s+t.amount,0),expense:list.filter(t=>t.type==='expense').reduce((s,t)=>s+t.amount,0),boros:borosStats(mo)};
 });
 const max=Math.max(1,...rows.map(r=>Math.max(r.income,r.expense)));
 return {rows,max};
}
function pctText(part,total){return total>0?Math.round(part/total*100)+'%':'—';}
function envelopeCardHTML(month){
 const b=envelopeBalances(),w=envelopes.wajib||[],last=[...allocations].sort((a,b)=>a.month.localeCompare(b.month)).pop();
 const m=month||reportMonth,boros=borosStats(m);
 const curMonth=new Date().toISOString().slice(0,7);
 const reminder=(m===curMonth&&!allocations.some(a=>a.month===curMonth))?`<p class="env-reminder">Gaji ${monthLabel(curMonth)} belum dibagikan. <button class="text-button" data-alloc-add>Bagikan sekarang</button></p>`:'';
 const wajibRows=w.length?w.map(x=>{const paid=wajibPaid(x,m),left=Math.max(0,x.amount-paid),status=paid>=x.amount?'Lunas':paid>0?'Sebagian':'Belum dibayar';return `<li><span class="transaction-icon">◎</span><div><strong>${escapeHTML(x.name)}</strong><small>${status} · ${money(paid)} dari ${money(x.amount)}</small></div><div class="row-value"><strong>${money(x.amount)}</strong><span>${left>0?`<button class="text-button" data-wajib-pay="${x.id}">Catat bayar</button>`:''}<button class="text-button" data-wajib-edit="${x.id}">Edit</button><button class="text-button" data-wajib-delete="${x.id}">Hapus</button></span></div></li>`;}).join(''):'<p class="empty">Belum ada pengeluaran wajib. Tambahkan kos, listrik, cicilan, dan sejenisnya.</p>';
 const borosRow=boros.pct===null?'<p class="empty">Bagikan gaji dulu untuk melihat persentase boros bulan ini.</p>':`<div class="split"><strong>Boros ${monthLabel(month||reportMonth)}: ${Math.round(boros.pct)}% · ${boros.label}</strong><span>${money(boros.spent)} / ${money(boros.denom)} <button class="text-button" data-boros-edit>Atur ambang ${borosThresholds.hemat}/${borosThresholds.boros}%</button></span></div><progress class="${boros.pct>80?'over':''}" value="${Math.min(boros.spent,boros.denom)}" max="${boros.denom}" aria-label="Persentase boros"></progress><p class="small muted">Pengeluaran Bulanan bulan ini dibanding sisa sebelumnya + jatah bulan ini.</p>`;
 const salaryRow=last?`<div class="env-grid"><div><span>Wajib</span><strong>${pctText(last.wajib,last.salary)}</strong><small>${money(last.wajib)}</small></div><div><span>Investasi</span><strong>${pctText(last.invest,last.salary)}</strong><small>${money(last.invest)}</small></div><div><span>Bulanan</span><strong>${pctText(last.monthly,last.salary)}</strong><small>${money(last.monthly)}</small></div></div><p class="small muted">Pembagian gaji ${monthLabel(last.month)}: ${money(last.salary)}</p>`:'<p class="empty">Belum ada gaji yang dibagikan.</p>';
 return `<section class="card section-space"><div class="section-title"><h2>Amplop gaji</h2><button class="primary" data-alloc-add>Bagikan gaji</button></div>${reminder}<div class="env-grid"><div><span>Pengeluaran wajib</span><strong>${money(b.wajib)}</strong></div><div><span>Investasi</span><strong>${money(b.invest)}</strong></div><div><span>Bulanan</span><strong>${money(b.monthly)}</strong></div></div>${borosRow}<h3>Pembagian gaji terakhir</h3>${salaryRow}<div class="section-title"><h3>Daftar wajib</h3><span><button class="text-button" data-invest-edit>Investasi tetap ${money(envelopes.investAmount||0)}</button><button class="text-button" data-wajib-add>＋ Wajib</button></span></div><ul>${wajibRows}</ul><button class="secondary full" data-transfer-add>Pindahkan sisa Bulanan ke investasi</button><p class="small muted">Amplop memisahkan isi saldo kas per pos. Sisa Bulanan bergulir ke bulan berikutnya.</p></section>`;
}
function monthAdd(m,add){let [y,mo]=m.split('-').map(Number);mo+=add;while(mo>12){mo-=12;y++;}while(mo<1){mo+=12;y--;}return y+'-'+String(mo).padStart(2,'0');}
function materializeRecurring(){
 const cur=new Date().toISOString().slice(0,7);let changed=false;
 recurring=(recurring||[]).map(r=>{
  if(!r.active)return r;
  let last=r.lastRun||null;
  for(let m=r.startMonth;m<=cur;m=monthAdd(m,1)){
   if(last&&m<=last)continue;
   const [y,mo]=m.split('-').map(Number),day=Math.min(r.day,new Date(y,mo,0).getDate());
   const tx={id:transactions.reduce((mx,t)=>Math.max(mx,t.id),0)+1,date:m+'-'+String(day).padStart(2,'0'),name:r.name,category:r.category,type:r.type,amount:r.amount};
   if(r.type==='expense'){tx.envelope=r.envelope||'monthly';if(tx.envelope==='wajib'&&r.wajibId)tx.wajibId=r.wajibId;}
   transactions=[tx,...transactions];last=m;changed=true;
  }
  return last===r.lastRun?r:{...r,lastRun:last};
 });
 return changed;
}
function recurringCardHTML(){
 const rows=(recurring||[]).length?(recurring||[]).map(r=>{
  const next=r.active?(r.lastRun?monthAdd(r.lastRun,1):r.startMonth):null;
  const info=r.active?('Berikutnya '+monthLabel(next)+' tgl '+r.day):'Jeda';
  return `<li><span class="transaction-icon">↻</span><div><strong>${escapeHTML(r.name)}</strong><small>${escapeHTML(r.category)} · ${info} · Terakhir ${r.lastRun?monthLabel(r.lastRun):'belum pernah'}</small></div><div class="row-value"><strong class="${r.type==='income'?'positive':''}">${r.type==='income'?'+':'−'}${money(r.amount)}</strong><span><button class="text-button" data-rec-toggle="${r.id}">${r.active?'Jeda':'Aktifkan'}</button><button class="text-button" data-rec-edit="${r.id}">Edit</button><button class="text-button" data-rec-delete="${r.id}">Hapus</button></span></div></li>`;
 }).join(''):'<p class="empty">Belum ada aturan berulang. Tambahkan gaji atau tagihan yang selalu muncul tiap bulan.</p>';
 return `<section class="card section-space"><div class="section-title"><h2>Transaksi berulang</h2><button class="primary" data-rec-add>＋ Aturan</button></div><ul>${rows}</ul><p class="small muted">Transaksi dibuat otomatis tiap bulan sesuai tanggalnya. Hasilnya bisa diedit/dihapus seperti transaksi biasa.</p></section>`;
}
function monthLabel(m){const [y,mo]=m.split('-').map(Number);return new Intl.DateTimeFormat('id-ID',{month:'long',year:'numeric'}).format(new Date(y,mo-1,1));}
function reportData(){const list=transactions.filter(t=>(t.date||'').slice(0,7)===reportMonth);const income=list.filter(t=>t.type==='income').reduce((s,t)=>s+t.amount,0);const expense=list.filter(t=>t.type==='expense').reduce((s,t)=>s+t.amount,0);const byCat={};list.filter(t=>t.type==='expense').forEach(t=>{byCat[t.category]=(byCat[t.category]||0)+t.amount;});return {income,expense,net:income-expense,byCat};}
function trendHTML(){
 const {rows,max}=trendData(reportMonth);
 const cols=rows.map(r=>{
  const hi=max?Math.max(2,Math.round(r.income/max*100)):0,he=max?Math.max(2,Math.round(r.expense/max*100)):0;
  const bl=r.month===reportMonth?' class="trend-current"':'';
  return `<div class="trend-col"${bl}><div class="trend-bars"><span class="trend-bar inc" style="height:${hi}%" title="Pemasukan ${monthLabel(r.month)}: ${money(r.income)}"></span><span class="trend-bar exp" style="height:${he}%" title="Pengeluaran ${monthLabel(r.month)}: ${money(r.expense)}"></span></div><strong>${new Intl.DateTimeFormat('id-ID',{month:'short'}).format(new Date(+r.month.slice(0,4),+r.month.slice(5,7)-1,1))} ${r.month.slice(2,4)}</strong><small class="muted">${r.income?'+'+money(r.income):'—'}</small><small class="muted">${r.expense?'−'+money(r.expense):'—'}</small><small>${r.boros.pct===null?'Boros —':'Boros '+Math.round(r.boros.pct)+'%'}</small></div>`;
 }).join('');
 return `<section class="card section-space"><div class="section-title"><h2>Tren 6 bulan</h2><span class="small muted"><span class="legend inc"></span> Pemasukan <span class="legend exp"></span> Pengeluaran</span></div><div class="trend-chart">${cols}</div></section>`;
}
function tutupBulanHTML(){
 const m=reportMonth,b=borosStats(m),sisa=monthlyThrough(m);
 const borosTxt=b.pct===null?'—':Math.round(b.pct)+'% · '+b.label;
 const saran=sisa>0?`<p>Sisa Bulanan <strong>${money(sisa)}</strong> bergulir ke bulan depan — atau pindahkan sebagian ke investasi.</p><button class="secondary full" data-transfer-add>Pindahkan ke investasi</button>`
  :sisa===0?'<p>Tidak ada sisa Bulanan di akhir bulan ini.</p>'
  :`<p class="over-text">Bulanan minus ${money(-sisa)} di akhir bulan ini.</p>`;
 const allocInfo=b.alloc?`<div class="env-grid"><div><span>Gaji</span><strong>${money(b.alloc.salary)}</strong><small>Wajib ${pctText(b.alloc.wajib,b.alloc.salary)} · Investasi ${pctText(b.alloc.invest,b.alloc.salary)} · Bulanan ${pctText(b.alloc.monthly,b.alloc.salary)}</small></div><div><span>Jatah Bulanan</span><strong>${money(b.alloc.monthly)}</strong></div><div><span>Terpakai</span><strong>${money(b.spent)}</strong></div></div>`:'<p class="empty">Gaji bulan ini belum dibagikan.</p><button class="secondary full" data-alloc-add>Bagikan gaji '+monthLabel(m)+'</button>';
 return `<section class="card section-space"><div class="section-title"><h2>Tutup bulan · ${monthLabel(m)}</h2><span class="pill-neutral">${borosTxt}</span></div>${allocInfo}<div class="env-grid"><div><span>% Boros</span><strong>${b.pct===null?'—':Math.round(b.pct)+'%'}</strong><small>${money(b.spent)} dari ${money(b.denom)}</small></div><div><span>Sisa bergulir</span><strong>${money(Math.max(0,sisa))}</strong><small>ke bulan berikutnya</small></div><div><span>Status</span><strong>${b.label}</strong></div></div>${saran}</section>`;
}
function reportHTML(){
 const {income,expense,net,byCat}=reportData();
 const keys=Object.keys(budgets).sort((a,b)=>a.localeCompare(b,'id'));
 const budgetRows=keys.length?keys.map(cat=>{const limit=budgets[cat],used=byCat[cat]||0,over=used>limit;return `<div class="budget-row"><div class="split"><strong>${escapeHTML(cat)}</strong><span>${money(used)} / ${money(limit)}</span></div><progress class="${over?'over':''}" value="${Math.min(used,limit)}" max="${limit}" aria-label="Anggaran ${escapeHTML(cat)}"></progress><div class="split"><span class="small ${over?'over-text':'muted'}">${over?'Lebih '+money(used-limit):'Sisa '+money(limit-used)}</span><span><button class="text-button" data-budget-edit="${escapeHTML(cat)}">Edit</button><button class="text-button" data-budget-delete="${escapeHTML(cat)}">Hapus</button></span></div></div>`;}).join(''):'<p class="empty">Belum ada anggaran. Tambahkan batas pengeluaran per kategori.</p>';
 const cats=Object.entries(byCat).sort((a,b)=>b[1]-a[1]);
 const catRows=cats.length?cats.map(([cat,amt])=>`<li><span class="transaction-icon">↗</span><div><strong>${escapeHTML(cat)}</strong><small>${expense?Math.round(amt/expense*100):0}% dari pengeluaran</small></div><strong>${money(amt)}</strong></li>`).join(''):'<p class="empty">Belum ada pengeluaran di bulan ini.</p>';
 return heading('LAPORAN BULANAN','Ke mana uangmu pergi?','Ringkasan pemasukan, pengeluaran, dan anggaran per bulan.',`<input type="month" id="report-month" value="${reportMonth}" aria-label="Pilih bulan laporan">`)+`<section class="balance"><p>Arus kas bersih · ${monthLabel(reportMonth)}</p><h2>${net<0?'−':''}${money(Math.abs(net))}</h2><div class="flows"><div><span>↙ Pemasukan</span><strong>${money(income)}</strong></div><div><span>↗ Pengeluaran</span><strong>${money(expense)}</strong></div></div></section>${envelopeCardHTML(reportMonth)}${trendHTML()}${tutupBulanHTML()}<button class="secondary section-space" id="report-export">Unduh laporan CSV (${monthLabel(reportMonth)})</button><section class="card section-space"><div class="section-title"><h2>Anggaran bulan ini</h2><button class="primary" data-budget-add>＋ Anggaran</button></div>${budgetRows}</section><section class="card section-space"><h2>Pengeluaran per kategori</h2><ul>${catRows}</ul></section>`;
}
function render(){
 materializeRecurring();
 document.querySelectorAll('[data-tab]').forEach(b=>{b.classList.toggle('selected',b.dataset.tab===tab);if(b.dataset.tab===tab)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});
 const t=totals();
 if(tab==='home')view.innerHTML=heading('GAMBARAN KEUANGAN','Ruang untuk bertumbuh.','Kenali keuanganmu. Dekati tujuanmu.')+`<section class="balance"><div class="section-title"><p>Saldo kas tersedia</p><button class="text-button" data-opening>Atur saldo awal</button></div><h2>${money(t.balance)}</h2><p class="small">Saldo awal ${money(openingBalance)} + transaksi tercatat</p><div class="flows"><div><span>↙ Pemasukan</span><strong>${money(t.income)}</strong></div><div><span>↗ Pengeluaran</span><strong>${money(t.expense)}</strong></div></div></section>${dueReminderHTML(new Date().toISOString().slice(0,10))}<div class="quick-actions"><button class="primary" data-add="income">＋ Pemasukan</button><button class="secondary" data-add="expense">＋ Pengeluaran</button></div>${envelopeCardHTML(new Date().toISOString().slice(0,7))}<div class="section-title section-space"><h2>Tujuan yang sedang kamu bangun</h2><button class="text-button" data-go="goals">Lihat semua →</button></div><div class="grid">${goalCards()}</div><section class="card mentor-teaser"><span class="icon">✦</span><div><h2>Langkah kecil, arah yang jelas.</h2><p class="muted">Tinjau keuangan bersama mentor pribadimu.</p><button class="text-button" data-go="mentor">Buka mentor →</button></div></section><section class="card section-space"><div class="section-title"><h2>Aktivitas terbaru</h2><button class="text-button" data-go="transactions">Lihat semua</button></div><ul>${transactionRows([...transactions].sort((a,b)=>b.date.localeCompare(a.date)).slice(0,3))}</ul></section>`;
 if(tab==='transactions')view.innerHTML=heading('CATATAN HARIAN','Setiap rupiah, tercatat.','Tambah, cari, dan koreksi transaksi demo.',`<button class="primary" data-add="expense">＋ Transaksi</button>`)+`<div class="filters"><input id="search" type="search" placeholder="Cari nama atau kategori" aria-label="Cari transaksi"><select id="filter" aria-label="Jenis transaksi"><option value="all">Semua jenis</option><option value="income">Pemasukan</option><option value="expense">Pengeluaran</option></select></div><section class="card"><ul id="transaction-list">${transactionRows(transactions)}</ul></section>${recurringCardHTML()}<button class="secondary section-space" id="export">Unduh transaksi CSV</button><p class="muted small">CSV dapat dibuka di Excel. Sinkronisasi Google Sheets belum aktif.</p>`;
 if(tab==='goals')view.innerHTML=heading('TUJUAN FINANSIAL','Sedikit lagi, lebih dekat.','Pisahkan tujuan dari pengeluaran sehari-hari.',`<button class="primary" id="add-goal">＋ Tujuan</button>`)+`<div class="grid">${goalCards()}</div><aside class="demo">Saldo tujuan adalah catatan alokasi demo, bukan transfer kas. Memperbaruinya tidak mengubah saldo rekening.</aside>`;
 if(tab==='stocks'){
 const cost=stocks.reduce((s,a)=>s+a.lots*100*a.price+a.fee,0),value=stocks.reduce((s,a)=>s+a.lots*100*livePrice(a),0);
 const badge=liveStatus==='loading'?'Memuat harga…':liveStatus==='ready'?'Harga live':'Harga manual';
 const rows=stocks.length?stocks.map(a=>{const q=livePrices[a.code],p=livePrice(a);return `<li><span class="transaction-icon">↗</span><div><strong>${escapeHTML(a.code)}</strong><small>${a.lots} lot · Beli ${money(a.price)}/lembar</small></div><div class="row-value"><strong>${money(a.lots*100*p)}</strong><small>${q?`Live ${money(q.price)} ${changeText(q)}`:`Harga manual ${money(a.last)}`}</small><button class="text-button" data-sell="${a.id}">Jual</button><button class="text-button" data-stock="${a.id}">Edit posisi</button><button class="text-button" data-stock-delete="${a.id}">Hapus</button></div></li>`;}).join(''):'<p class="empty">Belum ada posisi saham.</p>';
 const market=INDICES.map(([code,label])=>{const q=livePrices[code];return `<div><strong>${label}</strong><h3>${q?num(q.price):'—'}</h3><small class="muted">${q?changeText(q)+' hari ini':'Data belum tersedia'}</small></div>`;}).join('');
 view.innerHTML=heading('INVESTASI SAHAM','Lihat gambaran besarnya.','Posisi saham manual · 1 lot = 100 lembar.',`<button class="primary" id="add-stock">＋ Posisi</button>`)+`<section class="balance"><p>Nilai portofolio</p><h2>${money(value)}</h2><p>${value-cost>=0?'+':''}${money(value-cost)} · Belum terealisasi</p><span class="pill">Modal termasuk biaya beli: ${money(cost)}</span><span class="pill">Laba terealisasi: ${money(sales.reduce((s,x)=>s+x.profit,0))}</span><span class="pill">Dividen diterima: ${money(dividends.reduce((s,x)=>s+x.amount,0))}</span></section><section class="card section-space"><div class="section-title"><h2>Penjualan & dividen</h2><button class="primary" data-div-add>Catat dividen</button></div><ul>${sales.length?[...sales].sort((a,b)=>b.date.localeCompare(a.date)).map(x=>`<li><span class="transaction-icon">↗</span><div><strong>Jual ${escapeHTML(x.code)} ${x.lots} lot</strong><small>${x.date} · ${money(x.price)}/lembar</small></div><div class="row-value"><strong class="${x.profit>=0?'positive':''}">${x.profit>=0?'+':''}${money(x.profit)}</strong><small>terealisasi</small></div></li>`).join(''):'<p class="empty">Belum ada penjualan saham.</p>'}</ul>${dividends.length?`<ul>${dividends.map(x=>`<li><span class="transaction-icon">↓</span><div><strong>Dividen ${escapeHTML(x.code)}</strong><small>${x.date}${x.note?' · '+escapeHTML(x.note):''}</small></div><strong class="positive">+${money(x.amount)}</strong></li>`).join('')}</ul>`:''}</section><section class="card section-space"><div class="section-title"><h2>Posisi saham</h2><span class="pill-neutral">${badge}</span></div><ul>${rows}</ul><button class="secondary full" data-refresh-prices ${liveStatus==='loading'?'disabled':''}>${liveStatus==='loading'?'Memuat harga…':'↻ Perbarui harga'}</button>${liveStatus==='error'?`<p class="small muted">Gagal memuat harga live: ${escapeHTML(liveError)}. Harga manual tetap dipakai.</p>`:''}${liveStatus==='ready'?`<p class="small muted">Harga pasar dari Yahoo Finance, ${new Date(liveAt).toLocaleTimeString('id-ID')}. Bukan saran beli atau jual.</p>`:''}</section><section class="card section-space"><div class="section-title"><h2>Pantauan pasar</h2><span class="pill-neutral">${liveStatus==='ready'?'Live':'—'}</span></div><div class="market-grid">${market}</div><p class="muted small">Posisi manual belum menjadi buku transaksi jual/beli atau dividen.</p></section>`;
 if(liveStatus==='idle')refreshPrices();
 }
 if(tab==='report')view.innerHTML=reportHTML();
 if(tab==='mentor')view.innerHTML=heading('MENTOR KEUANGAN','Jelas angkanya.<br>Terarah langkahnya.','Tanya apa saja soal keuanganmu.')+`<aside class="demo">Mentor AI (Gemini) memakai angka dari data keuanganmu. Perlu login Google untuk memakai.</aside><section class="card chat"><div id="messages" aria-live="polite">${chatHTML()}</div>${chat.length?'':'<div class="suggestions"><button class="secondary" data-prompt>Evaluasi arus kas</button><button class="secondary" data-prompt>Tinjau tabungan</button><button class="secondary" data-prompt>Risiko portofolio</button></div>'}${chat.length?'<button class="secondary full" data-clear-chat>Bersihkan chat</button>':''}<form id="mentor-form" class="chat-form"><input id="mentor-input" type="text" placeholder="Tulis pertanyaan…" maxlength="500" autocomplete="off" required aria-label="Pertanyaan untuk mentor"><button class="primary" type="submit">Kirim</button></form></section>`;
 refreshUnsavedBar();
}
function refreshUnsavedBar(){const bar=document.querySelector('#unsaved-bar');if(bar)bar.hidden=!(window.ruangSync&&window.ruangSync.dirty&&window.ruangSync.dirty());}
window.refreshUnsavedBar=refreshUnsavedBar;
function modal(title,fields,submit){document.querySelector('#dialog-content').innerHTML=`<div class="section-title"><h2>${title}</h2><button class="close" aria-label="Tutup">×</button></div><form>${fields}<div class="form-actions"><button type="button" class="secondary close">Batal</button><button class="primary">Simpan</button></div></form>`;dialog.showModal();dialog.querySelectorAll('.close').forEach(b=>b.onclick=()=>dialog.close());dialog.querySelector('form').onsubmit=e=>{e.preventDefault();submit(new FormData(e.target));dialog.close();render();notify('Perubahan disimpan.');};}
function input(label,name,value='',type='text',extra=''){return `<label class="field">${label}<input name="${name}" value="${escapeHTML(value)}" type="${type}" required ${extra}></label>`;}
function parseIDRNumber(s){const v=parseFloat(String(s).replace(/\./g,'').replace(/,/g,'.'));return Number.isFinite(v)?Math.round(v):0;}
function guessCategory(text){
 const t=text.toLowerCase();
 const map=[[/kopi|ngopi|cafe|kafe|starbucks|chatime|mixue|es teh/,'Makan & minum'],[/gofood|grabfood|shopeefood|food|restaurant|warung|warteg|rm |padang|sate|bakso|mie |nasi/,'Makan'],[/indomaret|alfamart|supermarket|minimarket|hypermart|transmart|toko/,'Belanja'],[/pertamina|spbu|bensin|shell/,'Transportasi'],[/ojek|gojek|grab|taksi|taxi|tol|parkir|kereta|krl|bus/,'Transportasi'],[/pln|listrik|token/,'Rumah tangga'],[/pulsa|kuota|xl|telkomsel|indosat/,'Pulsa & internet'],[/apotek|kimia farma|klinik|rumah sakit|sehat/,'Kesehatan']];
 for(const [re,cat] of map)if(re.test(t))return cat;
 return 'Lainnya';
}
function parsePaymentText(rawText){
 const text=String(rawText||'');
 let amount=0;
 const rpNear=text.match(/(?:total|bayar|pembayaran|berhasil|sebesar|nominal|tunai)[^\d]{0,25}Rp\s*([0-9][0-9.,]*)/i)||text.match(/Rp\s*([0-9][0-9.,]*)/i);
 if(rpNear)amount=parseIDRNumber(rpNear[1]);
 if(!amount){
  const toks=text.match(/[0-9]{1,3}(?:\.[0-9]{3})+(?:,\d{2})?/g)||[];
  const vals=toks.map(parseIDRNumber).filter(v=>v>=1000);
  if(vals.length)amount=Math.max(...vals);
 }
 let name='';
 const toMatch=text.replace(/\s+/g,' ').match(/(?:kepada|ke|pada|merchant|tujuan)(?:\s+di)?\s*[:\-]?\s*([A-Za-z0-9&.'\-][A-Za-z0-9&.'\- ]{1,38})/i);
 if(toMatch)name=toMatch[1].trim().replace(/[.,;]+$/,'');
 if(!name){
  const lines=text.split('\n').map(l=>l.trim()).filter(Boolean);
  const skip=/rp|berhasil|sukses|pembayaran|transaksi|total|tanggal|berhasil|qris|bukti|struk/i;
  const cand=lines.find(l=>!skip.test(l)&&/[A-Za-z]{2,}/.test(l));
  if(cand)name=cand.replace(/^(pembayaran|bayar|transaksi)\s+(ke|di)?\s*/i,'').trim().slice(0,60);
 }
 let date='';
 const months={januari:1,februari:2,maret:3,april:4,mei:5,juni:6,juli:7,agustus:8,september:9,oktober:10,november:11,desember:12};
 const mID=text.match(/(\d{1,2})\s+(januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember)\s+(\d{4})/i);
 const mNum=text.match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/)||text.match(/(\d{4})-(\d{2})-(\d{2})/);
 if(mID){const y=mID[3],mo=String(months[mID[2].toLowerCase()]).padStart(2,'0'),d=mID[1].padStart(2,'0');date=y+'-'+mo+'-'+d;}
 else if(mNum&&mNum[1].length===4){date=mNum[0].replace(/\//g,'-');}
 else if(mNum){date=mNum[3]+'-'+mNum[2].padStart(2,'0')+'-'+mNum[1].padStart(2,'0');}
 name=name.replace(/\s*\d{1,2}\s+(januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember)\s+\d{4}.*$/i,'').replace(/\s+tanggal.*$/i,'').replace(/\.\s+.*$/,'').trim().slice(0,60);
 return {amount,name:name||'Pembayaran',category:guessCategory(text+' '+name),date};
}
function editTransaction(id,type='expense',preset={}){const a=transactions.find(t=>t.id===id)||{date:new Date().toISOString().slice(0,10),name:'',category:'Lainnya',amount:'',type,envelope:'monthly',...preset};const envSel=`<label class="field">Amplop pengeluaran<select name="envelope"><option value="monthly" ${envOf(a)==='monthly'?'selected':''}>Bulanan</option><option value="wajib" ${envOf(a)==='wajib'?'selected':''}>Pengeluaran wajib</option><option value="invest" ${envOf(a)==='invest'?'selected':''}>Investasi</option></select></label>`;const wajibSel=`<label class="field">Pos wajib (khusus amplop Wajib)<select name="wajibId"><option value="">— Bukan pos tertentu —</option>${(envelopes.wajib||[]).map(w=>`<option value="${w.id}" ${a.wajibId===w.id?'selected':''}>${escapeHTML(w.name)}</option>`).join('')}</select></label>`;const pasteSel=`<label class="field">Tempel teks bukti bayar (opsional)<input id="paste-pay" placeholder="Tempel teks dari aplikasi bank/e-wallet…" autocomplete="off"></label><button type="button" class="secondary full" id="parse-pay">Baca teks</button>`;modal(id?'Edit transaksi':'Catat transaksi',pasteSel+`<label class="field">Jenis<select name="type"><option value="expense" ${a.type==='expense'?'selected':''}>Pengeluaran</option><option value="income" ${a.type==='income'?'selected':''}>Pemasukan</option></select></label>`+input('Nama transaksi','name',a.name,'text','maxlength="100"')+input('Nominal (Rp)','amount',a.amount,'number','min="1" max="1000000000000" step="1"')+input('Kategori','category',a.category)+envSel+wajibSel+input('Tanggal','date',a.date,'date'),f=>{const data={id:id||Date.now(),name:f.get('name').trim(),category:f.get('category').trim(),date:f.get('date'),amount:Number(f.get('amount')),type:f.get('type')};if(data.type==='expense'){data.envelope=['wajib','invest','monthly'].includes(f.get('envelope'))?f.get('envelope'):'monthly';const wid=Number(f.get('wajibId'));if(data.envelope==='wajib'&&wid>0)data.wajibId=wid;}transactions=id?transactions.map(t=>t.id===id?data:t):[data,...transactions];});}
function sellCalc(pos,lotsSold,price,feeSell){
 const proceeds=lotsSold*100*price-feeSell;
 const cost=Math.round((pos.lots*100*pos.price+pos.fee)/pos.lots*lotsSold);
 return {proceeds,cost,profit:Math.round(proceeds-cost),remainingLots:pos.lots-lotsSold};
}
function editSellStock(id){
 const pos=stocks.find(s=>s.id===id);if(!pos)return;
 modal('Jual saham '+pos.code,input('Jumlah lot dijual (maks '+pos.lots+')','lots','','number','min="1" max="'+pos.lots+'" step="1"')+input('Harga jual per lembar (Rp)','price','','number','min="1" step="0.01"')+input('Biaya jual (Rp)','fee',0,'number','min="0" step="0.01"')+input('Tanggal jual','date',new Date().toISOString().slice(0,10),'date'),f=>{
  const lots=Math.floor(Number(f.get('lots'))||0),price=Number(f.get('price'))||0,fee=Math.max(0,Number(f.get('fee'))||0),date=f.get('date');
  if(lots<1||lots>pos.lots){notify('Jumlah lot melebihi posisi.');return;}
  const c=sellCalc(pos,lots,price,fee);
  if(!(c.proceeds>0)){notify('Hasil penjualan harus lebih dari Rp0.');return;}
  sales=[...sales,{id:Date.now(),date,code:pos.code,lots,price,fee,proceeds:c.proceeds,cost:c.cost,profit:c.profit}];
  stocks=stocks.map(s=>s.id===pos.id?{...s,lots:s.lots-lots}:s).filter(s=>s.lots>0);
  transactions=[{id:Date.now()+1,date,name:'Jual '+pos.code+' '+lots+' lot',category:'Saham',type:'income',amount:c.proceeds,envelope:'invest'},...transactions];
 });
}
function editDividend(){
 modal('Catat dividen',input('Kode saham','code','','text','pattern="[A-Za-z]{4}" maxlength="4"')+input('Total dividen diterima (Rp)','amount','','number','min="1" step="1"')+input('Tanggal diterima','date',new Date().toISOString().slice(0,10),'date')+input('Catatan','note','','text','maxlength="80"'),f=>{
  const code=(f.get('code')||'').toUpperCase(),amount=Math.max(1,Number(f.get('amount'))||0),date=f.get('date'),note=(f.get('note')||'').trim();
  if(!/^[A-Z]{4}$/.test(code)){notify('Kode saham harus 4 huruf.');return;}
  dividends=[...dividends,{id:Date.now(),date,code,amount,note}];
  transactions=[{id:Date.now()+1,date,name:'Dividen '+code,category:'Dividen',type:'income',amount,envelope:'invest'},...transactions];
 });
}
function editStock(id){const a=stocks.find(s=>s.id===id)||{code:'',lots:'',price:'',fee:0,last:''};modal(id?'Edit posisi saham':'Tambah posisi saham',input('Kode saham','code',a.code,'text','pattern="[A-Za-z]{4}" maxlength="4"')+input('Jumlah lot','lots',a.lots,'number','min="1" step="1" max="1000000"')+input('Harga beli rata-rata per lembar (Rp)','price',a.price,'number','min="1" step="0.01"')+input('Total biaya beli (Rp)','fee',a.fee,'number','min="0" step="0.01"')+input('Harga terakhir manual (Rp)','last',a.last,'number','min="1" step="0.01"'),f=>{const data={id:id||Date.now(),code:f.get('code').toUpperCase(),lots:+f.get('lots'),price:+f.get('price'),fee:+f.get('fee'),last:+f.get('last')};stocks=id?stocks.map(s=>s.id===id?data:s):[...stocks,data];liveStatus='idle';});}
function editBudget(key){const cats=[...new Set(transactions.map(t=>t.category).filter(Boolean))];const datalist=`<datalist id="budget-categories">${cats.map(c=>`<option value="${escapeHTML(c)}">`).join('')}</datalist>`;const fields=key?`<p class="muted">Kategori: <strong>${escapeHTML(key)}</strong></p>`+input('Batas bulanan (Rp)','limit',budgets[key],'number','min="1" max="1000000000000" step="1"')+`<input type="hidden" name="category" value="${escapeHTML(key)}">`:`<label class="field">Kategori<input name="category" value="" type="text" list="budget-categories" maxlength="60" placeholder="mis. Makan siang" autocomplete="off" required></label>`+input('Batas bulanan (Rp)','limit','','number','min="1" max="1000000000000" step="1"')+datalist;modal(key?'Edit anggaran':'Anggaran baru',fields,f=>{const cat=(f.get('category')||'').trim();if(!cat)return;budgets={...budgets,[cat]:Math.max(1,Number(f.get('limit'))||0)};});}
function editRecurring(id){
 const a=(recurring||[]).find(r=>r.id===id)||{name:'',category:'Lainnya',type:'expense',amount:'',day:1,envelope:'monthly',wajibId:'',startMonth:new Date().toISOString().slice(0,7)};
 const wajibOpts=`<label class="field">Pos wajib (amplop Wajib)<select name="wajibId"><option value="">— Bukan pos tertentu —</option>${(envelopes.wajib||[]).map(w=>`<option value="${w.id}" ${a.wajibId===w.id?'selected':''}>${escapeHTML(w.name)}</option>`).join('')}</select></label>`;
 modal(id?'Edit aturan berulang':'Aturan berulang baru',
  `<label class="field">Jenis<select name="type"><option value="expense" ${a.type==='expense'?'selected':''}>Pengeluaran</option><option value="income" ${a.type==='income'?'selected':''}>Pemasukan</option></select></label>`
  +input('Nama','name',a.name,'text','maxlength="100"')
  +input('Kategori','category',a.category,'text','maxlength="60"')
  +input('Nominal (Rp)','amount',a.amount,'number','min="1" max="1000000000000" step="1"')
  +input('Tanggal tiap bulan','day',a.day,'number','min="1" max="28" step="1"')
  +`<label class="field">Amplop pengeluaran<select name="envelope"><option value="monthly" ${(a.envelope||'monthly')==='monthly'?'selected':''}>Bulanan</option><option value="wajib" ${a.envelope==='wajib'?'selected':''}>Pengeluaran wajib</option><option value="invest" ${a.envelope==='invest'?'selected':''}>Investasi</option></select></label>`
  +wajibOpts
  +(id?'':`<label class="field">Mulai bulan<input name="startMonth" type="month" value="${a.startMonth}" required></label>`),
  f=>{
   const base={name:f.get('name').trim(),category:f.get('category').trim()||'Lainnya',type:f.get('type'),amount:Math.max(1,Number(f.get('amount'))||0),day:Math.min(28,Math.max(1,Number(f.get('day'))||1))};
   if(base.type==='expense'){base.envelope=['wajib','invest','monthly'].includes(f.get('envelope'))?f.get('envelope'):'monthly';const wid=Number(f.get('wajibId'));if(base.envelope==='wajib'&&wid>0)base.wajibId=wid;else delete base.wajibId;}
   if(!base.name)return;
   recurring=id?(recurring||[]).map(r=>r.id===id?{...r,...base}:r):[...(recurring||[]),{id:Date.now(),...base,startMonth:f.get('startMonth')||new Date().toISOString().slice(0,7),lastRun:null,active:true}];
  });
}
function editWajib(id){const a=(envelopes.wajib||[]).find(w=>w.id===id)||{name:'',amount:'',day:1};modal(id?'Edit pengeluaran wajib':'Tambah pengeluaran wajib',input('Nama pengeluaran','name',a.name,'text','maxlength="60"')+input('Nominal tetap (Rp)','amount',a.amount,'number','min="1" max="1000000000000" step="1"')+input('Jatuh tempo tgl','day',a.day||1,'number','min="1" max="28" step="1"'),f=>{const name=f.get('name').trim(),amount=Math.max(1,Number(f.get('amount'))||0),day=Math.min(28,Math.max(1,Number(f.get('day'))||1));if(!name)return;envelopes.wajib=id?(envelopes.wajib||[]).map(w=>w.id===id?{...w,name,amount,day}:w):[...(envelopes.wajib||[]),{id:Date.now(),name,amount,day}];});}
function editInvestAmount(){modal('Investasi tetap bulanan',input('Nominal investasi tetap (Rp)','amount',envelopes.investAmount||0,'number','min="0" max="1000000000000" step="1"'),f=>{envelopes={...envelopes,investAmount:Math.max(0,Number(f.get('amount'))||0)};});}
function allocateSalary(){
 const wajibTotal=(envelopes.wajib||[]).reduce((s,w)=>s+w.amount,0),investAmt=envelopes.investAmount||0;
 const lastAlloc=[...allocations].sort((a,b)=>a.month.localeCompare(b.month)).pop();
 const salaryIncome=[...transactions].filter(t=>t.type==='income').sort((a,b)=>(b.date||'').localeCompare(a.date||''))[0];
 const defSalary=(lastAlloc&&lastAlloc.salary)||(salaryIncome&&salaryIncome.amount)||'';
 const monthDef=new Date().toISOString().slice(0,7);
 modal('Bagikan gaji',`<p class="muted">Urutan: pengeluaran wajib ${money(wajibTotal)} → investasi tetap ${money(investAmt)} → sisanya ke Bulanan. Gaji akan dicatat sebagai pemasukan sekaligus dibagi.</p>`+input('Nominal gaji (Rp)','salary',defSalary,'number','min="1" max="1000000000000" step="1"')+`<label class="field">Bulan<input name="month" type="month" value="${monthDef}" required></label>`,f=>{
  const salary=Math.max(1,Number(f.get('salary'))||0),month=f.get('month')||monthDef;
  if(allocations.some(a=>a.month===month)){notify('Gaji '+monthLabel(month)+' sudah dibagikan.');return;}
  if(salary<wajibTotal+investAmt){notify('Gaji '+money(salary)+' tidak cukup untuk wajib '+money(wajibTotal)+' + investasi '+money(investAmt)+'.');return;}
  const monthly=salary-wajibTotal-investAmt;
  allocations=[...allocations,{id:Date.now(),month,salary,wajib:wajibTotal,invest:investAmt,monthly}];
  const today=new Date().toISOString().slice(0,10);
  const dupSalary=transactions.some(t=>t.type==='income'&&t.category==='Gaji'&&(t.date||'').slice(0,7)===month&&t.amount===salary);
  if(!dupSalary)transactions=[{id:Date.now()+1,date:month===today.slice(0,7)?today:month+'-01',name:'Gaji bulanan',category:'Gaji',type:'income',amount:salary},...transactions];
 });
}
function transferToInvest(){
 const bal=envelopeBalances().monthly;
 modal('Pindahkan ke investasi',input(`Nominal dari Bulanan (maks ${bal>=0?money(bal):money(0)})`,'amount','','number','min="1" max="1000000000000" step="1"')+input('Catatan','note','','text','maxlength="80"'),f=>{
  const amount=Math.max(1,Number(f.get('amount'))||0);
  if(amount>envelopeBalances().monthly){notify('Nominal melebihi saldo Bulanan saat ini.');return;}
  transfers=[...transfers,{id:Date.now(),date:new Date().toISOString().slice(0,10),amount,note:(f.get('note')||'').trim()}];
 });
}
function editBorosThresholds(){
 modal('Ambang % boros',`<p class="muted">Di bawah ambang hemat = Hemat, sampai ambang boros = Normal, di atasnya = Boros.</p>`+input('Ambang hemat maks (%)','hemat',borosThresholds.hemat,'number','min="1" max="200" step="1"')+input('Ambang boros maks (%)','boros',borosThresholds.boros,'number','min="2" max="500" step="1"'),f=>{
  const hemat=Math.max(1,Number(f.get('hemat'))||50),boros=Math.max(2,Number(f.get('boros'))||80);
  if(hemat>=boros){notify('Ambang hemat harus lebih kecil dari ambang boros.');return;}
  borosThresholds={hemat,boros};
 });
}
let toastTimer=null;
function notify(message,undoFn){
 const el=document.querySelector('#toast'),msg=document.querySelector('#toast-msg'),btn=document.querySelector('#toast-undo');
 if(msg)msg.textContent=message; else el.textContent=message;
 if(btn){btn.hidden=!undoFn;btn.onclick=undoFn?()=>{undoFn();el.classList.remove('visible');btn.hidden=true;}:null;}
 el.classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(()=>{el.classList.remove('visible');if(btn)btn.hidden=true;},4000);
}
function restoreAt(list,index,item){const arr=[...list];arr.splice(Math.min(index,arr.length),0,item);return arr;}
document.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;
 if(b.dataset.tab||b.dataset.go){tab=b.dataset.tab||b.dataset.go;render();window.scrollTo({top:0,behavior:'smooth'});}
 if(b.hasAttribute('data-opening')){modal('Atur saldo awal',`<p class="muted">Saldo kas sebelum transaksi yang tercatat. Bukan pemasukan, hanya titik awal perhitungan.</p>`+input('Saldo awal (Rp)','opening',openingBalance,'number','min="0" max="1000000000000"'),f=>{openingBalance=Math.max(0,Number(f.get('opening'))||0);});}
 if(b.dataset.add)editTransaction(null,b.dataset.add);
 if(b.dataset.edit)editTransaction(+b.dataset.edit);
 if(b.dataset.delete){const idx=transactions.findIndex(t=>t.id===+b.dataset.delete);if(idx>=0&&confirm('Hapus transaksi ini?')){const item=transactions[idx];transactions=transactions.filter(t=>t.id!==item.id);render();notify('Transaksi terhapus.',()=>{transactions=restoreAt(transactions,idx,item);render();});}}
 if(b.dataset.stockDelete){const idx=stocks.findIndex(s=>s.id===+b.dataset.stockDelete);if(idx>=0&&confirm('Hapus posisi saham ini?')){const item=stocks[idx];stocks=stocks.filter(s=>s.id!==item.id);render();notify('Posisi saham terhapus.',()=>{stocks=restoreAt(stocks,idx,item);render();});}}
 if(b.id==='add-goal')modal('Tujuan baru',input('Nama tujuan','name')+input('Target (Rp)','target','','number','min="1" max="1000000000000"')+input('Saldo terkumpul (Rp)','saved',0,'number','min="0" max="1000000000000"'),f=>goals.push({id:Date.now(),name:f.get('name'),target:+f.get('target'),saved:+f.get('saved')}));
 if(b.dataset.fund){const g=goals.find(g=>g.id===+b.dataset.fund);modal('Perbarui saldo tujuan',`<p class="muted">${escapeHTML(g.name)} · Tidak memindahkan saldo kas.</p>`+input('Saldo terkumpul (Rp)','saved',g.saved,'number','min="0" max="1000000000000"'),f=>g.saved=+f.get('saved'));}
 if(b.dataset.goalEdit){const g=goals.find(g=>g.id===+b.dataset.goalEdit);if(g)modal('Edit tujuan',input('Nama tujuan','name',g.name)+input('Target (Rp)','target',g.target,'number','min="1" max="1000000000000"')+input('Saldo terkumpul (Rp)','saved',g.saved,'number','min="0" max="1000000000000"'),f=>{g.name=f.get('name').trim()||g.name;g.target=Math.max(1,+f.get('target'));g.saved=Math.max(0,+f.get('saved'));});}
 if(b.dataset.goalDelete){const idx=goals.findIndex(g=>g.id===+b.dataset.goalDelete);if(idx>=0&&confirm('Hapus tujuan tabungan ini?')){const item=goals[idx];goals=goals.filter(g=>g.id!==item.id);render();notify('Tujuan tabungan terhapus.',()=>{goals=restoreAt(goals,idx,item);render();});}}
 if(b.dataset.sell)editSellStock(+b.dataset.sell);
 if(b.hasAttribute('data-div-add'))editDividend();
 if(b.id==='add-stock'||b.dataset.stock)editStock(+b.dataset.stock||null);
 if(b.hasAttribute('data-refresh-prices'))refreshPrices();
 if(b.hasAttribute('data-boros-edit'))editBorosThresholds();
 if(b.hasAttribute('data-alloc-add'))allocateSalary();
 if(b.dataset.wajibPay){const w=(envelopes.wajib||[]).find(x=>x.id===+b.dataset.wajibPay);if(w){const left=Math.max(0,w.amount-wajibPaid(w,new Date().toISOString().slice(0,7)));if(left>0)editTransaction(null,'expense',{name:w.name,category:'Wajib',amount:left,envelope:'wajib',wajibId:w.id});else notify(w.name+' sudah lunas bulan ini.');}}
 if(b.hasAttribute('data-transfer-add'))transferToInvest();
 if(b.hasAttribute('data-wajib-add'))editWajib(null);
 if(b.dataset.wajibEdit)editWajib(+b.dataset.wajibEdit);
 if(b.dataset.wajibDelete){const idx=(envelopes.wajib||[]).findIndex(x=>x.id===+b.dataset.wajibDelete);const w=idx>=0?envelopes.wajib[idx]:null;if(w&&confirm('Hapus pengeluaran wajib '+w.name+' dari daftar?')){envelopes={...envelopes,wajib:(envelopes.wajib||[]).filter(x=>x.id!==w.id)};render();notify('Pos wajib terhapus.',()=>{envelopes={...envelopes,wajib:restoreAt(envelopes.wajib||[],idx,w)};render();});}}
 if(b.hasAttribute('data-invest-edit'))editInvestAmount();
 if(b.hasAttribute('data-rec-add'))editRecurring(null);
 if(b.dataset.recEdit)editRecurring(+b.dataset.recEdit);
 if(b.dataset.recToggle){recurring=(recurring||[]).map(r=>r.id===+b.dataset.recToggle?{...r,active:!r.active}:r);render();}
 if(b.dataset.recDelete){const idx=(recurring||[]).findIndex(x=>x.id===+b.dataset.recDelete);const r=idx>=0?recurring[idx]:null;if(r&&confirm('Hapus aturan berulang '+r.name+'? Transaksi yang sudah dibuat tidak ikut terhapus.')){recurring=(recurring||[]).filter(x=>x.id!==r.id);render();notify('Aturan berulang terhapus.',()=>{recurring=restoreAt(recurring||[],idx,r);render();});}}
 if(b.hasAttribute('data-budget-add'))editBudget(null);
 if(b.dataset.budgetEdit)editBudget(b.dataset.budgetEdit);
 if(b.dataset.budgetDelete){if(confirm('Hapus anggaran kategori ini?')){const next={...budgets};delete next[b.dataset.budgetDelete];budgets=next;render();}}
 if(b.id==='unsaved-save'){if(window.ruangSync&&window.ruangSync.save)window.ruangSync.save();return;}
 if(b.id==='backup-download'){if(window.ruangBackup)window.ruangBackup.download();return;}
 if(b.id==='backup-restore'){const f=document.querySelector('#backup-file');if(f){f.value='';f.click();}return;}
 if(b.id==='connection'){if(window.ruangConnectionDialog){window.ruangConnectionDialog();return;}modal('Status integrasi',`<p><strong>Google Sheets:</strong> belum terhubung.</p><p class="muted">Diperlukan Google OAuth Client ID, domain aplikasi yang diizinkan, serta Google Sheets API.</p><p><strong>Mentor AI:</strong> simulasi lokal.</p><p class="muted">Layanan AI memerlukan backend dan kunci API server. Preview ini tidak meminta password atau menyimpan data keuangan ke perangkat.</p>`,()=>{});dialog.querySelector('.form-actions .primary').remove();}
 if(b.hasAttribute('data-clear-chat')){if(confirm('Bersihkan semua riwayat chat mentor?')){chat=[];render();notify('Riwayat chat dibersihkan.');}return;}
 if(b.dataset.prompt){sendMentor(b.textContent.trim());return;}
 if(b.id==='parse-pay'){
  const inp=document.querySelector('#paste-pay'),form=inp?inp.closest('form'):null;if(!inp||!form)return;
  const p=parsePaymentText(inp.value);
  if(!p.amount){notify('Nominal tidak terbaca. Tempel teks bukti bayar yang berisi nominal.');return;}
  const set=(n,v)=>{const el=form.querySelector('[name="'+n+'"]');if(el&&v!==undefined&&v!=='')el.value=v;};
  set('type','expense');set('name',p.name);set('amount',p.amount);set('category',p.category);if(p.date)set('date',p.date);
  notify('Terbaca: '+p.name+' '+money(p.amount));return;
 }
 if(b.id==='report-export'){
  const {income,expense,net,byCat}=reportData(),bo=borosStats(reportMonth),sisa=monthlyThrough(reportMonth);
  const cell=s=>'"'+String(s).replace(/^[=+@\-]/,"'$&").replace(/"/g,'""')+'"';
  const rows=[['Laporan Ruang',monthLabel(reportMonth)],['Pemasukan',income],['Pengeluaran',expense],['Arus kas bersih',net],['% Boros',bo.pct===null?'':Math.round(bo.pct)],['Status boros',bo.label],['Jatah Bulanan',bo.alloc?bo.alloc.monthly:0],['Pengeluaran Bulanan',bo.spent],['Sisa Bulanan bergulir',sisa],[],['Pengeluaran per kategori','Nominal'],...Object.entries(byCat).sort((a,b2)=>b2[1]-a[1]).map(([c,amt])=>[c,amt])];
  const csv='\uFEFF'+rows.map(r=>r.map(cell).join(',')).join('\r\n');
  const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8;'}));const a=document.createElement('a');a.href=url;a.download='ruang-laporan-'+reportMonth+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);return;
 }
 if(b.id==='export'){const cell=s=>'"'+String(s).replace(/^[=+@\-]/,"'$&").replace(/"/g,'""')+'"';const csv='\uFEFF'+[['Tanggal','Nama','Kategori','Jenis','Nominal'],...transactions.map(t=>[t.date,t.name,t.category,t.type,t.amount])].map(r=>r.map(cell).join(',')).join('\r\n');const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8;'}));const a=document.createElement('a');a.href=url;a.download='ruang-transaksi.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
});
function filter(){const q=document.querySelector('#search').value.toLowerCase(),type=document.querySelector('#filter').value;document.querySelector('#transaction-list').innerHTML=transactionRows(transactions.filter(t=>(type==='all'||t.type===type)&&(t.name+' '+t.category).toLowerCase().includes(q)));}
document.addEventListener('input',e=>{if(e.target.id==='search')filter();});
document.addEventListener('change',e=>{
 if(e.target.id==='filter')filter();
 if(e.target.id==='report-month'){reportMonth=e.target.value||new Date().toISOString().slice(0,7);render();}
 if(e.target.id==='backup-file'){
  const input=e.target,file=input.files&&input.files[0];input.value='';
  if(!file||!window.ruangBackup)return;
  file.text().then(text=>{
   if(!confirm('Ganti semua data saat ini dengan isi cadangan?'))return;
   try{
    window.ruangBackup.restore(text);
    const conn=window.ruangSync&&window.ruangSync.connected&&window.ruangSync.connected();
    notify('Cadangan dipulihkan.'+(conn?' Tekan Simpan ke Sheets agar tersimpan.':''));
   }catch(err){notify('Gagal memulihkan: '+err.message);}
  }).catch(()=>notify('Gagal membaca file cadangan.'));
 }
});
document.addEventListener('submit',e=>{if(e.target.id==='mentor-form'){e.preventDefault();sendMentor(e.target.querySelector('#mentor-input').value);}});
render();
