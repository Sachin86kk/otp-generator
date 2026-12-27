import {DatabaseSync} from 'node:sqlite'
import assert from 'node:assert/strict'
import {syncApi} from './sync.ts'
const sql=new DatabaseSync(':memory:')
const DB={prepare(q){return{bind(...args){this.args=args;return this},first(){return sql.prepare(q).get(...(this.args||[]))},run(){return sql.prepare(q).run(...(this.args||[]))}}},batch(xs){return xs.map(x=>x.run())}}
const env={DB,GOOGLE_CLIENT_ID:'client',GOOGLE_CLIENT_SECRET:'mock'}
const origin='https://pinpost.test'
let cookie=''
async function call(path,method='GET',data={},status=200,owner='sample'){
 const body=method==='GET'?undefined:JSON.stringify(data)
 const r=await syncApi(new Request(origin+'/sync/'+path,{method,body,headers:{Origin:origin,'X-Pinpost':'vault2','X-Owner':owner,Cookie:cookie,'Content-Length':String(body?.length||0)}}),env)
 assert.equal(r.status,status)
 if(r.headers.has('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0]
 return r.json()
}
globalThis.fetch=async url=>Response.json(url.includes('oauth2.')?{access_token:'test'}:{email:'demo@example.com',email_verified:true,sub:'sample'})
await call('vault','GET',{},401)
await call('login','POST',{code:'mock',verifier:'x'.repeat(64)})
assert.equal((await call('status')).user.owner,'sample')
await call('vault','GET',{},401,'other')
const envelope=JSON.stringify({v:1,salt:btoa('a'.repeat(16)),iv:btoa('a'.repeat(12)),data:btoa('x'.repeat(20))})
await call('vault','PUT',{rev:0,envelope})
await call('vault','PUT',{rev:0,envelope},409)
await call('vault','PUT',{rev:1,envelope})
assert.deepEqual(await call('vault'),{rev:2,envelope})
const old=cookie
await call('logout','POST')
cookie=old
await call('vault','GET',{},401)
console.log('mock login, account isolation, conflict protection and logout passed')
