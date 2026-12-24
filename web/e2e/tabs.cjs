// Attacks on Google Drive sync with several tabs and two accounts, from the security review of
// 2026-12-24. Fake Google, made-up data. Usage: node e2e/tabs.cjs <build folder>
const assert=require('assert')
const {chromium}=require('playwright'),fs=require('fs'),path=require('path')
const S='https://sahithi-kanjarla.github.io/JobScoop/',DIST=process.argv[2]+'/'
const T={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml'}
const drives={X:new Map(),Y:new Map()};let n=0,next='X'
const it=(id)=>({id,title:'Role '+id,company:'Acme',apply_url:'https://a.example/'+id,stage:'applied',added_at:'2026-12-01T00:00:00Z',updated_at:'2026-12-01T00:00:00Z',applied_at:'2026-12-01T00:00:00Z'})
const state=(ids,name)=>JSON.stringify({jobscoop:1,parts:[...ids.map(i=>['item:'+i,{s:{lap:1},t:1,v:it(i)}]),['tracker:x',{s:{lap:1},t:1,v:1}],...(name?[['profile',{s:{lap:1},t:1,v:{name}}]]:[])]})
const GIS=()=>`window.google={accounts:{oauth2:{initTokenClient:(o)=>({requestAccessToken:async()=>{const t=await window.nextUser();o.callback({access_token:t,expires_in:3599,scope:o.scope})}}),revoke:(t,d)=>d()}}}`
async function mk(b){const c=await b.newContext();await c.exposeFunction('nextUser',()=>next)
 await c.route(/^https?:/,async r=>{const q=r.request(),u=new URL(q.url());const send=(b,s=200,ct='application/json')=>r.fulfill({status:s,contentType:ct,body:b,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}})
 if(u.href.startsWith(S)){const f=DIST+(u.pathname.slice(10)||'index.html');if(!fs.existsSync(f)||u.pathname.includes('/data/'))return send('x',404);return send(fs.readFileSync(f),200,T[path.extname(f)]||'application/octet-stream')}
 if(u.pathname==='/gsi/client')return send(GIS(),200,'text/javascript')
 if(u.host==='www.googleapis.com'){if(q.method()==='OPTIONS')return send('')
  const a=q.headers().authorization.slice(7),d=drives[a];if(!d)return send('{}',401)
  if(u.pathname.endsWith('/about'))return send(JSON.stringify({user:{permissionId:a}}))
  if(q.method()==='POST'){const p=q.postData().split(/--jobscoop-[\w-]+/);const id='f'+ ++n;d.set(id,{name:JSON.parse(p[1].split('\r\n\r\n')[1]).name,text:p[2].split('\r\n\r\n')[1].trim(),t:new Date().toISOString()});return send(JSON.stringify({id}))}
  const id=u.pathname.split('/files/')[1];if(q.method()==='DELETE'){d.delete(id);return send('',204)}
  if(id)return d.has(id)?send(d.get(id).text):send('{}',404)
  return send(JSON.stringify({files:[...d].map(([id,f])=>({id,name:f.name,createdTime:f.t}))}))}
 return r.abort()});return c}
