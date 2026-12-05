(() => {
  const CLIENT = '506456817315-d6frh7b9216l05hib2pqj1vlm00sq482.apps.googleusercontent.com';
  let token = '', expires = 0, file = '', baseline = '', busy = false, connected = false;
  const panel = document.createElement('section');
  panel.className = 'card section-space';
  panel.innerHTML = '<h2>Penyimpanan Google Sheets</h2><p id="sync-status" class="muted" role="status">Belum terhubung. Data saat ini adalah demo.</p><div class="quick-actions"><button class="primary" id="google-connect">Hubungkan Google</button><button class="secondary" id="google-save" disabled>Simpan ke Sheets</button><button class="secondary" id="google-load" disabled>Muat ulang</button></div><button class="text-button" id="google-disconnect" hidden>Putuskan sesi</button><p class="small muted">Simpan secara manual setelah mengedit. Hindari mengedit bersamaan di dua perangkat. Token hanya berlaku selama sesi; sambungkan ulang bila kedaluwarsa.</p>';
  document.querySelector('.workspace-label').before(panel);
  const status = panel.querySelector('#sync-status');
  const connect = panel.querySelector('#google-connect');
  const save = panel.querySelector('#google-save');
  const load = panel.querySelector('#google-load');
  const disconnect = panel.querySelector('#google-disconnect');
  const serial = () => JSON.stringify({version:1,transactions,goals,stocks});
  function buttons(){connect.disabled=busy;save.disabled=load.disabled=busy||!connected;disconnect.hidden=!connected;}
  async function api(url,options={}){
    if(!token || Date.now()>=expires)throw new Error('Sesi Google kedaluwarsa. Klik Hubungkan Google lagi.');
    const r=await fetch(url,{...options,headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json',...options.headers}});
    const data=await r.json();
    if(!r.ok)throw new Error(data.error?.message||`Google API: ${r.status}`);
    return data;
  }
  const sheetURL=()=>`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(file)}`;
  async function read(){const r=await api(sheetURL()+'/values/'+encodeURIComponent('RuangData!A2'));return r.values?.[0]?.[0]||'';}
  function validate(raw){
    const d=JSON.parse(raw);
    if(d.version!==1 || !['transactions','goals','stocks'].every(k=>Array.isArray(d[k])))throw new Error('Format spreadsheet tidak dikenali. Data lokal tidak diubah.');
    const number=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
    if(!d.transactions.every(t=>number(t.id)&&number(t.amount)&&typeof t.name==='string'&&typeof t.category==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(t.date)&&['income','expense'].includes(t.type)) || !d.goals.every(g=>number(g.id)&&typeof g.name==='string'&&number(g.target)&&g.target>0&&number(g.saved)) || !d.stocks.every(s=>number(s.id)&&/^[A-Z]{4}$/.test(s.code)&&number(s.lots)&&s.lots>0&&number(s.price)&&number(s.last)&&number(s.fee)))throw new Error('Isi data tidak valid. Spreadsheet tidak dimuat.');
    return d;
  }
  function apply(raw){const d=validate(raw);transactions=d.transactions;goals=d.goals;stocks=d.stocks;baseline=raw;render();}
  async function write(raw){
    // A compact initial snapshot; cap below the Sheets per-cell character limit.
    if(raw.length>45000)throw new Error('Batas penyimpanan versi awal tercapai. Ekspor data sebelum menambah transaksi.');
    const tables=[
      {range:'RuangData!A1:A2',values:[['Ruang snapshot v1'],[raw]]},
      {range:'Transaksi!A1:F'+(transactions.length+1),values:[['ID Transaksi','Tanggal Transaksi','Keterangan','Kategori','Arus Dana','Nominal (Rp)'],...transactions.map(t=>[t.id,t.date,t.name,t.category,t.type==='income'?'Pemasukan':'Pengeluaran',t.amount])]},
      {range:'Tabungan!A1:D'+(goals.length+1),values:[['ID Tujuan','Tujuan Tabungan','Target Dana (Rp)','Dana Terkumpul (Rp)'],...goals.map(g=>[g.id,g.name,g.target,g.saved])]},
      {range:'Saham!A1:F'+(stocks.length+1),values:[['ID Posisi','Kode Saham','Jumlah Lot','Harga Beli Rata-rata (Rp/Lembar)','Total Biaya Beli (Rp)','Harga Manual (Rp/Lembar)'],...stocks.map(s=>[s.id,s.code,s.lots,s.price,s.fee,s.last])]}
    ];
    // Clear projection tails as well as current rows in one atomic spreadsheet request.
    const requests=[1,2,3].map(sheetId=>({updateCells:{range:{sheetId},fields:'userEnteredValue'}}));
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
  async function run(action){if(busy)return;busy=true;buttons();try{await action();}catch(e){status.textContent='Gagal: '+e.message;}finally{busy=false;buttons();}}
  function markConnected(){
    connected=true;
    document.querySelector('.demo-tag').textContent='GOOGLE SHEETS';
    document.querySelector('main > aside.demo').textContent='Data Google Sheets · Gunakan Simpan ke Sheets setelah perubahan. Saldo awal kas masih Rp5 juta bawaan prototipe; belum mendukung saldo rekening riil.';
    status.textContent='Terhubung. Data dimuat; perubahan berikutnya perlu disimpan manual.';
    disconnect.hidden=false;
  }
  connect.onclick=()=>{
    if(!window.google?.accounts?.oauth2){status.textContent='Layanan Google belum dimuat. Periksa internet lalu coba lagi.';return;}
    if(connected&&!confirm('Menyambungkan ulang akan memuat data cloud dan membuang perubahan yang belum disimpan. Lanjutkan?'))return;
    google.accounts.oauth2.initTokenClient({client_id:CLIENT,scope:'https://www.googleapis.com/auth/drive.file',callback:response=>{
      if(response.error){status.textContent='Google: '+response.error;return;}
      token=response.access_token;expires=Date.now()+(Number(response.expires_in)-60)*1000;
      run(async()=>{connected=false;status.textContent='Mencari spreadsheet…';file=await findFile();let raw=await read();if(!raw)raw=JSON.stringify({version:1,transactions:[],goals:[],stocks:[]});apply(raw);markConnected();});
    },error_callback:()=>{status.textContent='Login dibatalkan atau popup tidak dapat dibuka.';}}).requestAccessToken({prompt:'select_account'});
  };
  save.onclick=()=>run(async()=>{
    status.textContent='Memeriksa perubahan di cloud…';const remote=await read();
    const empty=JSON.stringify({version:1,transactions:[],goals:[],stocks:[]});
    if(remote!==baseline && !(remote===''&&baseline===empty))throw new Error('Data cloud telah berubah di perangkat lain. Salin perubahan lokal yang diperlukan, lalu gunakan Muat ulang. Tidak ada data ditimpa.');
    const snapshot=serial();await write(snapshot);baseline=snapshot;
    status.textContent='Tersimpan di Google Sheets pada '+new Date().toLocaleTimeString('id-ID')+'.';
  });
  load.onclick=()=>{if(!confirm('Buang perubahan lokal yang belum disimpan dan muat ulang dari Google Sheets?'))return;run(async()=>{const raw=await read();if(!raw)throw new Error('Cloud masih kosong. Simpan terlebih dahulu.');apply(raw);status.textContent='Data terbaru berhasil dimuat.';});};
  disconnect.onclick=()=>{if(!confirm('Putuskan sesi? Perubahan yang belum disimpan akan hilang.'))return;token='';file='';connected=false;transactions=[];goals=[];stocks=[];location.reload();};
  window.addEventListener('beforeunload',e=>{if(connected&&serial()!==baseline){e.preventDefault();e.returnValue='';}});
})();
