const c=require('../../server/core');
module.exports=c.handler(async(req,res)=>{if(req.method!=='GET')return c.json(res,405,{error:'Metode tidak diizinkan'});const user=await c.session(req);c.json(res,200,user?{authenticated:true,email:user.email}:{authenticated:false});});
