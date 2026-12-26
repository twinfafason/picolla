const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

// Exercise the shipped import/export functions with controllable file latency.
// Native iCloud download/UI is outside this VM; browser/device checks remain separate.
const source = fs.readFileSync(path.join(__dirname, '../dist/app.js'), 'utf8')
const block = source.slice(source.indexOf('const MAX_PHOTOS ='), source.indexOf('const tileGroups ='))

function harness({mobile = false, failEncoding = false, offscreen = false} = {}) {
  const nodes = new Map()
  const blobs = new Map()
  const revoked = new Set()
  const appended = []
  let blobID = 0
  let fetchCalls = 0
  let shareCalls = 0
  const sharedPayloads = []
  const rendered = []
  class Node {
    constructor(id = '') { this.id=id; this.value=''; this.files=[]; this.dataset={}; this.hidden=false; this.open=false; this.inert=false; this.disabled=false; this.handlers={}; this.classList={add(){},remove(){}} }
    addEventListener(type, handler) { (this.handlers[type] ||= []).push(handler) }
    dispatch(type, event={}) { for(const handler of this.handlers[type] || []) handler({target:this,preventDefault(){},...event}) }
    showModal() { this.open=true }
    close(value) { this.open=false; if(value!==undefined)this.returnValue=value; this.dispatch('close'); this.onclose?.() }
    focus() {}
    click() { this.clicked=true; return this.onclick?.() }
    append(node) { appended.push(node) }
    remove() { this.removed=true }
    removeAttribute(name) { delete this[name] }
    cloneNode() { const next=new Node(); next.onchange=this.onchange; next.webkitdirectory=this.webkitdirectory; return next }
  }
  const element = id => { if(!nodes.has(id)) nodes.set(id,new Node(id)); return nodes.get(id) }
  element('directory').webkitdirectory=true
  element('format').value='png'
  element('size').value='1800,1200'
  class Canvas extends Node {
    constructor(){super();this.width=1;this.height=1}
    getContext(){return {drawImage(){}}}
    toBlob(callback,type){
      const width=this.width,height=this.height
      setTimeout(()=>callback(failEncoding ? null : Object.assign(new Blob(['encoded'],{type}),{width,height})),0)
    }
  }
  class Image {
    constructor(){this._src='';this.width=0;this.height=0}
    set src(value){this._src=value}
    get src(){return this._src}
    async decode(){
      const item=blobs.get(this._src)
      if (!item) throw Error('Missing image')
      await new Promise(resolve=>setTimeout(resolve,item.decodeDelay || 0))
      if(item.decodeFail) throw Error('Bad image')
      this.naturalWidth=this.width=item.width || 1600
      this.naturalHeight=this.height=item.height || 900
    }
  }
  const bitmaps=[]
  class Offscreen extends Canvas {
    async convertToBlob({type}) { if(failEncoding)throw Error('encoding failed'); return new Blob(['encoded'],{type}) }
    transferToImageBitmap(){const bitmap={width:this.width,height:this.height,closed:false,close(){this.closed=true}};bitmaps.push(bitmap);return bitmap}
  }
  const context=vm.createContext({
    ...(offscreen?{OffscreenCanvas:Offscreen}:{}),
    console, DOMException, AbortController, Promise, Set, Map, Date, Math, Number, Array, Boolean, File, Blob, Image,
    setTimeout(callback,ms,...args){const t=setTimeout(callback,ms,...args);if(ms>10000)t.unref();return t},clearTimeout,setInterval,clearInterval,
    requestAnimationFrame: callback=>setTimeout(callback,0),
    URL:{createObjectURL(value){const key=`blob:test-${++blobID}`;blobs.set(key,value);return key},revokeObjectURL(value){revoked.add(value)}},
    document:{createElement:name=>name==='canvas' ? new Canvas() : new Node(),body:new Node('body'),querySelector:selector=>element(selector)},
    navigator:{canShare:()=>true,share:async(data)=>{shareCalls++;sharedPayloads.push(data)}},
    window:{matchMedia:()=>({matches:mobile}),addEventListener(){}},
    element, preview:{width:1200,height:800}, photos:[], loading:false, view:'welcome', exampleProject:false, projectName:'', selectedPhoto:undefined, lastRemoved:undefined, previewTiles:[],
    history:[['initial']],position:0,
    refresh(){}, hideLoupe(){},selectPhoto(){},restore(){},updateHistory(){},showPhotos(){},showFolders(){},commit(){},
    showStatus(text){element('status').textContent=text},
    enterEditor(){context.view='editor'}, compositionTitle:()=>'', canvasGeometry:()=>({w:1800,h:1200}), orderedPhotos:()=>context.photos, draw(canvas){rendered.push(context.photos.map(photo=>({img:photo.img,width:photo.img.width,height:photo.img.height})));canvas.width=1800;canvas.height=1200},
    readExifDate:async()=>null,
    isImage: file=>file.type?.startsWith('image/'),
    scanDroppedFolder:async function*(){},
    fetch:async()=>{fetchCalls++;return {ok:true,blob:async()=>new Blob(['sample'],{type:'image/jpeg'})}}
  })
  vm.runInContext(block,context)
  return {context,element,nodes,blobs,revoked,appended,rendered,bitmaps,sharedPayloads,eval:code=>vm.runInContext(code,context),get fetchCalls(){return fetchCalls},get shareCalls(){return shareCalls}}
}
const file = (name, extras={}) => Object.assign(new File(['original'],name,{type:'image/jpeg',lastModified:1}),{width:2400,height:1600,webkitRelativePath:'',...extras})
const tick = ms=>new Promise(resolve=>setTimeout(resolve,ms))

