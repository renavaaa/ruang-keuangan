const c=require('../../server/core');
module.exports=c.handler(async(req,res)=>{
 if(req.method!=='GET')return c.json(res,405,{error:'Metode tidak diizinkan'});
 const state=c.random(),verifier=c.random();
 const payload=c.encrypt(JSON.stringify({state,verifier,expires:Date.now()+600000}));
 res.setHeader('Set-Cookie',c.cookie('__Host-ruang-oauth',payload,600));
 const q=new URLSearchParams({client_id:c.env('GOOGLE_CLIENT_ID'),redirect_uri:c.env('GOOGLE_REDIRECT_URI'),response_type:'code',scope:'openid email https://www.googleapis.com/auth/drive.file',state,code_challenge:require('node:crypto').createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256',access_type:'offline',prompt:'consent select_account'});
 res.redirect(302,'https://accounts.google.com/o/oauth2/v2/auth?'+q);
});
