const results=document.getElementById('publicResults');
const status=document.getElementById('resultsStatus');
const refresh=document.getElementById('refreshResults');

function textElement(tag,text){
 const element=document.createElement(tag);
 element.textContent=text;
 return element;
}

function renderDraw(draw,index,linkedId){
 const details=document.createElement('details');
 details.id='draw-'+draw.id;
 details.open=linkedId?details.id===linkedId:index===0;
 const metadata=[draw.date,draw.round].filter(Boolean).join(' · ');
 const summary=textElement('summary',draw.event+' | '+metadata);
 const order=document.createElement('ol');
 for(const name of draw.order){
  order.append(textElement('li',name));
 }
 const link=textElement('a','Link to this draw');
 link.href='#'+details.id;
 details.append(summary,order,link);
 return details;
}

async function loadResults(){
 refresh.disabled=true;
 status.textContent='Loading results…';
 try{
  const response=await fetch('/api/shared',{headers:{Accept:'application/json'}});
  if(!response.ok)throw Error('Results unavailable');
  const data=await response.json();
  const linkedId=location.hash.slice(1);
  const draws=data.results.map((draw,index)=>renderDraw(draw,index,linkedId));
  results.replaceChildren(...draws);
  const linkedDraw=draws.find(draw=>draw.id===linkedId);
  status.textContent=draws.length?'':'No official draws have been published yet.';
  if(linkedDraw){
   linkedDraw.scrollIntoView();
  }else if(linkedId&&draws.length){
   draws[0].open=true;
   status.textContent='The linked draw is unavailable. Showing the latest results.';
  }
 }catch{
  status.textContent='Could not load results. Use Refresh to try again.';
 }finally{
  refresh.disabled=false;
 }
}

refresh.addEventListener('click',loadResults);
loadResults();
