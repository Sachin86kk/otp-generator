import { DatabaseSync } from 'node:sqlite'
import assert from 'node:assert/strict'
import {handle,cleanup} from './cloud.ts'
const sql=new DatabaseSync(':memory:')
const DB={
  prepare(q){return {bind(...args){this.args=args;return this},
    first(){return sql.prepare(q).get(...this.args)},
    run(){return sql.prepare(q).run(...(this.args||[]))}}},
  batch(list){return list.map(s=>s.run())}
}
const env={DB,OTP_API_KEY:crypto.randomUUID(),OTP_PEPPER:crypto.randomUUID(),OTP_FROM:'test@example.com',BREVO_API_KEY:'mock'}
const origin='https://test.example'
async function call(route,obj,status,real=false){
 const body=JSON.stringify(obj)
 const headers={'Content-Type':'application/json','Content-Length':Buffer.byteLength(body),
   ...(real?{Authorization:'Bearer '+env.OTP_API_KEY}:{Origin:origin,'X-Pinpost':'web'})}
 const r=await handle(new Request(origin+'/v1/'+route,{method:'POST',headers,body}),env,'')
 const result=await r.json()
 assert.equal(r.status,status,JSON.stringify(result))
 return result
}
const email='demo@example.com'
let code, delivered=0
globalThis.fetch=async(url,opt)=>{
  assert.equal(url,"https://api.brevo.com/v3/smtp/email")
  code=JSON.parse(opt.body).textContent.match(/\d{6}/)[0]
  delivered++
  return new Response(null,{status:201})
}
const {readFileSync}=await import('node:fs')
const page=readFileSync('index.html','utf8')
const html=await (await handle(new Request(origin),env,page)).text()
assert.match(html,/X-Pinpost':'web/)
assert.match(html,/demo='email'==='sandbox'/)
const original=env.BREVO_API_KEY
delete env.BREVO_API_KEY
await call('send',{email},503)
env.BREVO_API_KEY=original
delete env.OTP_PEPPER
const a=await call('send',{email},200)
assert.equal(a.preview,undefined)
const payload={id:a.id,code}
await call('send',{email},429)
await call('verify',payload,410,true)
assert.deepEqual(await call('verify',payload,200),{mode:'web-email',verified:true,email})
await call('verify',payload,410)
const b=await call('send',{email:'b@example.com'},200)
for(let i=1;i<=5;i++)await call('verify',{id:b.id,code:code==='000000'?'111111':'000000'},i===5?410:400)
await call('verify',{id:b.id,code},410)
const c=await call('send',{email},200,true)
assert.equal(c.preview,undefined)
const real={id:c.id,code}
await call('verify',real,410)
assert.deepEqual(await call('verify',real,200,true),{mode:'email',verified:true,email})
await call('verify',real,410,true)
const d=await call('send',{email:'d@example.com'},200)
sql.exec('UPDATE pp_codes SET expires=0')
await call('verify',{id:d.id,code},410)
await cleanup(DB)
assert.equal(sql.prepare('SELECT COUNT(*) n FROM pp_codes').get().n,0)
assert.equal(delivered,4)
globalThis.fetch=async()=>new Response(null,{status:403})
await call('send',{email:'blocked@example.com'},502)
assert.equal(sql.prepare('SELECT COUNT(*) n FROM pp_codes').get().n,0)
console.log('Email web and private API tests passed')
