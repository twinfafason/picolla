/* Geometry and lightweight photo signals. No network, identity recognition or photo deletion. */
;(function (root) {
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
  const ratio = photo => (photo.originalWidth || photo.img.width) / (photo.originalHeight || photo.img.height)

  // Choose complete, balanced rows, then fit every row to the entire rectangle.
  // Only the crop changes; no image is stretched and no trailing photo is dropped.
  function book(items, w, h) {
    if (!items.length || w <= 0 || h <= 0) return []
    const n = items.length
    const ratios = items.map(p => clamp(ratio(p), .55, 2.1))
    const ideal = Math.sqrt(n * h / w * (ratios.reduce((a,b)=>a+b,0) / n))
    let best
    for (let rows = Math.max(1, Math.floor(ideal)-3); rows <= Math.min(n, Math.ceil(ideal)+3); rows++) {
      const bands = [], base = Math.floor(n / rows), extra = n % rows
      let start = 0, naturalHeight = 0
      for (let row = 0; row < rows; row++) {
        const count = base + (row < extra ? 1 : 0)
        const sum = ratios.slice(start, start+count).reduce((a,b)=>a+b,0)
        const height = w / sum
        bands.push({start, count, sum, height})
        naturalHeight += height
        start += count
      }
      const scale = h / naturalHeight
      let score = 0, minArea = Infinity, maxArea = 0
      for (const band of bands) for (let i=band.start; i<band.start+band.count; i++) {
        const target = ratios[i] / scale
        const crop = Math.abs(Math.log(target / ratio(items[i])))
        const area = w * ratios[i] / band.sum * band.height * scale
        minArea = Math.min(minArea,area); maxArea = Math.max(maxArea,area)
        score += crop * crop
      }
      score = score/n + Math.log(maxArea/minArea)*.03
      if (!best || score < best.score) best = {bands, scale, score}
    }
    const tiles = []
    let y = 0
    best.bands.forEach((band, row) => {
      const height = row === best.bands.length-1 ? h-y : band.height*best.scale
      let x = 0
      for (let j=0; j<band.count; j++) {
        const i=band.start+j
        const width = j === band.count-1 ? w-x : w*ratios[i]/band.sum
        tiles.push({photo:items[i], x, y, w:width, h:height})
        x += width
      }
      y += height
    })
    return tiles
  }

  function featured(items, w, h, anchor = 'corner') {
    if (items.length < 5) return book(items,w,h)
    const share = Math.min(.24, 3.5/(items.length+2.5))
    const r = clamp(ratio(items[0]), .8, 1.8)
    const heroW = Math.min(w*.48, Math.sqrt(w*h*share*r))
    const heroH = Math.min(h*.55, heroW/r)
    const rest = items.slice(1)
    if(anchor === 'center') {
      const x=(w-heroW)/2,y=(h-heroH)/2
      const regions=[{x:0,y:0,w,h:y},{x:0,y:y+heroH,w,h:y},
        {x:0,y,w:x,h:heroH},{x:x+heroW,y,w:x,h:heroH}]
      const area=regions.reduce((s,r)=>s+r.w*r.h,0),left=rest.length-4
      const counts=regions.map(r=>1+Math.floor(left*r.w*r.h/area))
      for(let i=0,n=rest.length-counts.reduce((a,b)=>a+b,0);i<n;i++)counts[i%4]++
      let cursor=0
      return [{photo:items[0],x,y,w:heroW,h:heroH},...regions.flatMap((r,i)=>{
        const group=rest.slice(cursor,cursor+counts[i]);cursor+=counts[i]
        return book(group,r.w,r.h).map(t=>({...t,x:t.x+r.x,y:t.y+r.y}))
      })]
    }
    const right = {x:heroW,y:0,w:w-heroW,h:heroH}
    const bottom = {x:0,y:heroH,w,h:h-heroH}
    const count = clamp(Math.round(rest.length*right.w*right.h/(w*h-heroW*heroH)),1,rest.length-1)
    const tiles = [{photo:items[0],x:0,y:0,w:heroW,h:heroH},
      ...book(rest.slice(0,count),right.w,right.h).map(t=>({...t,x:t.x+right.x})),
      ...book(rest.slice(count),bottom.w,bottom.h).map(t=>({...t,y:t.y+bottom.y}))]
    // A mirrored composition is useful for the magazine variant, with identical bounds.
    return anchor === 'bottom' ? tiles.map(t=>({...t,x:w-t.x-t.w,y:h-t.y-t.h})) : tiles
  }

  function analyze(data, width, height) {
    const gray = new Float32Array(width*height)
    let red=0,green=0,blue=0,mean=0,squares=0,edges=0,sx=0,sy=0,energy=0
    for(let i=0;i<gray.length;i++) {
      const k=i*4, v=.299*data[k]+.587*data[k+1]+.114*data[k+2]
      gray[i]=v;mean+=v;squares+=v*v;red+=data[k];green+=data[k+1];blue+=data[k+2]
    }
    mean/=gray.length
    for(let y=1;y<height-1;y++) for(let x=1;x<width-1;x++) {
      const i=y*width+x, lap=4*gray[i]-gray[i-1]-gray[i+1]-gray[i-width]-gray[i+width]
      edges+=lap*lap
      const e=Math.abs(gray[i+1]-gray[i-1])+Math.abs(gray[i+width]-gray[i-width])
      energy+=e;sx+=e*x;sy+=e*y
    }
    const color=[red/gray.length,green/gray.length,blue/gray.length]
    const fingerprint=[]
    for(let y=0;y<8;y++) for(let x=0;x<8;x++) {
      const px=Math.min(width-1,Math.floor((x+.5)*width/8)),py=Math.min(height-1,Math.floor((y+.5)*height/8))
      fingerprint.push(Math.round(gray[py*width+px]))
    }
    return {color, mean, contrast:Math.sqrt(Math.max(0,squares/gray.length-mean*mean)),
      sharpness:edges/Math.max(1,(width-2)*(height-2)), fingerprint,
      focalX:energy?clamp(sx/energy/width,.25,.75):.5,
      focalY:energy?clamp(sy/energy/height,.25,.75):.5}
  }

  function suggestions(items) {
    const found=[]
    // Always keep the best member of a near-duplicate group; never remove a group entirely.
    const ranked=items.slice().sort((a,b)=>(b.analysis?.sharpness||0)-(a.analysis?.sharpness||0))
    const keep=[]
    for(const photo of ranked) {
      const a=photo.analysis
      if(!a) continue
      const match=keep.find(other=>{
        const b=other.analysis
        if(Math.abs(Math.log(ratio(photo)/ratio(other)))>.08 || a.contrast<8 || b.contrast<8) return false
        const color=a.color.reduce((s,c,i)=>s+(c-b.color[i])**2,0)/3
        const rms=a.fingerprint.reduce((s,c,i)=>s+(c-b.fingerprint[i])**2,0)/64
        return color<100 && rms<100
      })
      if(match) found.push({photo,match,kind:'similar',reason:'거의 같은 장면이 있어요. 함께 보고 고르세요.'})
      else {
        keep.push(photo)
        if(a.sharpness<10 && a.contrast>18 && a.mean>20 && a.mean<235)
          found.push({photo,kind:'soft',reason:'선명도가 낮아 보여요. 의도한 느낌인지 확인해 주세요.'})
      }
    }
    return found
  }

  function leadScore(photo) {
    const a=photo.analysis||{}, count=photo.faces?.length||0
    return (count>=3?300+Math.min(count,10)*5:count?100:0) +
      Math.min(20,Math.log1p(a.sharpness||0)*2) - Math.abs((a.mean??128)-128)/16
  }
  function arrange(items, mode='color') {
    if(mode==='input' || items.length<2) return items.slice()
    const lead=items.find(p=>p.lead) || items.reduce((a,b)=>leadScore(a)>=leadScore(b)?a:b)
    const rest=items.filter(p=>p!==lead)
    const hue=p=>{
      const [r,g,b]=p.analysis?.color||[128,128,128]
      return Math.atan2(Math.sqrt(3)*(g-b),2*r-g-b)
    }
    rest.sort((a,b)=>hue(a)-hue(b) || (a.analysis?.mean||0)-(b.analysis?.mean||0))
    return [lead,...rest]
  }

  // Crop positions are normalized to the *source* so preview and export agree.
  // Every cell is filled edge to edge: a photo is only drawn whole when the user
  // asked for it ("사진 전체 담기"), never automatically, because an automatic
  // letterbox leaves a band of background inside the collage. A detected group
  // narrows the crop window when it fits; when it cannot, the photo is still
  // cropped to cover the cell instead of shrinking away from its edges.
  function crop(photo,width,height) {
    const r=ratio(photo), target=width/height
    if(photo.whole) return {whole:true}
    const sw=Math.min(1,target/r), sh=Math.min(1,r/target)
    const faces=photo.faces||[]
    let fx=photo.cropX??photo.analysis?.focalX??.5, fy=photo.cropY??photo.analysis?.focalY??.5
    let x=(1-sw)*fx, y=(1-sh)*fy
    if(faces.length) {
      const left=clamp(Math.min(...faces.map(f=>f.x-f.w*.18)),0,1)
      const right=clamp(Math.max(...faces.map(f=>f.x+f.w*1.18)),0,1)
      const top=clamp(Math.min(...faces.map(f=>f.y-f.h*.45)),0,1)
      const bottom=clamp(Math.max(...faces.map(f=>f.y+f.h*1.3)),0,1)
      if(right-left<=sw && bottom-top<=sh) {
        x=clamp(x,Math.max(0,right-sw),Math.min(left,1-sw))
        y=clamp(y,Math.max(0,bottom-sh),Math.min(top,1-sh))
      }
    }
    return {whole:false,x,y,w:sw,h:sh}
  }
  const api={book,featured,analyze,suggestions,arrange,crop,leadScore}
  root.PhotoEngine=api
  if(typeof module!=='undefined') module.exports=api
})(typeof self!=='undefined'?self:globalThis)
