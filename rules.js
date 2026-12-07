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
const alts=new Set(['doommaidenan','doommaidenandariel','whitebear','dona2','dona']);
export const seed=['Lord','Blue','Cruel','Urla','Igris','Kio','IMORTAL','TZAR','Ferraz','Erik','Malaba'];
export const key=s=>String(s??'').trim().normalize('NFC').toLowerCase();
export const validName=s=>typeof s==='string'&&/^[\p{L}\p{N}_][\p{L}\p{N}_.’'\-]{0,47}$/u.test(s)&&/\p{L}/u.test(s);
export function nickname(s){s=String(s).trim();return aliases[key(s)]||s.replace(/^\p{L}/u,c=>c.toUpperCase());}
export function isAlt(s){return alts.has(key(s))||alts.has(key(nickname(s)));}
export const guildKey=s=>key(s).replace(/[^a-z0-9]/g,'').replace(/1/g,'l').replace(/0/g,'o').replace(/^fa[il]{2}in/,'fallin');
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
   if(row.guild_readable===true&&g){if(guildKey(g)==='fallingods')v.own=true;else v.other=true;}
  }
  map.set(k,v);
 }
 return [...map.values()].map(v=>({name:v.name,originals:[...v.originals],status:!v.readable?'review':event==='Castle Siege'?(v.own&&!v.other?'eligible':v.other&&!v.own?'other-guild':'review'):'eligible'}));
}
export function uniqueNames(values){const out=new Map();for(const s of values){if(!validName(s)||isAlt(s))continue;const n=nickname(s);out.set(key(n),n);}return [...out.values()];}
export function datePacific(d=new Date()){return new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',month:'numeric',day:'numeric',year:'2-digit'}).format(d);}
export function formatParts(record,limit=200,mode='auto'){const header=`${record.event} | ${record.date}`,entries=record.order.map((n,i)=>`${i+1}. ${n}`),vertical=mode==='vertical'||(mode==='auto'&&entries.length<=8&&[header,...entries].join('\n').length<=limit),sep=vertical?'\n':' - ';let parts=[],current=header,has=false;for(const entry of entries){const next=current+(has?sep:'\n')+entry;if(next.length>limit&&current){parts.push(current);current=entry;}else current=next;has=true;}if(current)parts.push(current);return parts;}
