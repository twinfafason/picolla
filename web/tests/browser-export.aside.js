await openTab('http://127.0.0.1:8787');
await page.setViewportSize({width:390,height:844});
console.log((await snapshot(page,{selector:'.hero'})).tree);
await page.locator('#start-photos').click();
console.log((await snapshot(page,{selector:'#folder-dialog'})).diff);
console.log('CHOOSER:'+JSON.stringify(await page.evaluate(()=>{
  const b=element('choose-photos'),s=b.querySelector('strong').getBoundingClientRect(),t=b.querySelector('span').getBoundingClientRect();
  if(t.top<s.bottom)throw new Error('photo picker labels overlap');
  return {display:getComputedStyle(b).display,titleBottom:s.bottom,descriptionTop:t.top};
})));
await page.evaluate(()=>element('folder-dialog').close());
await page.evaluate(async()=>{
  await loadSamples();
  const first=photos[0],c=document.createElement('canvas');c.width=160;c.height=Math.round(first.img.height/first.img.width*160);
  c.getContext('2d').drawImage(first.img,0,0,c.width,c.height);
  const tiny=new Image();tiny.src=c.toDataURL();await tiny.decode();first.img=tiny;
  window.qaOriginalImages=photos.map(p=>p.img);window.qaUpgrades=[];
  const prepare=prepareExportImages;
  prepareExportImages=async(...args)=>{
    const upgraded=await prepare(...args);
    qaUpgrades=upgraded.map(u=>({name:u.photo.file.name,previewWidth:u.photo.img.width,outputWidth:u.img.width}));
    return upgraded;
  };
  element('layout').value='mosaic';element('size').value='3508,2480';element('format').value='jpeg';refresh();
});
console.log((await snapshot(page,{selector:'.edit-bar'})).diff);
await page.locator('#save').click();
console.log((await snapshot(page,{selector:'#export-dialog'})).diff);
console.log('HIGH_RES:'+JSON.stringify(await page.evaluate(async()=>{
  if(!element('export-dialog').open)throw new Error(element('save-status').textContent);
  await element('export-preview').decode();
  if(!qaUpgrades.some(p=>p.previewWidth===160&&p.outputWidth>500))throw new Error('lead not rehydrated');
  if(!photos.every((p,i)=>p.img===qaOriginalImages[i]))throw new Error('preview image changed permanently');
  if(document.querySelector('.desk').inert||element('format').disabled)throw new Error('editor remained locked');
  return {upgrades:qaUpgrades,size:[element('export-preview').naturalWidth,element('export-preview').naturalHeight],bytes:preparedExport.file.size,type:preparedExport.file.type,restored:true};
})));
await page.evaluate(()=>element('export-dialog').close());
await page.locator('#format').selectOption('png');
await page.locator('#size').selectOption('1800,1200');
console.log((await snapshot(page,{selector:'.edit-bar'})).diff);
await page.locator('#save').click();
console.log((await snapshot(page,{selector:'#export-dialog'})).diff);
console.log('PNG:'+JSON.stringify(await page.evaluate(async()=>{
  await element('export-preview').decode();
  if(preparedExport.file.type!=='image/png')throw new Error('wrong format');
  return {type:preparedExport.file.type,bytes:preparedExport.file.size,size:[element('export-preview').naturalWidth,element('export-preview').naturalHeight]};
})));
await page.reload();
console.log((await snapshot(page,{selector:'.hero'})).diff);
console.log('RELOAD:'+JSON.stringify(await page.evaluate(()=>{
  if(photos.length!==0||view!=='welcome')throw new Error('old photos restored');
  return {photos:photos.length,view};
})));
await closeTab(page);