const show=k=>[...drives[k].values()].filter(f=>f.name.startsWith('state')).map(f=>JSON.parse(f.text).parts.filter(([k])=>/item|profile|inbox/.test(k)).map(([k,p])=>k+(p.d?' DELETED':k==='profile'?'='+p.v.name:'')).join(', ')).join(' || ')
const wait=ms=>new Promise(o=>setTimeout(o,ms))
const open=async(c,h='#/profile')=>{const p=await c.newPage();p.setDefaultTimeout(8000);p.on('dialog',d=>d.accept());await p.goto(S+h);await wait(700);return p}
const signIn=async(p,btn)=>{await p.getByText('Set it up').click();await p.getByText('Continue with Google').click();if(btn)await p.getByRole('button',{name:btn}).click();await p.getByText('Last saved').waitFor()}
const local=(c,ids,name)=>c.addInitScript(([items,name])=>{if(document.cookie.includes('seeded')||!location.hash)return;document.cookie='seeded=1;path=/';localStorage.setItem('jobscoop:tracker',JSON.stringify({items,followUpDays:7}));if(name)localStorage.setItem('jobscoop:profile',JSON.stringify({name}))},[Object.fromEntries(ids.map(i=>[i,it(i)])),name])
;(async()=>{const b=await chromium.launch({executablePath:undefined})
 // 1: second tab open before sign-in, then edited
 {drives.X.set('s0',{name:'state-1',text:state(['2','3'],'Asha'),t:new Date().toISOString()});const c=await mk(b);await local(c,['1'])
 const t2=await open(c,'#/tracker'),t1=await open(c);await signIn(t1,'Yes, put both together');await t2.locator('#follow-days').fill('9');await wait(6500);assert.ok(!show('X').includes('DELETED')&&show('X').includes('item:3'),show('X'));await c.close()}
 // 2: account switch with a second tab
 {drives.X.clear();drives.Y.clear();drives.Y.set('y0',{name:'state-1',text:state(['Y1'],'PersonY'),t:new Date().toISOString()});const c=await mk(b);await local(c,['X1'],'PersonX');next='X'
 const t1=await open(c);await signIn(t1);const t2=await open(c)
 // tab 2 gets its own pass for X
 await t2.getByRole('button',{name:'Continue'}).first().click();await wait(1500)
 await t1.getByRole('button',{name:'Sign out'}).click();await wait(1000);next='Y';await signIn(t1,'No, use only the Google copy');await wait(1000)
 await t2.reload();await wait(6500);await t1.bringToFront();await t1.getByText('Save now').click().catch(()=>{});await wait(6000)
 assert.ok(!/Y/.test(show('X')),show('X'));assert.ok(!/X/.test(show('Y')),show('Y'));await c.close()}
 // 3: wipe with second tab's session storage
 {const c=await mk(b);const t1=await open(c,'#/privacy'),t2=await open(c);await t2.evaluate(()=>{sessionStorage.setItem('jobscoop.byok',JSON.stringify({baseUrl:'https://openrouter.ai/api/v1',model:'m',apiKey:'FAKE'}));sessionStorage.setItem('jobscoop:resume-draft','{"a":1}')})
 await t1.getByRole('button',{name:'Delete everything from this browser'}).click();await wait(2000);assert.deepEqual(await t2.evaluate(()=>Object.keys(sessionStorage).filter(k=>/byok|pass|draft/.test(k))),[]);await c.close()}
 // 4: gmail link survives "use only the Google copy"
 {drives.Y.clear();drives.Y.set('y0',{name:'state-1',text:state(['Y1'],'PersonY'),t:new Date().toISOString()});const c=await mk(b);await local(c,['X1'],'PersonX');next='Y'
 await c.route(/script\.google\.com/,r=>r.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({events:[{id:'xmail',stage:'applied',company:'PersonXCo',role:'Dev',at:'2026-12-20T00:00:00Z',link:'https://mail.google.com/x',subject:'s',confidence:'high'}]})}))
 const t1=await open(c);await t1.evaluate(()=>localStorage.setItem('jobscoop:gmail',JSON.stringify({url:'https://script.google.com/macros/s/abc/exec?token=aaaaaaaaaaaaaaaaaaaa'})));await signIn(t1,'No, use only the Google copy');await wait(500);await t1.reload();await wait(7000);assert.ok(!/xmail|X1/.test(show('Y')),show('Y'));await c.close()}
 // 5: a tab whose jobs load slowly
 {drives.X.clear();next='X';drives.X.set('s0',{name:'state-1',text:state(['2'],'Asha'),t:new Date().toISOString()});const c=await mk(b);await local(c,['1'])
 const t1=await open(c);await signIn(t1,'Yes, put both together');await wait(500);
 // the feed of tab 2 is slow
 const t2=await c.newPage();let slow=true;await t2.route(/data\/jobs\.json/,async r=>{while(slow)await wait(100);await r.fulfill({status:404,body:'x'})});await t2.goto(S+'#/tracker');await wait(800)
 await t2.evaluate(()=>0)
 // give tab 2 its own pass, as after its own "Continue"
 await t2.evaluate(()=>sessionStorage.setItem('jobscoop:google-pass',JSON.stringify({token:'X',account:'X',until:Date.now()+3e6})))
 await t2.reload();await wait(800)
 // another device adds 5; tab 1 pulls it
 const cur=[...drives.X][0];const d=JSON.parse(cur[1].text);d.parts.push(['item:5',{s:{lap:1},t:1,v:it('5')}]);drives.X.clear();drives.X.set('s5',{name:'state-5',text:JSON.stringify(d),t:new Date().toISOString()})
 await t1.bringToFront();await t1.getByText('Save now').click();await wait(1500);await wait(7000);assert.ok(show('X').includes('item:5')&&!show('X').includes('DELETED'),show('X'));await c.close()}
 await b.close();console.log('tabs ok')})().catch(e=>{console.error(e);process.exit(1)})