test('regular import replaces; append is explicit and deduplicates', async()=>{
  const h=harness()
  await h.context.addPhotos([file('2026-a.jpg'),file('2026-b.jpg')])
  const old=h.context.photos.map(p=>p.url)
  await h.context.addPhotos([file('2025-a.jpg')])
  assert.deepEqual(h.context.photos.map(p=>p.file.name),['2025-a.jpg'])
  assert.ok(old.every(url=>h.revoked.has(url)))
  await h.context.addPhotos([file('2025-a.jpg'),file('2025-b.jpg')],[],false,{mode:'append'})
  assert.deepEqual(h.context.photos.map(p=>p.file.name),['2025-a.jpg','2025-b.jpg'])
  assert.equal(h.context.loading,false)
  assert.equal(h.context.view,'editor')
  assert.ok(h.context.photos.every(p=>!p.whole))
})

test('failed replacement and encoder failure preserve previous project', async()=>{
  const h=harness()
  await h.context.addPhotos([file('good.jpg')])
  const original=h.context.photos[0]
  await h.context.addPhotos([file('broken.jpg',{decodeFail:true})])
  assert.equal(h.context.photos[0],original)
  assert.equal(h.revoked.has(original.url),false)
  assert.equal(h.context.loading,false)
  assert.equal(h.element('import-progress').open,false)
  assert.equal(h.element('import-result').hidden,false)
  const broken=harness({failEncoding:true})
  await broken.context.addPhotos([file('a.jpg')])
  assert.equal(broken.context.photos.length,0)
  assert.equal(broken.context.loading,false)
  assert.ok(broken.revoked.size>0)
})

test('cancelled work cannot leak into a subsequent replacement', async()=>{
  const h=harness()
  await h.context.addPhotos([file('original.jpg')])
  const original=h.context.photos[0]
  const slow=h.context.addPhotos([file('slow.jpg',{decodeDelay:60}),file('fast.jpg')])
  await tick(10)
  h.context.cancelImport()
  assert.equal(h.context.photos[0],original)
  await h.context.addPhotos([file('new.jpg')])
  await slow
  await tick(70)
  assert.deepEqual(h.context.photos.map(p=>p.file.name),['new.jpg'])
  assert.equal(h.context.loading,false)
  assert.equal(h.element('import-progress').open,false)
})

