const c=require('../server/core');
// Restricted adapter for the existing Sheets integration. No arbitrary URLs or tokens reach the browser.
function allowed(url,method){
 if(url.origin==='https://www.googleapis.com')return (method==='GET'&&url.pathname==='/drive/v3/files')||(method==='PATCH'&&/^\/drive\/v3\/files\/[\w-]+$/.test(url.pathname));
 if(url.origin!=='https://sheets.googleapis.com')return false;
 if(method==='POST'&&url.pathname==='/v4/spreadsheets')return true;
 return /^\/v4\/spreadsheets\/[\w-]+(?:\/values\/[^/]+|:batchUpdate)$/.test(url.pathname)&&((method==='GET'&&url.pathname.includes('/values/'))||(method==='POST'&&url.pathname.endsWith(':batchUpdate')));
}
module.exports=c.handler(async(req,res)=>{
 c.post(req);const user=await c.session(req);if(!user)return c.json(res,401,{error:'Sesi berakhir. Masuk Google lagi.'});
 const {url:address,method='GET',body}=typeof req.body==='string'?JSON.parse(req.body):req.body||{};
 let url;try{url=new URL(address);}catch{return c.json(res,400,{error:'Alamat API tidak valid'});}
 if(!allowed(url,method)||url.username||url.password)return c.json(res,403,{error:'Operasi API tidak diizinkan'});
 const access=await c.refresh(user);
 const r=await fetch(url,{method,redirect:'error',headers:{Authorization:'Bearer '+access,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
 const data=await r.json();c.json(res,r.status,data);
});
module.exports.allowed=allowed;
