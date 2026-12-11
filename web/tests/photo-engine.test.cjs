const test=require('node:test')
const assert=require('node:assert/strict')
const engine=require('../dist/photo-engine.js')
const photo=(id,ratio=1.5,extra={})=>({id,img:{width:ratio*1000,height:1000},...extra})

test('all counts from 1 to 500 completely fill each output without lost photos or overflow',()=>{
  for(let n=1;n<=500;n++) for(const [w,h] of [[1200,800],[800,1200],[900,900]]) {
    const items=Array.from({length:n},(_,i)=>photo(i,[1.5,.625,1,2.4,.35,4][i%6]))
    for(const variant of ['book','corner','center','bottom']) {
      const tiles=variant==='book'?engine.book(items,w,h):engine.featured(items,w,h,variant)
      assert.equal(tiles.length,n)
      assert.equal(new Set(tiles.map(t=>t.photo)).size,n)
      assert.ok(Math.abs(tiles.reduce((sum,t)=>sum+t.w*t.h,0)-w*h)<.01)
      for(const t of tiles) {
        assert.ok([t.x,t.y,t.w,t.h].every(Number.isFinite))
        assert.ok(t.w>0&&t.h>0&&t.x>=-1e-6&&t.y>=-1e-6&&t.x+t.w<=w+1e-6&&t.y+t.h<=h+1e-6)
      }
      if(variant!=='book'&&n>=5)assert.ok(tiles[0].w*tiles[0].h/(w*h)<=.241)
      if([5,20,200,500].includes(n)) for(let i=0;i<tiles.length;i++) for(let j=i+1;j<tiles.length;j++) {
        const a=tiles[i],b=tiles[j]
        const overlapX=Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x)
        const overlapY=Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y)
        assert.ok(overlapX<=1e-6||overlapY<=1e-6,`${variant} ${n}: overlapping photos`)
      }
    }
  }
})

test('original aspect ratio makes preview and high-resolution export geometry identical',()=>{
  const items=Array.from({length:78},(_,i)=>photo(i,1,{originalWidth:4032,originalHeight:3024}))
  const before=engine.book(items,1200,800).map(({photo,...t})=>t)
  items.forEach((p,i)=>{p.img={width:i?363:1200,height:i?272:900}})
  assert.deepEqual(engine.book(items,1200,800).map(({photo,...t})=>t),before)
})

test('crop keeps a detected group inside the cell when it fits, and fills the cell when it cannot',()=>{
  const group=photo('group',1.5,{faces:[{x:.01,y:.2,w:.12,h:.2},{x:.86,y:.22,w:.12,h:.2}]})
  assert.equal(engine.crop(group,600,900).whole,false)
  const person=photo('person',1.5,{faces:[{x:.74,y:.18,w:.12,h:.2}]})
  const crop=engine.crop(person,900,900)
  assert.equal(crop.whole,false)
  assert.ok(crop.x<=.74&&crop.x+crop.w>=.86&&crop.y<=.18&&crop.y+crop.h>=.38)
  assert.equal(engine.crop({...person,whole:true},900,900).whole,true)
  // 사진을 통째로 넣어 여백을 만드는 것은 사용자가 '사진 전체 담기'를 골랐을 때뿐이다.
  assert.equal(engine.crop(photo('wide',4),800,800).whole,false)
  assert.equal(engine.crop(photo('tall',.25),800,800).whole,false)
})

function pixels(kind) {
  const data=new Uint8ClampedArray(64*64*4)
  for(let y=0;y<64;y++)for(let x=0;x<64;x++) {
    const v=kind==='flat'?128:kind==='soft'?128+60*Math.sin(x/20):((x+y)%2?225:25)
    const k=(y*64+x)*4;data[k]=data[k+1]=data[k+2]=v;data[k+3]=255
  }
  return data
}
test('softness is a review suggestion, flat content is not declared meaningless',()=>{
  const soft=photo('soft',1.5,{analysis:engine.analyze(pixels('soft'),64,64)})
  const flat=photo('flat',1.5,{analysis:engine.analyze(pixels('flat'),64,64)})
  const sharp=photo('sharp',1.5,{analysis:engine.analyze(pixels('sharp'),64,64)})
  assert.deepEqual(engine.suggestions([soft,flat,sharp]).map(s=>s.photo.id),['soft'])
  assert.equal(engine.suggestions([flat])[0],undefined)
})

test('near-duplicate suggestion keeps the sharper reference and leaves input unchanged',()=>{
  const analysis=engine.analyze(pixels('sharp'),64,64)
  const sharp=photo('sharp',1.5,{analysis}),soft=photo('similar',1.5,{analysis:{...analysis,sharpness:20}})
  const items=[soft,sharp],result=engine.suggestions(items)
  assert.equal(result.length,1);assert.equal(result[0].photo,soft);assert.equal(result[0].match,sharp)
  assert.deepEqual(items,[soft,sharp])
})

test('group cues rank ahead of sharpness; the user-selected representative always wins',()=>{
  const scene=photo('scene',1.5,{analysis:{sharpness:40000,mean:128,color:[255,150,0]}})
  const group=photo('group',1.5,{faces:[{},{},{}],analysis:{sharpness:30,mean:120,color:[0,140,255]}})
  const personal=photo('personal',1.5,{lead:true,analysis:{sharpness:10,color:[0,180,0]}})
  assert.equal(engine.arrange([scene,group])[0],group)
  assert.equal(engine.arrange([scene,group,personal])[0],personal)
  assert.deepEqual(engine.arrange([scene,group,personal],'input'),[scene,group,personal])
})