test('each native picker has its own identity; late cancelled change is ignored', async()=>{
  const h=harness()
  h.context.openImport('replace')
  h.element('choose-photos').onclick()
  const first=h.appended.at(-1)
  assert.equal(h.element('import-meter').value,undefined)
  h.context.cancelImport()
  h.context.openImport('replace')
  h.element('choose-photos').onclick()
  const second=h.appended.at(-1)
  assert.notEqual(first,second)
  first.files=[file('stale.jpg')]
  first.onchange({target:first})
  await tick(5)
  assert.equal(h.context.photos.length,0)
  second.files=[file('fresh.jpg')]
  second.onchange({target:second})
  await tick(30)
  assert.deepEqual(h.context.photos.map(p=>p.file.name),['fresh.jpg'])
  assert.ok(first.removed && second.removed)
})

test('all 78 selected files finish with accurate count and bounded decoded dimensions', async()=>{
  const h=harness({mobile:true})
  await h.context.addPhotos(Array.from({length:78},(_,i)=>file(`photo-${i}.jpg`)))
  assert.equal(h.context.photos.length,78)
  assert.equal(h.element('import-meter').max,78)
  assert.equal(h.element('import-meter').value,78)
  assert.ok(h.context.photos.every(p=>p.img.width<700 && Math.abs(p.img.width/p.img.height-1.5)<0.01))
  const pixels=h.context.photos.reduce((sum,p)=>sum+p.img.width*p.img.height,0)
  assert.ok(pixels<32*1024*1024)
})

test('homepage layout and demo never append sample photos to an existing project', async()=>{
  const h=harness()
  await h.context.addPhotos([file('mine.jpg')])
  await h.context.window.picollaStartWithLayout({mode:'rows'})
  await h.context.loadSamples()
  assert.equal(h.fetchCalls,0)
  assert.deepEqual(h.context.photos.map(p=>p.file.name),['mine.jpg'])
})

test('clearProject releases images and resets the entire project, not just settings', async()=>{
  const h=harness()
  await h.context.addPhotos([file('mine.jpg')])
  const url=h.context.photos[0].url
  h.context.clearProject()
  assert.equal(h.context.photos.length,0)
  assert.ok(h.revoked.has(url))
  assert.equal(h.context.projectName,'')
  assert.equal(h.context.view,'welcome')
  assert.equal(h.context.loading,false)
})

test('export prepares a file and waits for an explicit share or download action', async()=>{
  const h=harness()
  await h.context.addPhotos([file('mine.jpg')])
  await h.element('save').onclick()
  assert.equal(h.element('export-dialog').open,true)
  assert.match(h.element('download-export').download,/^picolla-\d{8}-\d{4}\.png$/)
  assert.match(h.element('export-filename').value,/^picolla-\d{8}-\d{4}$/)
  assert.equal(h.element('export-ext').textContent,'.png')
  assert.match(h.element('download-export').href,/^blob:/)
  assert.equal(h.shareCalls,0)
  assert.equal(h.element('share-export').hidden,false)
  await h.element('share-export').onclick()
  assert.equal(h.shareCalls,1)
  assert.equal(h.sharedPayloads[0].files[0].name, h.element('download-export').download)
  h.element('export-dialog').close()
})

test('custom export filename preserves format extension and flows to navigator.share', async()=>{
  const h=harness()
  h.element('format').value='jpeg'
  await h.context.addPhotos([file('mine.jpg')])
  await h.element('save').onclick()
  assert.match(h.element('download-export').download,/^picolla-\d{8}-\d{4}\.jpg$/)
  h.element('export-filename').value='제주:여행/2026.png'
  h.element('export-filename').dispatch('input')
  assert.equal(h.element('download-export').download,'제주-여행-2026.jpg')
  await h.element('share-export').onclick()
  assert.equal(h.shareCalls,1)
  assert.equal(h.sharedPayloads[0].files[0].name,'제주-여행-2026.jpg')
  // 파일만 넘긴다. title을 함께 넘기면 아이폰 공유 시트에서 '이미지 저장'이 빠질 수 있다.
  assert.equal(h.sharedPayloads[0].title,undefined)
  h.element('export-dialog').close()
})

