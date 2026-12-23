import test from 'node:test';import assert from 'node:assert/strict';import {login,identity,dispatch,redisConnection,publicResults,publicDraw} from './storage.js';import {verifyRecord,signRecord} from './backend.js';
import shared from './shared.js';
// In-memory Redis contract double. Emulates each atomic script as a single operation.
function mockDB(){const m=new Map(),list=k=>m.get(k)||[],hash=k=>m.get(k)||new Map();function put(k,v){m.set(k,v);return 'OK';}function push(k,v){m.set(k,[v,...list(k)]);}return async(op,...a)=>{const [k,v,w]=a;switch(op){case 'GET':return m.get(k)??null;case 'SET':return put(k,v);case 'DEL':return +m.delete(k);case 'HGET':return hash(k).get(v)??null;case 'HGETALL':return [...hash(k).entries()].flat();case 'HKEYS':return [...hash(k).keys()];case 'LRANGE':return list(k).slice(v,w+1);case 'EVAL':{const n=v,keys=a.slice(2,2+n),args=a.slice(2+n);if(k.includes("'INCR'")){const x=(m.get(keys[0])||0)+1;put(keys[0],x);return x;}if(k.includes('local old=')){if(m.has(keys[0]))return [0,m.get(keys[0]),''];if(!m.has(keys[1])&&!args[2])return [-1,'',''];const expected=JSON.parse(args[6]);const current=hash(keys[6]);if(current.size!==expected.length||expected.some(n=>!current.has(n)))return [-3,'',''];for(const ek of keys.slice(8)){if(m.has(ek)){push(keys[3],JSON.stringify({actor:args[3],action:'duplicate evidence blocked',at:args[4],detail:{priorDraw:m.get(ek)}}));return [-2,m.get(ek),''];}}const prior=m.get(keys[5])||'';if(!m.has(keys[1])){put(keys[1],args[2]);push(keys[4],args[2]);}put(keys[0],args[0]);push(keys[2],args[0]);push(keys[3],args[1]);put(keys[5],args[5]);const index=hash(keys[7]);index.set(args[5],args[7]);put(keys[7],index);for(const ek of keys.slice(8))put(ek,args[5]);if(prior)push(keys[3],JSON.stringify({actor:args[3],action:'repeat participant list (review)',detail:{priorDraw:prior,newDraw:args[5]}}));return [1,args[0],prior];}if(k.includes("'EXISTS'")){if(m.has(keys[0]))return 0;put(keys[0],args[0]);push(keys[1],args[0]);push(keys[2],args[1]);return 1;}if(k.includes('ARGV[3]==')){const h=hash(keys[0]);if(args[2]==='set')h.set(args[0],args[1]);else h.delete(args[0]);put(keys[0],h);push(keys[1],args[3]);return 1;}if(k.includes("'HSET'")){const h=hash(keys[0]);h.set(args[0],args[1]);put(keys[0],h);push(keys[1],args[2]);return 1;}throw Error('Unknown Lua');}default:throw Error('Unknown command '+op);}};}
const env={ADMIN_CODE:'administrator-test-only-password'},admin={id:'admin',name:'Administrator',role:'admin'},officer={id:'lord',name:'Lord',role:'officer'},now=new Date('2026-12-07T20:00:00Z');const slot=(db,label='Evening')=>dispatch(db,admin,{action:'slot',type:'Castle Siege',label},{now});
test('individual login, role enforcement and disabling revokes session',async()=>{const db=mockDB();const auth=await login(db,{username:'admin',password:env.ADMIN_CODE},env);assert.equal((await identity(db,{headers:{authorization:'Bearer '+auth.token}},env)).role,'admin');await dispatch(db,admin,{action:'account',username:'lord',name:'Lord',password:'officer-test-only-password'});const s=await login(db,{username:'lord',password:'officer-test-only-password'},env);const req={headers:{authorization:'Bearer '+s.token}};assert.equal((await identity(db,req,env)).name,'Lord');assert.ok((await dispatch(db,officer,{action:'slot',type:'Guild Boss',label:'x'},{now})).id);await assert.rejects(dispatch(db,officer,{action:'account',username:'other',name:'Other',password:'officer-test-only-password'}),{status:403});await dispatch(db,admin,{action:'disable',username:'lord'});await assert.rejects(identity(db,req,env),{status:401});});
test('legacy shared code does not authorize any central endpoint',async()=>{await assert.rejects(identity(mockDB(),{headers:{'x-officer-code':'legacy'}}),{status:401});});
test('wrong password rate limit is enforced and state hides officer secrets',async()=>{const db=mockDB();await dispatch(db,admin,{action:'account',username:'lord',name:'Lord',password:'officer-test-only-password'});for(let i=0;i<10;i++)await assert.rejects(login(db,{username:'lord',password:'wrong-password-12345'},env),{status:401});await assert.rejects(login(db,{username:'lord',password:'officer-test-only-password'},env),{status:429});const a=await dispatch(db,admin,{action:'state'});assert.deepEqual(a.accounts,[{id:'lord',name:'Lord',enabled:true}]);assert.equal((await dispatch(db,officer,{action:'state'})).accounts,undefined);});
test('same event round cannot be created twice; separate rounds allowed',async()=>{const db=mockDB();await slot(db);await assert.rejects(slot(db,'EVENING'),{status:409});assert.ok((await slot(db,'Morning')).id);});
test('concurrent draws for one slot return identical original record; server identity wins',async()=>{const db=mockDB(),s=await slot(db);const a={action:'draw',manualNames:[],slot:s.id,names:['Lord','LordBaalEverseer','Kio','WhiteBear'],officer:'fake'},b={...a,names:['Cruel','Blue']};const [r1,r2]=await Promise.all([dispatch(db,officer,a,{now}),dispatch(db,{...officer,id:'blue',name:'Blue'},b,{now})]);assert.equal(r1.id,r2.id);assert.deepEqual(r1.order,r2.order);assert.equal([r1.reused,r2.reused].filter(Boolean).length,1);assert.notEqual(r1.officer,'fake');const state=await dispatch(db,officer,{action:'state'});assert.equal(state.history.length,1);assert.equal(state.history[0].id,r1.id);});
test('shared corrections and alt controls affect server draw; no guild assumptions',async()=>{const db=mockDB(),s=await slot(db);await dispatch(db,officer,{action:'correction',raw:'LordBaalEverseekx',target:'Lord'});await dispatch(db,admin,{action:'alt',raw:'NewAlt'});await assert.rejects(dispatch(db,officer,{action:'correction',raw:'NewAlt',target:'Blue'}),{status:400});const r=await dispatch(db,officer,{action:'draw',manualNames:[],slot:s.id,names:['Lord','LordBaalEverseekx','NewAlt','WhiteBear','Kio']},{now});assert.deepEqual(r.participants,['Lord','Kio']);const state=await dispatch(db,officer,{action:'state'});assert.deepEqual(state.corrections,[['lordbaaleverseekx','Lord']]);assert.deepEqual(state.alts,['newalt']);await assert.rejects(dispatch(db,officer,{action:'forget',raw:'LordBaalEverseekx'}),{status:403});});
test('cache only successful scans, separates events and files, preserves raw evidence',async()=>{const db=mockDB();let calls=0;const scan=async()=>{calls++;return {rows:[{name:'Lord',guild:'FallinGods',name_readable:true,guild_readable:true}],notes:[],model:'mock',attempts:1}};const body={action:'scan',type:'Castle Siege',image:'data:image/jpeg;base64,AAAA'};assert.equal((await dispatch(db,officer,body,{scan})).cached,false);assert.equal((await dispatch(db,admin,body,{scan})).cached,true);assert.equal(calls,1);await dispatch(db,admin,{...body,type:'Guild Boss'},{scan});assert.equal(calls,2);await assert.rejects(dispatch(db,admin,{...body,image:'data:image/jpeg;base64,BBBB'},{scan:async()=>{throw Error('timeout')}}),/timeout/);assert.equal((await dispatch(db,admin,{...body,image:'data:image/jpeg;base64,BBBB'},{scan})).cached,false);});
test('shared slot signature covers officer and round metadata',async()=>{const db=mockDB(),s=await slot(db);process.env.DRAW_SIGNING_KEY='test-only-signing-secret-at-least-32-characters';try{const r=await dispatch(db,officer,{action:'draw',manualNames:[],slot:s.id,names:['Lord','Blue']},{now});assert.equal(verifyRecord(r).verified,true);assert.equal(verifyRecord({...r,round:'Fake'}).verified,false);}finally{delete process.env.DRAW_SIGNING_KEY;}});
test('database failure fails closed and REST request includes proper authorization',async()=>{assert.throws(()=>redisConnection({}),{status:503});const db=redisConnection({UPSTASH_REDIS_REST_URL:'https://example.com',UPSTASH_REDIS_REST_TOKEN:'mock'},async(url,opt)=>{assert.equal(url,'https://example.com');assert.equal(opt.headers.Authorization,'Bearer mock');assert.deepEqual(JSON.parse(opt.body),['GET','x']);return {ok:true,json:async()=>({result:'value'})}});assert.equal(await db('GET','x'),'value');});

