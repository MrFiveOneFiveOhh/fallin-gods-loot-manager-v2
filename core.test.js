import test from 'node:test';import assert from 'node:assert/strict';import {reconcile,uniqueNames,formatParts,datePacific} from './rules.js';import {drawRecord,scanPhoto,authorize} from './backend.js';
const row=(name,guild)=>({name,guild,name_readable:true,guild_readable:guild!==null});
const fixture=[row('LordBaalEverseek','FallinGods'),row('Urla','FallinGods'),row('CruelBear','FallinGods'),row('Kio','FallinGods'),row('FerrazDK','HarDPlay'),row('ErikMorato','HarDPlay'),row('Bluedwin','FallinGods'),row('IMORTAL','FallinGods'),row('DoomMaidenAndariel','FallinGods'),row('JaydenXyron','KOKO'),row('LordBaalEversee','FallinGods')];
test('Castle Siege benchmark: manually transcribed fixture yields six members',()=>{assert.deepEqual(reconcile(fixture,'Castle Siege').filter(x=>x.status==='eligible').map(x=>x.name),['Lord','Urla','Cruel','Kio','Blue','IMORTAL']);});
test('guild changes, unknown players and conflicts',()=>{assert.equal(reconcile([row('FerrazDK','Fallin Gods')],'Castle Siege')[0].status,'eligible');assert.equal(reconcile([row('FerrazDK','HarDPlay')],'Castle Siege')[0].status,'other-guild');assert.equal(reconcile([row('FerrazDK','FallinGods'),row('FerrazDK','HarDPlay')],'Castle Siege')[0].status,'review');assert.equal(reconcile([row('NewHero',null)],'Castle Siege')[0].status,'review');assert.equal(reconcile([row('NewHero',null)],'Union Event')[0].status,'eligible');});
test('deduplicate aliases and exclude alts',()=>assert.deepEqual(uniqueNames(['Lord','lordbaaleverseek','WhiteBear','Bluedwin','Blue','Dona2','IMORTAL']),['Lord','Blue','IMORTAL']));
test('draw preserves all unique eligible names; date Pacific',()=>{const now=new Date('2026-12-04T03:00:00Z');assert.equal(datePacific(now),'12/3/26');const r=drawRecord({event:'Castle Siege',officer:'Lord',names:['Lord','Blue','Cruel','Kio','WhiteBear','Lord']},now);assert.equal(r.date,'12/3/26');assert.deepEqual([...r.order].sort(),['Blue','Cruel','Kio','Lord']);assert.match(formatParts(r)[0],/^Castle Siege \| 12\/3\/26\n1\. /);});
test('compact splits keep numbering',()=>{const order=Array.from({length:40},(_,i)=>'Player'+(i+1));const p=formatParts({event:'Guild Boss',date:'12/3/26',order},100,'compact');assert.ok(p.every(s=>s.length<=100));assert.deepEqual(p.flatMap(s=>[...s.matchAll(/(\d+)\. Player\d+/g)].map(m=>+m[1])),order.map((_,i)=>i+1));});
test('server access code and mocked Gemini vision contract',async()=>{process.env.OFFICER_CODE='test-only-secret-code';process.env.GEMINI_API_KEY='test-only';try{assert.equal(authorize({headers:{'x-officer-code':'test-only-secret-code'}}),true);assert.equal(authorize({headers:{'x-officer-code':'wrong'}}),false);const r=await scanPhoto({type:'Castle Siege',image:'data:image/jpeg;base64,AAAA'},async(url,opts)=>{const b=JSON.parse(opts.body);assert.match(url,/generativelanguage\.googleapis\.com\/v1beta\/models\/gemini-3\.8-flash:generateContent$/);assert.equal(opts.headers['x-goog-api-key'],'test-only');assert.deepEqual(b.contents[0].parts[1].inlineData,{mimeType:'image/jpeg',data:'AAAA'});assert.equal(b.generationConfig.responseMimeType,'application/json');assert.equal(b.generationConfig.responseJsonSchema.type,'object');return {ok:true,json:async()=>({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify({rows:fixture,notes:[]})}]}}]})};});assert.equal(r.rows.length,fixture.length);}finally{delete process.env.GEMINI_API_KEY;delete process.env.OFFICER_CODE;}});
test('Gemini quota failure makes one request, never falls back',async()=>{process.env.GEMINI_API_KEY='test-only';let calls=0;try{await assert.rejects(scanPhoto({type:'Castle Siege',image:'data:image/jpeg;base64,AAAA'},async()=>{calls++;return {ok:false,status:429};}),/usage limit reached/);assert.equal(calls,1);}finally{delete process.env.GEMINI_API_KEY;}});
test('Gemini malformed response is rejected',async()=>{process.env.GEMINI_API_KEY='test-only';try{await assert.rejects(scanPhoto({type:'Castle Siege',image:'data:image/jpeg;base64,AAAA'},async()=>({ok:true,json:async()=>({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify({rows:[{name:'Blue',guild:'FallinGods'}],notes:[]})}]}}]})})),/Invalid AI response/);}finally{delete process.env.GEMINI_API_KEY;}});

