'use strict'
const http=require('node:http'),fs=require('node:fs'),path=require('node:path')
const {randomBytes}=require('node:crypto')
const {read,SafeError}=require('./adapter.cjs')
const {demo}=require('./demo.cjs')
function create(enabled=false,reader=read){
 const csrf=randomBytes(32).toString('hex')
 let active=null
 const files=new Map([['/','index.html'],['/app.js','app.js'],['/model.js','model.js'],['/style.css','style.css']])
 const server=http.createServer({requestTimeout:10000,headersTimeout:7000},async(req,res)=>{
  const host='127.0.0.1:'+server.address().port,h=req.headers
  const send=(status,data,mime='application/json')=>{
   if(res.destroyed)return
   res.writeHead(status,{'Content-Type':mime+'; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
    'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
    'X-Frame-Options':'DENY','Cross-Origin-Resource-Policy':'same-origin','Cross-Origin-Opener-Policy':'same-origin','Referrer-Policy':'no-referrer'})
   res.end(mime==='application/json'?JSON.stringify(data):data)
  }
  const fail=(code,error='Request refused.')=>send(code,{error})
  const origin='http://'+host
  if(req.socket.remoteAddress!=='127.0.0.1'||h.host!==host||(h.origin&&h.origin!==origin)||h['x-forwarded-host']||h.forwarded||!['same-origin','none',undefined].includes(h['sec-fetch-site']))return fail(403)
  if(req.method==='GET'&&files.has(req.url)){
   const file=files.get(req.url)
   let s=fs.readFileSync(path.join(__dirname,file),'utf8')
   if(req.url==='/')s=s.replace('CSRF_NONCE',csrf).replace('READ_MODE',enabled?'on':'off')
   return send(200,s,req.url==='/'?'text/html':file.endsWith('.css')?'text/css':'text/javascript')
  }
  if(req.method!=='POST'||h.origin!==origin||h['x-local-nonce']!==csrf||h['content-type']!=='application/json'||!['/read','/stop','/demo'].includes(req.url))return fail(403)
  if(req.url==='/stop'){active?.abort();return send(200,{stopped:true})}
  if(req.url==='/demo')return send(200,await demo())
  if(!enabled)return fail(403,'Demo mode. Authorized reads disabled.')
  if(active)return fail(409,'A read is already running.')
  if(!/^\d+$/.test(h['content-length'])||+h['content-length']>4096)return fail(413)
  const controller=new AbortController()
  active=controller
  res.once('close',()=>controller.abort())
  let raw='',input
  try{
   for await(const chunk of req)raw+=chunk
   try{input=JSON.parse(raw)}catch{return fail(400)}
   raw=''
   if(input?.approved!==true||typeof input.token!=='string'||!/^[-A-Za-z0-9._~+/=]{8,2048}$/.test(input.token))return fail(400,'Read authorization required.')
   const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(300000)])
   const result=await reader(input,{signal})
   signal.throwIfAborted()
   send(200,result)
  }catch(e){
   fail(422,e instanceof SafeError?e.message:'Read stopped, timed out or unavailable. Coverage unknown.')
  }finally{if(input&&typeof input==='object')input.token=null;raw='';active=null}
 })
 server.on('clientError',(_,socket)=>socket.destroy())
 return server
}
if(require.main===module){
 const server=create(process.argv.includes('--enable-read'))
 server.listen(0,'127.0.0.1',()=>console.log('Open http://127.0.0.1:'+server.address().port+'/  •  Control-C to quit'))
}
module.exports={create}
