import {createHash,randomBytes,scryptSync,timingSafeEqual} from 'node:crypto';
import {correctionPair,EVENTS,key,uniqueNames,datePacific,validName,isAlt,nickname,drawOfficerName} from './rules.js';
import {drawRecord,scanPhoto,verifyRecord,signRecord} from './backend.js';
const prefix='{fallingods-v23}:'; const K=s=>prefix+s;
const digest=s=>createHash('sha256').update(s).digest('hex');
const pack=v=>JSON.stringify(v);const unpack=v=>typeof v==='string'?JSON.parse(v):v;
export class HttpError extends Error{constructor(status,message){super(message);this.status=status;}}
const fail=(s,m)=>{throw new HttpError(s,m)};
export function redisConnection(env=process.env,fetcher=fetch){
 const url=env.UPSTASH_REDIS_REST_URL||env.KV_REST_API_URL,token=env.UPSTASH_REDIS_REST_TOKEN||env.KV_REST_API_TOKEN;
 if(!url||!token||!url.startsWith('https://'))fail(503,'Shared database not configured. Ask the administrator to connect Upstash Redis.');
 return async(...cmd)=>{try{const r=await fetcher(url.replace(/\/$/,''),{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(cmd),signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error('database HTTP '+r.status);const d=await r.json();if(d.error)throw Error('database command failed');return d.result;}catch{fail(503,'Shared database temporarily unavailable. No new draw can be issued.');}};
}
function username(v){const s=String(v??'').trim().toLowerCase();if(!/^[a-z0-9][a-z0-9_-]{1,31}$/.test(s))fail(400,'Username must be 2–32 letters, numbers, underscores or hyphens.');return s;}
function password(v){if(typeof v!=='string'||v.length<16||v.length>128)fail(400,'Use a private password of 16–128 characters.');return v;}
function safeEqual(a,b){const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y);}
function hashPassword(p,salt=randomBytes(16).toString('hex')){return salt+':'+scryptSync(p,salt,32).toString('hex');}
function checkPassword(p,hash){if(typeof hash!=='string'||!hash.includes(':'))return false;return safeEqual(hashPassword(p,hash.split(':')[0]),hash);}
const RATE=`local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],600) end; return n`;
// Atomically commit the result, optional new slot, and all evidence claims.
// Preserve self-service and named slots; reject stale alt snapshots before any result is committed.
// Public IDs are indexed atomically, without changing existing records or keys.
const DRAW=`local old=redis.call('GET',KEYS[1]); if old then return {0,old,''} end;
local slot=redis.call('GET',KEYS[2]); if not slot and ARGV[3]=='' then return {-1,'',''} end;
local knownAlts=cjson.decode(ARGV[7]); if redis.call('HLEN',KEYS[7])~=#knownAlts then return {-3,'',''} end;
for _,name in ipairs(knownAlts) do if redis.call('HEXISTS',KEYS[7],name)==0 then return {-3,'',''} end end;
for i=9,#KEYS do local claim=redis.call('GET',KEYS[i]); if claim then
 redis.call('LPUSH',KEYS[4],cjson.encode({actor=ARGV[4],action='duplicate evidence blocked',at=ARGV[5],detail={priorDraw=claim}})); return {-2,claim,''} end end;
local prior=redis.call('GET',KEYS[6]);
if not slot then redis.call('SET',KEYS[2],ARGV[3]); redis.call('LPUSH',KEYS[5],ARGV[3]); end;
redis.call('SET',KEYS[1],ARGV[1]); redis.call('LPUSH',KEYS[3],ARGV[1]); redis.call('LPUSH',KEYS[4],ARGV[2]);
redis.call('SET',KEYS[6],ARGV[6]);
redis.call('HSET',KEYS[8],ARGV[6],ARGV[8]);
for i=9,#KEYS do redis.call('SET',KEYS[i],ARGV[6]); end;
if prior then redis.call('LPUSH',KEYS[4],cjson.encode({actor=ARGV[4],action='repeat participant list (review)',at=ARGV[5],detail={priorDraw=prior,newDraw=ARGV[6]}})) end;
return {1,ARGV[1],prior or ''}`;
const CREATE=`if redis.call('EXISTS',KEYS[1])==1 then return 0 end; redis.call('SET',KEYS[1],ARGV[1]); redis.call('LPUSH',KEYS[2],ARGV[1]); redis.call('LPUSH',KEYS[3],ARGV[2]); return 1`;
const ACCOUNT=`redis.call('HSET',KEYS[1],ARGV[1],ARGV[2]); redis.call('LPUSH',KEYS[2],ARGV[3]); return 1`;
const CORRECT=`if ARGV[3]=='set' then redis.call('HSET',KEYS[1],ARGV[1],ARGV[2]) else redis.call('HDEL',KEYS[1],ARGV[1]) end; redis.call('LPUSH',KEYS[2],ARGV[4]); return 1`;
const asPairs=v=>{if(!v)return [];if(!Array.isArray(v))return Object.entries(v);const a=[];for(let i=0;i<v.length;i+=2)a.push([v[i],v[i+1]]);return a;};
const nowISO=()=>new Date().toISOString();const audit=(actor,action,detail)=>pack({actor,action,detail,at:nowISO()});
const slotID=v=>{if(typeof v!=='string'||! /^[a-f0-9]{32}$/.test(v))fail(400,'Choose an official event slot.');return v;};
export async function login(db,body,env=process.env){
 const id=username(body.username),p=password(body.password);const limit=await db('EVAL',RATE,1,K('login-rate:'+id));if(limit>10)fail(429,'Too many login attempts. Try again in ten minutes.');
 let account;if(id==='admin'){if(!env.ADMIN_CODE||env.ADMIN_CODE.length<20)fail(503,'Administrator password is not configured.');if(!safeEqual(p,env.ADMIN_CODE))fail(401,'Incorrect username or password.');account={id,name:'Administrator',role:'admin',version:digest(env.ADMIN_CODE)};}
 else{const u=unpack(await db('HGET',K('accounts'),id));if(!u||!u.enabled||!checkPassword(p,u.hash))fail(401,'Incorrect username or password.');account={id,name:u.name,role:'officer',version:u.version};}
 await db('DEL',K('login-rate:'+id));const token=randomBytes(32).toString('hex');await db('SET',K('session:'+digest(token)),pack(account),'EX',43200);return {token,user:{id:account.id,name:account.name,role:account.role}};
}
export async function identity(db,req,env=process.env){const t=String(req.headers?.authorization||'').match(/^Bearer ([a-f0-9]{64})$/)?.[1];if(!t)fail(401,'Sign in with your individual officer account.');const s=unpack(await db('GET',K('session:'+digest(t))));if(!s)fail(401,'Session expired. Sign in again.');if(s.role==='admin'){if(!env.ADMIN_CODE||s.version!==digest(env.ADMIN_CODE))fail(401,'Administrator session expired.');}else{const u=unpack(await db('HGET',K('accounts'),s.id));if(!u||!u.enabled||u.version!==s.version)fail(401,'Officer access changed. Sign in again.');}return {...s,tokenHash:digest(t)};}
const admin=u=>{if(u.role!=='admin')fail(403,'Administrator access required.');};
const safeAccount=u=>({id:u.id,name:u.name,enabled:u.enabled});
function eligibleNames(values,corrections,alts){
 return uniqueNames(values.filter(name=>validName(name)&&!isAlt(name)&&!alts.has(key(nickname(name))))
  .map(name=>corrections.get(key(name))||name)).filter(name=>!alts.has(key(name)));
}
function publicRecord(entry){
 const record=unpack(entry);
 const {id,event,date,round,order}=record;
 return {id,event,date,round,order,officer:drawOfficerName(record)};
}
export async function publicResults(db){
 return (await db('LRANGE',K('history'),0,99)||[]).map(publicRecord);
}
export async function publicDraw(db,id){
 if(typeof id!=='string'||! /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id))fail(400,'Invalid draw ID.');
 const slot=await db('HGET',K('public-draw-index'),id);
 if(slot){
  const entry=unpack(await db('GET',K('draw:'+slot)));
  if(entry?.id===id)return publicRecord(entry);
 }
 // Older records have no index. Recent older draws remain accessible without migration.
 const found=(await publicResults(db)).find(entry=>entry.id===id);
 if(!found)fail(404,'Draw not found in public history.');
 return found;
}
export async function dispatch(db,user,body,{scan=scanPhoto,now=new Date()}={}){
 const action=body?.action;
 if(action==='logout'){await db('DEL',K('session:'+user.tokenHash));return {ok:true};}
 if(action==='state'){
  const [slots,draws,corrections,alts]=await Promise.all([db('LRANGE',K('slots'),0,99),db('LRANGE',K('history'),0,99),db('HGETALL',K('corrections')),db('HKEYS',K('alts'))]);
  const out={user:{id:user.id,name:user.name,role:user.role},slots:(slots||[]).map(unpack),history:(draws||[]).map(unpack),corrections:asPairs(corrections),alts:alts||[]};
  if(user.role==='admin'){const [accounts,audits]=await Promise.all([db('HGETALL',K('accounts')),db('LRANGE',K('audit'),0,99)]);out.accounts=asPairs(accounts).map(([,a])=>safeAccount(unpack(a)));out.audit=(audits||[]).map(unpack);}return out;
 }
 if(action==='account'){
  admin(user);const id=username(body.username);if(id==='admin')fail(400,'Reserved username.');const name=String(body.name||'').trim();if(!name||name.length>48||/[\r\n]/.test(name))fail(400,'Enter an officer display name.');
  const u={id,name,hash:hashPassword(password(body.password)),enabled:true,version:randomBytes(16).toString('hex')};await db('EVAL',ACCOUNT,2,K('accounts'),K('audit'),id,pack(u),audit(user.id,'account saved',{id,name}));return safeAccount(u);
 }
 if(action==='disable'){
  admin(user);const id=username(body.username),u=unpack(await db('HGET',K('accounts'),id));if(!u)fail(404,'Officer not found.');u.enabled=false;u.version=randomBytes(16).toString('hex');await db('EVAL',ACCOUNT,2,K('accounts'),K('audit'),id,pack(u),audit(user.id,'account disabled',{id}));return {ok:true};
 }
 if(action==='slot'){
  const type=body.type,event=String(type==='Custom'?body.event??'':type??'').trim(),label=String(body.label??'').trim();if(!EVENTS.includes(type)||!event||event.length>80||!label||label.length>80||/[\r\n]/.test(event+label))fail(400,'Select an event and enter a unique round label.');
  // Same type, title, label and Pacific date cannot create a second slot.
  const day=datePacific(now),id=digest(pack([day,type,key(event),key(label)])).slice(0,32),slot={id,type,event,label,date:day,createdAt:now.toISOString(),createdBy:user.id};const ok=await db('EVAL',CREATE,3,K('slot:'+id),K('slots'),K('audit'),pack(slot),audit(user.id,'slot created',slot));if(!ok)fail(409,'That event round already exists today. Use its existing slot.');return slot;
 }
 if(action==='alt'||action==='unalt'){
  admin(user);const raw=String(body.raw||'').trim();if(!validName(raw)||isAlt(raw))fail(400,'Invalid name or built-in alt (built-in alts cannot be removed).');const source=key(nickname(raw)),op=action==='alt'?'set':'delete';await db('EVAL',CORRECT,2,K('alts'),K('audit'),source,'1',op,audit(user.id,'alt '+op,{source}));return {ok:true};
 }
 if(action==='correction'||action==='forget'){
  const op=action==='correction'?'set':'delete';let source,target='';if(op==='set'){[source,target]=correctionPair(body.raw,body.target);const alts=new Set(await db('HKEYS',K('alts'))||[]);if(alts.has(key(nickname(source)))||alts.has(key(nickname(target))))fail(400,'Shared registered alts cannot be corrected into eligible players.');}else{admin(user);source=key(body.raw);if(!source||source.length>48)fail(400,'Invalid correction.');}
  await db('EVAL',CORRECT,2,K('corrections'),K('audit'),source,target,op,audit(user.id,'correction '+op,{source,target}));return {ok:true};
 }
 if(action==='verify')return verifyRecord(body.record);
 if(action==='scan'){
  if(!EVENTS.includes(body.type)||typeof body.image!=='string'||body.image.length>3600000||!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(body.image))fail(400,'Invalid event type or image.');
  const evidenceHash=digest(Buffer.from(body.image.split(',')[1],'base64'));const cacheKey=K('scan:v223:'+digest(pack([body.type,body.image])));const hit=unpack(await db('GET',cacheKey));if(hit)return {...hit,attempts:0,cached:true,evidenceHash};
  const result=await scan(body);await db('SET',cacheKey,pack(result),'EX',86400);return {...result,cached:false,evidenceHash};
 }
 if(action==='draw'){
  const automatic=!body.slot;let id,slot,newSlot='';
  if(automatic){
   if(typeof body.requestId!=='string'||! /^[a-f0-9-]{36}$/.test(body.requestId))fail(400,'New draw request ID missing. Refresh and try again.');
   id=digest(pack(['self-service',user.id,body.requestId])).slice(0,32);
   const saved=unpack(await db('GET',K('draw:'+id)));if(saved)return {...saved,reused:true};
   const type=body.type,event=String(type==='Custom'?body.event??'':type??'').trim();
   if(!EVENTS.includes(type)||!event||event.length>80||/[\r\n]/.test(event))fail(400,'Choose a valid event.');
   const day=datePacific(now),time=new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',hour:'numeric',minute:'2-digit',hour12:true}).format(now);
   slot={id,type,event,label:`${time} · ${id.slice(0,6)}`,date:day,createdAt:now.toISOString(),createdBy:user.id};newSlot=pack(slot);
  }else{
   id=slotID(body.slot);slot=unpack(await db('GET',K('slot:'+id)));if(!slot)fail(404,'Event slot not found.');
   const saved=unpack(await db('GET',K('draw:'+id)));if(saved)return {...saved,reused:true};
   if(slot.date!==datePacific(now))fail(409,'This event slot is from a different Pacific date. Start a new event.');
  }
  if(body.evidence!==undefined&&(!Array.isArray(body.evidence)||body.evidence.length>20||body.evidence.some(h=>typeof h!=='string'||! /^[a-f0-9]{64}$/.test(h))))fail(400,'Invalid screenshot fingerprints.');
  const evidence=[...new Set(body.evidence||[])].sort();
  if(!Array.isArray(body.names)||body.names.length>150)fail(400,'Invalid participant list.');
  if(!Array.isArray(body.manualNames)||body.manualNames.length>150||!body.manualNames.every(validName))fail(400,'Invalid manual selection list. Refresh the page and try again.');
  const corrections=new Map(asPairs(await db('HGETALL',K('corrections'))));
  const alts=new Set(await db('HKEYS',K('alts'))||[]);
  const names=eligibleNames(body.names,corrections,alts);
  if(!names.length)fail(400,'No eligible participants remain after excluding alts.');
  const manualKeys=new Set(eligibleNames(body.manualNames,corrections,alts).map(key));
  const manualNames=names.filter(name=>manualKeys.has(key(name)));
  const r={...drawRecord({names,event:slot.event,officer:user.name},now),slot:id,round:slot.label,officerId:user.id,evidence,manualNames};
  delete r.signature;const sig=signRecord(r);if(sig)r.signature=sig;
  const rosterKey=K('roster:'+digest(pack([slot.date,slot.type,key(slot.event),names.map(key).sort()])));
  const keys=[K('draw:'+id),K('slot:'+id),K('history'),K('audit'),K('slots'),rosterKey,K('alts'),K('public-draw-index'),...evidence.map(h=>K('evidence:'+h))];
  const result=await db('EVAL',DRAW,keys.length,...keys,pack(r),audit(user.id,'draw committed',{slot:id,draw:r.id,evidenceCount:evidence.length,manualNames}),newSlot,user.id,now.toISOString(),r.id,pack([...alts]),id);
  if(result[0]===-1)fail(404,'Event slot not found.');
  if(result[0]===-2)fail(409,'A screenshot was already used in official draw '+result[1]+'. Open the saved result in shared history. No new draw was issued.');
  if(result[0]===-3)fail(409,'The alt list changed. Refresh shared data, review the participants and try again.');
  return {...unpack(result[1]),reused:result[0]===0,repeatWarning:result[2]?'Same event and participant list already drawn today. Recorded in administrator audit log; verify this is a separate event.':null};
 }
 fail(400,'Unknown action.');
}