test('exact observed Lord readings automatically accepted without trusting arbitrary Lord names',()=>{
 for(const name of ['Lord','LordBaalEverseek','LordBaalEversee','LordBaalEverseee','LordBaalEverse','LordRedDragon','LordPenDragon']){
  const uncertain={name,guild:null,name_readable:false,guild_readable:false};
  assert.equal(reconcile([uncertain],'Guild Boss')[0].status,'eligible');
  assert.equal(reconcile([uncertain],'Castle Siege')[0].status,'review');
  assert.equal(reconcile([{...uncertain,guild:'FallinGods',guild_readable:true}],'Castle Siege')[0].status,'eligible');
  assert.equal(reconcile([{...uncertain,guild:'HarDPlay',guild_readable:true}],'Castle Siege')[0].status,'other-guild');
 }
 assert.equal(reconcile([{...row('LordOther',null),name_readable:false}],'Guild Boss')[0].status,'review');
 assert.equal(reconcile([{...row('Kin',null),name_readable:false}],'Guild Boss')[0].status,'review');
 assert.deepEqual(uniqueNames(['LordPenDragon','Lord','LordRedDragon']),['Lord']);
 assert.deepEqual(reconcile([{...row('Lord',null),name_readable:false},row('LordPenDragon',null)],'Guild Boss'),[{name:'Lord',originals:['Lord','LordPenDragon'],status:'eligible'}]);
});
test('Lord conflicting guild evidence still requires review; unreadable guild never grants eligibility',()=>{
 assert.equal(reconcile([{...row('LordPenDragon','FallinGods'),name_readable:false},row('Lord','HarDPlay')],'Castle Siege')[0].status,'review');
 assert.equal(reconcile([{...row('Lord','FallinGods'),guild_readable:false}],'Castle Siege')[0].status,'review');
 assert.deepEqual(reconcile([{...row('WhiteBear','FallinGods'),name_readable:false}],'Castle Siege'),[]);
});
test('confirmed exact corrections still deduplicate',()=>assert.deepEqual(uniqueNames(['LordRedDragon','LordBaalEverseek','VenzARK','FerrazDK']),['Lord','Ferraz']));
test('observed Castle Siege duplicate LordBaalEverseer collapses into Lord in list and server draw',()=>{
 const rows=['Cruel','TZAR','Igris','Lord','LordBaalEverseer','Blue','Kio','IMORTAL'].map(n=>row(n,'FallinGods'));
 rows.push(...['Henry','Fchaen','ErikMorato','FerrazDK'].map(n=>row(n,'HarDPlay')));
 const result=reconcile(rows,'Castle Siege');
 assert.deepEqual(result.filter(x=>x.status==='eligible').map(x=>x.name),['Cruel','TZAR','Igris','Lord','Blue','Kio','IMORTAL']);
 assert.deepEqual(result.filter(x=>x.status==='other-guild').map(x=>x.name),['Henry','Fchaen','Erik','Ferraz']);
 const draw=drawRecord({event:'Castle Siege',officer:'Lord',names:rows.slice(0,8).map(r=>r.name)});
 assert.equal(draw.order.length,7);assert.equal(draw.order.filter(n=>n==='Lord').length,1);
});
test('exact new Lord variant is trusted for name only; unknown close spelling held for review',()=>{
 assert.equal(reconcile([{...row('LordBaalEverseer','FallinGods'),name_readable:false}],'Castle Siege')[0].status,'eligible');
 assert.equal(reconcile([row('LordBaalEverseer',null)],'Castle Siege')[0].status,'review');
 assert.equal(reconcile([row('LordBaalEverseer','HarDPlay')],'Castle Siege')[0].status,'other-guild');
 assert.equal(reconcile([row('Lord','FallinGods'),row('LordBaalEverseer','HarDPlay')],'Castle Siege')[0].status,'review');
 assert.equal(reconcile([row('LordBaalEverseekx','FallinGods')],'Castle Siege')[0].status,'review');
 assert.equal(reconcile([row('LordOther','FallinGods')],'Castle Siege')[0].status,'eligible');
});

