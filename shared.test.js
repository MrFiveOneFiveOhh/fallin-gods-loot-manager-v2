import test from 'node:test';import assert from 'node:assert/strict';import {login,identity,dispatch,redisConnection,publicResults} from './storage.js';import {verifyRecord} from './backend.js';
// In-memory Redis contract double. Emulates each atomic script as a single operation.
function mockDB(){const m=new Map(),list=k=>m.get(k)||[],hash=k=>m.get(k)||new Map();function put(k,v){m.set(k,v);return 'OK';}function push(k,v){m.set(k,[v,...list(k)]);}return async(op,...a)=>{const [k,v,w]=a;switch(op){case 'GET':return m.get(k)??null;case 'SET':return put(k,v);case 'DEL':return +m.delete(k);case 'HGET':return hash(k).get(v)??null;case 'HGETALL':return [...hash(k).entries()].flat();case 'HKEYS':return [...hash(k).keys()];case 'LRANGE':return list(k).slice(v,w+1);case 'EVAL':{const n=v,keys=a.slice(2,2+n),args=a.slice(2+n);if(k.includes("'INCR'")){const x=(m.get(keys[0])||0)+1;put(keys[0],x);return x;}if(k.includes('local old=')){
 if(m.has(keys[0]))return [0,m.get(keys[0]),''];
 if(!m.has(keys[1]))return [-1,'',''];
 if(JSON.parse(args[5]).some(name=>hash(keys[5]).has(name)))return [-3,'',''];
 for(const evidenceKey of keys.slice(6)){
  if(m.has(evidenceKey)){
   push(keys[3],JSON.stringify({actor:args[2],action:'duplicate evidence blocked',at:args[3],detail:{priorDraw:m.get(evidenceKey)}}));
   return [-2,m.get(evidenceKey),''];
  }
 }
 const prior=m.get(keys[4])||'';
 put(keys[0],args[0]);
 push(keys[2],args[0]);
 push(keys[3],args[1]);
 put(keys[4],args[4]);
 for(const evidenceKey of keys.slice(6))put(evidenceKey,args[4]);
 if(prior)push(keys[3],JSON.stringify({actor:args[2],action:'repeat participant list (review)',detail:{priorDraw:prior,newDraw:args[4]}}));
 return [1,args[0],prior];
}if(k.includes("'EXISTS'")){if(m.has(keys[0]))return 0;put(keys[0],args[0]);push(keys[1],args[0]);push(keys[2],args[1]);return 1;}if(k.includes('ARGV[3]==')){const h=hash(keys[0]);if(args[2]==='set')h.set(args[0],args[1]);else h.delete(args[0]);put(keys[0],h);push(keys[1],args[3]);return 1;}if(k.includes("'HSET'")){const h=hash(keys[0]);h.set(args[0],args[1]);put(keys[0],h);push(keys[1],args[2]);return 1;}throw Error('Unknown Lua');}default:throw Error('Unknown command '+op);}};}
const env={ADMIN_CODE:'administrator-test-only-password'},admin={id:'admin',name:'Administrator',role:'admin'},officer={id:'lord',name:'Lord',role:'officer'},now=new Date('2026-12-07T20:00:00Z');const slot=(db,label='Evening')=>dispatch(db,admin,{action:'slot',type:'Castle Siege',label},{now});
test('individual login, role enforcement and disabling revokes session',async()=>{const db=mockDB();const auth=await login(db,{username:'admin',password:env.ADMIN_CODE},env);assert.equal((await identity(db,{headers:{authorization:'Bearer '+auth.token}},env)).role,'admin');await dispatch(db,admin,{action:'account',username:'lord',name:'Lord',password:'officer-test-only-password'});const s=await login(db,{username:'lord',password:'officer-test-only-password'},env);const req={headers:{authorization:'Bearer '+s.token}};assert.equal((await identity(db,req,env)).name,'Lord');await assert.rejects(dispatch(db,officer,{action:'slot',type:'Guild Boss',label:'x'},{now}),{status:403});await assert.rejects(dispatch(db,officer,{action:'account',username:'other',name:'Other',password:'officer-test-only-password'}),{status:403});await dispatch(db,admin,{action:'disable',username:'lord'});await assert.rejects(identity(db,req,env),{status:401});});
test('legacy shared code does not authorize any central endpoint',async()=>{await assert.rejects(identity(mockDB(),{headers:{'x-officer-code':'legacy'}}),{status:401});});
test('wrong password rate limit is enforced and state hides officer secrets',async()=>{const db=mockDB();await dispatch(db,admin,{action:'account',username:'lord',name:'Lord',password:'officer-test-only-password'});for(let i=0;i<10;i++)await assert.rejects(login(db,{username:'lord',password:'wrong-password-12345'},env),{status:401});await assert.rejects(login(db,{username:'lord',password:'officer-test-only-password'},env),{status:429});const a=await dispatch(db,admin,{action:'state'});assert.deepEqual(a.accounts,[{id:'lord',name:'Lord',enabled:true}]);assert.equal((await dispatch(db,officer,{action:'state'})).accounts,undefined);});
test('same event round cannot be created twice; separate rounds allowed',async()=>{const db=mockDB();await slot(db);await assert.rejects(slot(db,'EVENING'),{status:409});assert.ok((await slot(db,'Morning')).id);});
test('concurrent draws for one slot return identical original record; server identity wins',async()=>{const db=mockDB(),s=await slot(db);const a={action:'draw',manualNames:[],slot:s.id,names:['Lord','LordBaalEverseer','Kio','WhiteBear'],officer:'fake'},b={...a,names:['Cruel','Blue']};const [r1,r2]=await Promise.all([dispatch(db,officer,a,{now}),dispatch(db,{...officer,id:'blue',name:'Blue'},b,{now})]);assert.equal(r1.id,r2.id);assert.deepEqual(r1.order,r2.order);assert.equal([r1.reused,r2.reused].filter(Boolean).length,1);assert.notEqual(r1.officer,'fake');const state=await dispatch(db,officer,{action:'state'});assert.equal(state.history.length,1);assert.equal(state.history[0].id,r1.id);});
test('shared corrections and alt controls affect server draw; no guild assumptions',async()=>{const db=mockDB(),s=await slot(db);await dispatch(db,officer,{action:'correction',raw:'LordBaalEverseekx',target:'Lord'});await dispatch(db,admin,{action:'alt',raw:'NewAlt'});await assert.rejects(dispatch(db,officer,{action:'correction',raw:'NewAlt',target:'Blue'}),{status:400});const r=await dispatch(db,officer,{action:'draw',manualNames:[],slot:s.id,names:['Lord','LordBaalEverseekx','NewAlt','WhiteBear','Kio']},{now});assert.deepEqual(r.participants,['Lord','Kio']);const state=await dispatch(db,officer,{action:'state'});assert.deepEqual(state.corrections,[['lordbaaleverseekx','Lord']]);assert.deepEqual(state.alts,['newalt']);await assert.rejects(dispatch(db,officer,{action:'forget',raw:'LordBaalEverseekx'}),{status:403});});
test('cache only successful scans, separates events and files, preserves raw evidence',async()=>{const db=mockDB();let calls=0;const scan=async()=>{calls++;return {rows:[{name:'Lord',guild:'FallinGods',name_readable:true,guild_readable:true}],notes:[],model:'mock',attempts:1}};const body={action:'scan',type:'Castle Siege',image:'data:image/jpeg;base64,AAAA'};assert.equal((await dispatch(db,officer,body,{scan})).cached,false);assert.equal((await dispatch(db,admin,body,{scan})).cached,true);assert.equal(calls,1);await dispatch(db,admin,{...body,type:'Guild Boss'},{scan});assert.equal(calls,2);await assert.rejects(dispatch(db,admin,{...body,image:'data:image/jpeg;base64,BBBB'},{scan:async()=>{throw Error('timeout')}}),/timeout/);assert.equal((await dispatch(db,admin,{...body,image:'data:image/jpeg;base64,BBBB'},{scan})).cached,false);});
test('shared slot signature covers officer and round metadata',async()=>{const db=mockDB(),s=await slot(db);process.env.DRAW_SIGNING_KEY='test-only-signing-secret-at-least-32-characters';try{const r=await dispatch(db,officer,{action:'draw',manualNames:[],slot:s.id,names:['Lord','Blue']},{now});assert.equal(verifyRecord(r).verified,true);assert.equal(verifyRecord({...r,round:'Fake'}).verified,false);}finally{delete process.env.DRAW_SIGNING_KEY;}});
test('database failure fails closed and REST request includes proper authorization',async()=>{assert.throws(()=>redisConnection({}),{status:503});const db=redisConnection({UPSTASH_REDIS_REST_URL:'https://example.com',UPSTASH_REDIS_REST_TOKEN:'mock'},async(url,opt)=>{assert.equal(url,'https://example.com');assert.equal(opt.headers.Authorization,'Bearer mock');assert.deepEqual(JSON.parse(opt.body),['GET','x']);return {ok:true,json:async()=>({result:'value'})}});assert.equal(await db('GET','x'),'value');});

