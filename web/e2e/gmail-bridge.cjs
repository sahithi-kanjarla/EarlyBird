const {chromium}=require('playwright');const fs=require('fs'),path=require('path'),assert=require('assert')
const S='https://sahithi-kanjarla.github.io/JobScoop/',D=process.argv[2]+'/'
const T={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.json':'application/json'}
;(async()=>{const b=await chromium.launch();const c=await b.newContext()
await c.route(/^https?:/,r=>{const u=new URL(r.request().url());if(u.host==='script.google.com'){ if(r.request().resourceType()!=='script')return r.abort(); const cb=u.searchParams.get('callback');return r.fulfill({contentType:'text/javascript',body:`let seen='blocked';try{seen=String(localStorage.length)}catch{};let up='blocked';try{up=parent.document.title}catch{};${cb}({events:[],version:2,scanned_at:'2026-12-24T00:00:00Z',seen,up})`})}
const f=D+(u.pathname.slice(10)||'index.html');return u.href.startsWith(S)&&fs.existsSync(f)&&!u.pathname.includes('/data/')?r.fulfill({body:fs.readFileSync(f),contentType:T[path.extname(f)]||'text/plain'}):r.fulfill({status:404,body:''})})
const p=await c.newPage();p.setDefaultTimeout(8000);p.on('console',m=>/Policy|Refused/.test(m.text())&&console.log('C',m.text().slice(0,200)))
await p.goto(S+'#/profile');await p.evaluate(()=>window.addEventListener('message',e=>{window.__got=e.data}))
await p.getByText('Alerts and Gmail').click();await p.getByLabel('Gmail script link').fill('https://script.google.com/macros/s/AKfake_1/exec?token=abcdefabcdefabcdef');await p.getByRole('button',{name:'Connect',exact:true}).click();await p.getByText(/Connected\. 0/).waitFor()
const got=await p.evaluate(()=>window.__got);assert.deepEqual([got.answer.seen,got.answer.up],['blocked','blocked']);console.log('bridge ok')
await b.close()})().catch(e=>{console.error(e);process.exit(1)})