import { correctionPair,applyCorrections,nickname } from './rules.js';
import { verifyRecord } from './backend.js';
test('officer exact correction survives re-scan and merges duplicate without inventing a player',()=>{
 const corrected=[correctionPair('LordBaalEverscek','Lord')];
 const rows=applyCorrections([row('Lord','FallinGods'),{...row('LordBaalEverscek','FallinGods'),name_readable:false},row('LordOther','FallinGods')],corrected);
 assert.deepEqual(reconcile(rows,'Castle Siege').map(x=>x.name),['Lord','LordOther']);
 assert.equal(reconcile(rows,'Castle Siege')[0].status,'eligible');
 assert.deepEqual(applyCorrections([row('NewGuy','FallinGods')],corrected),[row('NewGuy','FallinGods')]);
});
test('saved correction cannot override guild conflicts or unreadable guild',()=>{
 const correction=[correctionPair('LordBaalEverscek','Lord')];
 assert.equal(reconcile(applyCorrections([row('LordBaalEverscek','HarDPlay')],correction),'Castle Siege')[0].status,'other-guild');
 assert.equal(reconcile(applyCorrections([row('LordBaalEverscek',null)],correction),'Castle Siege')[0].status,'review');
 assert.equal(reconcile(applyCorrections([row('LordBaalEverscek','HarDPlay'),row('Lord','FallinGods')],correction),'Castle Siege')[0].status,'review');
 assert.throws(()=>correctionPair('WhiteBear','Lord'),/alt/);assert.throws(()=>correctionPair('Kin','Dona'),/alt/);assert.throws(()=>correctionPair('Blue','Lord'),/built-in/);assert.equal(nickname('constructor'),'Constructor');
});
test('Gemini overload switches models while preserving payload',async()=>{
 process.env.GEMINI_API_KEY='test-only';let calls=0,delays=[],urls=[],bodies=[];try{const result=await scanPhoto({type:'Guild Boss',image:'data:image/jpeg;base64,AAAA'},async(url,opts)=>{urls.push(url);bodies.push(opts.body);calls++;return calls<3?{ok:false,status:503}:{ok:true,status:200,json:async()=>({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify({rows:[row('Blue',null)],notes:[]})}]}}]})};},async ms=>delays.push(ms));assert.equal(result.attempts,3);assert.deepEqual(delays,[1500,3000]);assert.deepEqual(urls.map(u=>u.split('/').at(-1).split(':')[0]),['gemini-3.8-flash','gemini-3.5-flash-lite','gemini-3.6-flash']);assert.equal(result.model,'gemini-3.6-flash');assert.equal(new Set(bodies).size,1);}finally{delete process.env.GEMINI_API_KEY;}
});
test('persistent Gemini overload stops after three attempts; auth errors never retry',async()=>{
 process.env.GEMINI_API_KEY='test-only';try{for(const [status,n] of [[503,3],[403,1],[401,1],[429,1]]){let calls=0;await assert.rejects(scanPhoto({type:'Guild Boss',image:'data:image/jpeg;base64,AAAA'},async()=>{calls++;return{ok:false,status};},async()=>{}));assert.equal(calls,n);}}finally{delete process.env.GEMINI_API_KEY;}
});
test('signed record detects order and participant modification; old draws remain unsigned',()=>{
 const old=process.env.DRAW_SIGNING_KEY;delete process.env.DRAW_SIGNING_KEY;try{const body={names:['Lord','Blue'],event:'Guild Boss',officer:'Lord'};const unsigned=drawRecord(body);assert.equal(unsigned.signature,undefined);assert.equal(verifyRecord(unsigned).verified,false);process.env.DRAW_SIGNING_KEY='only-a-test-secret-at-least-thirty-two-chars';const signed=drawRecord(body);assert.match(signed.signature,/^[a-f0-9]{64}$/);assert.equal(verifyRecord(signed).verified,true);assert.equal(verifyRecord({...signed,order:[...signed.order].reverse()}).verified,false);assert.equal(verifyRecord({...signed,participants:['Lord']}).verified,false);assert.equal(verifyRecord({...signed,officer:'Different'}).verified,false);assert.equal(verifyRecord(unsigned).verified,false);}finally{if(old===undefined)delete process.env.DRAW_SIGNING_KEY;else process.env.DRAW_SIGNING_KEY=old;}
});

