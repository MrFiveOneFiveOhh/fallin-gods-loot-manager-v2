import {seed,key,nickname,isAlt,validName,reconcile,formatParts,uniqueNames,builtInAlts,correctionPair,applyCorrections,guildDetails,createScanSession} from './rules.js?v=2.3.2-chat';
const $=id=>document.getElementById(id);let rows=[],manual=new Map(),removed=new Set(),history=[],record=null,busy=false,scanning=false,videoBlob=null,videoURL=null,previewURLs=[];
let legacyHistory=[],session=null,user=null,slots=[],sharedAlts=new Set(),sharedAccounts=[],auditLog=[];
try{legacyHistory=JSON.parse(localStorage.getItem('fallingods-v2-history')||'[]');if(!Array.isArray(legacyHistory))legacyHistory=[];session=sessionStorage.getItem('fallingods-v23-session');}catch{}
const currentSlot=()=>slots.find(slot=>slot.id===$('slot').value);
const type=()=>currentSlot()?.type||'';
const event=()=>currentSlot()?.event||'';
const scanSession=createScanSession();
let successfulModels=new Set(),scanHashes=new Map();
async function evidenceHashes(){const hashes=new Set(scanHashes.values());const files=[...$("photos").files];if(files.length>10)throw Error("Upload at most 10 photos.");for(const f of files){if(!f.size||f.size>25000000)throw Error("Invalid or oversized photo.");const d=await crypto.subtle.digest("SHA-256",await f.arrayBuffer());hashes.add(Array.from(new Uint8Array(d),b=>b.toString(16).padStart(2,"0")).join(""));}return [...hashes];}
let corrections=new Map(),usage={day:'',photos:0,attempts:0};

try{const u=JSON.parse(localStorage.getItem('fallingods-usage-v1')||'{}');if(typeof u.day==='string'&&Number.isInteger(u.photos)&&Number.isInteger(u.attempts))usage=u;}catch{}
const localDay=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
function renderUsage(){if(usage.day!==localDay())usage={day:localDay(),photos:0,attempts:0};$('usageStatus').textContent=`This device today: ${usage.photos} successful photo scans · ${usage.attempts} reported Gemini attempts. Not your account quota; failed requests and other devices are not counted.`;}
function countScan(d){renderUsage();if(d.cached)return;usage.photos++;usage.attempts+=Number.isInteger(d.attempts)?Math.max(1,Math.min(3,d.attempts)):1;try{localStorage.setItem('fallingods-usage-v1',JSON.stringify(usage));}catch{}renderUsage();}
function anyAlt(n){return isAlt(n)||sharedAlts.has(key(nickname(n)));}
function correctedRows(){return applyCorrections(rows.filter(r=>!anyAlt(r.name)),[...corrections]).filter(r=>!anyAlt(r.name));}
function candidates(){return reconcile(correctedRows(),type());}
function detectedGuild(name){return type()==='Castle Siege'?guildDetails(correctedRows(),name):'';}

