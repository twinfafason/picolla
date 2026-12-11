const test=require('node:test')
const assert=require('node:assert/strict')
const vm=require('node:vm')
const fs=require('node:fs')
const path=require('node:path')
const source=fs.readFileSync(path.join(__dirname,'../dist/workspace.js'),'utf8')

// DOM/worker doubles exercise the review workspace: face checking, suggestion
// counts, excluding and restoring photos. Real MediaPipe execution needs browser QA.
function harness(overrides={}){
  const nodes=new Map(),terminated=[]
  class Node{
    constructor(){this.textContent='';this.value='';this.hidden=false;this.disabled=false;this.checked=false;this.dataset={};this.children=[];this.handlers={}}
    append(...nodes){this.children.push(...nodes)}
    replaceChildren(){this.children=[]}
    addEventListener(event,fn){(this.handlers[event]||=[]).push(fn)}
    setAttribute(){}removeAttribute(){}
    showModal(){this.open=true}
    close(){this.open=false;(this.handlers.close||[]).forEach(fn=>fn())}
  }
  const element=id=>{if(!nodes.has(id))nodes.set(id,new Node());return nodes.get(id)}
  class Image extends Node{constructor(){super();this.src='';this.alt=''}}
  class Worker{
    constructor(url){this.url=url;this.terminated=false}
    postMessage({id}){
      queueMicrotask(()=>{
        if(overrides.fail){this.onerror?.(new Error('worker failed'));return}
        this.onmessage?.({data:{id,faces:[{x:.5,y:.4,w:.12,h:.14}]}})
      })
    }
    terminate(){this.terminated=true;terminated.push(this)}
  }
  const context={console,Promise,Set,Map,Date,Math,Blob,File,Image,Worker,Array,Object,
    setTimeout,clearTimeout,queueMicrotask,requestAnimationFrame:cb=>setTimeout(cb,0),
    createImageBitmap:async()=>({close(){}}),
    URL:{createObjectURL:()=>'blob:review',revokeObjectURL(){}},
    document:{querySelectorAll:()=>[],createElement:()=>new Node()},
    element,window:{},photos:[],loading:false,exporting:false,MAX_PHOTOS:500,
    PhotoEngine:{suggestions:photos=>overrides.suggestions?overrides.suggestions(photos):[]},
    releasePhoto(){},showStatus:text=>{element('status').textContent=text},
    selectPhoto(){},showPhotos(){},refresh(){},commit(){},revealCanvas(){}
  }
  vm.createContext(context);vm.runInContext(source,context)
  return {context,element,terminated}
}
const photo=(name='one.jpg')=>({file:{name},url:`blob:${name}`,img:{width:600,height:400},facesChecked:false,faces:[],lead:false})

test('analyze records face positions once per photo and reports completion',async()=>{
  const h=harness()
  h.context.photos.push(photo(),photo('two.jpg'))
  await h.context.window.picollaWorkspace.analyze()
  assert.equal(h.context.photos.filter(p=>p.facesChecked).length,2)
  assert.equal(h.context.photos[0].faces.length,1)
  assert.match(h.element('photo-review-status').textContent,/완료/)
  assert.equal(h.terminated.length>0,true)
  await h.context.window.picollaWorkspace.analyze()
  assert.equal(h.context.photos.filter(p=>p.facesChecked).length,2)
})

test('a failed face check keeps the review usable and explains the fallback',async()=>{
  const h=harness({fail:true})
  h.context.photos.push(photo())
  await h.context.window.picollaWorkspace.analyze()
  assert.equal(h.context.photos[0].facesChecked,false)
  assert.match(h.element('photo-review-status').textContent,/못했어요/)
  assert.equal(h.element('review-photos').disabled,false)
})

test('updateReview reports the suggestion count and disables itself without photos',()=>{
  const h=harness({suggestions:photos=>photos.slice(0,2).map(photo=>({photo,kind:'similar',reason:'비슷한 사진'}))})
  h.context.photos.push(photo(),photo('two.jpg'),photo('three.jpg'))
  h.context.window.picollaWorkspace.updateReview()
  assert.equal(h.element('review-photos').textContent,'사진 살펴보기 · 추천 2장')
  h.context.photos.length=0
  h.context.window.picollaWorkspace.updateReview()
  assert.equal(h.element('review-photos').textContent,'사진 살펴보기')
  assert.equal(h.element('review-photos').disabled,true)
})

test('excluding a suggested photo and restoring it keeps the original files',async()=>{
  const h=harness({suggestions:photos=>photos.length>1?[{photo:photos[1],kind:'similar',reason:'비슷한 사진'}]:[]})
  const first=photo(),second=photo('two.jpg')
  first.facesChecked=second.facesChecked=true;first.faces=[];second.faces=[]
  h.context.photos.push(first,second)
  h.element('review-photos').onclick()
  assert.equal(h.element('apply-review').disabled,false)
  h.element('apply-review').onclick()
  assert.equal(h.context.photos.length,1)
  assert.equal(h.context.photos[0],first)
  assert.equal(h.element('restore-reviewed').hidden,false)
  h.element('restore-reviewed').onclick()
  assert.equal(h.context.photos.length,2)
  assert.equal(h.element('restore-reviewed').hidden,true)
})

test('newProject stops a running face check and clears the review state',async()=>{
  const h=harness({suggestions:photos=>photos.map(photo=>({photo,kind:'similar',reason:'비슷한 사진'}))})
  h.context.photos.push(photo())
  h.context.window.picollaWorkspace.updateReview()
  assert.match(h.element('review-photos').textContent,/추천 1장/)
  h.element('restore-reviewed').hidden=false
  const running=h.context.window.picollaWorkspace.analyze()
  h.context.window.picollaWorkspace.newProject()
  await running
  assert.equal(h.context.photos[0].facesChecked,false)
  assert.equal(h.element('restore-reviewed').hidden,true)
  assert.doesNotMatch(h.element('photo-review-status').textContent,/완료/)
})

test('the workspace keeps no local project archive',()=>{
  const h=harness()
  assert.deepEqual(Object.keys(h.context.window.picollaWorkspace).sort(),['analyze','newProject','stopAnalysis','updateReview'])
  assert.equal(h.context.indexedDB,undefined)
  assert.doesNotMatch(source,/indexedDB|picolla-projects|openProject|showProjects/)
})