import { guildStatus,guildDetails } from './rules.js';
test('guild spelling reference distinguishes exact, unclear and other guild without static roster',()=>{
 for(const g of ['FallinGods','Fallin Gods','FaIlinGods','FALLINGODS'])assert.equal(guildStatus(g,true),'own');
 for(const g of ['FallingGods','FallenGods','FallinGod','FallinGodz','Order','Chaos','Siren24','unknown',''])assert.equal(guildStatus(g,true),'unknown',g);
 assert.equal(guildStatus('HarDPlay',true),'other');assert.equal(guildStatus('FallinGods',false),'unknown');
 assert.equal(reconcile([row('Lord','FallingGods')],'Castle Siege')[0].status,'review');
 assert.equal(reconcile([row('FerrazDK','FallinGods')],'Castle Siege')[0].status,'eligible');
 assert.equal(reconcile([row('Lord','HarDPlay')],'Castle Siege')[0].status,'other-guild');
 assert.equal(reconcile([row('NewPlayer','FallinGods')],'Castle Siege')[0].status,'eligible');
 assert.equal(reconcile([row('Lord','FallinGods'),row('Lord','FallingGods')],'Castle Siege')[0].status,'eligible');
 assert.equal(reconcile([row('Lord','FallinGods'),row('Lord','HarDPlay')],'Castle Siege')[0].status,'review');
});
test('diagnostics expose actual recognized guild strings including conflicting readings',()=>{
 const rows=[row('LordBaalEverseek','FallinGods'),row('Lord','HarDPlay'),{...row('Lord','FallingGods'),guild_readable:false},row('Blue','FallinGods')];
 assert.equal(guildDetails(rows,'Lord'),'FallinGods / HarDPlay / FallingGods (uncertain)');
 assert.equal(guildDetails(rows,'Blue'),'FallinGods');
});

import {createScanSession} from './rules.js';
test('partial scan resumes only unfinished images and preserves results in upload order',()=>{
 const s=createScanSession();s.reset('Castle Siege',3);s.save(0,{rows:[row('Lord','FallinGods')],notes:['first']});assert.deepEqual(s.pending(),[1,2]);assert.equal(s.count(),1);assert.equal(s.matches('Guild Boss',3),false);s.save(2,{rows:[row('Blue','FallinGods')],notes:[]});assert.deepEqual(s.pending(),[1]);s.save(1,{rows:[row('FerrazDK','HarDPlay')],notes:[]});assert.deepEqual(s.pending(),[]);assert.deepEqual(s.rows().map(r=>r.name),['Lord','FerrazDK','Blue']);assert.deepEqual(s.notes(),['first']);assert.deepEqual(reconcile(s.rows(),'Castle Siege').filter(r=>r.status==='eligible').map(r=>r.name),['Lord','Blue']);s.reset('Guild Boss',1);assert.deepEqual(s.rows(),[]);assert.deepEqual(s.pending(),[0]);
});
test('timeout switches model then succeeds; repeated timeouts terminate',async()=>{
 process.env.GEMINI_API_KEY='test-only';try{let calls=0;const body={type:'Castle Siege',image:'data:image/jpeg;base64,AAAA'};const timeout=()=>new DOMException('aborted','TimeoutError');const r=await scanPhoto(body,async()=>{if(++calls===1)throw timeout();return {ok:true,json:async()=>({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify({rows:[row('Blue','FallinGods')],notes:[]})}]}}]})};},async()=>{});assert.equal(calls,2);assert.equal(r.attempts,2);calls=0;await assert.rejects(scanPhoto(body,async()=>{calls++;throw timeout();},async()=>{}),/timed out/);assert.equal(calls,3);}finally{delete process.env.GEMINI_API_KEY;}
});

test('configured model goes first; quota after overload stops without another request',async()=>{process.env.GEMINI_API_KEY='test-only';process.env.GEMINI_MODEL='gemini-3.6-flash';const urls=[];try{await assert.rejects(scanPhoto({type:'Castle Siege',image:'data:image/jpeg;base64,AAAA'},async u=>{urls.push(u);return {ok:false,status:urls.length===1?503:429};},async()=>{}),/usage limit reached/);assert.equal(urls.length,2);assert.match(urls[0],/gemini-3.6-flash:/);assert.match(urls[1],/gemini-3.8-flash:/);}finally{delete process.env.GEMINI_API_KEY;delete process.env.GEMINI_MODEL;}});

test('game chat respects exact character limits, long titles, compact numbering and vertical format',()=>{
 const record={event:'E'.repeat(80),date:'12/3/26',order:['Blue','Lord','Kio']};
 const compact=formatParts(record,16,'compact');assert.deepEqual(compact,['1. Blue','2. Lord - 3. Kio']);
 assert.ok(compact.every(p=>p.length<=16&&!/[\r\n]/.test(p)));
 assert.throws(()=>formatParts(record,6,'compact'),/at least 7/);
 const short={...record,event:'Boss',order:['Blue','Lord','Igris','Kio']};
 assert.deepEqual(formatParts(short,30,'compact'),['Boss | 12/3/26 - 1. Blue','2. Lord - 3. Igris - 4. Kio']);
 assert.match(formatParts(short,100,'vertical')[0],/Boss \| 12\/3\/26\n1\. Blue/);
});
