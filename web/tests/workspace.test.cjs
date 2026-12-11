const test=require('node:test')
const assert=require('node:assert/strict')
const vm=require('node:vm')
const fs=require('node:fs')
const path=require('node:path')
const source=fs.readFileSync(path.join(__dirname,'../dist/workspace.js'),'utf8')

// Transaction/DOM doubles exercise failure recovery and record serialization.
// Actual IndexedDB, image decoding and worker execution still require browser QA.
function harness(){
  const nodes=new Map(),records=new Map(),revoked=[]
  let quotaFailure=false,restoreState=null
  class Node{
    constructor(){this.textContent='';this.value='';this.hidden=false;this.open=false;this.disabled=false;this.dataset={};this.children=[];this.handlers={}}
    append(...nodes){this.children.push(...nodes)}
    replaceChildren(){this.children=[]}
    addEventListener(event,fn){(this.handlers[event]||=[]).push(fn)}
    setAttribute(){}
    removeAttribute(){}
    close(){this.open=false;(this.handlers.close||[]).forEach(fn=>fn())}
    showModal(){this.open=true}
    getContext(){return {drawImage(){}}}
    toBlob(cb){cb(new Blob(['thumbnail'],{type:'image/jpeg'}))}
  }
  const element=id=>{if(!nodes.has(id))nodes.set(id,new Node());return nodes.get(id)}
  const db={close(){},transaction(){
    const tx={objectStore(){return {
      put(value){const request={};queueMicrotask(()=>{
        if(quotaFailure){tx.error=new Error('QuotaExceededError');tx.onabort?.();return}
        records.set(value.id,structuredClone(value));request.result=value.id;tx.oncomplete?.()
      });return request},
      get(id){const request={};queueMicrotask(()=>{request.result=structuredClone(records.get(id));tx.oncomplete?.()});return request},
      getAll(){const request={};queueMicrotask(()=>{request.result=structuredClone([...records.values()]);tx.oncomplete?.()});return request},
      delete(id){const request={};queueMicrotask(()=>{records.delete(id);tx.oncomplete?.()});return request}
    }}};return tx
  }}
  const indexedDB={open(){const request={result:db};queueMicrotask(()=>request.onsuccess());return request}}
  class Image extends Node {constructor(){super();this.width=600;this.height=400}async decode(){}}
  const context={console,Promise,Set,Map,Date,Math,Blob,File,Image,AbortController,DOMException,
    setTimeout,clearTimeout,requestAnimationFrame:cb=>setTimeout(cb,0),crypto:{randomUUID:()=>`project-${records.size+1}`},
    URL:{createObjectURL:()=>`blob:${Math.random()}`,revokeObjectURL:url=>revoked.push(url)},indexedDB,
    document:{querySelectorAll:()=>[],createElement:()=>new Node()},element,window:{},
    photos:[],loading:false,exporting:false,projectName:'원래 작품',exampleProject:false,history:[['defaults']],position:0,
    preview:{width:1200,height:800},MAX_PHOTOS:500,decodeTimeout:100,
    PhotoEngine:{suggestions:()=>[]},
    releasePhoto:p=>revoked.push(p.url),showStatus:text=>{element('status').textContent=text},
    selectPhoto(){},showPhotos(){},refresh(){},showFolders(){},updateHistory(){},enterEditor(){},
    snapshot:()=>['color',true,'quiet','color','grid','3600,2400','작품 제목'],
    restore:state=>{restoreState=state},resetProjectSettings(){},
    withTimeout:async task=>task(),assertImport:run=>{if(run.controller.signal.aborted)throw new DOMException('cancelled','AbortError')},
    beginImport:()=>({controller:new AbortController(),loaded:[]}),finishImport(){},setImportProgress(){}
  }
  const sandbox=vm.createContext(context);vm.runInContext(source,sandbox)
  const photo=(name='one.jpg')=>({file:new File(['source'],name,{type:'image/jpeg',lastModified:1234}),
    previewBlob:new Blob(['preview'],{type:'image/jpeg'}),url:'blob:initial',img:{width:600,height:400},
    originalWidth:3000,originalHeight:2000,facesChecked:true,faces:[],whole:false,cropX:.7,cropY:.3,manualCrop:true,lead:true})
  return {context,element,records,photo,revoked,setQuotaFailure:()=>{quotaFailure=true},get restoreState(){return restoreState}}
}

test('project save retains original files, crop, representative, and settings for reopening',async()=>{
  const h=harness(),original=h.photo()
  h.context.photos.push(original)
  h.element('title').value='2026 여행'
  h.element('save-project').onclick()
  await h.element('confirm-save-project').onclick()
  assert.equal(h.records.size,1)
  const [record]=h.records.values()
  assert.equal(record.name,'2026 여행')
  assert.equal(await record.photos[0].file.text(),'source')
  assert.equal(record.photos[0].cropX,.7)
  assert.equal(record.photos[0].lead,true)
  h.context.photos.splice(0,1,h.photo('different.jpg'))
  await h.context.window.picollaWorkspace.openProject(record.id)
  assert.equal(h.context.photos.length,1)
  assert.equal(h.context.photos[0].file.name,'one.jpg')
  assert.equal(await h.context.photos[0].file.text(),'source')
  assert.equal(h.context.photos[0].cropX,.7)
  assert.deepEqual(h.restoreState,record.settings)
  assert.equal(h.context.projectName,'2026 여행')
})

test('storage quota failure leaves the prior saved record and active photos intact',async()=>{
  const h=harness();h.context.photos.push(h.photo());h.element('title').value='처음'
  h.element('save-project').onclick();await h.element('confirm-save-project').onclick()
  h.setQuotaFailure();h.element('title').value='변경'
  h.element('save-project').onclick();await h.element('confirm-save-project').onclick()
  assert.equal([...h.records.values()][0].name,'처음')
  assert.equal(h.context.photos.length,1)
  assert.match(h.element('project-save-note').textContent,/보관하지 못했/)
  assert.equal(h.element('confirm-save-project').disabled,false)
  assert.equal(h.element('save-project-dialog').open,true)
})

test('new-project reset does not delete saved work; an over-capacity saved record cannot replace active work',async()=>{
  const h=harness();h.context.photos.push(h.photo())
  h.element('save-project').onclick();await h.element('confirm-save-project').onclick()
  h.context.window.picollaWorkspace.newProject()
  assert.equal(h.records.size,1)
  const record=[...h.records.values()][0];record.photos=Array.from({length:501},()=>record.photos[0])
  h.records.set(record.id,record)
  const active=h.context.photos[0]
  await h.context.window.picollaWorkspace.openProject(record.id)
  assert.equal(h.context.photos[0],active)
  assert.match(h.element('projects-status').textContent,/열 수 없/)
})
