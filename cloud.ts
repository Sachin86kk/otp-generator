type Env = { DB: D1Database, OTP_API_KEY?: string, OTP_PEPPER?: string,
  BREVO_API_KEY?: string, OTP_FROM?: string }
const enc = new TextEncoder()
const hex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), x=>x.toString(16).padStart(2,"0")).join("")
async function mac(key:string, value:string) {
  const k=await crypto.subtle.importKey("raw",enc.encode(key),{name:"HMAC",hash:"SHA-256"},false,["sign"])
  return hex(await crypto.subtle.sign("HMAC",k,enc.encode(value)))
}
function pin(){
  let x:number
  do { x=crypto.getRandomValues(new Uint32Array(1))[0] } while(x>=4294000000)
  return String(x%1000000).padStart(6,"0")
}
let ready:D1Database
async function setup(db:D1Database){
  if(ready===db)return
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS pp_codes (subject TEXT PRIMARY KEY,id TEXT UNIQUE,proof TEXT,expires INTEGER,tries INTEGER,addr TEXT,channel TEXT)"),
    db.prepare("CREATE TABLE IF NOT EXISTS pp_limits (bucket TEXT PRIMARY KEY,hits INTEGER,until_ts INTEGER)")
  ])
  ready=db
}
export async function cleanup(db:D1Database){
  await setup(db)
  await db.batch(["DELETE FROM pp_codes WHERE expires<=unixepoch()","DELETE FROM pp_limits WHERE until_ts<=unixepoch()"].map(q=>db.prepare(q)))
}
const json=(status:number,obj:object)=>Response.json(obj,{status,headers:{"Cache-Control":"no-store"}})
const fail=(status:number,error:string)=>json(status,{error})
async function allow(db:D1Database,bucket:string,max:number,seconds:number){
  return db.prepare(`INSERT INTO pp_limits VALUES (?,1,unixepoch()+?)
    ON CONFLICT(bucket) DO UPDATE SET
      hits=CASE WHEN until_ts<=unixepoch() THEN 1 ELSE hits+1 END,
      until_ts=CASE WHEN until_ts<=unixepoch() THEN excluded.until_ts ELSE until_ts END
    WHERE until_ts<=unixepoch() OR hits<? RETURNING hits`).bind(bucket,seconds,max).first()
}
export async function handle(req:Request,env:Env,page:string){
  const url=new URL(req.url)
  const configured=Boolean(env.BREVO_API_KEY && env.OTP_FROM)
  if(req.method==="GET" && url.pathname==="/"){
    const html=page.replaceAll("__MODE__","email")
      .replace("X-Pinpost':'local","X-Pinpost':'web")
      .replace("A code will be sent to your inbox.",configured?"Check your inbox for a six-digit code.":"Email delivery is awaiting sender setup.")
      .replace("Sandbox results are simulations.","Keep API credentials on your server.")
      .replace("From a local backend, set the bearer token using OTP_API_KEY.","For real email, configure the Worker secrets and use a server-side bearer token.")
    return new Response(html,{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store",
      "Content-Security-Policy":"default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      "X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"}})
  }
  if(req.method!=="POST" || !["/v1/send","/v1/verify"].includes(url.pathname))return fail(404,"Unknown route")
  const auth=req.headers.get("Authorization")
  const web=auth===null && req.headers.get("Origin")===url.origin && req.headers.get("X-Pinpost")==="web"
  // Never accept a cached sandbox client on the public Worker.
  if(!web){
    if(!auth || !env.OTP_API_KEY || env.OTP_API_KEY.length<32 || auth!=="Bearer "+env.OTP_API_KEY || req.headers.has("Origin"))return fail(403,"Access denied")
  }
  if(!configured)return fail(503,"Email delivery is awaiting sender setup.")
  if(!req.headers.get("Content-Type")?.startsWith("application/json") || Number(req.headers.get("Content-Length")??Infinity)>2048)return fail(400,"Expected a small JSON body")
  const body=await req.json<any>().catch(()=>null)
  if(!body || typeof body!=="object")return fail(400,"Invalid request")
  const db=env.DB, mode=web?"web-email":"email"
  const key=env.OTP_PEPPER && env.OTP_PEPPER.length>=32 ? env.OTP_PEPPER : await mac(env.BREVO_API_KEY!,"pinpost/otp/v1")
  try{
    await setup(db)
    const ip=req.headers.get("CF-Connecting-IP")||"local"
    if(!await allow(db,mode+":"+await mac(key,ip),web?30:600,60))return fail(429,"Too many requests. Try again in a minute.")
    if(url.pathname==="/v1/verify"){
      const {id,code}=body
      if(typeof id!=="string" || typeof code!=="string" || !/^[0-9]{6}$/.test(code))return fail(400,"Enter six digits.")
      const proof=await mac(key,id+":"+code)
      // A single conditional write claims success or consumes one attempt.
      const row=await db.prepare(`UPDATE pp_codes SET tries=CASE WHEN proof=? THEN 0 ELSE tries-1 END
        WHERE id=? AND channel=? AND expires>unixepoch() AND tries>0
        RETURNING proof=? AS ok,tries,addr`).bind(proof,id,mode,proof).first<any>()
      if(row?.ok)return json(200,{mode,verified:true,email:row.addr})
      if(!row?.tries)return fail(410,"Code inactive. Request a new one.")
      return fail(400,"Incorrect code. Attempts left • "+row.tries)
    }
    const email=typeof body.email==="string"?body.email.trim().toLowerCase():""
    if(email.length>254 || !/^[a-z0-9_+%-]+(?:\.[a-z0-9_+%-]+)*@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,63}$/.test(email))return fail(400,"Enter a valid email address.")
    const subject=mode+":"+await mac(key,email)
    if(web && !await allow(db,"browser:"+await mac(key,ip),10,3600))return fail(429,"Too many requests from this network. Try later.")
    if(!await allow(db,"cool:"+subject,1,30))return fail(429,"Wait 30 seconds before resending.")
    if(!await allow(db,"hour:"+subject,web?5:10,3600) || !await allow(db,mode+":total",web?30:100,3600))return fail(429,"Hourly limit reached.")
    const id=crypto.randomUUID(),code=pin(),proof=await mac(key,id+":"+code)
    if(!await allow(db,"mail:daily",200,86400))return fail(429,"Daily email limit reached.")
    {
      const result=await fetch("https://api.brevo.com/v3/smtp/email",{method:"POST",redirect:"error",
        headers:{"api-key":env.BREVO_API_KEY!,"Content-Type":"application/json"},
        body:JSON.stringify({sender:{email:env.OTP_FROM},to:[{email}],subject:"Your Pinpost code",
          textContent:"Your verification code is "+code+". It expires in 5 minutes. Do not share it."})})
      if(result.status!==201){
        console.warn("Email provider rejected delivery",result.status)
        return fail(502,"Email delivery failed. Please try again later.")
      }
    }
    await db.prepare("INSERT OR REPLACE INTO pp_codes VALUES (?,?,?,unixepoch()+300,5,?,?)")
      .bind(subject,id,proof,email,mode).run()
    return json(200,{mode,id,expiresIn:300,resendIn:30})
  }catch{return fail(503,"Service unavailable. Please try again later.")}
}
