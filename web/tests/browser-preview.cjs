/* Verify the isolated review deployment against the local assets, then exercise
   the deployed app with public samples. No gallery or message submissions. */
const {chromium}=require('playwright')
const fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict'),{createHash}=require('node:crypto')
const hash=b=>createHash('sha256').update(b).digest('hex')
;(async()=>{
  const base='https://picolla-ux-review.with4him.workers.dev',dist=path.resolve(__dirname,'../dist')
  const output=path.resolve(process.env.PICOLLA_QA_DIR||'/tmp/picolla-deployed-qa');await fs.mkdir(output,{recursive:true})
  const files=['app.js','style.css','photo-engine.js','workspace.js','face-worker.js','vendor/mediapipe/face.tflite','vendor/mediapipe/vision.js','vendor/mediapipe/wasm/vision_wasm_internal.wasm','vendor/mediapipe/wasm/vision_wasm_nosimd_internal.wasm',...(await fs.readdir(path.join(dist,'showcase'))).filter(n=>n.startsWith('layout-')).map(n=>'showcase/'+n)]
  const hashes=[]
  for(let i=0;i<files.length;i+=4)await Promise.all(files.slice(i,i+4).map(async name=>{
    const response=await fetch(base+'/'+name);assert.equal(response.status,200,name)
    const remote=Buffer.from(await response.arrayBuffer()),local=await fs.readFile(path.join(dist,name));assert.equal(hash(remote),hash(local),name)
    hashes.push({name,sha256:hash(remote)})
  }))
  const html=await(await fetch(base)).text();assert.ok(html.includes('검토용 미리보기'));assert.ok(html.includes('app.js?v=31'))
  assert.deepEqual(await(await fetch(base+'/api/works')).json(),[])
  assert.equal((await fetch(base+'/api/works',{method:'OPTIONS'})).status,403)
  const production=Buffer.from(await(await fetch('https://picolla.with4him.workers.dev/app.js')).arrayBuffer())
  const before=await fs.readFile('/tmp/picolla-production-before.js');assert.equal(hash(production),hash(before),'production changed')
  const browser=await chromium.launch({executablePath:process.env.PICOLLA_CHROME||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
  const context=await browser.newContext({viewport:{width:390,height:844},acceptDownloads:true}),page=await context.newPage(),errors=[],writes=[]
  page.on('pageerror',e=>errors.push(String(e)));context.on('request',r=>{if(!['GET','HEAD'].includes(r.method()))writes.push(r.url())})
  try{
    await page.goto(base,{waitUntil:'domcontentloaded'});await page.locator('#demo').waitFor();await page.screenshot({path:path.join(output,'preview-home-mobile.png')})
    await page.locator('#demo').click();await page.waitForFunction(()=>photos.length===20&&!loading)
    await page.waitForFunction(()=>photos.every(p=>p.facesChecked),null,{timeout:90000})
    await page.locator('[data-quick-layout="frame-walnut"]').click()
    await page.locator('#title').fill('함께한 여행')
    await page.locator('#save-project').click();await page.locator('#confirm-save-project').click();await page.waitForFunction(()=>!element('save-project-dialog').open)
    await page.reload();await page.locator('#open-projects').click();await page.locator('.project-open').first().click();await page.waitForFunction(()=>photos.length===20&&!loading)
    assert.equal(await page.locator('#title').inputValue(),'함께한 여행');assert.equal(await page.locator('#layout').inputValue(),'frame-walnut')
    await page.setViewportSize({width:1440,height:1000});await page.screenshot({path:path.join(output,'preview-editor.png')})
    await page.locator('#save').click();await page.locator('#export-dialog').waitFor({state:'visible',timeout:90000})
    const download=page.waitForEvent('download');await page.locator('#download-export').click();await(await download).saveAs(path.join(output,'preview-sample.jpg'))
    const bytes=await fs.readFile(path.join(output,'preview-sample.jpg'));assert.equal(bytes[0],255);assert.equal(bytes[1],216)
    const dimensions=await page.evaluate(()=>({width:element('export-preview').naturalWidth,height:element('export-preview').naturalHeight}));assert.equal(dimensions.width,3600)
    assert.deepEqual(errors,[]);assert.deepEqual(writes,[])
    const report={base,verifiedAssets:hashes,productionUnchangedSha256:hash(production),sampleCount:20,faceAnalysisCompleted:true,saveReloadRestore:true,jpeg:{bytes:bytes.length,...dimensions},noPageErrors:true,noPhotoUploads:true}
    await fs.writeFile(path.join(output,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({...report,verifiedAssets:hashes.length},null,2))
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
