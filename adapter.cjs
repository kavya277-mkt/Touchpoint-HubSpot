'use strict'
const {setTimeout:pause}=require('node:timers/promises')
const DAY=86400000, CRM='/crm/objects/2026-09', EVENTS='/events/event-occurrences/2026-09'
class SafeError extends Error {}
function requireThat(ok,msg='Incomplete API response. Results withheld.'){if(!ok)throw new SafeError(msg)}
function range({start,end,days}){
 const parse=s=>{
  requireThat(typeof s==='string'&&/^20\d\d-\d\d-\d\d$/.test(s),'Use valid UTC dates.')
  const t=Date.parse(s)
  requireThat(Number.isFinite(t)&&new Date(t).toISOString().startsWith(s),'Invalid UTC date.')
  return t
 }
 const from=parse(start),to=parse(end)+DAY
 requireThat(to>from&&to-from<=31*DAY&&Number.isInteger(days)&&days>=1&&days<=90,'Choose 1–31 creation days and 1–90 lookback days.')
 return {from,to,days}
}
function id(v){
 if(typeof v==='number'&&!Number.isSafeInteger(v))return null
 return /^\d{1,25}$/.test(String(v))?String(v):null
}
function instant(v){
 if(typeof v!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(v))return NaN
 const d=Date.parse(v.slice(0,10))
 return Number.isFinite(d)&&new Date(d).toISOString().startsWith(v.slice(0,10))?Date.parse(v):NaN
}
function label(v){return typeof v==='string'&&v.trim()&&v.length<=150?v.trim():null}
function amount(v){return typeof v==='string'&&/^\d+(\.\d+)?$/.test(v)&&Number(v)<=1e14?Number(v):null}
async function read(input,{request=fetch,wait=pause,signal=new AbortController().signal}={}){
 const {from,to,days}=range(input)
 const diag={requests:0,retries:0,duplicateDeals:0,invalidDeals:0,outsideDeals:0,duplicateLinks:0,invalidLinks:0,contacts:0,emptyContacts:0,sharedContacts:0,duplicateEvents:0,invalidEvents:0,unmatched:0,outsideEvents:0}
 const cap='Local read limit reached. Narrow the cohort. No partial results shown.'
 async function pages(path,params,body){
  const seen=new Set(),rows=[]
  let after
  for(;;){
   signal.throwIfAborted()
   const u=new URL('https://api.hubapi.com'+path)
   for(const [k,v] of Object.entries(params))for(const x of [].concat(v))u.searchParams.append(k,x)
   if(after!==undefined){
    if(body){
     requireThat(/^\d+$/.test(after)&&Number.isSafeInteger(Number(after)))
     body.after=Number(after)
    }else u.searchParams.set('after',after)
   }
   let page
   for(let retry=0;;retry++){
    requireThat(++diag.requests<=600,cap)
    if(diag.requests>1)await wait(260,undefined,{signal})
    const res=await request(u,{method:body?'POST':'GET',redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(20000)]),
     headers:{Authorization:'Bearer '+input.token,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined})
    if(res.ok){page=await res.json();break}
    await res.body?.cancel()
    if(res.status===429&&retry<2){
     const h=res.headers.get('retry-after')
     const ms=h?(Number.isFinite(+h)?+h*1000:Date.parse(h)-Date.now()):2000*2**retry
     if(Number.isFinite(ms)&&ms<=30000){diag.retries++;await wait(Math.max(1000,ms),undefined,{signal});continue}
    }
    throw new SafeError(({401:'Authorization rejected.',403:'Read denied. Check plan, scopes and permissions. Coverage unknown.',429:'Rate limit reached. Try later.',400:'API rejected this query. Verify version and fields.',404:'Endpoint or record unavailable. Coverage unknown.'})[res.status]||'HubSpot read failed. Coverage unknown.')
   }
   requireThat(Array.isArray(page?.results)&&!page.errors?.length&&!page.numErrors)
   rows.push(...page.results)
   requireThat(rows.length<=(body?200:5000)&&!(body&&page.total>200),cap)
   const next=page.paging?.next
   if(!next){
    if(body&&page.total!=null)requireThat(+page.total===rows.length,'Search count changed or incomplete. Retry a narrower range.')
    return rows
   }
   requireThat(['string','number'].includes(typeof next.after))
   after=String(next.after)
   requireThat(after.length&&after.length<=2048&&!seen.has(after),'Invalid or repeated page cursor. Results withheld.')
   seen.add(after)
  }
 }
 const raw=await pages(CRM+'/deals/search',{},{
  filterGroups:[{filters:[['GTE',from],['LT',to]].map(([operator,t])=>({propertyName:'createdate',operator,value:String(t)}))}],
  properties:['createdate','amount','deal_currency_code'],limit:100})
 const deals=new Map(),contacts=new Map(),events=new Map()
 for(const d of raw){
  const k=id(d?.id),p=d?.properties,t=instant(p?.createdate)
  if(!k||!Number.isFinite(t)){diag.invalidDeals++;continue}
  if(t<from||t>=to){diag.outsideDeals++;continue}
  const row={t,amount:amount(p.amount),currency:/^[A-Z]{3}$/.test(p.deal_currency_code)?p.deal_currency_code:null,contacts:[]}
  if(deals.has(k)){requireThat(JSON.stringify(deals.get(k))===JSON.stringify(row),'Conflicting deal versions. Retry.');diag.duplicateDeals++;continue}
  deals.set(k,row)
 }
 for(const [k,d] of deals){
  const links=await pages(CRM+'/deals/'+k+'/associations/contacts',{limit:100})
  for(const link of links){
   const c=id(link?.toObjectId)
   if(!c){diag.invalidLinks++;d.partial=true;continue}
   if(!contacts.has(c))contacts.set(c,{index:contacts.size+1,times:[]})
   const person=contacts.get(c)
   if(d.contacts.includes(person.index)){diag.duplicateLinks++;continue}
   person.times.push(d.t);d.contacts.push(person.index)
  }
 }
 diag.contacts=contacts.size
 requireThat(contacts.size<=300,cap)
 for(const [c,{index,times}] of contacts){
  if(times.length>1)diag.sharedContacts++
  const start=Math.min(...times)-days*DAY,end=Math.max(...times)
  const data=await pages(EVENTS,{objectType:'0-1',objectId:c,occurredAfter:new Date(start-1).toISOString(),occurredBefore:new Date(end).toISOString(),properties:['hs_visit_source','hs_utm_campaign'],limit:50})
  let observed=false
  for(const e of data){
   if(id(e?.objectId)!==c||!['CONTACT','0-1'].includes(e?.objectType)){diag.unmatched++;continue}
   const t=instant(e.occurredAt),type=label(e.eventType),key=label(e.id)
   if(!key||!type||!Number.isFinite(t)){diag.invalidEvents++;continue}
   if(!times.some(anchor=>t>=anchor-days*DAY&&t<anchor)){diag.outsideEvents++;continue}
   const event={c:index,t,type,source:label(e.properties?.hs_visit_source),utm:label(e.properties?.hs_utm_campaign)}
   observed=true
   if(events.has(key)){
    requireThat(JSON.stringify(events.get(key))===JSON.stringify(event),'Conflicting occurrence IDs. Results withheld.')
    diag.duplicateEvents++;continue
   }
   events.set(key,event)
   requireThat(events.size<=20000,cap)
  }
  if(!observed)diag.emptyContacts++
 }
 const ordered=[...events].sort(([a,x],[b,y])=>x.t-y.t||(a<b?-1:1)).map(([,e])=>e)
 return {days,from,to,deals:[...deals.values()],events:ordered,diag}
}
module.exports={read,range,SafeError,DAY}
