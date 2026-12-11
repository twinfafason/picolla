/* Regression checks for the photo-loss and sliver bugs reported on 2026-12-10.
   Run: node web/tests/layout-geometry.test.cjs
   The canvas mock checks geometry only. Actual font/shape rasterization and
   visual quality must also be reviewed in the browser. */
const fs = require('node:fs')
const vm = require('node:vm')
const assert = require('node:assert/strict')
const source = fs.readFileSync(require('node:path').join(__dirname,'../dist/app.js'),'utf8').split('function refresh()')[0]
const html = fs.readFileSync(require('node:path').join(__dirname,'../dist/index.html'),'utf8')
const modes = [...html.match(/<select id="layout"[\s\S]*?<\/select>/)[0].matchAll(/<option value="([^"]+)"/g)].map(m=>m[1])
function context() {
  return new Proxy({
    measureText: t=>({width:String(t).length*12,actualBoundingBoxAscent:12,actualBoundingBoxDescent:3}),
    createLinearGradient:()=>({addColorStop(){}}),createRadialGradient:()=>({addColorStop(){}}),
    createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),
    getImageData:(x,y,w,h)=>({data:new Uint8ClampedArray(w*h*4).fill(255)}),
    createPattern:()=>({}),imageSmoothingQuality:'high'
  },{get(o,k){return k in o?o[k]:()=>{}}})
}
const values={filter:'none',color:'#29292c',shape:'circle',letter:'PICOLLA',gap:'8',size:'1800,1200',format:'png','title-placement':'bottom',title:'',subtitle:''}
const elements = Object.fromEntries(Object.entries(values).map(([id,value])=>[id,{value,checked:false}]))
elements.layout={value:'grid',options:modes.map(value=>({value,label:value,parentElement:{label:'test'}}))}
elements.preview={getContext:context}
const sandbox={PhotoEngine:require('../dist/photo-engine.js'),console,Date,Math,Map,Set,Uint8ClampedArray,Path2D:function(){return context()},
  document:{getElementById:id=>elements[id]||{},createElement:()=>({getContext:context})}}
vm.createContext(sandbox)
vm.runInContext(source+'\nthis.api={grid,justified,layout,specialLayouts,photoDateValue,drawAdaptiveFilm};',sandbox)
const api=sandbox.api
const counts=[1,2,5,20,78,169,197,200,500]
const sizes=[[900,600],[600,900],[600,600],[1080,1920]]
let checked=0
for(const count of counts)for(const [w,h]of sizes){
  const photos=Array.from({length:count},(_,i)=>({id:i,whole:true,img:{width:[1500,750,1000,2400][i%4],height:[1000,1200,1000,1000][i%4]},file:{lastModified:Date.UTC(2025,Math.floor(i/8)%12,1)},exifDate:null}))
  for(const mode of modes){
    const tiles=api.specialLayouts[mode]?api.specialLayouts[mode](context(),w,h,photos,{title:'',subtitle:'',gap:8*Math.min(w,h)/1080,titlePlacement:'bottom'}):api.layout(photos,w,h,mode)
    const label=`${mode}: ${count} photos, ${w}×${h}`
    assert.equal(tiles.length,count,`${label}: photo lost`)
    assert.equal(new Set(tiles.map(t=>t.photo.id)).size,count,`${label}: duplicate/missing photo`)
    for(const t of tiles){
      assert([t.x,t.y,t.w,t.h].every(Number.isFinite),`${label}: non-finite coordinate`)
      assert(t.w>0&&t.h>0,`${label}: empty photo area`)
      const angle=t.angle||0,cx=t.x+t.w/2,cy=t.y+t.h/2
      const bw=Math.abs(t.w*Math.cos(angle))+Math.abs(t.h*Math.sin(angle))
      const bh=Math.abs(t.w*Math.sin(angle))+Math.abs(t.h*Math.cos(angle))
      assert(cx-bw/2>=-0.01&&cy-bh/2>=-0.01&&cx+bw/2<=w+.01&&cy+bh/2<=h+.01,`${label}: photo extends outside export`)
      if(['rows','columns'].includes(mode))assert(Math.abs(t.w/t.h-t.photo.img.width/t.photo.img.height)<1e-7,`${label}: source aspect ratio changed`)
    }
    if(['filmstrip','contactsheet','frontpage','frame-gallery','frame-gold','frame-walnut','timeline'].includes(mode)&&count>=78){
      assert(Math.min(...tiles.map(t=>Math.min(t.w,t.h)))>Math.min(w,h)*.008,`${label}: microscopic sliver`)
    }
    checked++
  }
  const rows=api.grid(photos,0,0,w,h)
  const rowCounts=new Map()
  rows.forEach(t=>rowCounts.set(t.y,(rowCounts.get(t.y)||0)+1))
  assert(Math.max(...rowCounts.values())-Math.min(...rowCounts.values())<=1,'orphan last row')
}
assert.equal(api.photoDateValue({exifDate:'invalid',file:{lastModified:Date.UTC(2025,1,1)}}).source,'파일 날짜')
assert.equal(api.photoDateValue({file:{lastModified:0}}),null)
console.log(`PASS: ${checked} layout/count/size cases; all photos retained, finite positive geometry, export bounds, basic aspect ratios, no dense slivers, balanced final rows.`)
