// Run via Aside against the local static server on port 8787.
// Uses bundled public sample images only; downloads one test PICOLLA.jpg.
// This tests browser behavior, not the native iOS picker or iCloud transfers.
await openTab('http://127.0.0.1:8787');
await page.setViewportSize({width:390,height:844});
console.log((await snapshot(page,{selector:'.hero'})).tree);
console.log('STRESS:'+JSON.stringify(await page.evaluate(async()=>{
  window.qaErrors=[];addEventListener('error',e=>qaErrors.push(e.message));addEventListener('unhandledrejection',e=>qaErrors.push(String(e.reason)));
  const results=[];const assert=(name,ok,detail)=>{if(!ok)throw new Error(name+':'+JSON.stringify(detail));results.push({name,ok,detail})};
  const blobs=await Promise.all(Array.from({length:20},async(_,i)=>(await fetch('samples/'+String(i+1).padStart(2,'0')+'.jpg')).blob()));
  const files=Array.from({length:200},(_,i)=>new File([blobs[i%20]],'Photo-'+i+'.jpg',{type:'image/jpeg',lastModified:Date.UTC(2024,Math.floor(i/12),1)}));
  const before=performance.now();await addPhotos(files);
  assert('actual200import',photos.length===200&&!loading,{count:photos.length,elapsedMs:Math.round(performance.now()-before),pixels:photos.reduce((s,p)=>s+p.img.width*p.img.height,0)});
  window.qaBase=photos.slice();let cases=0;
  for(const count of [78,200,500])for(const size of ['1800,1200','1080,1920']){
    photos.splice(0,photos.length,...Array.from({length:count},(_,i)=>({...qaBase[i%200],qaId:i})));
    element('size').value=size;
    for(const comp of compositions){
      element('layout').value=comp.mode;draw(preview,720);
      if(previewTiles.length!==count||new Set(previewTiles.map(t=>t.photo.qaId)).size!==count)throw new Error(comp.mode+' lost photos at '+count);
      for(const t of previewTiles)if(![t.x,t.y,t.w,t.h].every(Number.isFinite)||t.w<=0||t.h<=0)throw new Error(comp.mode+' invalid tile');
      cases++;
    }
  }
  assert('real raster layouts',cases===162,cases);
  for(const shape of ['heart','circle','cross','letter']){
    element('layout').value='shape';element('shape').value=shape;element('letter').value='교회';draw(preview,900);
    assert('actual shape '+shape,previewTiles.length===500,previewTiles.length);
  }
  backgroundMode='transparent';element('format').value='png';draw(preview,720);
  assert('transparentPNG',preview.getContext('2d').getImageData(0,0,1,1).data[3]===0);
  element('format').value='jpeg';draw(preview,720);
  assert('JPEG opaque fallback',preview.getContext('2d').getImageData(0,0,1,1).data[3]===255);
  photos.splice(0,photos.length,...qaBase);element('size').value='1800,1200';element('layout').value='frame-walnut';backgroundMode='color';element('color').value='#f3eee1';refresh();
  assert('no browser errors',qaErrors.length===0,qaErrors);
  return results;
})));
console.log((await snapshot(page,{selector:'.edit-bar'})).diff);
for(const size of [{width:320,height:568},{width:390,height:844},{width:768,height:1024},{width:1440,height:1000}]){
  await page.setViewportSize(size);
  const viewport=await page.evaluate(()=>({width:innerWidth,overflow:document.documentElement.scrollWidth>innerWidth,canvasWidth:preview.getBoundingClientRect().width,save:element('save').getBoundingClientRect().toJSON(),inspector:getComputedStyle(document.querySelector('.inspector')).overflowY}));
  if(viewport.overflow)throw new Error('Horizontal overflow at '+size.width);
  console.log('VIEWPORT:'+JSON.stringify(viewport));
}
await page.locator('#open-layouts').click();
console.log((await snapshot(page,{selector:'#layout-dialog'})).diff);
console.log('LAYOUT_DIALOG:'+JSON.stringify(await page.evaluate(()=>({open:element('layout-dialog').open,cards:element('layout-options').children.length,overflow:element('layout-dialog').scrollWidth>element('layout-dialog').clientWidth}))));
await page.locator('[aria-label="월넛 프레임 구도 선택"]').click();
console.log((await snapshot(page,{selector:'.edit-bar'})).diff);
await page.locator('#save').click();
console.log((await snapshot(page,{selector:'#export-dialog'})).diff);
const downloaded=page.waitForEvent('download');
await page.locator('#download-export').click();
const file=await downloaded;
const filePath=await file.path();
const bytes=await fs.readFile(filePath);
console.log('DOWNLOAD:'+JSON.stringify({name:file.suggestedFilename(),size:bytes.length,signature:[bytes[0],bytes[1],bytes[2]],path:filePath}));
await page.evaluate(()=>element('export-dialog').close());
await page.locator('#new-project').click();
console.log((await snapshot(page,{selector:'#reset-project-dialog'})).diff);
await page.locator('#confirm-reset-project').click();
console.log((await snapshot(page,{selector:'.hero'})).diff);
console.log('RESET:'+JSON.stringify(await page.evaluate(()=>({photos:photos.length,view,saveDisabled:element('save').disabled,history:history.length,previewHidden:preview.hidden,errors:qaErrors}))));
await closeTab(page);
