'use strict'
const $=id=>document.getElementById(id)
const esc=x=>String(x??'Unknown').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const fmt=x=>x==null?'Unknown':x.toLocaleString('en-US',{maximumFractionDigits:4})
const iso=t=>new Date(t).toISOString()
const live=document.documentElement.dataset.mode==='on'
const headers={'Content-Type':'application/json','X-Local-Nonce':document.querySelector('meta[name=nonce]').content}
let data,source,types=[],sources=[],mapping=new Map(),controller,report
$('mode').textContent=live?'One-time reads enabled. Use only an authorized account. No grant or login is performed.':'Demo mode. External reads are disabled. See the local README for the separate authorized launch option.'
$('gate').hidden=!live
$('to').value=iso(Date.now()).slice(0,10)
$('from').value=iso(Date.now()-6*86400000).slice(0,10)
for(const id of ['a','b'])$(id).innerHTML=models.map(m=>'<option>'+m+'</option>').join('')
$('a').value='Linear';$('b').value='Last touch'
function erase(){
 controller?.abort();controller=null;data=report=null;types=[];sources=[];mapping.clear()
 $('view').hidden=true;$('export').disabled=true;$('secret').value='';$('consent').checked=false
 for(const id of ['chart','paths','types','stats','mapping','coverage','note','range','message'])$(id).replaceChildren()
 $('state').textContent='Cleared';$('demo').disabled=$('read').disabled=false
}
function stop(){
 const running=!!controller
 erase()
 if(running)fetch('/stop',{method:'POST',headers,body:'{}',keepalive:true}).catch(()=>{})
}
$('clear').onclick=stop
window.addEventListener('pagehide',stop)
async function load(real){
 if(controller)return
 let body='{}'
 if(real){
  if(!$('consent').checked||!$('secret').value){$('message').textContent='Authorization and confirmation required.';return}
  body=JSON.stringify({approved:true,token:$('secret').value,start:$('from').value,end:$('to').value,days:+$('fetchDays').value})
 }
 erase()
 const job=controller=new AbortController()
 $('read').disabled=$('demo').disabled=true
 $('state').textContent='Reading…'
 try{
  const response=fetch(real?'/read':'/demo',{method:'POST',headers,signal:job.signal,body})
  body=''
  const r=await response,result=await r.json()
  if(job!==controller)return
  if(!r.ok){$('message').textContent=result.error;$('state').textContent='Coverage unknown';return}
  data=result;source=real?'HubSpot snapshot':'Synthetic demo'
  $('state').textContent=source
  $('connection').open=false
  $('days').max=$('days').value=data.days
  $('range').textContent='Created '+iso(data.from).slice(0,10)+' – '+iso(data.to-1).slice(0,10)+' UTC'
  const counts=new Map()
  for(const e of data.events)counts.set(e.type,(counts.get(e.type)||0)+1)
  types=[...counts.keys()]
  sources=[...new Set(data.events.map(e=>e.source).filter(Boolean))]
  $('types').innerHTML=types.map((t,i)=>'<label class="row"><input type="checkbox" id="type'+i+'" '+(t==='e_visited_page'?'checked':'')+'><span>'+esc(t)+' · '+counts.get(t)+' observed</span></label>').join('')+(counts.has('e_visited_page')?'':'<p>Page views unverified. No matching observations returned.</p>')
  $('mapping').innerHTML=sources.map((s,i)=>'<label>'+esc(s)+'<input id="source'+i+'" maxlength="60" autocomplete="off" placeholder="Keep original"></label>').join('')||'<p>No recorded visit sources.</p>'
  $('view').hidden=false
  draw()
 }catch{
  if(controller===job){erase();$('message').textContent='Read unavailable. Coverage unknown.'}
 }finally{if(job===controller){controller=null;$('demo').disabled=$('read').disabled=false}}
}
$('demo').onclick=()=>load(false)
$('read').onclick=()=>load(true)
$('apply').onclick=()=>{
 mapping=new Map(sources.map((s,i)=>[s,$('source'+i).value.trim()]))
 draw()
}
for(const id of ['types','days','metric','a','b'])$(id).onchange=draw
function draw(){
 if(!data)return
 const days=+$('days').value
 $('message').textContent=''
 if(!Number.isInteger(days)||days<1||days>data.days){
  $('message').textContent='Choose 1–'+data.days+' days. Restored previous lookback.'
  $('days').value=report?.days||data.days;return
 }
 const pair=[$('a').value,$('b').value],selected=new Set(types.filter((t,i)=>$('type'+i).checked))
 const r=analyze(data,days,selected,mapping,pair)
 const d=data.diag,n=data.deals.length
 const partial=d.invalidDeals+d.invalidLinks+d.invalidEvents+d.unmatched
 if(partial)$('message').textContent='Some records could not be verified. Allocations describe the valid subset only. Full attribution unknown.'
 const valued=$('metric').value==='Deal value'
 const figures=r.totals.map(x=>valued?x.value:x.count)
 const peak=figures.reduce((m,p)=>Math.max(m,...p.map(x=>x??0)),0)||1
 const known=r.rows.filter(x=>x.touches.length&&x.amount!=null&&x.currency)
 const total=r.currency&&known.length?known.reduce((v,x)=>v+x.amount,0):null
 $('stats').innerHTML=[['Deals returned',n||null],['Eligible deals',r.eligible||null],['Distinct touches',r.used||null],['With known value',known.length||null]].map(([k,v])=>'<section><span>'+k+'</span><strong>'+fmt(v)+'</strong></section>').join('')
 $('chart').innerHTML=r.totals.map((row,i)=>'<div class="group"><strong>'+esc(row.channel)+'</strong>'+figures[i].map((x,k)=>'<div class="track '+(k?'b':'a')+'"><b>'+(k?'B':'A')+'</b>'+(x==null?'<span>—</span>':'<progress aria-label="'+esc(pair[k])+' · '+esc(row.channel)+'" max="'+peak+'" value="'+x+'"></progress>')+'<span>'+fmt(x)+'</span></div>').join('')+'</div>').join('')||'<p>No qualifying observations. Attribution unknown. Review event selection and lookback.</p>'
 $('note').textContent='Each eligible deal contributes 1 across selected touches in each model. '+(total!=null?'Known subset: '+r.currency+' '+fmt(total)+' from '+known.length+' deal(s). ':'Comparable amount unknown. ')+(r.missing?'Some values are missing. Affected value shares are unknown. ':'')+'Bars scale to the largest displayed share. Rounded for display.'
 const diagnostics={
 'Deals without contact links':r.unlinked,'Linked with no observations':r.without,'Only excluded types':r.excluded,'Eligible missing amount or currency':r.missing,
 'Distinct linked contacts':d.contacts,'Contacts on multiple deals':d.sharedContacts,'Occurrences reused across deals':r.reused,'Unknown channel placements':r.unknown,
 'Loaded contacts without events':d.emptyContacts,'Loaded events missing source':data.events.filter(e=>!e.source).length,'Loaded events missing UTM campaign':data.events.filter(e=>!e.utm).length,
 'Duplicate deals removed':d.duplicateDeals,'Duplicate links removed':d.duplicateLinks,'Duplicate events removed':d.duplicateEvents,
 'Invalid deal rows':d.invalidDeals,'Invalid contact links':d.invalidLinks,'Invalid occurrences':d.invalidEvents,'Unmatched object rows':d.unmatched,'Outside deal range':d.outsideDeals,'Outside loaded windows':d.outsideEvents,'API calls (demo mocked)':d.requests,'Rate retries':d.retries}
 $('coverage').innerHTML='<p>Active window starts '+days+' × 24 hours before creation, inclusive. Creation itself is excluded. Loaded counts cover '+data.days+' days before each deal. Zeros here count checks on returned rows only.</p>'+Object.entries(diagnostics).map(([k,v])=>'<div><b>'+v+'</b>'+k+'</div>').join('')
 $('paths').innerHTML=r.rows.map((row,i)=>'<details><summary>Deal '+(i+1)+' · '+iso(row.t)+' · '+row.contacts.length+' contacts · '+(row.touches.length||'No selected')+' touches</summary><p>Current links: '+(row.contacts.map(c=>'C'+c).join(', ')||'None returned')+' · Amount: '+(row.currency&&row.amount!=null?row.currency+' '+fmt(row.amount):'Unknown')+'</p>'+(row.touches.length?'<div class="scroll" tabindex="0" role="region" aria-label="Deal path"><table><thead><tr>'+['UTC','Contact','Event type','Visit source','UTM campaign','Channel','A %','B %'].map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+row.touches.map(e=>'<tr>'+[iso(e.t),'C'+e.c,e.type,e.source,e.utm,e.channel,...e.share.map(x=>fmt(x*100))].map(x=>'<td>'+esc(x)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>':'<p>Unknown attribution.</p>')+'</details>').join('')
 report={source,createdFromUTC:iso(data.from),createdBeforeUTC:iso(data.to),days,models:pair,measure:$('metric').value,eligibleDeals:r.eligible||null,missingValueDeals:r.missing,channels:r.totals.map((row,i)=>({channel:row.channel,credit:figures[i]})),currency:valued?r.currency:null,selectedTypeCount:selected.size,diagnostics,limitations:'Current links only. Later contacts may count retrospectively. Observed subset only. Null means unknown. Non-causal.'}
 $('export').disabled=!r.eligible
}
$('export').onclick=()=>{
 if(!report)return
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}))
 a.download='touchpoint-aggregates.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
load(false)