const auto=(n,extra={})=>({action:'draw',manualNames:[],requestId:`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`,type:'Guild Boss',names:['Lord','Blue'],...extra});
test('officer can draw without an administrator-created slot and retries return original',async()=>{const db=mockDB();const r=await dispatch(db,officer,auto(1),{now});assert.equal(r.officerId,'lord');assert.equal(r.reused,false);const retry=await dispatch(db,officer,auto(1,{names:['Kio']}),{now});assert.equal(retry.id,r.id);assert.deepEqual(retry.order,r.order);const state=await dispatch(db,officer,{action:'state'});assert.equal(state.slots.length,1);assert.equal(state.history.length,1);});
test('different officers cannot commit overlapping screenshot evidence concurrently',async()=>{const db=mockDB(),h='a'.repeat(64);const results=await Promise.allSettled([dispatch(db,officer,auto(1,{evidence:[h]}),{now}),dispatch(db,{...officer,id:'blue'},auto(2,{evidence:[h,'b'.repeat(64)]}),{now})]);assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(results.find(r=>r.status==='rejected').reason.status,409);const state=await dispatch(db,admin,{action:'state'});assert.equal(state.history.length,1);assert.equal(state.slots.length,1);assert.ok(state.audit.some(a=>a.action==='duplicate evidence blocked'));});
test('same attendees at a distinct event are allowed and audit flagged',async()=>{const db=mockDB();const r=await dispatch(db,officer,auto(1,{evidence:['a'.repeat(64)]}),{now});const s=await dispatch(db,officer,auto(2,{evidence:['b'.repeat(64)]}),{now});assert.notEqual(r.id,s.id);assert.match(s.repeatWarning,/Same event/);assert.ok((await dispatch(db,admin,{action:'state'})).audit.some(a=>a.action==='repeat participant list (review)'));});
test('manual draws allowed, invalid fingerprints rejected, existing slot cannot be bypassed',async()=>{const db=mockDB();await assert.rejects(dispatch(db,officer,auto(1,{evidence:['bad']}),{now}),{status:400});const r=await dispatch(db,officer,auto(1),{now});assert.deepEqual(r.evidence,[]);const same=await dispatch(db,admin,{action:'draw',manualNames:[],slot:r.slot,names:['Kio']},{now});assert.equal(same.id,r.id);});
test('evidence digest comes from image bytes and survives cached responses',async()=>{const db=mockDB(),scan=async()=>({rows:[],notes:[],model:'mock',attempts:1}),body={action:'scan',type:'Guild Boss',image:'data:image/jpeg;base64,AAAA'};const a=await dispatch(db,officer,body,{scan});const b=await dispatch(db,officer,body,{scan});assert.match(a.evidenceHash,/^[a-f0-9]{64}$/);assert.equal(a.evidenceHash,b.evidenceHash);assert.equal(b.cached,true);});

