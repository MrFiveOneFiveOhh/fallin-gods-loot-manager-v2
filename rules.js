// Display the original authenticated officer saved with the draw, not the current account.
export function drawOfficerName(record){return typeof record?.officer==='string'&&record.officer.trim()?record.officer.trim():null;}
export const EVENTS=['Guild Boss','Revenge of Battle Gods','Union Event','Castle Siege','Custom'];
// Exact recognition corrections confirmed by the guild officer.
const aliases={lordpendragon:'Lord',lordreddragon:'Lord',venzark:'Ferraz',lordbaaleverseek:'Lord',lordbaaleverseer:'Lord',lordbaaleversee:'Lord',lordbaaleverseee:'Lord',lordbaaleverse:'Lord',lord:'Lord',bluedwin:'Blue',blue:'Blue',cruelbear:'Cruel',cruel:'Cruel',urla:'Urla',igris:'Igris',kio:'Kio',imortal:'IMORTAL',immortal:'IMORTAL',tzar:'TZAR',ferrazdk:'Ferraz',ferraz:'Ferraz',erikmorato:'Erik',erik:'Erik'};
// Only exact, previously observed Lord readings may override name uncertainty.
// Guild evidence is evaluated independently; no prefix/fuzzy auto-inclusion.
const trustedLord=new Set(['lord','lordbaaleverseek','lordbaaleverseer','lordbaaleversee','lordbaaleverseee','lordbaaleverse','lordreddragon','lordpendragon']);
function nearLordHandle(s){
 const a=key(s),b='lordbaaleverseek';
 if(trustedLord.has(a)||!a.startsWith('lordbaal')||Math.abs(a.length-b.length)>1)return false;
 let i=0,j=0,edits=0;while(i<a.length&&j<b.length){if(a[i]===b[j]){i++;j++;continue;}if(++edits>1)return false;if(a.length>=b.length)i++;if(b.length>=a.length)j++;}
 return edits+(a.length-i)+(b.length-j)<=1;
}
export const builtInAlts=Object.freeze(['DoomMaidenAn','DoomMaidenAndariel','WhiteBear','Dona2','Dona']);
const alts=new Set(builtInAlts.map(name=>name.toLowerCase()));
export const seed=['Lord','Blue','Cruel','Urla','Igris','Kio','IMORTAL','TZAR','Ferraz','Erik','Malaba'];
export const key=s=>String(s??'').trim().normalize('NFC').toLowerCase();
export const validName=s=>typeof s==='string'&&/^[\p{L}\p{N}_][\p{L}\p{N}_.’'\-]{0,47}$/u.test(s)&&/\p{L}/u.test(s);
export function nickname(s){s=String(s).trim();return (Object.hasOwn(aliases,key(s))?aliases[key(s)]:null)||s.replace(/^\p{L}/u,c=>c.toUpperCase());}
export function isAlt(s){return alts.has(key(s))||alts.has(key(nickname(s)));}
export const guildKey=s=>key(s).replace(/[^a-z0-9]/g,'').replace(/1/g,'l').replace(/0/g,'o').replace(/^fa[il]{2}in/,'fallin');
// Keep guild membership independent of character identity. A near spelling is
// uncertain evidence, not proof of either membership or a different guild.
export function guildStatus(value,readable){
 if(readable!==true||typeof value!=='string'||!value.trim())return 'unknown';
 const g=guildKey(value),target='fallingods';
 if(g===target)return 'own';
 if(!g||/^(unknown|unreadable|unclear|none|na|null|order|chaos|currentguild|guild|siren\d*|server\d*)$/.test(g))return 'unknown';
 let i=0,j=0,edits=0;
 if(Math.abs(g.length-target.length)<=1){while(i<g.length&&j<target.length){if(g[i]===target[j]){i++;j++;continue;}if(++edits>1)break;if(g.length>=target.length)i++;if(target.length>=g.length)j++;}if(edits+(g.length-i)+(target.length-j)<=1)return 'unknown';}
 return 'other';
}
export function guildDetails(rows,name){
 const seen=new Map();for(const r of rows){if(!validName(r.name)||key(nickname(r.name))!==key(name))continue;const raw=String(r.guild??'').trim().slice(0,80)||'not read';const label=raw+(r.guild_readable===true?'':' (uncertain)');seen.set(label,label);}
 return [...seen.values()].join(' / ');
}
export function reconcile(rows,event){
 const map=new Map();
 for(const row of rows){
  if(!validName(row.name)||isAlt(row.name))continue;
  const name=nickname(row.name),k=key(name),v=map.get(k)||{name,own:false,other:false,readable:false,originals:new Set()};
  v.originals.add(row.name);
  const readable=trustedLord.has(key(row.name))||(row.name_readable===true&&!nearLordHandle(row.name));
  if(readable){
   v.readable=true;
   const g=String(row.guild??'').trim();
   const membership=guildStatus(g,row.guild_readable);if(membership==='own')v.own=true;else if(membership==='other')v.other=true;
  }
  map.set(k,v);
 }
 return [...map.values()].map(v=>({name:v.name,originals:[...v.originals],status:!v.readable?'review':event==='Castle Siege'?(v.own&&!v.other?'eligible':v.other&&!v.own?'other-guild':'review'):'eligible'}));
}
export function uniqueNames(values){const out=new Map();for(const s of values){if(!validName(s)||isAlt(s))continue;const n=nickname(s);out.set(key(n),n);}return [...out.values()];}
export function datePacific(d=new Date()){return new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',month:'numeric',day:'numeric',year:'2-digit'}).format(d);}
export function formatParts(record,limit=200,mode='auto'){
 const entries=record.order.map((name,index)=>`${index+1}. ${name}`);
 const longest=Math.max(0,...entries.map(entry=>entry.length));
 if(longest>limit)throw Error(`Use at least ${longest} characters to fit every numbered name.`);
 const title=`${record.event} | ${record.date}`;
 const vertical=mode==='vertical'||(mode==='auto'&&entries.length<=8&&[title,...entries].join('\n').length<=limit);
 const separator=vertical?'\n':' - ';
 const header=entries.length&&title.length+separator.length+entries[0].length<=limit?title:'';
 const parts=[];
 let current=header;
 for(const entry of entries){
  const next=current?current+separator+entry:entry;
  if(next.length<=limit){current=next;continue;}
  parts.push(current);current=entry;
 }
 if(current)parts.push(current);
 return parts;
}

// Officer-approved exact corrections. They correct spelling, never guild evidence.
export function correctionPair(raw,target){
 if(!validName(raw)||!validName(target)||isAlt(raw)||isAlt(target))throw Error('Invalid name or known alt.');
 const canonical=nickname(target), source=key(raw);
 if(Object.hasOwn(aliases,source)&&key(nickname(raw))!==key(canonical))throw Error('A built-in character cannot be renamed to a different player.');
 if(key(canonical)===source)throw Error('Choose a different spelling.');
 return [source,canonical];
}
export function applyCorrections(rows,entries=[]){
 const map=new Map();for(const entry of entries){try{if(Array.isArray(entry)&&entry.length===2){const [k,v]=correctionPair(entry[0],entry[1]);map.set(k,v);}}catch{}}
 return rows.map(row=>{const corrected=map.get(key(row.name));return corrected&&!isAlt(row.name)?{...row,name:corrected,name_readable:true}:row;});
}

// One scan session per selected file set and event. Only successful responses are cached.
export function createScanSession(){
 const completed=new Map();let eventType=null,total=0;
 return {
  reset(type,count){completed.clear();eventType=type;total=count;},
  matches(type,count){return eventType===type&&total===count;},
  save(index,result){if(!Number.isInteger(index)||index<0||index>=total||!Array.isArray(result?.rows)||!Array.isArray(result.notes))throw Error('Invalid scan result');completed.set(index,{rows:result.rows,notes:result.notes});},
  pending(){return Array.from({length:total},(_,i)=>i).filter(i=>!completed.has(i));},
  count(){return completed.size;},
  rows(){return [...completed.entries()].sort((a,b)=>a[0]-b[0]).flatMap(([,r])=>r.rows);},
  notes(){return [...completed.values()].flatMap(r=>r.notes);}
 };
}