const draw=(event,extra={})=>({action:'draw',slot:event.id,names:['Lord','Blue'],manualNames:[],...extra});
test('public results contain only committed draws and their public fields',async()=>{
 const db=mockDB();
 const event=await slot(db);
 assert.deepEqual(await publicResults(db),[]);
 const committed=await dispatch(db,officer,draw(event,{manualNames:['Blue'],evidence:['a'.repeat(64)]}),{now});
 assert.deepEqual(await publicResults(db),[{
  id:committed.id,event:event.event,date:event.date,round:event.label,order:committed.order,
 }]);
});
test('new draws require a registered event',async()=>{
 const db=mockDB();
 await assert.rejects(dispatch(db,officer,{action:'draw',requestId:'00000000-0000-4000-8000-000000000001'},{now}),{status:400});
 await assert.rejects(dispatch(db,officer,draw({id:'1'.repeat(32)}),{now}),{status:404});
 assert.deepEqual((await dispatch(db,officer,{action:'state'})).history,[]);
});
test('different officers cannot commit overlapping screenshot evidence concurrently',async()=>{
 const db=mockDB(),h='a'.repeat(64),first=await slot(db),second=await slot(db,'Morning');
 const results=await Promise.allSettled([
  dispatch(db,officer,draw(first,{evidence:[h]}),{now}),
  dispatch(db,{...officer,id:'blue'},draw(second,{evidence:[h,'b'.repeat(64)]}),{now})
 ]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
 assert.equal(results.find(r=>r.status==='rejected').reason.status,409);
 const state=await dispatch(db,admin,{action:'state'});
 assert.equal(state.history.length,1);
 assert.equal(state.slots.length,2);
 assert.ok(state.audit.some(a=>a.action==='duplicate evidence blocked'));
});
test('same attendees at a distinct registered event are allowed and audit flagged',async()=>{
 const db=mockDB(),first=await slot(db),second=await slot(db,'Morning');
 const r=await dispatch(db,officer,draw(first,{evidence:['a'.repeat(64)]}),{now});
 const s=await dispatch(db,officer,draw(second,{evidence:['b'.repeat(64)]}),{now});
 assert.notEqual(r.id,s.id);
 assert.match(s.repeatWarning,/Same event/);
 assert.ok((await dispatch(db,admin,{action:'state'})).audit.some(a=>a.action==='repeat participant list (review)'));
});
test('manual selections are recorded only for eligible participants and remain stable on retry',async()=>{
 const db=mockDB(),event=await slot(db);
 await dispatch(db,admin,{action:'alt',raw:'AnotherAlt'});
 await dispatch(db,officer,{action:'correction',raw:'LordTypo',target:'Lord'});
 await assert.rejects(dispatch(db,officer,draw(event,{evidence:['bad']}),{now}),{status:400});
 const body=draw(event,{names:['LordTypo','Kio','AnotherAlt','WhiteBear'],manualNames:['LordTypo','AnotherAlt','WhiteBear','Blue']});
 const result=await dispatch(db,officer,body,{now});
 assert.deepEqual(result.participants,['Lord','Kio']);
 assert.deepEqual(result.manualNames,['Lord']);
 assert.deepEqual(result.evidence,[]);
 const retry=await dispatch(db,admin,draw(event,{manualNames:['Blue']}),{now});
 assert.equal(retry.id,result.id);
 assert.deepEqual(retry.manualNames,['Lord']);
 const state=await dispatch(db,admin,{action:'state'});
 assert.deepEqual(state.history[0].manualNames,['Lord']);
 assert.deepEqual(state.audit.find(entry=>entry.action==='draw committed').detail.manualNames,['Lord']);
});
test('registering an alt during a draw prevents committing a stale roster',async()=>{
 const db=mockDB(),event=await slot(db);
 const withConcurrentAlt=async(...command)=>{
  if(command[0]==='EVAL'&&command[1].includes('local old=')){
   await dispatch(db,admin,{action:'alt',raw:'Blue'});
  }
  return db(...command);
 };
 await assert.rejects(dispatch(withConcurrentAlt,officer,draw(event),{now}),{status:409});
 const result=await dispatch(db,officer,draw(event),{now});
 assert.deepEqual(result.order,['Lord']);
});
test('evidence digest comes from image bytes and survives cached responses',async()=>{const db=mockDB(),scan=async()=>({rows:[],notes:[],model:'mock',attempts:1}),body={action:'scan',type:'Guild Boss',image:'data:image/jpeg;base64,AAAA'};const a=await dispatch(db,officer,body,{scan});const b=await dispatch(db,officer,body,{scan});assert.match(a.evidenceHash,/^[a-f0-9]{64}$/);assert.equal(a.evidenceHash,b.evidenceHash);assert.equal(b.cached,true);});

test('new signed records cover screenshot fingerprints; old signed records remain verifiable',async()=>{const db=mockDB();process.env.DRAW_SIGNING_KEY='test-only-signing-secret-at-least-32-characters';try{const r=await dispatch(db,officer,draw(await slot(db),{evidence:['a'.repeat(64)],manualNames:['Lord']}),{now});assert.equal(verifyRecord(r).verified,true);assert.equal(verifyRecord({...r,evidence:['b'.repeat(64)]}).verified,false);const {signRecord}=await import('./backend.js');assert.equal(verifyRecord({...r,manualNames:[]}).verified,false);const old={...r};delete old.evidence;delete old.manualNames;old.signature=signRecord(old);assert.equal(verifyRecord(old).verified,true);}finally{delete process.env.DRAW_SIGNING_KEY;}});