test('new signed records cover screenshot fingerprints; old signed records remain verifiable',async()=>{const db=mockDB();process.env.DRAW_SIGNING_KEY='test-only-signing-secret-at-least-32-characters';try{const r=await dispatch(db,officer,auto(1,{evidence:['a'.repeat(64)]}),{now});assert.equal(verifyRecord(r).verified,true);assert.equal(verifyRecord({...r,evidence:['b'.repeat(64)]}).verified,false);const old={...r};delete old.evidence;delete old.manualNames;old.signature=signRecord(old);assert.equal(verifyRecord(old).verified,true);}finally{delete process.env.DRAW_SIGNING_KEY;}});

test('manual additions are restricted to eligible participants, stored in audit and signed; a retry cannot change them',async()=>{
 const db=mockDB();await dispatch(db,admin,{action:'alt',raw:'NewAlt'});process.env.DRAW_SIGNING_KEY='test-only-signing-secret-at-least-32-characters';
 try{
  const r=await dispatch(db,officer,auto(13,{names:['Lord','Blue','NewAlt','WhiteBear'],manualNames:['Lord','Dona','NewAlt','Kio']}),{now});
  assert.deepEqual(r.participants,['Lord','Blue']);assert.deepEqual(r.manualNames,['Lord']);assert.equal(verifyRecord(r).verified,true);assert.equal(verifyRecord({...r,manualNames:['Blue']}).verified,false);
  const audit=(await dispatch(db,admin,{action:'state'})).audit.find(x=>x.action==='draw committed');assert.deepEqual(audit.detail.manualNames,['Lord']);
  const retry=await dispatch(db,officer,auto(13,{manualNames:['Blue']}),{now});assert.equal(retry.id,r.id);assert.deepEqual(retry.manualNames,['Lord']);
 }finally{delete process.env.DRAW_SIGNING_KEY;}
});
test('old clients must refresh before committing an untracked manual list; original committed retry is still available',async()=>{
 const db=mockDB();
 await assert.rejects(dispatch(db,officer,auto(14,{manualNames:undefined}),{now}),{status:400});
 await assert.rejects(dispatch(db,officer,auto(14,{manualNames:['Invalid name with spaces']}),{now}),{status:400});
 assert.equal((await dispatch(db,officer,{action:'state'})).history.length,0);
 const r=await dispatch(db,officer,auto(14,{manualNames:['Lord']}),{now});
 assert.equal((await dispatch(db,officer,auto(14,{manualNames:undefined}),{now})).id,r.id);
});
test('alt added between validation and commit blocks automatic draw without claiming any slot or evidence',async()=>{
 const db=mockDB();const evidence=['a'.repeat(64)];let changed=false;
 const racing=async(op,...args)=>{
  if(!changed&&op==='EVAL'&&String(args[0]).includes('local old=')){changed=true;await dispatch(db,admin,{action:'alt',raw:'Blue'});}
  return db(op,...args);
 };
 await assert.rejects(dispatch(racing,officer,auto(15,{evidence}),{now}),{status:409});
 let state=await dispatch(db,officer,{action:'state'});assert.equal(state.history.length,0);assert.equal(state.slots.length,0);assert.deepEqual(state.alts,['blue']);
 const r=await dispatch(db,officer,auto(15,{evidence,manualNames:['Lord','Blue']}),{now});assert.deepEqual(r.participants,['Lord']);assert.deepEqual(r.manualNames,['Lord']);
});
test('alt removed concurrently from a named event also blocks stale commit',async()=>{
 const db=mockDB(),s=await slot(db);await dispatch(db,admin,{action:'alt',raw:'Blue'});let changed=false;
 const racing=async(op,...args)=>{
  if(!changed&&op==='EVAL'&&String(args[0]).includes('local old=')){changed=true;await dispatch(db,admin,{action:'unalt',raw:'Blue'});}
  return db(op,...args);
 };
 const body={action:'draw',slot:s.id,names:['Lord','Blue'],manualNames:[]};
 await assert.rejects(dispatch(racing,officer,body,{now}),{status:409});
 assert.equal((await dispatch(db,officer,{action:'state'})).history.length,0);
 assert.deepEqual((await dispatch(db,officer,body,{now})).participants,['Lord','Blue']);
});
test('all officers can see registered alts but cannot add or remove them',async()=>{
 const db=mockDB();await dispatch(db,admin,{action:'alt',raw:'NewAlt'});assert.deepEqual((await dispatch(db,officer,{action:'state'})).alts,['newalt']);
 await assert.rejects(dispatch(db,officer,{action:'alt',raw:'Blue'}),{status:403});
 await assert.rejects(dispatch(db,officer,{action:'unalt',raw:'NewAlt'}),{status:403});
});
test('public results contain only the approved public fields; per-draw links persist beyond the 100-item list',async()=>{
 const db=mockDB();const old=await dispatch(db,officer,auto(16,{manualNames:['Lord']}),{now});
 for(let i=17;i<118;i++)await dispatch(db,officer,auto(i),{now});
 const rows=await publicResults(db);assert.equal(rows.length,100);assert.ok(!rows.some(x=>x.id===old.id));assert.deepEqual(Object.keys(rows[0]).sort(),['date','event','id','officer','order','round']);
 assert.deepEqual(await publicDraw(db,old.id),{id:old.id,event:old.event,date:old.date,round:old.round,order:old.order,officer:officer.name});
 await assert.rejects(publicDraw(db,'not-a-draw'),{status:400});await assert.rejects(publicDraw(db,'00000000-0000-4000-8000-000000000000'),{status:404});
});
test('public direct link finds existing pre-upgrade recent record without backfill',async()=>{
 const db=mockDB(),id='00000000-0000-4000-8000-000000000023';
 await db('SET','{fallingods-v23}:history',[JSON.stringify({id,event:'Guild Boss',date:'12/7/26',round:'Old',order:['Blue'],participants:['Blue'],officer:'Lord',signature:'private',evidence:['private']})]);
 assert.deepEqual(await publicDraw(db,id),{id,event:'Guild Boss',date:'12/7/26',round:'Old',order:['Blue'],officer:'Lord'});
});
test('public and signed-in history preserve the original authenticated officer for each draw',async()=>{
 const db=mockDB(),other={id:'ferraz',name:'Ferraz',role:'officer'};
 const first=await dispatch(db,officer,auto(121,{officer:'spoofed'}),{now});
 const second=await dispatch(db,other,auto(122),{now});
 const third=await dispatch(db,admin,auto(123),{now});
 const expected=[[third.id,'Administrator'],[second.id,'Ferraz'],[first.id,'Lord']];
 assert.deepEqual((await publicResults(db)).map(r=>[r.id,r.officer]),expected);
 for(const user of [admin,officer,other,{...officer,name:'Renamed'}]){
  assert.deepEqual((await dispatch(db,user,{action:'state'})).history.map(r=>[r.id,r.officer]),expected);
 }
 assert.equal((await publicDraw(db,first.id)).officer,'Lord');
});
test('legacy draws without a valid officer name expose null, not a guessed attribution',async()=>{
 const db=mockDB();
 const ids=[1,2,3,4].map(n=>'00000000-0000-4000-8000-00000000000'+n);
 const records=[undefined,'  ',null,24].map((officer,i)=>({id:ids[i],event:'Guild Boss',date:'12/7/26',order:['Lord'],officer,officerId:'private-account-id'}));
 await db('SET','{fallingods-v23}:history',records.map(r=>JSON.stringify(r)));
 const results=await publicResults(db);
 assert.deepEqual(results.map(r=>r.officer),[null,null,null,null]);
 for(const id of ids){const result=await publicDraw(db,id);assert.equal(result.officer,null);assert.equal(result.officerId,undefined);}
 const {drawOfficerName}=await import('./rules.js');
 assert.equal(drawOfficerName({officer:' Ferraz '}),'Ferraz');assert.equal(drawOfficerName({}),null);assert.equal(drawOfficerName({officer:' '}),null);
});
test('public GET handler requires no login; POST still enforces officer authentication',async()=>{
 const db=mockDB(),r=await dispatch(db,officer,auto(120),{now});
 const savedFetch=globalThis.fetch,oldURL=process.env.UPSTASH_REDIS_REST_URL,oldToken=process.env.UPSTASH_REDIS_REST_TOKEN;
 process.env.UPSTASH_REDIS_REST_URL='https://example.com';process.env.UPSTASH_REDIS_REST_TOKEN='test-only';
 globalThis.fetch=async(url,options)=>({ok:true,json:async()=>({result:await db(...JSON.parse(options.body))})});
 const call=async(method,url,body)=>{const res={headers:{},setHeader(k,v){this.headers[k]=v;},status(code){this.code=code;return this;},json(value){this.value=value;return this;}};await shared({method,url,headers:{},body},res);return res;};
 try{
  const list=await call('GET','/api/shared');assert.equal(list.code,200);assert.equal(list.value.results[0].id,r.id);assert.equal(list.value.results[0].officer,officer.name);assert.equal(list.value.results[0].officerId,undefined);
  const one=await call('GET','/api/shared?draw='+r.id);assert.equal(one.code,200);assert.deepEqual(one.value.draw.order,r.order);assert.equal(one.value.draw.officer,officer.name);
  assert.equal((await call('POST','/api/shared',{action:'state'})).code,401);
  assert.equal((await call('PUT','/api/shared')).code,405);
 }finally{globalThis.fetch=savedFetch;if(oldURL===undefined)delete process.env.UPSTASH_REDIS_REST_URL;else process.env.UPSTASH_REDIS_REST_URL=oldURL;if(oldToken===undefined)delete process.env.UPSTASH_REDIS_REST_TOKEN;else process.env.UPSTASH_REDIS_REST_TOKEN=oldToken;}
});
test('2.3.1 signature payload with evidence and no manual field remains exactly compatible',async()=>{
 const {createHmac}=await import('node:crypto');const secret='test-only-signing-secret-at-least-32-characters';
 const oldEnv=process.env.DRAW_SIGNING_KEY;process.env.DRAW_SIGNING_KEY=secret;
 try{
  const r={id:'legacy',event:'Guild Boss',officer:'Lord',date:'12/7/26',timestamp:'2026-12-07T20:00:00.000Z',participants:['Lord','Blue'],order:['Blue','Lord'],slot:'legacy-slot',round:'Previous',officerId:'lord',evidence:['a'.repeat(64)]};
  r.signature=createHmac('sha256',secret).update(JSON.stringify(['fallingods-draw-v1',r.id,r.event,r.officer,r.date,r.timestamp,r.participants,r.order,r.slot,r.round,r.officerId,r.evidence])).digest('hex');
  assert.equal(verifyRecord(r).verified,true);assert.equal(signRecord(r),r.signature);
 }finally{if(oldEnv===undefined)delete process.env.DRAW_SIGNING_KEY;else process.env.DRAW_SIGNING_KEY=oldEnv;}
});
