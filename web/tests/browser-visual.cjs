/* Browser acceptance: 27 real layouts, thumbnails, mobile import, face fallback,
   and saving an edited project again. Public bundled samples only.
   NODE_PATH=/tmp/picolla-tools/node_modules node web/tests/browser-visual.cjs
   Set PICOLLA_UPDATE_THUMBNAILS=1 to regenerate the 27 layout examples. */
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs/promises')
const path=require('node:path')
;(async()=>{
  const output=path.resolve(process.env.PICOLLA_QA_DIR||'/tmp/picolla-visual-qa')
  await fs.mkdir(output,{recursive:true})
  const browser=await chromium.launch({executablePath:process.env.PICOLLA_CHROME||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
  const context=await browser.newContext({viewport:{width:1440,height:1000},acceptDownloads:true})
  const page=await context.newPage(),results=[],errors=[],writes=[]
  page.on('pageerror',e=>errors.push(String(e)))
  context.on('request',r=>{if(!['GET','HEAD'].includes(r.method()))writes.push(r.url())})
  try {
    await page.goto(process.env.PICOLLA_QA_URL||'http://127.0.0.1:8788',{waitUntil:'domcontentloaded'})
    await page.locator('#start-photos').waitFor()
    for(const width of [320,390,768,1440]){
      await page.setViewportSize({width,height:900})
      const fonts=await page.evaluate(()=>{
        const title=document.querySelector('.hero h1'),heading=document.querySelector('.section-head h2')||document.querySelector('h2')
        return {overflow:document.documentElement.scrollWidth>innerWidth,titleFont:getComputedStyle(title).fontFamily,titleStyle:getComputedStyle(title.querySelector('span')).fontStyle,headingFont:getComputedStyle(heading).fontFamily,brand:getComputedStyle(element('home')).fontFamily}
      })
      assert.equal(fonts.overflow,false);assert.equal(fonts.titleStyle,'normal');assert.match(fonts.titleFont,/system-ui/);assert.match(fonts.headingFont,/system-ui/);assert.match(fonts.brand,/Playfair|Georgia/)
      if(width===390||width===1440)await page.screenshot({path:path.join(output,`home-${width}.png`)})
      results.push({homeWidth:width,...fonts})
    }
    await page.locator('#demo').click()
    await page.waitForFunction(()=>photos.length===20&&!loading)
    await page.waitForFunction(()=>photos.every(p=>p.facesChecked),null,{timeout:90000})
    const faces=await page.evaluate(()=>photos.reduce((n,p)=>n+(p.faces?.length||0),0));
    results.push({sampleFaces:faces})
    // Save, reload, append, save the same project again, then verify count and style.
    await page.locator('#title').fill('검수용 여행 기록')
    await page.locator('#layout').selectOption('frame-walnut')
    await page.locator('#save-project').click();await page.locator('#confirm-save-project').click()
    await page.waitForFunction(()=>element('project-status').textContent.includes('보관했'))
    await page.reload();await page.locator('#open-projects').click();await page.locator('.project-open').first().click()
    await page.waitForFunction(()=>photos.length===20&&!loading)
    assert.equal(await page.locator('#layout').inputValue(),'frame-walnut')
    await page.evaluate(async()=>{const b=await(await fetch('samples/01.jpg')).blob();await addPhotos([new File([b],'added.jpg',{type:'image/jpeg',lastModified:1})],[],false,{mode:'append'})})
    await page.locator('#save-project').click();await page.locator('#confirm-save-project').click()
    await page.waitForFunction(()=>!element('save-project-dialog').open)
    await page.reload();await page.locator('#open-projects').click()
    await page.locator('.project-open').first().waitFor()
    assert.equal(await page.locator('.project-open').count(),1)
    await page.locator('.project-open').first().click();await page.waitForFunction(()=>photos.length===21&&!loading)
    assert.equal(await page.locator('#title').inputValue(),'검수용 여행 기록');assert.equal(await page.locator('#layout').inputValue(),'frame-walnut')
    results.push({resaveSameProject:true,restoredCount:21,restoredTitleAndStyle:true})
    await page.evaluate(async()=>{clearProject();await loadSamples()})
    await page.waitForFunction(()=>photos.every(p=>p.facesChecked),null,{timeout:90000})
    const layouts=await page.evaluate(()=>{
      element('size').value='1600,1200';element('title').value='';element('subtitle').value='';element('shape').value='heart';element('sort').checked=false
      return compositions.map(composition=>{element('layout').value=composition.mode;draw(preview,900);return {mode:composition.mode,name:composition.name,count:previewTiles.length,data:preview.toDataURL('image/jpeg',.9)}})
    })
    for(const item of layouts){
      assert.equal(item.count,20)
      await fs.writeFile(path.join(output,`layout-${item.mode}.jpg`),Buffer.from(item.data.split(',')[1],'base64'))
      if(process.env.PICOLLA_UPDATE_THUMBNAILS==='1')await fs.writeFile(path.resolve(__dirname,`../dist/showcase/layout-${item.mode}.jpg`),Buffer.from(item.data.split(',')[1],'base64'))
    }
    const montage=await page.evaluate(async layouts=>{
      const c=document.createElement('canvas');c.width=1440;c.height=Math.ceil(layouts.length/3)*400
      const x=c.getContext('2d');x.fillStyle='#171411';x.fillRect(0,0,c.width,c.height)
      for(let i=0;i<layouts.length;i++){const img=new Image();img.src=layouts[i].data;await img.decode();const left=i%3*480,top=Math.floor(i/3)*400;x.drawImage(img,left+12,top+12,456,342);x.fillStyle='#f2ece1';x.font='20px system-ui';x.fillText(layouts[i].name,left+12,top+382)}
      return c.toDataURL('image/jpeg',.9)
    },layouts)
    await fs.writeFile(path.join(output,'layouts-20.jpg'),Buffer.from(montage.split(',')[1],'base64'))
    results.push({thumbnails:layouts.length})
    const raster=await page.evaluate(()=>{
      const base=photos.slice();let count=0
      try{for(const n of [78,200,500])for(const size of ['1800,1200','1080,1920']){
        photos.splice(0,photos.length,...Array.from({length:n},(_,i)=>({...base[i%20],qaId:i})));element('size').value=size
        for(const comp of compositions){element('layout').value=comp.mode;draw(preview,720);if(previewTiles.length!==n||new Set(previewTiles.map(t=>t.photo.qaId)).size!==n)throw Error(comp.mode+' lost photos');for(const t of previewTiles)if(![t.x,t.y,t.w,t.h].every(Number.isFinite)||t.w<=0||t.h<=0)throw Error(comp.mode+' invalid tile');count++}
      }}finally{photos.splice(0,photos.length,...base);element('layout').value='grid';element('size').value='3600,2400';refresh()}
      return count
    })
    assert.equal(raster,162);results.push({rasterCases:raster})
    if(process.env.PICOLLA_FACE_FIXTURE){
      const fixture=await fs.readFile(process.env.PICOLLA_FACE_FIXTURE)
      await context.route('**/qa-public-portrait.jpg',r=>r.fulfill({body:fixture,contentType:'image/jpeg'}))
      await page.evaluate(async()=>{const b=await(await fetch('qa-public-portrait.jpg')).blob();await addPhotos([new File([b],'public-portrait.jpg',{type:'image/jpeg'})])})
      await page.waitForFunction(()=>photos.every(p=>p.facesChecked),null,{timeout:30000})
      const portrait=await page.evaluate(()=>({count:photos[0].faces.length,boxes:photos[0].faces,crop:PhotoEngine.crop(photos[0],900,600)}))
      assert.ok(portrait.count>0,'public portrait must produce a face box');results.push({publicPortraitDetection:portrait})
    }
    // Exercise the supported fallback by preventing the local model from loading.
    await context.route('**/face.tflite*',r=>r.abort())
    await page.setViewportSize({width:390,height:844})
    const mobile=await page.evaluate(async()=>{
      const blobs=await Promise.all(Array.from({length:20},async(_,i)=>(await fetch(`samples/${String(i+1).padStart(2,'0')}.jpg`)).blob()))
      const start=performance.now();await addPhotos(Array.from({length:200},(_,i)=>new File([blobs[i%20]],`mobile-${i}.jpg`,{type:'image/jpeg',lastModified:1})))
      return {milliseconds:Math.round(performance.now()-start),count:photos.length,output:element('size').value,tiles:previewTiles.length}
    })
    assert.equal(mobile.count,200);assert.equal(mobile.tiles,200);assert.equal(mobile.output,'4800,3200');results.push({mobileImport200:mobile})
    await page.waitForFunction(()=>element('photo-review-status').textContent.includes('못했'),null,{timeout:30000})
    await page.locator('#title').fill('얼굴 확인 없이도 편집')
    await page.locator('#save').click();await page.locator('#export-dialog').waitFor({state:'visible',timeout:90000})
    const exported=await page.evaluate(async()=>{await element('export-preview').decode();return {width:element('export-preview').naturalWidth,height:element('export-preview').naturalHeight,type:preparedExport.file.type}})
    assert.equal(exported.width,4800);assert.equal(exported.type,'image/jpeg');results.push({faceFailureStillExports:exported})
    await page.locator('#export-dialog').evaluate(dialog=>dialog.close())
    await page.screenshot({path:path.join(output,'mobile-editor.png'),fullPage:true})
    for(const width of [320,390,768,1440]){
      await page.setViewportSize({width,height:900});const state=await page.evaluate(()=>{const b=element('save').getBoundingClientRect();return {overflow:document.documentElement.scrollWidth>innerWidth,saveVisible:b.left>=0&&b.right<=innerWidth&&b.top>=0&&b.bottom<=innerHeight}})
      assert.equal(state.overflow,false);if(width<=390)assert.equal(state.saveVisible,true);results.push({editorWidth:width,...state})
    }
    assert.deepEqual(errors,[]);assert.deepEqual(writes,[])
    results.push({noPageErrors:true,noPhotoUploads:true})
    await fs.writeFile(path.join(output,'report.json'),JSON.stringify(results,null,2));console.log(JSON.stringify(results,null,2))
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