test('folder count includes nested files only when requested, and replaces previous photos', async()=>{
  const h=harness()
  await h.context.addPhotos([file('old.jpg')])
  h.context.openImport('replace')
  h.element('choose-folder').onclick()
  const picker=h.appended.at(-1)
  picker.files=[file('direct.jpg',{webkitRelativePath:'2025/direct.jpg'}),file('nested.jpg',{webkitRelativePath:'2025/album/nested.jpg'})]
  picker.onchange({target:picker})
  assert.equal(h.element('folder-review').open,true)
  assert.match(h.element('confirm-folder').textContent,/총 2장/)
  h.element('include-nested').checked=false
  h.element('include-nested').onchange()
  assert.match(h.element('confirm-folder').textContent,/총 1장/)
  h.element('folder-review').close('import')
  await tick(30)
  assert.deepEqual(h.context.photos.map(p=>p.file.name),['direct.jpg'])
  assert.equal(h.context.loading,false)
})

test('unreadable folder ends loading and preserves the old project', async()=>{
  const h=harness()
  await h.context.addPhotos([file('old.jpg')])
  async function* scan(){throw Error('cloud directory unavailable')}
  await h.context.addPhotos([],[{name:'Unavailable',scan:scan()}])
  assert.deepEqual(h.context.photos.map(p=>p.file.name),['old.jpg'])
  assert.equal(h.context.loading,false)
  assert.equal(h.element('import-progress').open,false)
})

test('export resolution distinguishes whole-photo fit from cropped fill and merges repeated tiles',()=>{
  const h=harness()
  const photo={img:{width:300,height:200},whole:true}
  let requests=h.context.exportResolutionRequests([{photo,w:400,h:400}],400,400,400,400)
  assert.equal(requests[0].width,400)
  assert.equal(requests[0].height,267)
  photo.whole=false
  requests=h.context.exportResolutionRequests([{photo,w:400,h:400},{photo,w:100,h:100}],400,400,400,400)
  assert.equal(requests.length,1)
  assert.equal(requests[0].width,600)
  assert.equal(requests[0].height,400)
})

test('large export tile reopens original while small tiles retain previews; project images are restored',async()=>{
  const h=harness({mobile:true})
  await h.context.addPhotos(Array.from({length:78},(_,i)=>file(`photo-${i}.jpg`)))
  const lead=h.context.photos[0], small=h.context.photos[1]
  lead.whole=true
  const originalImage=lead.img, originalURL=lead.url
  const smallImage=small.img
  h.context.previewTiles=[{photo:lead,w:800,h:800},{photo:small,w:40,h:40}]
  await h.element('save').onclick()
  assert.equal(h.element('export-dialog').open,true)
  assert.ok(h.rendered.at(-1)[0].width>=1200 && h.rendered.at(-1)[0].width<=1203)
  assert.ok(h.rendered.at(-1)[0].height>=800 && h.rendered.at(-1)[0].height<=802)
  assert.equal(h.rendered.at(-1)[1].img,smallImage)
  assert.equal(lead.img,originalImage)
  assert.equal(lead.url,originalURL)
  assert.equal(h.revoked.has(originalURL),false)
  assert.equal(h.element('.desk').inert,false)
  assert.equal(h.element('library').inert,false)
  assert.equal(h.element('home').disabled,false)
  assert.equal(h.element('format').disabled,false)
  h.element('export-dialog').close()
})

