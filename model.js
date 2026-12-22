'use strict'
const models=['First touch','Last touch','Linear','Time decay','U-shaped']
function weights(list,model){
 const n=list.length
 if(!n)return []
 const w=list.map((x,i)=>{
  if(model===models[0])return +(i===0)
  if(model===models[1])return +(i===n-1)
  if(model===models[3])return 2**((x.t-list[n-1].t)/604800000)
  if(model===models[4]&&n>2)return i===0||i===n-1?.4:.2/(n-2)
  return 1
 })
 const s=w.reduce((a,b)=>a+b,0)
 return w.map(x=>x/s)
}
function analyze(data,days,types,map,pair){
 if(!Number.isInteger(days)||days<1||days>data.days)throw Error('Lookback outside loaded range')
 const order=new Map(data.events.map((e,i)=>[e,i])),channels=new Map(),uses=new Map(),byContact=new Map()
 for(const e of data.events){
  if(!byContact.has(e.c))byContact.set(e.c,[])
  byContact.get(e.c).push(e)
 }
 let eligible=0,missing=0,unlinked=0,without=0,excluded=0,unknown=0
 const codes=new Set()
 const rows=data.deals.map(d=>{
  const all=d.contacts.flatMap(c=>byContact.get(c)||[]).filter(e=>e.t>=d.t-days*86400000&&e.t<d.t)
  const list=all.filter(e=>types.has(e.type)).sort((a,b)=>a.t-b.t||order.get(a)-order.get(b))
  if(!d.contacts.length)unlinked++
  else if(!all.length)without++
  else if(!list.length)excluded++
  if(list.length){
   eligible++
   if(d.amount==null||!d.currency)missing++
   else codes.add(d.currency)
  }
  const w=pair.map(m=>weights(list,m))
  const touches=list.map((e,i)=>{
   uses.set(e,(uses.get(e)||0)+1)
   const channel=e.source?(map.get(e.source)||e.source):null
   if(!channel)unknown++
   if(!channels.has(channel))channels.set(channel,{channel,count:[0,0],value:[0,0],incomplete:[false,false]})
   const row=channels.get(channel),share=w.map(a=>a[i])
   share.forEach((v,k)=>{
    row.count[k]+=v
    if(d.amount!=null&&d.currency)row.value[k]+=d.amount*v
    else if(v>0)row.incomplete[k]=true
   })
   return {...e,channel,share}
  })
  return {...d,touches,observed:all.length}
 })
 const currency=codes.size===1?[...codes][0]:null
 const totals=[...channels.values()].map(r=>({...r,value:r.value.map((v,i)=>currency&&!r.incomplete[i]?v:null)}))
 return {rows,totals,currency,eligible,missing,unlinked,without,excluded,unknown,used:uses.size,reused:[...uses.values()].filter(v=>v>1).length}
}
if(typeof module!=='undefined')module.exports={models,analyze,weights}