function renderCorrections(lock){const source=$('correctionSource'),selected=source.value;source.replaceChildren();const raw=[...new Set(rows.filter(r=>validName(r.name)&&!anyAlt(r.name)).map(r=>r.name))];source.append(el('option','Choose a detected spelling'));source.firstChild.value='';for(const n of raw){const o=el('option',n);o.value=n;source.append(o);}if(raw.includes(selected))source.value=selected;for(const id of ['correctionSource','correctionTarget','saveCorrection'])$(id).disabled=lock||!raw.length;$('correctionList').replaceChildren();for(const [k,v] of corrections){playerRow($('correctionList'),k+' → '+v,async()=>{try{await request({action:'forget',raw:k});await refreshShared();status('message','Shared correction removed.');}catch(e){status('message',e.message);}},'Forget',lock||user?.role!=='admin');}}
$('correctionForm').onsubmit=async e=>{e.preventDefault();if(record||busy||scanning)return;try{const raw=$('correctionSource').value,target=$('correctionTarget').value.trim();if(!rows.some(r=>r.name===raw))throw Error('Select a detected spelling.');const [k,v]=correctionPair(raw,target);await request({action:'correction',raw,target});await refreshShared();$('correctionTarget').value='';status('message',`Saved ${raw} → ${v} for all officers.`);render();}catch(e){status('message',e.message);}};
function selected(){return uniqueNames([...candidates().filter(x=>x.status==='eligible').map(x=>x.name),...manual.values()]).filter(n=>!anyAlt(n)&&!removed.has(key(n)));}
function status(id,text){$(id).textContent=text;}
function el(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;}
function add(raw){const n=raw.trim();if(!validName(n)||anyAlt(n)){status('message','Invalid name or known alt.');return;}const short=nickname(n);removed.delete(key(short));manual.set(key(short),short);status('message',short+' added.');render();}
function playerRow(parent,name,action,label,disabled=false,sub=''){const row=el('div',undefined,'row player'),text=el('span',name+(sub?' · '+sub:'')),button=el('button',label);button.type='button';button.disabled=disabled;button.onclick=action;row.append(text,button);parent.append(row);}
function render(){const lock=busy||scanning||!!record,names=selected(),current=new Set(names.map(key));$('rule').textContent=type()==='Castle Siege'?'Screenshot entries must show current FallinGods membership. Manual selections are trusted.':'All participating eligible players; known alts excluded.';for(const id of ['photos','scan','newName','search','slot','refreshShared','logout'])$(id).disabled=lock&&id!=='logout';$('logout').disabled=busy||scanning;$('officer').readOnly=true;const total=$('photos').files.length,done=scanSession.matches(type(),total)?scanSession.count():0,partial=total>done;$('scan').disabled=lock||!user||!event()||!total||done===total;$('scan').textContent=done===total&&total?'All photos analyzed':done?'Resume remaining '+(total-done)+' photo(s)':'Analyze with Gemini';$('restartScan').hidden=!done;$('restartScan').disabled=lock;$('partialNotice').hidden=!partial;$('partialText').textContent=partial?`${total-done} uploaded photo(s) not analyzed. Finish the scan or check them manually before drawing.`:'';$('partialAck').disabled=lock;$('draw').disabled=lock||(partial&&!$('partialAck').checked)||!event()||!user||!names.length;$('count').textContent=names.length+' eligible';$('names').replaceChildren();for(const n of names)playerRow($('names'),n,()=>{removed.add(key(n));render();},'Remove',lock,manual.has(key(n))?'manual selection':detectedGuild(n)?'read: '+detectedGuild(n):'');if(!names.length)$('names').append(el('p','No participants yet.','hint'));$('review').replaceChildren();const review=candidates().filter(x=>x.status!=='eligible'&&!current.has(key(x.name))&&!removed.has(key(x.name)));$('reviewBox').hidden=!review.length;if(review.length&&!names.length)$('reviewBox').open=true;for(const n of review)playerRow($('review'),n.name,()=>add(n.name),'+ Add',lock,(n.status==='other-guild'?'other guild':'unclear')+(detectedGuild(n.name)?' · read: '+detectedGuild(n.name):''));const past=uniqueNames([...seed,...history.flatMap(x=>x.order||[])]).filter(n=>!anyAlt(n)).sort((a,b)=>a.localeCompare(b));$('previous').replaceChildren();for(const n of past.filter(x=>key(x).includes(key($('search').value))))playerRow($('previous'),n,()=>add(n),current.has(key(n))?'Added':'+ Add',lock||current.has(key(n)));renderCorrections(lock);renderUsage();}
for(const id of ['search','partialAck'])$(id).addEventListener('input',render);$('manual').onsubmit=e=>{e.preventDefault();if(!record&&!busy&&!scanning){add($('newName').value);$('newName').value='';}};
function resetScan(){successfulModels.clear();scanHashes.clear();scanSession.reset(type(),$('photos').files.length);rows=[];$('partialAck').checked=false;status('scanStatus','');}
$('restartScan').onclick=()=>{if(record||busy||scanning)return;resetScan();render();};
$('photos').onchange=()=>{resetScan();previewURLs.forEach(URL.revokeObjectURL);previewURLs=[];$('previews').replaceChildren();for(const f of $('photos').files){const img=el('img');const u=URL.createObjectURL(f);previewURLs.push(u);img.src=u;img.alt=f.name;$('previews').append(img);}render();};
async function request(body,publicCall=false){const r=await fetch('/api/shared',{method:'POST',headers:{'Content-Type':'application/json',...(publicCall?{}:{Authorization:'Bearer '+(session||'')})},body:JSON.stringify(body)});let d;try{d=await r.json();}catch{throw Error('Server temporarily unavailable. Try again; a committed draw can be recovered from history.');}if(!r.ok){if(r.status===401&&!publicCall)endSession();throw Error(d.error||'Request failed');}return d;}
async function api(path,body){return request({...body,action:body.action||path});}
function endSession(){session=null;user=null;try{sessionStorage.removeItem('fallingods-v23-session');}catch{}$('workspace').hidden=true;$('loginForm').hidden=false;$('logout').hidden=true;status('accountStatus','Signed out.');}
function setSlot(){
 resetScan();
 manual.clear();
 removed.clear();
 render();
}
function renderAdmin(){const isAdmin=user?.role==='admin';$('adminPanel').hidden=!isAdmin;if(!isAdmin)return;$('officerList').replaceChildren();for(const a of sharedAccounts)playerRow($('officerList'),`${a.name} (${a.id})`,()=>adminAction({action:'disable',username:a.id}),'Disable',!a.enabled,a.enabled?'active':'disabled');$('auditList').replaceChildren(...auditLog.map(a=>el('p',`${a.at} · ${a.actor} · ${a.action} · ${JSON.stringify(a.detail)}`,'hint')));}
function renderAlts(){
 const list=$('altList');
 list.replaceChildren();
 const isAdmin=user?.role==='admin';
 $('altForm').hidden=!isAdmin;
 for(const name of builtInAlts){
  list.append(el('p',name+' (built-in)'));
 }
 for(const name of [...sharedAlts].sort((a,b)=>a.localeCompare(b))){
  if(isAdmin){
   playerRow(list,name,()=>adminAction({action:'unalt',raw:name},'altStatus'),'Remove');
  }else{
   list.append(el('p',name));
  }
 }
}
async function refreshShared(){const d=await request({action:'state'});user=d.user;slots=d.slots||[];history=d.history||[];corrections=new Map(d.corrections||[]);sharedAlts=new Set(d.alts||[]);sharedAccounts=d.accounts||[];auditLog=d.audit||[];const old=$('slot').value;$('slot').replaceChildren();const blank=el('option','Choose an official event');blank.value='';$('slot').append(blank);for(const x of slots){const opt=el('option',`${x.date} · ${x.event} · ${x.label}${history.some(r=>r.slot===x.id)?' (drawn)':''}`);opt.value=x.id;$('slot').append(opt);}if(slots.some(s=>s.id===old))$('slot').value=old;$('officer').value=user.name;$('workspace').hidden=false;$('loginForm').hidden=true;$('logout').hidden=false;status('accountStatus',`Signed in as ${user.name} · ${user.role}`);renderAdmin();renderAlts();renderHistory();render();}
$('loginForm').onsubmit=async e=>{e.preventDefault();const b=e.submitter;if(b)b.disabled=true;try{const d=await request({action:'login',username:$('username').value,password:$('code').value},true);session=d.token;$('code').value='';try{sessionStorage.setItem('fallingods-v23-session',session);}catch{}await refreshShared();}catch(e){status('accountStatus',e.message);}finally{if(b)b.disabled=false;}};
$('logout').onclick=async()=>{try{await request({action:'logout'});}catch{}finally{endSession();location.reload();}};
$('refreshShared').onclick=async()=>{try{await refreshShared();status('message','Shared data refreshed.');}catch(e){status('message',e.message);}};
$('slot').onchange=()=>{setSlot();const existing=history.find(r=>r.slot===$('slot').value);if(existing){record=existing;clearVideo();showResult();render();}};
async function adminAction(body,statusId='adminStatus'){try{await request(body);await refreshShared();status(statusId,'Saved.');return true;}catch(e){status(statusId,e.message);return false;}}
$('officerForm').onsubmit=async e=>{e.preventDefault();const b=e.submitter;if(b)b.disabled=true;try{if(await adminAction({action:'account',username:$('newUser').value,name:$('newOfficer').value,password:$('newPassword').value}))e.target.reset();}finally{if(b)b.disabled=false;}};
$('slotType').onchange=()=>{$('slotCustomBox').hidden=$('slotType').value!=='Custom';};
$('slotForm').onsubmit=async e=>{e.preventDefault();const b=e.submitter;if(b)b.disabled=true;try{if(await adminAction({action:'slot',type:$('slotType').value,event:$('slotCustom').value,label:$('slotLabel').value}))$('slotLabel').value='';}finally{if(b)b.disabled=false;}};
$('altForm').onsubmit=async e=>{e.preventDefault();if(await adminAction({action:'alt',raw:$('altName').value},'altStatus'))e.target.reset();};
// Send supported, reasonably sized images without decoding in the browser.
const IMAGE_LIMIT=3_500_000;
function readDataURL(blob){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(Error('Could not read the selected photo. Select it again from Gallery or Downloads.'));reader.readAsDataURL(blob);});}
function imageMime(bytes){if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'image/jpeg';if(bytes.length>=8&&[137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v))return 'image/png';if(bytes.length>=12&&String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP')return 'image/webp';return null;}
async function decodePhoto(file){
 // Chrome/Android can display a photo in an img element even when createImageBitmap rejects it.
 const url=URL.createObjectURL(file);
 try{const img=await new Promise((resolve,reject)=>{const el=new Image();el.onload=()=>resolve(el);el.onerror=()=>reject(Error('Image element could not decode photo'));el.src=url;});if(!img.naturalWidth||!img.naturalHeight)throw Error('Empty image');return {source:img,width:img.naturalWidth,height:img.naturalHeight,release:()=>URL.revokeObjectURL(url)};}
 catch{URL.revokeObjectURL(url);if(typeof createImageBitmap==='function'){try{const b=await createImageBitmap(file);return {source:b,width:b.width,height:b.height,release:()=>b.close()};}catch{}}throw Error('This photo could not be opened. Save a JPEG copy in Gallery and select it again.');}
}
async function photoData(file){
 if(!file.size)throw Error('Selected photo is empty');if(file.size>25_000_000)throw Error('Photo exceeds 25 MB');
 const mime=imageMime(new Uint8Array(await file.slice(0,12).arrayBuffer()));
 // Actual file signature matters more than the Android file picker's MIME label.
 if(mime&&Math.ceil(file.size/3)*4+32<=IMAGE_LIMIT){const data=await readDataURL(new Blob([file],{type:mime}));if(data.length<=IMAGE_LIMIT)return data;}
 const decoded=await decodePhoto(mime?new Blob([file],{type:mime}):file);
 try{const c=document.createElement('canvas'),s=Math.min(1,2400/Math.max(decoded.width,decoded.height));c.width=Math.max(1,Math.round(decoded.width*s));c.height=Math.max(1,Math.round(decoded.height*s));const ctx=c.getContext('2d');if(!ctx)throw Error('Image conversion unavailable in this browser');ctx.drawImage(decoded.source,0,0,c.width,c.height);let quality=.94,data=c.toDataURL('image/jpeg',quality);while(data.length>IMAGE_LIMIT&&quality>.45){quality-=.1;data=c.toDataURL('image/jpeg',quality);}if(data.length>IMAGE_LIMIT)throw Error('Photo too large after compression');if(!data.startsWith('data:image/jpeg;base64,'))throw Error('Could not convert photo to JPEG');return data;}finally{decoded.release();}
}
$('scan').onclick=async()=>{if(scanning||busy||record)return;if(!user||!event()){status('scanStatus','Sign in and choose an event type first.');return;}const files=[...$('photos').files];if(!files.length||files.length>10){status('scanStatus','Upload 1 to 10 photos.');return;}if(!scanSession.matches(type(),files.length))resetScan();scanning=true;$('partialAck').checked=false;render();try{for(const i of scanSession.pending()){status('scanStatus',`Analyzing ${i+1} of ${files.length} (${scanSession.count()} already completed)…`);const image=await photoData(files[i]);status('scanStatus',`Checking cache or sending ${i+1} of ${files.length} to Gemini…`);const d=await api('scan',{type:type(),image});scanSession.save(i,d);if(typeof d.evidenceHash==='string'&&/^[a-f0-9]{64}$/.test(d.evidenceHash))scanHashes.set(i,d.evidenceHash);if(typeof d.model==='string')successfulModels.add(d.model+(d.cached?' (cached)':''));rows=scanSession.rows();countScan(d);render();}status('scanStatus',`${scanSession.count()} photo(s) analyzed. ${selected().length} eligible names. Review before confirming. ${successfulModels.size?'Models: '+[...successfulModels].join(', ')+'. ':''}${scanSession.notes().length?'Some rows may be unclear.':''}${type()==='Castle Siege'&&!candidates().some(x=>x.status==='eligible')&&rows.length?' No automatic guild matches; check the guild text shown below.':''}`);}catch(e){rows=scanSession.rows();status('scanStatus',`${e.message} (${scanSession.count()} of ${files.length} photos completed. Resume to scan only the remaining photos.)`);}finally{scanning=false;render();}};
$('draw').onclick=async()=>{if(record||busy||scanning||$('draw').disabled)return;busy=true;render();try{const names=selected();record=await api('draw',{names,slot:$('slot').value,manualNames:names.filter(name=>manual.has(key(name))),evidence:await evidenceHashes()});const reused=record.reused;showResult();status('message',reused?'This event was already drawn. Showing its original result.':'Official draw saved to shared history.');try{await refreshShared();}catch(e){status('message','Draw saved; history refresh failed: '+e.message);}}catch(e){status('message',e.message);}finally{busy=false;render();}};
function showResult(){$('results').hidden=false;
 const link=new URL('/results',location.origin);
 link.hash='draw-'+record.id;
 $('publicDrawLink').href=link.href;
 status('publicLinkStatus','');
status('drawWarning',record.repeatWarning||'');$('meta').textContent=`${record.event} | ${record.date} · ${record.officer}${record.round?' · '+record.round:''}`;$('order').replaceChildren(...record.order.map(n=>el('li',record.manualNames?.some(name=>key(name)===key(n))?n+' (manual)':n)));renderParts();status('verification',record.signature?'Server-signed record. Verify to check integrity.':'Unsigned record. Configure DRAW_SIGNING_KEY to sign new draws.');$('results').scrollIntoView({behavior:'smooth'});}
async function copy(text){
 try{
  await navigator.clipboard.writeText(text);
  return true;
 }catch{
  const input=el('textarea');
  input.value=text;
  document.body.append(input);
  input.select();
  try{
   return document.execCommand('copy');
  }catch{
   return false;
  }finally{
   input.remove();
  }
 }
}
$('copyPublicDraw').onclick=async()=>{
 const copied=await copy($('publicDrawLink').href);
 status('publicLinkStatus',copied?'Public link copied.':'Could not copy. Open the public result and copy the address.');
};
function renderParts(){
 if(!record)return;
 const input=$('limit');
 const limit=input.valueAsNumber;
 const container=$('parts');
 container.replaceChildren();
 status('copyStatus','');
 if(!Number.isInteger(limit)||!input.validity.valid){
  status('copyStatus','Enter a whole number from 1 to 1000.');
  return;
 }
 let parts;
 try{
  parts=formatParts(record,limit,$('layout').value);
 }catch(error){
  status('copyStatus',error.message);
  return;
 }
 status('copyStatus',parts.length===1?'1 message':parts.length+' messages');
 for(const [index,part] of parts.entries()){
  const preview=el('textarea');
  preview.readOnly=true;
  preview.value=part;
  preview.rows=Math.min(12,Math.max(2,part.split('\n').length));
  preview.setAttribute('aria-label','Message '+(index+1));
  const button=el('button','Copy '+(index+1)+' of '+parts.length+' ('+part.length+' chars)');
  button.type='button';
  button.onclick=()=>copy(part);
  container.append(preview,button);
 }
}
for(const id of ['limit','layout'])$(id).oninput=renderParts;
function saveFile(blob,name){const u=URL.createObjectURL(blob),a=el('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),30000);}
$('legacyExport').onclick=()=>saveFile(new Blob([JSON.stringify(legacyHistory,null,2)],{type:'application/json'}),'fallingods-old-local-history.json');
$('export').onclick=()=>saveFile(new Blob([JSON.stringify(history,null,2)],{type:'application/json'}),'fallingods-history.json');
$('verify').onclick=async()=>{if(!record)return;$('verify').disabled=true;try{const v=await api('draw',{action:'verify',record});status('verification',v.reason);}catch(e){status('verification',e.message);}finally{$('verify').disabled=false;}};
function renderHistory(){$('history').replaceChildren();for(const r of history){const d=el('details'),s=el('summary',`${r.event} | ${r.date} · ${r.round||'round'} · ${r.order.length} players`);const open=el('button','Open and copy saved draw');open.onclick=()=>{if(busy||scanning)return;record=r;clearVideo();showResult();render();};d.append(s,el('p','Draw ID: '+r.id,'hint'),el('p',r.order.join(' · ')),open);$('history').append(d);}}
function clearVideo(){if(videoURL)URL.revokeObjectURL(videoURL);videoURL=null;videoBlob=null;for(const id of ['canvas','playback','download','share'])$(id).hidden=true;$('playback').removeAttribute('src');status('videoStatus','');}
$('reset').onclick=()=>{if(busy)return;record=null;rows=[];manual.clear();removed.clear();$('slot').value='';$('photos').value='';$('photos').dispatchEvent(new Event('change'));$('results').hidden=true;clearVideo();status('scanStatus','');status('message','');render();window.scrollTo({top:0,behavior:'smooth'});};
const image=url=>new Promise((resolve,reject)=>{const i=new Image();i.onload=()=>resolve(i);i.onerror=reject;i.src=url;});
$('video').onclick=async()=>{if(!record||busy)return;if(!window.MediaRecorder||!HTMLCanvasElement.prototype.captureStream){status('videoStatus','Video recording is not supported by this browser. Use Chrome or a compatible browser.');return;}busy=true;$('video').disabled=true;$('reset').disabled=true;render();clearVideo();const r=record,c=$('canvas'),ctx=c.getContext('2d');let stream,rec;try{const banner=await image('/banner.png');const choices=['video/mp4;codecs=avc1.42001E','video/mp4','video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'],mime=choices.find(t=>MediaRecorder.isTypeSupported(t));stream=c.captureStream(25);rec=new MediaRecorder(stream,mime?{mimeType:mime,videoBitsPerSecond:2_500_000}:{});const chunks=[];rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};const stopped=new Promise((resolve,reject)=>{rec.onstop=resolve;rec.onerror=e=>reject(e.error||Error('Recorder error'));});const pageSize=10,pages=Math.ceil(r.order.length/pageSize),duration=2+pages*4;function drawFrame(t){ctx.fillStyle='#10090c';ctx.fillRect(0,0,720,960);ctx.drawImage(banner,0,0,720,268);ctx.fillStyle='#e5b67b';ctx.textAlign='center';ctx.font='bold 30px Georgia';ctx.fillText('OFFICIAL LOOT DRAW',360,310);ctx.font='24px sans-serif';ctx.fillText(`${r.event} | ${r.date}`,360,350,670);ctx.fillStyle='#cbb6b5';ctx.font='18px sans-serif';ctx.fillText(`Officer: ${r.officer} · ${r.order.length} eligible`,360,384,650);if(t<2){ctx.font='bold 34px sans-serif';ctx.fillStyle='#fff';ctx.fillText('Randomized pick order',360,510);ctx.font='22px sans-serif';ctx.fillText('One player. One pick. Equal chance.',360,555);}else{const p=Math.min(pages-1,Math.floor((t-2)/4));ctx.textAlign='left';for(const [i,n] of r.order.slice(p*pageSize,p*pageSize+Math.min(pageSize,Math.max(1,Math.floor(((t-2)%4)*5)+1))).entries()){const y=435+i*43;ctx.fillStyle='#e5b67b';ctx.font='bold 27px sans-serif';ctx.fillText(String(p*pageSize+i+1)+'.',50,y);ctx.fillStyle='#fff';ctx.fillText(n,120,y,545);}ctx.textAlign='center';ctx.font='18px sans-serif';ctx.fillStyle='#cbb6b5';ctx.fillText(`Page ${p+1}/${pages}`,360,890);}ctx.font='13px monospace';ctx.fillText(r.id,360,931,680);}
 c.hidden=false;drawFrame(0);rec.start();const start=performance.now();await new Promise(resolve=>{function frame(now){const t=(now-start)/1000;drawFrame(Math.min(t,duration-.01));status('videoStatus',`Recording ${Math.min(duration,Math.floor(t))}/${duration}s…`);if(t>=duration)resolve();else requestAnimationFrame(frame);}requestAnimationFrame(frame);});rec.stop();await stopped;if(!chunks.length)throw Error('No video data recorded.');videoBlob=new Blob(chunks,{type:rec.mimeType||mime||'video/webm'});videoURL=URL.createObjectURL(videoBlob);$('playback').src=videoURL;$('playback').hidden=false;c.hidden=true;$('download').hidden=false;$('share').hidden=false;status('videoStatus','Video ready. Download or share.');}catch(e){status('videoStatus',e.message||'Video recording failed.');if(rec?.state==='recording')rec.stop();}finally{stream?.getTracks().forEach(t=>t.stop());busy=false;$('video').disabled=false;$('reset').disabled=false;render();}};
function videoName(){return 'FallinGods-'+record.id.slice(0,8)+(videoBlob.type.includes('mp4')?'.mp4':'.webm');}
$('download').onclick=()=>{if(videoBlob)saveFile(videoBlob,videoName());};$('share').onclick=async()=>{if(!videoBlob)return;const f=new File([videoBlob],videoName(),{type:videoBlob.type});try{if(navigator.canShare?.({files:[f]}))await navigator.share({files:[f],title:'FallinGods loot draw'});else saveFile(videoBlob,videoName());}catch(e){if(e.name!=='AbortError')status('videoStatus','Sharing failed; download the file instead.');}};
renderHistory();render();

if(session)refreshShared().catch(e=>{status("accountStatus",e.message);});
