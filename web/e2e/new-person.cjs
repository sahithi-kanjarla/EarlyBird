// A new person on a phone and a laptop, with a fake Google and OpenRouter. Every request is
// answered here, and all data is made up. Build first:
//   VITE_GOOGLE_CLIENT_ID=123-fake.apps.googleusercontent.com npx vite build --outDir <folder>
// Usage: node e2e/new-person.cjs <build folder> <screenshot folder>
const {chromium}=require('playwright'); const fs=require('fs'),path=require('path'),assert=require('assert')
const S='https://sahithi-kanjarla.github.io/JobScoop/', DIST=process.argv[2]+'/', W=__dirname+'/../', OUT=process.argv[3]+'/'
fs.mkdirSync(OUT,{recursive:true})
const T={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.woff2':'font/woff2'}
const drive=new Map(); let n=0, tokenOk=true, posts=[]
const GIS=`window.google={accounts:{oauth2:{initTokenClient:(o)=>({requestAccessToken:()=>setTimeout(()=>o.callback({access_token:'fake-pass',expires_in:3599,scope:o.scope}),50)}),revoke:(t,d)=>{window.__revoked=true;d()}}}}`
const strays=[]
async function route(ctx){ await ctx.route(/^https?:/, async r=>{ const q=r.request(),u=new URL(q.url()); const send=(b,s=200,ct='application/json')=>r.fulfill({status:s,contentType:ct,body:b,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}})
 if(u.href.startsWith(S)){const f=DIST+(u.pathname.slice('/JobScoop/'.length)||'index.html'); if(u.pathname.includes('/data/')||!fs.existsSync(f))return send('x',404,'text/plain'); return send(fs.readFileSync(f),200,T[path.extname(f)]||'application/octet-stream')}
 if(u.href==='https://accounts.google.com/gsi/client')return send(GIS,200,'text/javascript')
 if(u.host==='www.googleapis.com'){ if(q.method()==='OPTIONS')return send('')
  if(q.headers().authorization!=='Bearer fake-pass'||!tokenOk)return send('{}',401)
  if(u.pathname.endsWith('/about'))return send('{"user":{"permissionId":"42"}}')
  if(q.method()==='POST'){const b=q.postData(); posts.push(b); const parts=b.split(/--jobscoop-[\w-]+/); const meta=JSON.parse(parts[1].split('\r\n\r\n')[1]); const id='f'+(++n); drive.set(id,{name:meta.name,text:parts[2].split('\r\n\r\n')[1].trim(),t:new Date().toISOString()}); return send(JSON.stringify({id}))}
  const id=u.pathname.split('/files/')[1]
  if(q.method()==='DELETE'){drive.delete(id);return send('',204)}
  if(id)return drive.has(id)?send(drive.get(id).text):send('{}',404)
  return send(JSON.stringify({files:[...drive].map(([id,f])=>({id,name:f.name,createdTime:f.t}))}))}
 if(u.host==='127.0.0.1:8765')return r.abort()
 if(u.host==='openrouter.ai'&&u.pathname==='/auth'){const cb=new URL(u.searchParams.get('callback_url'));cb.search=new URLSearchParams({code:'c0de',state:u.searchParams.get('state')});return send('<script>location.href='+JSON.stringify(cb.href)+'</script>',200,'text/html')}
 if(u.href==='https://openrouter.ai/api/v1/auth/keys')return send('{"key":"made-up-openrouter-key"}')
 strays.push(q.method()+' '+u.href.slice(0,90)); return r.abort() })}
