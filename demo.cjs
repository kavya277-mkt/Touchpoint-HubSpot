// Synthetic responses only. No network fallback.
const {read}=require('./adapter.cjs')
const start='2026-04-01',end='2026-04-30'
const stamp=d=>'2026-04-'+String(d).padStart(2,'0')+'T12:00:00Z'
function fixture(){
 const deals=[24000,null,12000,9800,6300,15000].map((a,i)=>({id:String(i+1),properties:{createdate:stamp(12+i*3),amount:a==null?null:String(a),deal_currency_code:'USD'}}))
 const links=[[11,12,12],[13],[11,14],[15],[],[16]]
 const event=(c,d,source,utm,type='e_visited_page')=>({objectId:String(c),objectType:'CONTACT',occurredAt:stamp(d),id:c+'-'+d,eventType:type,properties:{hs_visit_source:source,hs_utm_campaign:utm}})
 const events=[
  event(11,2,'organic'),event(11,6,'paid','spring'),event(11,6,'paid','spring'),event(11,14,'referral'),
  event(12,9,null),event(12,11,'referral'),event(13,10,'organic'),event(13,11,null,null,'e_communication_subscription_status_updated'),
  event(14,16,'paid','spring'),event(16,20,'referral'),event(16,25,'organic')]
 return async u=>{
  const k=Number(u.pathname.split('/')[5])
  const results=u.pathname.endsWith('/search')?deals:u.pathname.includes('/associations/')?links[k-1].map(toObjectId=>({toObjectId})):events.filter(x=>x.objectId===u.searchParams.get('objectId'))
  return Response.json({results})
 }
}
function demo(){return read({start,end,days:30},{request:fixture(),wait:async()=>{}})}
module.exports={demo,fixture}
