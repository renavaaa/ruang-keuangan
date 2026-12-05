const c=require('../../server/core');
module.exports=c.handler(async(req,res)=>{c.post(req);const token=c.cookies(req)['__Host-ruang'];if(token)await c.db('app_sessions?token_hash=eq.'+c.hash(token),'DELETE');res.setHeader('Set-Cookie',c.cookie('__Host-ruang','',0));c.json(res,200,{ok:true});});