test('export original failure releases all temporary images and never silently saves blurry previews',async()=>{
  const h=harness()
  await h.context.addPhotos([file('good.jpg'),file('unavailable.jpg')])
  const [a,b]=h.context.photos
  const originals=[a.img,b.img]
  // Simulate previews of a large imported set without waiting for unrelated photos.
  for(const photo of h.context.photos){photo.img.width=300;photo.img.height=200}
  b.file.decodeFail=true
  h.context.previewTiles=[{photo:a,w:700,h:800},{photo:b,w:500,h:800}]
  const before=new Set(h.blobs.keys())
  await h.element('save').onclick()
  assert.equal(h.element('export-dialog').open,false)
  assert.equal(h.rendered.length,0)
  assert.equal(a.img,originals[0])
  assert.equal(b.img,originals[1])
  const temporary=[...h.blobs.keys()].filter(url=>!before.has(url))
  assert.ok(temporary.length>=3)
  assert.ok(temporary.every(url=>h.revoked.has(url)))
  assert.equal(h.revoked.has(a.url),false)
  assert.equal(h.revoked.has(b.url),false)
  assert.equal(h.element('.desk').inert,false)
  assert.equal(h.element('home').disabled,false)
  assert.match(h.element('save-status').textContent,/준비하지 못했습니다/)
})

test('rendering failure restores live preview references and interaction after temporary swaps',async()=>{
  const h=harness()
  await h.context.addPhotos([file('original.jpg')])
  const photo=h.context.photos[0]
  photo.img.width=300;photo.img.height=200
  const original=photo.img, originalURL=photo.url
  h.context.previewTiles=[{photo,w:1000,h:800}]
  h.context.draw=()=>{assert.notEqual(photo.img,original);throw Error('Renderer failed')}
  const before=new Set(h.blobs.keys())
  await h.element('save').onclick()
  assert.equal(photo.img,original)
  assert.equal(photo.url,originalURL)
  assert.equal(h.revoked.has(originalURL),false)
  assert.ok([...h.blobs.keys()].filter(url=>!before.has(url)).every(url=>h.revoked.has(url)))
  assert.equal(h.element('export-dialog').open,false)
  assert.equal(h.element('.desk').inert,false)
  assert.equal(h.element('library').inert,false)
  assert.equal(h.element('format').disabled,false)
})

test('501-photo replacement is refused before decoding and preserves the existing project',async()=>{
  const h=harness()
  await h.context.addPhotos([file('keep.jpg')])
  const original=h.context.photos[0],before=h.blobs.size
  await h.context.addPhotos(Array.from({length:501},(_,i)=>file(`new-${i}.jpg`)))
  assert.equal(h.context.photos.length,1)
  assert.equal(h.context.photos[0],original)
  assert.equal(h.blobs.size,before)
  assert.match(h.element('import-result').textContent,/최대 500장/)
  assert.equal(h.context.loading,false)
})

test('500 is allowed; overflow append is atomic and a repeated file does not consume capacity',async()=>{
  const h=harness({mobile:true})
  const files=Array.from({length:500},(_,i)=>file(`photo-${i}.jpg`))
  await h.context.addPhotos(files)
  assert.equal(h.context.photos.length,500)
  const before=h.context.photos.slice()
  await h.context.addPhotos([file('extra.jpg')],[],false,{mode:'append'})
  assert.deepEqual(h.context.photos,before)
  assert.match(h.element('import-result').textContent,/0장까지/)
  await h.context.addPhotos([files[0]],[],false,{mode:'append'})
  assert.deepEqual(h.context.photos,before)
  assert.match(h.element('import-result').textContent,/이미 들어 있어/)
})


test('accelerated previews release bitmap memory on replacement and reset', async()=>{
  const h=harness({offscreen:true})
  await h.context.addPhotos([file('first.jpg')])
  const first=h.context.photos[0].img
  assert.equal(first.closed,false)
  assert.equal(h.context.photos[0].previewBlob.type,'image/jpeg')
  await h.context.addPhotos([file('second.jpg')])
  assert.equal(first.closed,true)
  assert.equal(h.context.photos[0].img.closed,false)
  h.context.clearProject()
  assert.ok(h.bitmaps.every(bitmap=>bitmap.closed))
})
