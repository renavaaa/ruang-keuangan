const c=require('../../server/core');
module.exports=c.handler(async(req,res)=>{
 const q=new URL(req.url,c.origin()).searchParams;
 const saved=c.cookies(req)['__Host-ruang-oauth'];
 if(!saved)return c.json(res,400,{error:'Sesi login tidak ditemukan. Buka aplikasi dan ulangi login.'});
 const flow=JSON.parse(c.decrypt(saved));
 if(flow.expires<Date.now()||q.get('state')!==flow.state)return c.json(res,400,{error:'Sesi login tidak valid atau kedaluwarsa.'});
 if(q.has('error')){res.setHeader('Set-Cookie',c.cookie('__Host-ruang-oauth','',0));return res.redirect(302,c.origin()+'/?auth=cancelled');}
 const r=await fetch('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({code:q.get('code')||'',client_id:c.env('GOOGLE_CLIENT_ID'),client_secret:c.env('GOOGLE_CLIENT_SECRET'),redirect_uri:c.env('GOOGLE_REDIRECT_URI'),grant_type:'authorization_code',code_verifier:flow.verifier})});
 const token=await r.json();if(!r.ok)throw new Error('Token exchange failed');
 // Identity is obtained from Google's authenticated userinfo endpoint, not browser input.
 const info=await fetch('https://openidconnect.googleapis.com/v1/userinfo',{headers:{Authorization:'Bearer '+token.access_token}});
 const user=await info.json();if(!info.ok||!user.sub||!user.email_verified)throw new Error('Identity validation failed');
 const existing=await c.db('google_connections?google_sub=eq.'+encodeURIComponent(user.sub)+'&select=*');
 const encrypted=token.refresh_token?c.encrypt(token.refresh_token):existing?.[0]?.refresh_token_encrypted;
 if(!encrypted)throw new Error('Offline permission missing');
 await c.db('google_connections?on_conflict=google_sub','POST',{google_sub:user.sub,email:user.email,refresh_token_encrypted:encrypted,spreadsheet_id:existing?.[0]?.spreadsheet_id||null,updated_at:new Date().toISOString()},'resolution=merge-duplicates');
 const sessionToken=c.random(),days=Math.min(90,Math.max(1,Number(process.env.SESSION_DAYS)||30)),seconds=days*86400;
 await c.db('app_sessions','POST',{token_hash:c.hash(sessionToken),google_sub:user.sub,expires_at:new Date(Date.now()+seconds*1000).toISOString()});
 res.setHeader('Set-Cookie',[c.cookie('__Host-ruang',sessionToken,seconds),c.cookie('__Host-ruang-oauth','',0)]);
 res.redirect(302,c.origin()+'/');
});
