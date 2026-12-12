/* Regression checks for the photo-loss, sliver and empty-band bugs reported on
   2026-12-10 and 2026-12-11.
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
elements['feature-lead']={value:'on',checked:true}
elements.layout={value:'grid',options:modes.map(value=>({value,label:value,parentElement:{label:'test'}}))}
elements.preview={getContext:context}
const sandbox={PhotoEngine:require('../dist/photo-engine.js'),console,Date,Math,Map,Set,Uint8ClampedArray,Path2D:function(){return context()},
  document:{getElementById:id=>elements[id]||{},createElement:()=>({getContext:context})}}
vm.createContext(sandbox)
vm.runInContext(source+'\nthis.api={grid,justified,layout,specialLayouts,photoDateValue,drawAdaptiveFilm,heroGrid,uniformGrid,memoryWall};',sandbox)
const api=sandbox.api
const counts=[1,2,5,20,78,169,197,200,500]
const sizes=[[900,600],[600,900],[600,600],[1080,1920]]
const area=tiles=>tiles.reduce((sum,tile)=>sum+tile.w*tile.h,0)
const overlaps=(a,b)=>{
  const w=Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x)
  const h=Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y)
  return w>1e-6&&h>1e-6
}
let checked=0
for(const lead of [true,false]){
  elements['feature-lead'].checked=lead
  for(const count of counts)for(const [w,h]of sizes){
    const photos=Array.from({length:count},(_,i)=>({id:i,img:{width:[1500,750,1000,2400][i%4],height:[1000,1200,1000,1000][i%4]},file:{lastModified:Date.UTC(2025,Math.floor(i/8)%12,1)},exifDate:null}))
    for(const mode of modes){
      const tiles=api.specialLayouts[mode]?api.specialLayouts[mode](context(),w,h,photos,{title:'',subtitle:'',gap:8*Math.min(w,h)/1080,titlePlacement:'bottom'}):api.layout(photos,w,h,mode)
      const label=`${mode}: ${count} photos, ${w}×${h}${lead?' (lead hero)':''}`
      assert.equal(tiles.length,count,`${label}: photo lost`)
      assert.equal(new Set(tiles.map(t=>t.photo.id)).size,count,`${label}: duplicate/missing photo`)
      let minX=Infinity,minY=Infinity,maxX=0,maxY=0
      for(const t of tiles){
        assert([t.x,t.y,t.w,t.h].every(Number.isFinite),`${label}: non-finite coordinate`)
        assert(t.w>0&&t.h>0,`${label}: empty photo area`)
        const angle=t.angle||0,cx=t.x+t.w/2,cy=t.y+t.h/2
        const bw=Math.abs(t.w*Math.cos(angle))+Math.abs(t.h*Math.sin(angle))
        const bh=Math.abs(t.w*Math.sin(angle))+Math.abs(t.h*Math.cos(angle))
        // 사진 더미는 인화 사진을 캔버스 밖까지 겹쳐 놓고, 대각선 띠도 비스듬한 띠가
        // 가장자리를 넘어 그려진 뒤 잘린다 — 둘 다 그릴 때 캔버스로 잘라 낸다.
        if(mode==='stack')assert(Math.min(bw,bh)>Math.sqrt(w*h/count)*.3,`${label}: ruined pile card`)
        // 대각선 띠는 비스듬한 띠가 가장자리 밖까지 이어지므로 위치는 따로 재지 않는다.
        // 그리드는 줄 높이의 합만큼 캔버스가 늘어나므로 h보다 아래까지 내려갈 수 있다.
        else if(mode!=='diagonal'&&mode!=='grid')assert(cx-bw/2>=-0.01&&cy-bh/2>=-0.01&&cx+bw/2<=w+.01&&cy+bh/2<=h+.01,`${label}: photo extends outside export`)
        minX=Math.min(minX,t.x);minY=Math.min(minY,t.y);maxX=Math.max(maxX,t.x+t.w);maxY=Math.max(maxY,t.y+t.h)
      }
      // 사진 더미는 캔버스를 빽빽하게 덮어야 한다(겹침 때문에 넓이는 캔버스보다 크다).
      if(mode==='stack'&&count>=3){
        assert(area(tiles)/(w*h)>1.05,`${label}: pile leaves the canvas bare (${(area(tiles)/(w*h)).toFixed(3)})`)
        assert(minX<=.01&&minY<=.01&&maxX>=w-.01&&maxY>=h-.01,`${label}: pile leaves a bare edge`)
      }
      if(mode==='stack')for(const t of tiles)assert(Math.abs(t.w/t.h-t.photo.img.width/t.photo.img.height)<1e-6,`${label}: printed card is cropped`)
      // 행 맞춤·열 맞춤은 캔버스를 빈 띠 없이 꽉 채워야 한다.
      if(['rows','columns'].includes(mode)){
        assert(Math.abs(area(tiles)/(w*h)-1)<1e-6,`${label}: canvas not filled (${(area(tiles)/(w*h)).toFixed(3)})`)
        assert(minX<=.01&&minY<=.01&&maxX>=w-.01&&maxY>=h-.01,`${label}: band left at the edge`)
        for(let i=0;i<tiles.length;i+=Math.max(1,Math.floor(tiles.length/40)))for(let j=i+1;j<tiles.length;j+=Math.max(1,Math.floor(tiles.length/40)))
          assert(!overlaps(tiles[i],tiles[j]),`${label}: overlapping photos`)
      }
      // 셀 안에서 잘라 담으므로 비율 편차는 있지만, 원본을 세 배 이상 비틀어 담지는 않는다.
      if(['rows','columns'].includes(mode))
        for(const t of tiles)assert(Math.abs(Math.log((t.w/t.h)/(t.photo.img.width/t.photo.img.height)))<1.4,`${label}: extreme crop`)
      // 그리드(피카사 방식): 사진을 한 장도 자르지 않고 원래 비율 그대로 담고, 줄마다
      // 폭을 꼭 채운다. 캔버스 높이는 줄 높이의 합에 맞춰 자연스럽게 늘어난다.
      if(mode==='grid'){
        for(const t of tiles)assert(Math.abs(Math.log((t.w/t.h)/(t.photo.img.width/t.photo.img.height)))<1e-9,`${label}: grid cropped a photo`)
        const bands=new Map()
        for(const t of tiles){const key=t.y.toFixed(6);if(!bands.has(key))bands.set(key,[]);bands.get(key).push(t)}
        for(const list of bands.values()){
          list.sort((a,b)=>a.x-b.x)
          assert(Math.abs(list[0].x)<1e-6,`${label}: grid row does not start at the left edge`)
          assert(Math.abs(list[list.length-1].x+list[list.length-1].w-w)<1e-6,`${label}: grid row does not reach the right edge`)
          for(const t of list)assert(Math.abs(t.h-list[0].h)<1e-6,`${label}: grid row heights differ`)
        }
        for(let i=0;i<tiles.length;i++)for(let j=i+1;j<tiles.length;j++)assert(!overlaps(tiles[i],tiles[j]),`${label}: grid photos overlap`)
        assert(maxX>=w-.01,`${label}: grid does not reach the right edge`)
        assert(maxY>=-1e-6&&maxY<=Math.max(w,h)*3,`${label}: grid height is out of scale`)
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
}
// 대표 사진 크게: 정확히 2×2 셀을 차지하고, 남는 셀은 정수 배율(2×1)로 흡수한다.
for(const count of [5,6,12,20,37,100,101,200,499,500])for(const [w,h]of [[1200,800],[800,1200],[900,900]]){
  const photos=Array.from({length:count},(_,i)=>({id:i,img:{width:[1400,933,934][i%3],height:[933,1400,1400][i%3]}}))
  const tiles=api.heroGrid(photos,w,h)
  assert.equal(tiles.length,count,`heroGrid ${count}: photo lost`)
  assert(Math.abs(area(tiles)/(w*h)-1)<1e-6,`heroGrid ${count}: canvas not filled`)
  const hero=tiles.find(t=>t.photo.id===0)
  const others=tiles.filter(t=>t!==hero)
  const cellW=Math.min(...others.map(t=>t.w)), cellH=Math.min(...others.map(t=>t.h))
  assert(Math.abs(hero.w/cellW-2)<.02&&Math.abs(hero.h/cellH-2)<.02,`heroGrid ${count}: hero is not an exact 2×2 cell (${hero.w}×${hero.h} vs ${cellW}×${cellH})`)
  assert(Math.abs(hero.x)<.01&&Math.abs(hero.y)<.01,`heroGrid ${count}: hero is not at the corner`)
  for(let i=0;i<tiles.length;i++)for(let j=i+1;j<tiles.length;j++)assert(!overlaps(tiles[i],tiles[j]),`heroGrid ${count}: overlap`)
}
// 육각 벌집: 모든 칸이 같은 정육각형(폭 √3·r, 높이 2r)이고 서로 겹치지 않는다.
for(const count of [5,20,200])for(const [w,h]of [[1600,1200],[1080,1350],[900,900]]){
  const photos=Array.from({length:count},(_,i)=>({id:i,img:{width:1000,height:1000}}))
  const tiles=api.specialLayouts.honeycomb(context(),w,h,photos,{title:'',subtitle:'',gap:0,titlePlacement:'bottom'})
  assert.equal(tiles.length,count,`honeycomb ${count}: photo lost`)
  const widths=new Set(tiles.map(t=>t.w.toFixed(3))),heights=new Set(tiles.map(t=>t.h.toFixed(3)))
  assert.equal(widths.size,1,`honeycomb ${count}: hexagons are not the same width`)
  assert.equal(heights.size,1,`honeycomb ${count}: hexagons are not the same height`)
  const tile=tiles[0]
  assert(Math.abs(tile.w/tile.h-Math.sqrt(3)/2)<.01,`honeycomb ${count}: not a regular hexagon (${(tile.w/tile.h).toFixed(3)})`)
  // 정육각형 벌집에서 이웃한 두 중심의 거리는 정확히 한 폭(√3·r)이다.
  const centers=tiles.map(t=>({x:t.x+t.w/2,y:t.y+t.h/2}))
  let mind=Infinity
  for(let i=0;i<centers.length;i++)for(let j=i+1;j<centers.length;j++)
    mind=Math.min(mind,Math.hypot(centers[i].x-centers[j].x,centers[i].y-centers[j].y))
  assert(mind>tile.w*.999,`honeycomb ${count}: hexagons overlap (min center distance ${mind.toFixed(1)} < pitch ${tile.w.toFixed(1)})`)
}
// 마름모 격자: 모든 조각이 같은 마름모이고, 이웃과 변만 맞닿는다.
for(const count of [5,20,200]){
  const photos=Array.from({length:count},(_,i)=>({id:i,img:{width:1000,height:1000}}))
  const tiles=api.specialLayouts.diamond(context(),1600,1200,photos,{title:'',subtitle:'',gap:0,titlePlacement:'bottom'})
  assert.equal(tiles.length,count,`diamond ${count}: photo lost`)
  assert.equal(new Set(tiles.map(t=>t.w.toFixed(3))).size,1,`diamond ${count}: rhombi are not the same width`)
  assert.equal(new Set(tiles.map(t=>t.h.toFixed(3))).size,1,`diamond ${count}: rhombi are not the same height`)
  // 마름모가 변으로 맞닿는 이웃 중심 거리 = √((w/2)² + (h/2)²)
  const tile=tiles[0],reach=Math.hypot(tile.w/2,tile.h/2)
  const centers=tiles.map(t=>({x:t.x+t.w/2,y:t.y+t.h/2}))
  let mind=Infinity
  for(let i=0;i<centers.length;i++)for(let j=i+1;j<centers.length;j++)
    mind=Math.min(mind,Math.hypot(centers[i].x-centers[j].x,centers[i].y-centers[j].y))
  assert(mind>reach*.995,`diamond ${count}: rhombi overlap (min center distance ${mind.toFixed(1)} < ${reach.toFixed(1)})`)
}
assert.equal(api.photoDateValue({exifDate:'invalid',file:{lastModified:Date.UTC(2025,1,1)}}).source,'파일 날짜')
assert.equal(api.photoDateValue({file:{lastModified:0}}),null)
console.log(`PASS: ${checked} layout/count/size cases; all photos retained, finite positive geometry, export bounds, rows/columns fill the canvas with no bands or overlaps, grid keeps every photo at its own ratio with edge-to-edge rows and a natural height, hero grid is an exact 2×2 cell, no dense slivers, balanced final rows.`)
