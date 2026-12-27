// The Worker only receives the encrypted v1 vault envelope.
const respond=(body,status=200,headers={})=>Response.json(body,{status,headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer',...headers}})
const reject=(status=400)=>respond({error:true},status)
const digest=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),n=>n.toString(16).padStart(2,'0')).join('')
const cookie=(value,age)=>({'Set-Cookie':'__Host-pp2='+value+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+age})
let ready
async function init(db){
 if(!db||db===ready)return
 await db.batch([
  db.prepare('CREATE TABLE IF NOT EXISTS pp_sessions (id TEXT PRIMARY KEY, owner TEXT, email TEXT, expires INTEGER)'),
  db.prepare('CREATE TABLE IF NOT EXISTS pp_backups (owner TEXT PRIMARY KEY, rev INTEGER NOT NULL, envelope TEXT NOT NULL)')
 ])
 ready=db
}
export async function sweep(db){
 await init(db)
 await db.prepare('DELETE FROM pp_sessions WHERE expires<=unixepoch()').run()
}
export async function syncApi(req,env){
 const {origin,pathname,searchParams:p}=new URL(req.url)
 const route=pathname.slice('/sync/'.length)
 const callback=origin+'/sync/callback'
 const db=env.DB, client=env.GOOGLE_CLIENT_ID
 const enabled=!!(client&&env.GOOGLE_CLIENT_SECRET)
 if(route==='callback'&&req.method==='GET'){
  const state=p.get('state')||''
  if(!/^[aw][a-f0-9]{64}$/.test(state))return reject()
  const fragment=new URLSearchParams({state,code:p.get('code')||''})
  const target=state.startsWith('a')?'intent://return/#Intent;scheme=pinpostv2;package=in.pinpost.vault;S.result='+encodeURIComponent(fragment.toString())+';end':origin+'/auth/#'+fragment
  if(state.startsWith('a')){
   return new Response('<meta name="viewport" content="width=device-width"><body style="font:18px system-ui;padding:40px"><h2>Pinpost</h2><a href="'+target+'">Return to Pinpost to finish sign-in</a>',{headers:{'Content-Type':'text/html','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'"}})
  }
  return new Response(null,{status:303,headers:{Location:target,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}})
 }
 if(req.headers.get('X-Pinpost')!=='vault2'||(req.method!=='GET'&&req.headers.get('Origin')!==origin))return reject(403)
 const session=await digest((req.headers.get('Cookie')||'').match(/(?:^|; *)__Host-pp2=([^;]+)/)?.[1]||'')
 try{
  await init(db)
  if(req.method==='POST'&&route==='logout'){
    await db.prepare('DELETE FROM pp_sessions WHERE id=?').bind(session).run()
    return respond({},200,cookie('',0))
  }
  const user=await db.prepare('SELECT owner,email FROM pp_sessions WHERE id=? AND expires>unixepoch()').bind(session).first()
  if(route==='status'&&req.method==='GET')return respond({client:enabled?client:null,user})
  if(req.method==='POST'&&route==='login'){
   if(!enabled||Number(req.headers.get('Content-Length')||Infinity)>5000)return reject()
   const {code,verifier}=await req.json()
   if(!code||!/^\w{64}$/.test(verifier))return reject()
   const token=await fetch('https://oauth2.googleapis.com/token',{method:'POST',redirect:'error',body:new URLSearchParams({
    code,client_id:client,client_secret:env.GOOGLE_CLIENT_SECRET,redirect_uri:callback,grant_type:'authorization_code',code_verifier:verifier
   })})
   if(!token.ok)return reject(401)
   const {access_token}=await token.json()
   const profile=await fetch('https://openidconnect.googleapis.com/v1/userinfo',{redirect:'error',headers:{Authorization:'Bearer '+access_token}})
   if(!profile.ok)return reject(401)
   const {email,sub,email_verified}=await profile.json()
   if(!sub||!email||email_verified!==true)return reject(403)
   const sid=crypto.randomUUID()+crypto.randomUUID()
   await db.batch([db.prepare('DELETE FROM pp_sessions WHERE id=?').bind(session),
    db.prepare('INSERT INTO pp_sessions VALUES (?,?,?,unixepoch()+604800)').bind(await digest(sid),sub,email)])
   return respond({user:{owner:sub,email}},200,cookie(sid,604800))
  }
  if(!user||req.headers.get('X-Owner')!==user.owner)return reject(401)
  if(route!=='vault')return reject(404)
  if(req.method==='GET')return respond(await db.prepare('SELECT rev,envelope FROM pp_backups WHERE owner=?').bind(user.owner).first()||{rev:0})
  if(req.method!=='PUT'||Number(req.headers.get('Content-Length')||Infinity)>900000)return reject(413)
  const {rev,envelope}=await req.json()
  const o=JSON.parse(envelope)
  if(!Number.isSafeInteger(rev)||rev<0||o.v!==1||typeof o.data!=='string'||!/^([a-zA-Z0-9+/]+={0,2})$/.test(o.data)||atob(o.iv).length!==12||atob(o.salt).length!==16||atob(o.data).length<18)return reject()
  const safe=JSON.stringify({v:1,salt:o.salt,iv:o.iv,data:o.data})
  const row=await (rev===0?db.prepare('INSERT OR IGNORE INTO pp_backups VALUES (?,1,?) RETURNING rev').bind(user.owner,safe):
   db.prepare('UPDATE pp_backups SET envelope=?,rev=rev+1 WHERE owner=? AND rev=? RETURNING rev').bind(safe,user.owner,rev)).first()
  return row?respond(row):reject(409)
 }catch{return reject(503)}
}