;(async()=>{
 const b=await chromium.launch(); const errs=[]
 const mk=async(o)=>{const c=await b.newContext(o); await route(c); c.on('weberror',e=>errs.push('ERR '+e.error())); const p=await c.newPage(); p.on('console',m=>{if(/Content Security|Refused|violat/i.test(m.text()))errs.push('CSP '+m.text())}); p.on('dialog',d=>d.accept()); p.setDefaultTimeout(8000); return p}
 const phone=await mk({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true})
 const wide=async p=>{const w=await p.evaluate(()=>[document.documentElement.scrollWidth,innerWidth]); assert.ok(w[0]<=w[1],'sideways scroll '+w)}
 // --- phone: profile from PDF
 await phone.goto(S+'#/profile'); await phone.getByText('Start with your resume').waitFor(); await wide(phone)
 await phone.screenshot({path:OUT+'1-phone-profile.png'}); await phone.screenshot({path:OUT+'1-phone-profile-full.png',fullPage:true})
 await phone.getByLabel('Your resume PDF').setInputFiles(W+'test-files/resume-one-column.pdf')
 await phone.getByText('Check what we read').waitFor(); await wide(phone)
 await phone.screenshot({path:OUT+'2-phone-check.png'}); await phone.screenshot({path:OUT+'2-phone-check-full.png',fullPage:true})
 const save=phone.getByRole('button',{name:'Save my resume'}); assert.ok(await save.isDisabled())
 assert.equal(await phone.evaluate(()=>localStorage.getItem('jobscoop.bank')),null)
 for(const c of await phone.getByLabel('I read this and it is right').all())await c.check()
 assert.ok(await save.isEnabled()); await phone.getByLabel('Full name').fill('Meera S. Sample'); assert.ok(await save.isDisabled(),'an edit unticks'); await phone.getByLabel('I read this and it is right').first().check()
 await save.click(); await phone.getByText('Your resume is ready').waitFor()
 await phone.reload(); await phone.getByText('2 projects and 1 job saved').waitFor()
 assert.ok(await phone.getByLabel('Graduation year').inputValue()==='2026')
 // --- drive on phone
 await phone.goto(S+'#/jobs?hours=720'); await phone.getByRole('button',{name:'Show all'}).first().click({timeout:2000}).catch(()=>{})
 await phone.getByRole('button',{name:/^Save/}).first().click()
 await phone.goto(S+'#/profile'); await phone.getByRole('button',{name:'Set it up'}).click(); await phone.getByRole('button',{name:'Continue with Google'}).waitFor()
 await phone.getByRole('button',{name:'Continue with Google'}).scrollIntoViewIfNeeded(); await phone.screenshot({path:OUT+'3-phone-google.png'})
 await phone.getByRole('button',{name:'Continue with Google'}).click(); await phone.getByText('Saved in your Google Drive').waitFor(); await phone.getByText(/Last saved/).waitFor()
 // --- laptop, new device
 const lap=await mk({viewport:{width:1280,height:850},deviceScaleFactor:2})
 await lap.goto(S+'#/profile'); await lap.getByText('Start with your resume').waitFor(); await lap.screenshot({path:OUT+'4-desktop-profile.png'})
 await lap.getByRole('button',{name:'Set it up'}).click(); await lap.getByRole('button',{name:'Continue with Google'}).click()
 await lap.getByText('Your resume is ready').waitFor(); await lap.getByText(/Last saved/).waitFor()
 await lap.goto(S+'#/tracker'); await lap.waitForTimeout(500); await lap.screenshot({path:OUT+'5-desktop-tracker.png'})
 const L=p=>p.evaluate(()=>({p:localStorage.getItem('jobscoop:profile'),s:localStorage.getItem('jobscoop:saved'),i:Object.keys(JSON.parse(localStorage.getItem('jobscoop:tracker')).items)}))
 const [x,y]=[await L(phone),await L(lap)]; assert.deepEqual(JSON.parse(x.p),JSON.parse(y.p)); assert.equal(x.s,y.s); assert.deepEqual(x.i,y.i); assert.equal(x.i.length,1)
 // change on the laptop reaches the phone
 await lap.goto(S+'#/profile'); await lap.getByLabel('Graduation year').fill('2027'); await lap.waitForTimeout(5500)
 await phone.getByRole('button',{name:'Save now'}).click(); await phone.waitForFunction(()=>JSON.parse(localStorage.getItem('jobscoop:profile')).grad_year===2027)
 // pass runs out
 tokenOk=false; await lap.getByLabel('Graduation year').fill('2028'); await lap.getByText(/^Paused/).waitFor(); tokenOk=true
 await lap.goto(S+'#/tracker'); await lap.getByText('Saving to your Drive is paused.').waitFor(); await lap.screenshot({path:OUT+'6-desktop-paused.png'})
 await lap.getByRole('button',{name:'Continue',exact:true}).click(); await lap.getByText('Saving to your Drive is paused.').waitFor({state:'detached'})
 // --- AI
 await lap.goto(S+'#/profile'); await lap.getByText('AI help',{exact:true}).click(); await lap.getByRole('button',{name:'Connect OpenRouter'}).waitFor(); await lap.locator('#ai-help').scrollIntoViewIfNeeded(); await lap.locator('#ai-help').screenshot({path:OUT+'7-desktop-ai.png'})
 await lap.getByRole('button',{name:'Connect OpenRouter'}).click(); await lap.getByText('AI is on: OpenRouter').waitFor(); assert.ok(!lap.url().includes('code='),lap.url())
 const has=(p,k)=>p.evaluate(k=>Object.values(localStorage).some(v=>v.includes(k)),k)
 assert.ok(!(await has(lap,'made-up-openrouter-key')))
 await lap.getByRole('button',{name:/Remember it/}).click(); await lap.getByLabel(/Choose a passphrase/).fill('four random words here'); await lap.getByLabel('The same passphrase again').fill('four random words here'); await lap.getByRole('button',{name:'Lock and remember'}).click()
 await lap.getByText(/open in this tab/).waitFor(); assert.ok(!(await has(lap,'made-up-openrouter-key'))); await lap.locator('#ai-help').screenshot({path:OUT+'8-desktop-ai-on.png'})
 await lap.getByRole('button',{name:'Lock now'}).click(); await lap.getByLabel(/Passphrase for OpenRouter/).fill('four random words here'); await lap.getByRole('button',{name:'Unlock for this tab'}).click(); await lap.getByText('AI is on: OpenRouter').waitFor()
 await lap.waitForTimeout(4500); assert.ok(!posts.some(t=>t.includes('made-up-openrouter-key')||t.includes('byok')),'key in Drive')
 // old plain key
 const old=await mk({viewport:{width:390,height:844},deviceScaleFactor:2}); await old.goto(S+'#/today'); await old.evaluate(()=>localStorage.setItem('jobscoop.byok',JSON.stringify({baseUrl:'https://api.groq.com/openai/v1',model:'m',apiKey:'made-up-old-key'}))); await old.reload(); await old.getByText(/no longer stored in plain text/).waitFor(); assert.ok(!(await has(old,'made-up-old-key'))); await old.screenshot({path:OUT+'9-phone-old-key.png'})
 // --- tailor from the PDF facts, on the laptop, with PDF preview
 await lap.goto(S+'#/jobs?hours=720'); await lap.getByRole('button',{name:'Show all'}).first().click({timeout:2000}).catch(()=>{}); await lap.screenshot({path:OUT+'jobs.png'}); await lap.getByText('Platform Engineer, New Grad').first().click(); await lap.getByRole('button',{name:'Tailor and apply'}).click(); await lap.getByRole('tab',{name:'The page'}).click(); await lap.waitForTimeout(1500); await lap.screenshot({path:OUT+'10-desktop-tailor.png'})
 // --- pages
 for(const p of ['help','privacy']){await phone.goto(S+'#/'+p); await phone.waitForTimeout(300); await wide(phone); await phone.screenshot({path:OUT+`11-phone-${p}.png`,fullPage:true}); await lap.goto(S+'#/'+p); await lap.waitForTimeout(300); await lap.screenshot({path:OUT+`11-desktop-${p}.png`})}
 // --- delete everything
 await lap.getByRole('button',{name:'Delete it here and in my Drive'}).click(); await lap.waitForURL(/today/); await lap.waitForTimeout(800); assert.equal(drive.size,0)
 const left=await lap.evaluate(()=>Object.keys(localStorage).filter(k=>/bank|byok|contact|sync/.test(k)).concat(JSON.parse(localStorage.getItem('jobscoop:saved')||'[]'))); assert.deepEqual(left,[])
 await phone.goto(S+'#/profile'); await phone.reload(); await phone.getByRole('button',{name:'Continue',exact:true}).click(); await phone.getByText(/copy in your Drive was deleted/).waitFor(); assert.equal(drive.size,0)
 await phone.getByRole('button',{name:'Sign out'}).click(); await phone.getByText('Use JobScoop on your phone and laptop').waitFor()
 console.log('ok',{errs,strays:[...new Set(strays)]}); await b.close()
})().catch(e=>{console.error(e);console.error(strays);process.exit(1)})
