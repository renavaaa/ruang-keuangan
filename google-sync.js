(() => {
  let file = '', baseline = '', busy = false, connected = false, email = '', lastSaved = '';
  const escapeHTML = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

  // Onboarding panel: only visible while Google is not connected.
  const panel = document.createElement('section');
  panel.className = 'card section-space';
  panel.hidden = true;
  panel.innerHTML = '<h2>Simpan di Google Sheets</h2><p id="sync-status" class="muted" role="status">Belum terhubung. Data saat ini adalah demo.</p><div class="quick-actions"><button class="primary" id="google-connect">Hubungkan Google</button></div><p class="small muted">Data keuanganmu disimpan di spreadsheet pribadi pada Drive-mu. Aplikasi hanya mengakses file yang dibuatnya sendiri.</p>';
  document.querySelector('.workspace-label').before(panel);
  const status = panel.querySelector('#sync-status');
  const connect = panel.querySelector('#google-connect');

  const serial = () => JSON.stringify({version:1,transactions,goals,stocks,openingBalance,budgets,envelopes,allocations,transfers,recurring,borosThresholds,sales,dividends});
  const initialSerial = serial();
  // Normalizes older snapshots (no openingBalance/budgets) so comparisons stay stable.
  const norm = raw => { try { const d=JSON.parse(raw); return JSON.stringify({version:1,transactions:d.transactions,goals:d.goals,stocks:d.stocks,openingBalance:d.openingBalance??0,budgets:d.budgets??{},envelopes:d.envelopes??{wajib:[],investAmount:0},allocations:d.allocations??[],transfers:d.transfers??[],recurring:d.recurring??[],borosThresholds:d.borosThresholds??{hemat:50,boros:80},sales:d.sales??[],dividends:d.dividends??[]}); } catch { return raw; } };
  function refreshUnsaved(){if(typeof window.refreshUnsavedBar==='function')window.refreshUnsavedBar();}

  function setStatus(message){status.textContent=message;const el=document.querySelector('#conn-status');if(el)el.textContent=message;}
  function buttons(){connect.disabled=busy;['#conn-save','#conn-load'].forEach(sel=>{const b=document.querySelector(sel);if(b)b.disabled=busy;});}

  async function api(url,options={}){
    const r=await fetch('/api/google',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url,method:options.method||'GET',body:options.body?JSON.parse(options.body):undefined})});
    const data=await r.json();
    if(!r.ok)throw new Error(typeof data.error==='string'?data.error:(data.error?.message||`Google API: ${r.status}`));
    return data;
  }
  const sheetURL=()=>`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(file)}`;
  async function read(){const r=await api(sheetURL()+'/values/'+encodeURIComponent('RuangData!A2:A'));return (r.values||[]).map(row=>(row&&row[0])||'').join('');}
  function validate(raw){
    const d=JSON.parse(raw);
    if(!d||typeof d!=='object'||Array.isArray(d)||d.version!==1 || !['transactions','goals','stocks'].every(k=>Array.isArray(d[k])))throw new Error('Format data tidak dikenali. Data lokal tidak diubah.');
    const number=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
    if(!d.transactions.every(t=>number(t.id)&&number(t.amount)&&typeof t.name==='string'&&typeof t.category==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(t.date)&&['income','expense'].includes(t.type)) || !d.goals.every(g=>number(g.id)&&typeof g.name==='string'&&number(g.target)&&g.target>0&&number(g.saved)) || !d.stocks.every(s=>number(s.id)&&/^[A-Z]{4}$/.test(s.code)&&number(s.lots)&&s.lots>0&&number(s.price)&&number(s.last)&&number(s.fee)))throw new Error('Isi data tidak valid. Data lokal tidak diubah.');
    if(d.openingBalance!==undefined && !number(d.openingBalance))throw new Error('Saldo awal tidak valid. Data lokal tidak diubah.');
    if(d.budgets!==undefined && (typeof d.budgets!=='object'||d.budgets===null||Array.isArray(d.budgets)||!Object.entries(d.budgets).every(([k,v])=>k.trim()&&typeof v==='number'&&Number.isFinite(v)&&v>=0)))throw new Error('Anggaran tidak valid. Data lokal tidak diubah.');
    if(!d.transactions.every(t=>t.envelope===undefined||['monthly','wajib','invest'].includes(t.envelope)))throw new Error('Label amplop transaksi tidak valid. Data lokal tidak diubah.');
    if(!d.transactions.every(t=>t.wajibId===undefined||number(t.wajibId)))throw new Error('Pos wajib transaksi tidak valid. Data lokal tidak diubah.');
    if(d.envelopes!==undefined){const e=d.envelopes;if(!e||typeof e!=='object'||Array.isArray(e)||!Array.isArray(e.wajib)||!number(e.investAmount)||!e.wajib.every(w=>number(w.id)&&typeof w.name==='string'&&w.name.trim()&&number(w.amount)))throw new Error('Daftar amplop tidak valid. Data lokal tidak diubah.');}
    if(d.allocations!==undefined && (!Array.isArray(d.allocations)||!d.allocations.every(a=>number(a.id)&&/^\d{4}-\d{2}$/.test(a.month||'')&&number(a.salary)&&number(a.wajib)&&number(a.invest)&&number(a.monthly))))throw new Error('Pembagian gaji tidak valid. Data lokal tidak diubah.');
    if(d.transfers!==undefined && (!Array.isArray(d.transfers)||!d.transfers.every(t=>number(t.id)&&/^\d{4}-\d{2}-\d{2}$/.test(t.date||'')&&number(t.amount)&&typeof t.note==='string')))throw new Error('Pindahan amplop tidak valid. Data lokal tidak diubah.');
    if(d.recurring!==undefined && (!Array.isArray(d.recurring)||!d.recurring.every(r=>number(r.id)&&typeof r.name==='string'&&r.name.trim()&&typeof r.category==='string'&&['income','expense'].includes(r.type)&&number(r.amount)&&r.amount>0&&Number.isInteger(r.day)&&r.day>=1&&r.day<=28&&/^\d{4}-\d{2}$/.test(r.startMonth||'')&&(r.lastRun===null||r.lastRun===undefined||/^\d{4}-\d{2}$/.test(r.lastRun))&&(r.envelope===undefined||['monthly','wajib','invest'].includes(r.envelope))&&(r.wajibId===undefined||number(r.wajibId))&&typeof r.active==='boolean')))throw new Error('Aturan berulang tidak valid. Data lokal tidak diubah.');
    if(d.borosThresholds!==undefined){const t=d.borosThresholds;if(!t||typeof t!=='object'||Array.isArray(t)||!number(t.hemat)||!number(t.boros)||t.hemat<=0||t.hemat>=t.boros||t.boros>500)throw new Error('Ambang boros tidak valid. Data lokal tidak diubah.');}
    if(d.sales!==undefined && (!Array.isArray(d.sales)||!d.sales.every(s=>number(s.id)&&/^\d{4}-\d{2}-\d{2}$/.test(s.date||'')&&/^[A-Z]{4}$/.test(s.code||'')&&number(s.lots)&&s.lots>0&&number(s.price)&&number(s.fee)&&number(s.proceeds)&&number(s.cost)&&typeof s.profit==='number'&&Number.isFinite(s.profit))))throw new Error('Riwayat penjualan saham tidak valid. Data lokal tidak diubah.');
    if(d.dividends!==undefined && (!Array.isArray(d.dividends)||!d.dividends.every(x=>number(x.id)&&/^\d{4}-\d{2}-\d{2}$/.test(x.date||'')&&/^[A-Z]{4}$/.test(x.code||'')&&number(x.amount)&&x.amount>0&&typeof x.note==='string')))throw new Error('Riwayat dividen tidak valid. Data lokal tidak diubah.');
    if(d.envelopes!==undefined && !(d.envelopes.wajib||[]).every(w=>w.day===undefined||(Number.isInteger(w.day)&&w.day>=1&&w.day<=28)))throw new Error('Tanggal jatuh tempo wajib tidak valid. Data lokal tidak diubah.');
    return d;
  }
  function apply(raw){const d=validate(raw);transactions=d.transactions;goals=d.goals;stocks=d.stocks;openingBalance=d.openingBalance??0;budgets=d.budgets??{};envelopes=d.envelopes??{wajib:[],investAmount:0};allocations=d.allocations??[];transfers=d.transfers??[];recurring=d.recurring??[];borosThresholds=d.borosThresholds??{hemat:50,boros:80};sales=d.sales??[];dividends=d.dividends??[];baseline=serial();render();refreshUnsaved();}
  async function write(raw){
    // A compact initial snapshot; cap below the Sheets per-cell character limit.
    if(raw.length>1000000)throw new Error('Batas penyimpanan tercapai. Ekspor data sebelum menambah transaksi.');
    // Split the snapshot across cells so one cell never hits Sheets' ~50k character ceiling.
    const CHUNK=40000,chunks=[];
    for(let i=0;i<raw.length;){
      let end=Math.min(raw.length,i+CHUNK);
      // Never split a surrogate pair (emoji) across two cells.
      const last=raw.charCodeAt(end-1);
      if(end<raw.length&&last>=0xD800&&last<=0xDBFF)end--;
      chunks.push(raw.slice(i,end));i=end;
    }
    if(!chunks.length)chunks.push('');
    const tables=[
      {range:'RuangData!A1:A'+(chunks.length+1),values:[['Ruang snapshot v1'],...chunks.map(c=>[c])]},
      {range:'Transaksi!A1:F'+(transactions.length+1),values:[['ID Transaksi','Tanggal Transaksi','Keterangan','Kategori','Arus Dana','Nominal (Rp)'],...transactions.map(t=>[t.id,t.date,t.name,t.category,t.type==='income'?'Pemasukan':'Pengeluaran',t.amount])]},
      {range:'Tabungan!A1:D'+(goals.length+1),values:[['ID Tujuan','Tujuan Tabungan','Target Dana (Rp)','Dana Terkumpul (Rp)'],...goals.map(g=>[g.id,g.name,g.target,g.saved])]},
      {range:'Saham!A1:F'+(stocks.length+1),values:[['ID Posisi','Kode Saham','Jumlah Lot','Harga Beli Rata-rata (Rp/Lembar)','Total Biaya Beli (Rp)','Harga Manual (Rp/Lembar)'],...stocks.map(s=>[s.id,s.code,s.lots,s.price,s.fee,s.last])]}
    ];
    // Clear projection tails as well as current rows in one atomic spreadsheet request.
    const requests=[0,1,2,3].map(sheetId=>({updateCells:{range:{sheetId},fields:'userEnteredValue'}}));
    tables.forEach((t,index)=>requests.push({updateCells:{start:{sheetId:index,rowIndex:0,columnIndex:0},rows:t.values.map(row=>({values:row.map(v=>({userEnteredValue:typeof v==='number'?{numberValue:v}:{stringValue:String(v)}}))})),fields:'userEnteredValue'}}));
    requests.push(...sheetFormatting(tables));
    await api(sheetURL()+':batchUpdate',{method:'POST',body:JSON.stringify({requests})});
  }
  function sheetFormatting(tables){
    const requests=[];
    const green={red:0.07,green:0.25,blue:0.20};
    const ink={red:0.09,green:0.18,blue:0.16};
    const colors=[green,{red:0.08,green:0.62,blue:0.51},{red:0.27,green:0.44,blue:0.70}];
    for(let sheetId=1;sheetId<=3;sheetId++){
      const cols=tables[sheetId].values[0].length;
      const rows=Math.max(2,tables[sheetId].values.length);
      requests.push(
        {updateSheetProperties:{properties:{sheetId,gridProperties:{frozenRowCount:1,hideGridlines:true},tabColorStyle:{rgbColor:colors[sheetId-1]}},fields:'gridProperties.frozenRowCount,gridProperties.hideGridlines,tabColorStyle'}},
        {repeatCell:{range:{sheetId,startColumnIndex:0,endColumnIndex:cols},cell:{userEnteredFormat:{backgroundColor:{red:1,green:1,blue:1},textFormat:{fontFamily:'Arial',fontSize:10,foregroundColor:ink},verticalAlignment:'MIDDLE'}},fields:'userEnteredFormat'}},
        {repeatCell:{range:{sheetId,startRowIndex:0,endRowIndex:1,startColumnIndex:0,endColumnIndex:cols},cell:{userEnteredFormat:{backgroundColor:green,textFormat:{fontFamily:'Arial',fontSize:10,bold:true,foregroundColor:{red:1,green:1,blue:1}},wrapStrategy:'WRAP',verticalAlignment:'MIDDLE'}},fields:'userEnteredFormat'}},
        {updateDimensionProperties:{range:{sheetId,dimension:'ROWS',startIndex:0,endIndex:1},properties:{pixelSize:54},fields:'pixelSize'}},
        {updateDimensionProperties:{range:{sheetId,dimension:'COLUMNS',startIndex:0,endIndex:cols},properties:{pixelSize:190},fields:'pixelSize'}},
        {updateDimensionProperties:{range:{sheetId,dimension:'COLUMNS',startIndex:0,endIndex:1},properties:{hiddenByUser:true},fields:'hiddenByUser'}},
        {setBasicFilter:{filter:{range:{sheetId,startRowIndex:0,endRowIndex:rows,startColumnIndex:0,endColumnIndex:cols}}}},
        {repeatCell:{range:{sheetId,startRowIndex:0,endRowIndex:1,startColumnIndex:0,endColumnIndex:cols},cell:{note:'Laporan dari aplikasi Ruang. Lakukan perubahan melalui aplikasi lalu Simpan ke Sheets. Edit langsung di tab laporan tidak disinkronkan kembali ke aplikasi.'},fields:'note'}}
      );
      const start=sheetId===1?5:sheetId===2?2:3;
      requests.push({repeatCell:{range:{sheetId,startRowIndex:1,startColumnIndex:start,endColumnIndex:cols},cell:{userEnteredFormat:{numberFormat:{type:'NUMBER',pattern:'"Rp" #,##0.##'},horizontalAlignment:'RIGHT'}},fields:'userEnteredFormat.numberFormat,userEnteredFormat.horizontalAlignment'}});
    }
    requests.push({updateSheetProperties:{properties:{sheetId:0,hidden:true},fields:'hidden'}});
    return requests;
  }
  async function findFile(){
    const q="trashed = false and mimeType = 'application/vnd.google-apps.spreadsheet' and appProperties has { key='ruangApp' and value='personal-v1' }";
    const r=await api('https://www.googleapis.com/drive/v3/files?'+new URLSearchParams({q,fields:'files(id,name)',pageSize:'100'}));
    if(r.files.length>1)throw new Error('Ditemukan lebih dari satu spreadsheet Ruang. Rapikan file duplikat di Drive sebelum menyambung.');
    if(r.files.length)return r.files[0].id;
    if(!confirm('Buat spreadsheet Ruang baru dengan data kosong? Data demo tidak akan disalin.'))throw new Error('Pembuatan spreadsheet dibatalkan.');
    const created=await api('https://sheets.googleapis.com/v4/spreadsheets',{method:'POST',body:JSON.stringify({properties:{title:'Ruang — Keuangan Pribadi'},sheets:['RuangData','Transaksi','Tabungan','Saham'].map((title,sheetId)=>({properties:{title,sheetId}}))})});
    await api('https://www.googleapis.com/drive/v3/files/'+created.spreadsheetId,{method:'PATCH',body:JSON.stringify({appProperties:{ruangApp:'personal-v1'}})});
    return created.spreadsheetId;
  }

  async function run(action){
    if(busy)return;
    busy=true;buttons();
    try{await action();}
    catch(e){if(!connected)panel.hidden=false;setStatus('Gagal: '+e.message);if(typeof notify==='function')notify('Gagal: '+e.message);}
    finally{busy=false;buttons();}
  }

  async function saveAction(){
    setStatus('Memeriksa perubahan di cloud…');
    const remote=await read();
    const empty=JSON.stringify({version:1,transactions:[],goals:[],stocks:[],openingBalance:0,budgets:{},envelopes:{wajib:[],investAmount:0},allocations:[],transfers:[],recurring:[],borosThresholds:{hemat:50,boros:80},sales:[],dividends:[]});
    if(norm(remote)!==baseline && !(remote===''&&baseline===empty))throw new Error('Data cloud telah berubah di perangkat lain. Salin perubahan lokal yang diperlukan, lalu gunakan Muat ulang. Tidak ada data ditimpa.');
    const snapshot=serial();
    await write(snapshot);
    baseline=snapshot;
    refreshUnsaved();
    lastSaved=new Date().toLocaleTimeString('id-ID');
    setStatus('Tersimpan di Google Sheets pada '+lastSaved+'.');
    if(typeof notify==='function')notify('Tersimpan ke Google Sheets.');
  }
  async function loadAction(){
    const raw=await read();
    if(!raw)throw new Error('Cloud masih kosong. Simpan terlebih dahulu.');
    apply(raw);
    setStatus('Data terbaru berhasil dimuat.');
    if(typeof notify==='function')notify('Data dimuat dari Google Sheets.');
  }
  function doSave(){return run(saveAction);}
  function doLoad(){if(!confirm('Buang perubahan lokal yang belum disimpan dan muat ulang dari Google Sheets?'))return;return run(loadAction);}
  function doConnect(){if(connected&&serial()!==baseline&&!confirm('Ada perubahan belum disimpan. Lanjutkan login ulang?'))return;location.assign('/api/auth/login');}
  function doDisconnect(){if(!confirm('Keluar dari perangkat ini? Perubahan yang belum disimpan akan hilang.'))return;run(async()=>{const r=await fetch('/api/auth/logout',{method:'POST'});if(!r.ok)throw new Error('Logout gagal. Coba lagi.');connected=false;location.reload();});}

  // Post-login actions live in the compact connection dialog instead of a big panel.
  function openConnectionDialog(){
    const dlg=document.querySelector('#editor'),box=document.querySelector('#dialog-content');
    if(!dlg||!box)return;
    const body=connected
      ? `<p><strong>Google Sheets:</strong> terhubung${email?' sebagai '+escapeHTML(email):''}.</p><p class="muted small">${lastSaved?'Terakhir disimpan '+escapeHTML(lastSaved)+'.':'Belum ada perubahan yang disimpan pada sesi ini.'}</p><p id="conn-status" class="small muted" role="status"></p><div class="quick-actions"><button class="primary" id="conn-save">Simpan ke Sheets</button><button class="secondary" id="conn-load">Muat ulang</button></div><button class="text-button" id="conn-disconnect">Putuskan sesi</button><p class="small muted">Perubahan disimpan manual. Hindari mengedit di dua perangkat bersamaan.</p>`
      : `<p><strong>Google Sheets:</strong> belum terhubung.</p><p class="muted small">Hubungkan Google untuk menyimpan data keuanganmu ke spreadsheet pribadi di Drive.</p><p id="conn-status" class="small muted" role="status"></p><div class="quick-actions"><button class="primary" id="conn-connect">Hubungkan Google</button></div>`;
    box.innerHTML=`<div class="section-title"><h2>Status koneksi</h2><button class="close" aria-label="Tutup">×</button></div>${body}`;
    dlg.showModal();
    box.querySelectorAll('.close').forEach(b=>b.onclick=()=>dlg.close());
    const on=id=>box.querySelector('#'+id);
    if(on('conn-connect'))on('conn-connect').onclick=()=>{dlg.close();doConnect();};
    if(on('conn-save'))on('conn-save').onclick=()=>doSave();
    if(on('conn-load'))on('conn-load').onclick=()=>doLoad();
    if(on('conn-disconnect'))on('conn-disconnect').onclick=()=>{dlg.close();doDisconnect();};
  }
  window.ruangConnectionDialog=openConnectionDialog;

  connect.onclick=doConnect;

  function markConnected(){
    connected=true;panel.hidden=true;
    const tag=document.querySelector('.demo-tag');if(tag)tag.textContent='GOOGLE SHEETS';
    const note=document.querySelector('main > aside.demo');if(note)note.textContent='Data Google Sheets · Simpan manual setelah perubahan.';
    refreshUnsaved();
    buttons();
  }

  async function restore(){
    const r=await fetch('/api/auth/session',{cache:'no-store'});
    if(!r.ok)throw new Error('Backend sesi belum tersedia. Periksa deployment dan konfigurasi server.');
    const session=await r.json();
    if(!session.authenticated){connected=false;panel.hidden=false;buttons();refreshUnsaved();return;}
    email=session.email||'';
    setStatus('Memuat spreadsheet untuk '+email+'…');
    file=await findFile();
    let raw=await read();
    if(!raw)raw=JSON.stringify({version:1,transactions:[],goals:[],stocks:[],openingBalance:0,budgets:{},envelopes:{wajib:[],investAmount:0},allocations:[],transfers:[],recurring:[],borosThresholds:{hemat:50,boros:80},sales:[],dividends:[]});
    apply(raw);markConnected();
    setStatus('Terhubung sebagai '+email+'. Data berhasil dimuat.');
  }
  run(restore);

  window.ruangSync={dirty:()=>connected&&serial()!==baseline,save:()=>doSave(),connected:()=>connected};

  // Full JSON backup made and restored on the device; never uploaded by itself.
  function downloadBackup(){
    const payload={app:'ruang',version:1,exportedAt:new Date().toISOString(),transactions,goals,stocks,openingBalance,budgets,envelopes,allocations,transfers,recurring,borosThresholds,sales,dividends};
    const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}));
    const a=document.createElement('a');a.href=url;a.download='ruang-cadangan-'+new Date().toISOString().slice(0,10)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  // Validates like a Sheets snapshot, applies locally, and leaves baseline untouched so a connected device shows "belum disimpan".
  function restoreBackup(text){
    const raw=String(text??'').replace(/^\uFEFF/,'').trim();
    if(raw.length>2000000)throw new Error('File cadangan terlalu besar.');
    let parsed;try{parsed=JSON.parse(raw);}catch{throw new Error('File bukan JSON yang valid.');}
    if(parsed&&typeof parsed==='object'&&parsed.app!==undefined&&parsed.app!=='ruang')throw new Error('File bukan cadangan Ruang.');
    const d=validate(raw);
    transactions=d.transactions;goals=d.goals;stocks=d.stocks;openingBalance=d.openingBalance??0;budgets=d.budgets??{};envelopes=d.envelopes??{wajib:[],investAmount:0};allocations=d.allocations??[];transfers=d.transfers??[];recurring=d.recurring??[];borosThresholds=d.borosThresholds??{hemat:50,boros:80};sales=d.sales??[];dividends=d.dividends??[];liveStatus='idle';
    render();refreshUnsaved();
  }
  window.ruangBackup={download:downloadBackup,restore:restoreBackup};

  window.addEventListener('beforeunload',e=>{if(connected?serial()!==baseline:serial()!==initialSerial){e.preventDefault();e.returnValue='';}});
})();
