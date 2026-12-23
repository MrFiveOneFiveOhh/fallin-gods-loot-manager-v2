import {redisConnection,login,identity,dispatch,publicResults,publicDraw} from './storage.js';
export default async function handler(req,res){
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='GET'&&req.method!=='POST'){
  res.setHeader('Allow','GET, POST');
  return res.status(405).json({error:'Method not allowed'});
 }
 try{
  const db=redisConnection();
  if(req.method==='GET'){
   const id=new URL(req.url||'/api/shared','http://localhost').searchParams.get('draw');
   return res.status(200).json(id!==null?{draw:await publicDraw(db,id)}:{results:await publicResults(db)});
  }
  const body=req.body||{};
  if(body.action==='login')return res.status(200).json(await login(db,body));
  const user=await identity(db,req);
  return res.status(200).json(await dispatch(db,user,body));
 }catch(error){return res.status(error.status||400).json({error:error.message||'Request failed'});}
}
