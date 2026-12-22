'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {read,range,DAY}=require('./adapter.cjs')
const {demo}=require('./demo.cjs')
const {analyze,models,weights}=require('./model.js')
const {create}=require('./server.cjs')
const query={start:'2026-03-01',end:'2026-03-01',days:2}
const {from,to}=range(query),iso=t=>new Date(t).toISOString()
const deal=(id,t)=>({id,properties:{createdate:iso(t),amount:'100',deal_currency_code:'USD'}})
const event=(id,t)=>({id,objectType:'CONTACT',objectId:'2',eventType:'e_visited_page',occurredAt:iso(t)})
const page=(results,after)=>({results,...after?{paging:{next:{after,link:'https://invalid.example'}}}:{}})
const mock=(pages,inspect=()=>{})=>read({...query},{request:async(u,opts)=>{
 assert.equal(u.origin,'https://api.hubapi.com');assert.equal(opts.redirect,'error')
 inspect(u,opts)
 const p=pages.shift();assert.ok(p)
 return typeof p==='number'?new Response(null,{status:p,headers:{'Retry-After':'1'}}):Response.json(p)
},wait:async()=>{}})
const analyzeAll=(d,days=d.days)=>analyze(d,days,new Set(d.events.map(e=>e.type)),new Map(),models.slice(0,2))
test('date bounds and limits',()=>{
 assert.equal(to-from,DAY)
 for(const q of [{days:0},{days:91},{start:'2026-02-30'},{end:'2026-08-01'},{end:'2026-01-01'}])assert.throws(()=>range({...query,...q}))
})
test('three cursor chains, contact and deal dedup, strict boundaries, unmatched and missing',async()=>{
 const start=from-2*DAY
 const requests=[]
 const d=await mock([page([deal('1',from),deal('1',from)],'2'),page([deal('3',to),deal('9',from-1),{}]),
 page([{toObjectId:2}],'links'),page([{toObjectId:'2'},{}]),page([event('a',start),event('b',start-1),event('c',from)],'occ'),
 page([event('a',start),event('d',from-1),event('e',from+1),{...event('f',start),objectId:'99'},{...event('g',start),id:null}])],
 (u,o)=>requests.push([u,o]))
 assert.equal(requests.length,6)
 assert.equal(JSON.parse(requests[1][1].body).after,2)
 assert.equal(requests[3][0].searchParams.get('after'),'links')
 assert.equal(requests[5][0].searchParams.get('after'),'occ')
 assert.equal(requests[5][0].searchParams.get('occurredAfter'),iso(start-1))
 assert.equal(requests[5][0].searchParams.get('occurredBefore'),iso(from))
 assert.equal(d.deals.length,1);assert.deepEqual(d.events.map(e=>e.t),[start,from-1])
 for(const k of ['duplicateLinks','duplicateDeals','duplicateEvents','invalidLinks','invalidEvents','invalidDeals','unmatched'])assert.equal(d.diag[k],1)
 assert.equal(d.diag.outsideDeals,2);assert.equal(d.diag.outsideEvents,3)
 assert.equal(analyzeAll(d,1).used,1)
 assert.equal(analyzeAll(d).totals[0].channel,null)
 assert.equal(d.events[0].utm,null)
})
test('429 retry and retry ceiling',async()=>{
 const d=await mock([429,page([])]);assert.equal(d.diag.retries,1)
 await assert.rejects(mock([429,429,429]),/Rate limit/)
})
test('permission, plan, server errors withhold all results',async()=>{
 for(const code of [401,403,404,500])await assert.rejects(mock([page([deal('1',from)]),page([{toObjectId:2}]),code]))
})
test('repeated cursor, malformed response, count cap and conflicting duplicates',async()=>{
 await assert.rejects(mock([page([],'1'),page([],'1')]),/cursor/)
 await assert.rejects(mock([{}]))
 await assert.rejects(mock([{total:201,results:[]}]))
 await assert.rejects(mock([page([deal('1',from),deal('1',from+1)])]))
})
test('empty search and empty occurrence responses',async()=>{
 assert.equal(analyzeAll(await mock([page([])])).totals.length,0)
 const r=analyzeAll(await mock([page([deal('1',from)]),page([{toObjectId:2}]),page([])]))
 assert.equal(r.without,1);assert.equal(r.eligible,0)
})
test('shared event independently eligible per deal, multi-contact pooling, missing amount, mixed currency',async()=>{
 const d=await demo(),r=analyzeAll(d)
 assert.equal(r.eligible,4);assert.equal(r.missing,1);assert.equal(r.reused,2)
 assert.equal(r.unlinked,1);assert.equal(r.without,1)
 assert.equal(r.rows[0].touches.length,4);assert.equal(r.rows[2].touches.length,4)
 assert.ok(r.totals.find(x=>x.channel==='organic').value[0]===null)
 assert.equal(r.totals.reduce((s,x)=>s+x.count[0],0),4)
 d.deals[2].currency='INR';assert.ok(analyzeAll(d).totals.every(x=>x.value.every(y=>y===null)))
})
test('per-deal mass across every model and known value conservation',async()=>{
 const d=await demo()
 for(const x of d.deals)x.amount=100
 for(const m of models){
 const r=analyze(d,30,new Set(['e_visited_page']),new Map([['organic','Mapped']]),[m,m])
 for(const row of r.rows.filter(x=>x.touches.length))assert.ok(Math.abs(row.touches.reduce((s,e)=>s+e.share[0],0)-1)<1e-10)
 assert.ok(Math.abs(r.totals.reduce((s,e)=>s+e.value[0],0)-400)<1e-8)
 }
 assert.deepEqual(models.map(m=>weights([{t:0},{t:7*DAY}],m)[0]),[1,0,.5,1/3,.5])
})
test('loopback, Host, Origin, nonce, disabled mode, no file traversal',async t=>{
 const s=create(false);await new Promise(r=>s.listen(0,'127.0.0.1',r));t.after(()=>s.close())
 const base='http://127.0.0.1:'+s.address().port
 const resp=await fetch(base),nonce=(await resp.text()).match(/name="nonce" content="([^"]+)"/)[1]
 assert.equal(resp.headers.get('cache-control'),'no-store')
 const post=(path,h)=>fetch(base+path,{method:'POST',headers:{origin:base,'Content-Type':'application/json','X-Local-Nonce':nonce,...h},body:'{}'})
 assert.equal((await post('/demo')).status,200)
 for(const h of [{origin:'https://invalid.example'},{'X-Local-Nonce':'invalid'},{'Content-Type':'text/plain'}])assert.equal((await post('/demo',h)).status,403)
 assert.equal((await post('/read')).status,403)
 assert.equal((await fetch(base+'/server.cjs')).status,403)
 await new Promise((ok,no)=>require('node:http').get(base,{headers:{host:'rebinding.invalid'}},res=>{assert.equal(res.statusCode,403);res.resume();ok()}).on('error',no))
})
