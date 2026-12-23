import {drawOfficerName} from './rules.js?v=2.3.4';
const results=document.getElementById('publicResults');
const status=document.getElementById('resultsStatus');
const refresh=document.getElementById('refreshResults');
function textElement(tag,text){const element=document.createElement(tag);element.textContent=text;return element;}
function renderDraw(draw,index,linkedId){
 const details=document.createElement('details');details.id='draw-'+draw.id;details.open=linkedId?details.id===linkedId:index===0;
 const metadata=[draw.date,draw.round].filter(Boolean).join(' · ');
 const summary=textElement('summary',draw.event+' | '+metadata),order=document.createElement('ol');
 const officer=textElement('span','Officer: '+(drawOfficerName(draw)||'Not recorded'));officer.className='draw-officer';summary.append(officer);
 for(const name of draw.order)order.append(textElement('li',name));
 const link=textElement('a','Link to this draw');link.href='#'+details.id;
 const button=textElement('button','Copy draw link');button.type='button';
 button.onclick=async()=>{try{await navigator.clipboard.writeText(new URL(link.href,location.origin).href);status.textContent='Public draw link copied.';}catch{status.textContent='Open the draw link and copy the address.';}};
 const controls=document.createElement('div');controls.className='row public-link-row';controls.append(link,button);
 details.append(summary,order,controls);return details;
}
async function loadResults(){
 refresh.disabled=true;status.textContent='Loading results…';
 try{
  const response=await fetch('/api/shared',{headers:{Accept:'application/json'}});
  if(!response.ok)throw Error('Results unavailable');
  const data=await response.json(),linkedId=location.hash.slice(1);
  let records=data.results,unavailable=false;
  if(linkedId&&!records.some(draw=>'draw-'+draw.id===linkedId)){
   if(/^draw-[a-f0-9-]{36}$/.test(linkedId)){
    const direct=await fetch('/api/shared?draw='+encodeURIComponent(linkedId.slice(5)),{headers:{Accept:'application/json'}});
    if(direct.ok){const {draw}=await direct.json();records=[draw,...records];}
    else if(direct.status===404||direct.status===400)unavailable=true;
    else throw Error('Linked draw temporarily unavailable');
   }else unavailable=true;
  }
  const draws=records.map((draw,index)=>renderDraw(draw,index,unavailable?'':linkedId));results.replaceChildren(...draws);
  const linkedDraw=draws.find(draw=>draw.id===linkedId);
  status.textContent=unavailable?'The linked draw is unavailable. Showing the latest results.':draws.length?'':'No official draws have been published yet.';
  if(linkedDraw)linkedDraw.scrollIntoView();
 }catch{status.textContent='Could not load results. Use Refresh to try again.';}
 finally{refresh.disabled=false;}
}
refresh.addEventListener('click',loadResults);
window.addEventListener('hashchange',()=>{const linked=document.getElementById(location.hash.slice(1));if(linked){linked.open=true;linked.scrollIntoView();}else loadResults();});
loadResults();
