const element = id => document.getElementById(id)
const photos = []
let backgroundMode = 'color'
const preview = element('preview')
let loading = false
let view = 'welcome'
let projectName = ''
let exampleProject = false
let selectedPhoto
let lastRemoved
let previewTiles = []
let proofIndex = 0
let statusTimer = 0
const compositions = [
  {mode: 'mosaic', name: '한 장을 크게', note: '첫 사진을 중심에 놓는 구도'},
  {mode: 'rows', name: '나란히', note: '사진 비율을 살려 줄을 맞춘 구도'},
  {mode: 'magazine', name: '사진과 제목', note: '가로로 펼친 사진 아래에 제목을 담는 구도'},
  {mode: 'photomosaic', name: '사진 모자이크', note: '작은 사진 수백 장으로 한 장을 다시 그리는 구도'},
  {mode: 'exhibition', name: '전시 포스터', note: '여백과 캡션을 갖춘 액자 구도'},
  {mode: 'contactsheet', name: '35mm 필름 시트', note: '퍼포레이션과 프레임 번호가 찍히는 구도'}
]

function showStatus(text) {
  const status = element('status')
  status.textContent = text
  clearTimeout(statusTimer)
  statusTimer = 0
  if (loading) return
  statusTimer = setTimeout(() => { status.textContent = ''; statusTimer = 0 }, 4000)
}

function grid(items, x, y, w, h, columns = Math.ceil(Math.sqrt(items.length * w / h)), gap = 0) {
  if (!items.length) return []
  columns = Math.max(1, Math.min(columns, items.length))
  const rows = Math.ceil(items.length / columns)
  const height = h / rows
  return items.map((photo, index) => {
    const row = Math.floor(index / columns)
    const width = w / Math.min(columns, items.length - row * columns)
    return { photo, x: x + index % columns * width + gap, y: y + row * height + gap,
      w: Math.max(1, width - 2 * gap), h: Math.max(1, height - 2 * gap) }
  })
}

// Large folders use a filled modular grid: square, portrait, landscape and
// occasional larger tiles. Every photo occupies whole cells, so no thin tail remains.
function modularGrid(items, w, h) {
  if (!items.length) return []
  let blocksHigh = Math.max(1, Math.round(Math.sqrt(items.length * h / (3 * w))))
  let blocksWide = Math.max(1, Math.round(items.length / (3 * blocksHigh)))
  while (4 * blocksWide * blocksHigh < items.length) blocksWide++
  while (2 * blocksWide * blocksHigh > items.length && blocksWide > 1) blocksWide--
  while (2 * blocksWide * blocksHigh > items.length && blocksHigh > 1) blocksHigh--
  const blocks = blocksWide * blocksHigh
  const counts = Array(blocks).fill(3)
  const order = Array.from({length: blocks}, (_, index) => index)
    .sort((a, b) => (Math.imul(a + 1, 2654435761) >>> 0) - (Math.imul(b + 1, 2654435761) >>> 0))
  const difference = items.length - 3 * blocks
  for (let index = 0; index < Math.abs(difference); index++) counts[order[index]] = difference > 0 ? 4 : 2
  const flexible = order.filter(index => counts[index] === 3)
  const largeTiles = Math.min(Math.round(blocks * .08), Math.floor(flexible.length / 3))
  for (let index = 0; index < largeTiles; index++) {
    counts[flexible[index * 3]] = 1
    counts[flexible[index * 3 + 1]] = 4
    counts[flexible[index * 3 + 2]] = 4
  }
  const cellW = w / (blocksWide * 2)
  const cellH = h / (blocksHigh * 2)
  const result = []
  let photoIndex = 0
  const add = (x, y, width, height) => {
    result.push({photo: items[photoIndex++], x, y, w: width, h: height})
  }
  for (let row = 0; row < blocksHigh; row++) for (let col = 0; col < blocksWide; col++) {
    const x = col * cellW * 2
    const y = row * cellH * 2
    const variant = (row * 7 + col * 11) % 4
    switch (counts[row * blocksWide + col]) {
      case 1:
        add(x, y, cellW * 2, cellH * 2)
        break
      case 2:
        if (variant % 2) {
          add(x, y, cellW * 2, cellH)
          add(x, y + cellH, cellW * 2, cellH)
        } else {
          add(x, y, cellW, cellH * 2)
          add(x + cellW, y, cellW, cellH * 2)
        }
        break
      case 3:
        if (variant === 0) {
          add(x, y, cellW * 2, cellH)
          add(x, y + cellH, cellW, cellH)
          add(x + cellW, y + cellH, cellW, cellH)
        } else if (variant === 1) {
          add(x, y, cellW, cellH)
          add(x + cellW, y, cellW, cellH)
          add(x, y + cellH, cellW * 2, cellH)
        } else if (variant === 2) {
          add(x, y, cellW, cellH * 2)
          add(x + cellW, y, cellW, cellH)
          add(x + cellW, y + cellH, cellW, cellH)
        } else {
          add(x, y, cellW, cellH)
          add(x, y + cellH, cellW, cellH)
          add(x + cellW, y, cellW, cellH * 2)
        }
        break
      default:
        add(x, y, cellW, cellH)
        add(x + cellW, y, cellW, cellH)
        add(x, y + cellH, cellW, cellH)
        add(x + cellW, y + cellH, cellW, cellH)
    }
  }
  return result
}

function justified(items, w, h, vertical) {
  const groups = Math.max(1, Math.round(Math.sqrt(items.length * (vertical ? w / h : h / w))))
  const perGroup = Math.ceil(items.length / groups)
  const groupCount = Math.ceil(items.length / perGroup)
  const cross = (vertical ? w : h) / groupCount
  const result = []
  for (let start = 0; start < items.length; start += perGroup) {
    const group = items.slice(start, start + perGroup)
    const ratios = group.map(({ img }) => vertical ? img.height / img.width : img.width / img.height)
    const total = ratios.reduce((sum, ratio) => sum + ratio, 0)
    let offset = 0
    group.forEach((photo, index) => {
      const length = (vertical ? h : w) * ratios[index] / total
      const band = start / perGroup * cross
      result.push(vertical ? { photo, x: band, y: offset, w: cross, h: length }
        : { photo, x: offset, y: band, w: length, h: cross })
      offset += length
    })
  }
  return result
}

function layout(items, w, h, mode) {
  if (items.length === 1 && mode !== 'shape' && mode !== 'wall') return grid(items, 0, 0, w, h)
  const [photo, ...rest] = items
  const inset = Math.min(w, h) * .035
  switch (mode) {
    case 'grid': return items.length >= 100 ? modularGrid(items, w, h) : grid(items, 0, 0, w, h)
    case 'rows': return justified(items, w, h, false)
    case 'columns': return justified(items, w, h, true)
    case 'wall': return grid(items, inset, inset, w - 2 * inset, h - 2 * inset, undefined, inset / 2)
    case 'stack': return grid(items, inset * 2, inset * 2, w - 4 * inset, h - 4 * inset)
      .map((tile, index) => ({ ...tile, angle: index % 2 ? .09 : -.09 }))
    case 'magazine': return [{ photo, x: 0, y: 0, w, h: h * .62 }, ...grid(rest, 0, h * .62, w, h * .38)]
    case 'focus': return [...grid(rest, 0, 0, w, h),
      { photo, x: w * .2, y: h * .2, w: w * .6, h: h * .6, frame: true }]
    case 'mosaic': return [{ photo, x: 0, y: 0, w: w * .57, h },
      ...grid(rest, w * .57, 0, w * .43, h)]
    default: return grid(items, 0, 0, w, h)
  }
}

function paintCover(ctx, photo, x, y, width, height, filter) {
  const { img } = photo
  if (!img || !img.width) return
  const smooth = ctx.imageSmoothingQuality
  ctx.imageSmoothingQuality = 'high'
  if (filter) ctx.filter = filter
  if (photo.whole) {
    const factor = Math.min(width / img.width, height / img.height)
    const dw = img.width * factor
    const dh = img.height * factor
    ctx.drawImage(img, x + (width - dw) / 2, y + (height - dh) / 2, dw, dh)
  } else {
    const fit = Math.max(width / img.width, height / img.height)
    const sw = width / fit
    const sh = height / fit
    ctx.drawImage(img, (img.width - sw) * (photo.cropX ?? .5), (img.height - sh) * (photo.cropY ?? .5),
      sw, sh, x, y, width, height)
  }
  ctx.filter = 'none'
  ctx.imageSmoothingQuality = smooth
}

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.max(0, Math.min(r, Math.min(w, h) / 2))
  ctx.beginPath()
  if (ctx.roundRect) { ctx.roundRect(x, y, w, h, radius); return }
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}

const serifStack = '"Noto Serif KR","Playfair Display","AppleMyungjo",Batang,Georgia,serif'
const monoStack = 'ui-monospace,"SF Mono",Menlo,monospace'

function balancedColumns(count, w, h) {
  const target = Math.max(1, Math.round(Math.sqrt(count * w / h)))
  let best = target
  let bestScore = Infinity
  for (let column = Math.max(1, target - 2); column <= Math.min(count, target + 2); column++) {
    const rows = Math.ceil(count / column)
    const score = Math.abs(column - target) * 1.4 + (rows * column - count) * 2.2
    if (score < bestScore) { bestScore = score; best = column }
  }
  return best
}

/* ── 전시 포스터 · 파스파르투 액자 ── */
function drawExhibition(ctx, w, h, ordered, source) {
  const unit = Math.min(w, h)
  const mat = Math.round(unit * .105)
  const foot = Math.round(unit * .175)
  const win = { x: mat, y: mat, w: w - mat * 2, h: h - mat - foot }
  ctx.save()
  ctx.fillStyle = '#F7F3EA'
  ctx.fillRect(0, 0, w, h)
  const wash = ctx.createLinearGradient(0, 0, w, h)
  wash.addColorStop(0, 'rgba(206,188,152,.20)')
  wash.addColorStop(.46, 'rgba(247,243,234,0)')
  wash.addColorStop(1, 'rgba(140,122,94,.13)')
  ctx.fillStyle = wash
  ctx.fillRect(0, 0, w, h)
  if (!ordered.length) { ctx.restore(); return [] }
  const columns = balancedColumns(ordered.length, win.w, win.h)
  const gapSetting = Number.isFinite(source.gap) ? source.gap : unit * .005
  const gutter = Math.max(0, Math.min(gapSetting, unit * .028))
  const spaced = gutter >= 1 ? gutter : 0
  const tiles = grid(ordered, win.x, win.y, win.w, win.h, columns, spaced / 2)
  const filter = element('filter').value === 'none' ? '' : element('filter').value
  for (const tile of tiles) paintCover(ctx, tile.photo, tile.x, tile.y, tile.w, tile.h, filter)
  const line = Math.max(1, unit * .0011)
  const ring = unit * .0085
  ctx.strokeStyle = 'rgba(44,39,31,.58)'
  ctx.lineWidth = line
  ctx.strokeRect(win.x - ring, win.y - ring, win.w + ring * 2, win.h + ring * 2)
  ctx.strokeStyle = 'rgba(44,39,31,.24)'
  ctx.strokeRect(win.x - ring * 2.5, win.y - ring * 2.5, win.w + ring * 5, win.h + ring * 5)
  ctx.strokeStyle = 'rgba(44,39,31,.28)'
  ctx.strokeRect(unit * .0175 + line / 2, unit * .0175 + line / 2, w - unit * .035 - line, h - unit * .035 - line)
  const caption = (source.title || projectName || '나의 콜라주').trim()
  const meta = (source.subtitle.trim() || ordered.length + (ordered.length === 1 ? ' MOMENT' : ' MOMENTS')).toUpperCase()
  const cx = w / 2
  const titleY = win.y + win.h + foot * .50
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = '#2A2620'
  ctx.font = `500 ${Math.round(unit * .046)}px ${serifStack}`
  if ('letterSpacing' in ctx) ctx.letterSpacing = (unit * .0012).toFixed(2) + 'px'
  ctx.fillText(caption, cx, titleY, win.w * .9)
  ctx.fillStyle = 'rgba(58,51,40,.66)'
  ctx.font = `500 ${Math.round(unit * .0165)}px ${serifStack}`
  if ('letterSpacing' in ctx) ctx.letterSpacing = (unit * .0058).toFixed(2) + 'px'
  ctx.fillText(meta, cx, titleY + unit * .052, win.w * .8)
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px'
  ctx.restore()
  return tiles
}

/* ── 35mm 암실 밀착 인화지 ── */
function drawContactSheet(ctx, w, h, ordered, source) {
  const unit = Math.min(w, h)
  const count = ordered.length
  ctx.save()
  const base = ctx.createLinearGradient(0, 0, 0, h)
  base.addColorStop(0, '#151412')
  base.addColorStop(.55, '#11100F')
  base.addColorStop(1, '#0C0B0A')
  ctx.fillStyle = base
  ctx.fillRect(0, 0, w, h)
  if (!count) { ctx.restore(); return [] }
  const captionBand = (source.title.trim() || source.subtitle.trim()) ? unit * .085 : 0
  const top = unit * .028
  const bottom = h - unit * .03 - captionBand
  const side = unit * .038
  const stripGap = unit * .016
  const frameGap = Math.max(1, unit * .004)
  const bands = 1 - .115 * 2 - .10
  const maxStrip = w * .44
  let plan = null
  for (let strips = 1; strips <= Math.min(6, count); strips++) {
    const perStrip = Math.ceil(count / strips)
    const stripH = Math.min((bottom - top - stripGap * (strips - 1)) / strips, maxStrip)
    if (stripH <= 0) continue
    const imageH = stripH * bands
    const frameW = imageH * 1.5
    if (frameW * perStrip + frameGap * (perStrip - 1) <= w - side * 2) {
      plan = { strips, perStrip, stripH, imageH, frameW }
      break
    }
  }
  if (!plan) {
    const strips = Math.min(6, count)
    const perStrip = Math.ceil(count / strips)
    const stripH = Math.min((bottom - top - stripGap * (strips - 1)) / strips, maxStrip)
    const imageH = stripH * bands
    plan = { strips, perStrip, stripH, imageH, frameW: (w - side * 2 - frameGap * (perStrip - 1)) / perStrip }
  }
  const strips = plan.strips
  const perStrip = plan.perStrip
  const stripH = plan.stripH
  const perf = stripH * .115
  const numberBand = stripH * .10
  const imageH = plan.imageH
  const frameW = plan.frameW
  const blockH = stripH * strips + stripGap * (strips - 1)
  const blockTop = top + Math.max(0, (bottom - top - blockH) / 2)
  const filter = element('filter').value === 'none' ? '' : element('filter').value
  const marking = 'PICOLLA 400 · 35MM'
  const markSize = Math.round(perf * .52)
  const tiles = []
  for (let strip = 0; strip < strips; strip++) {
    const items = ordered.slice(strip * perStrip, strip * perStrip + perStrip)
    const y = blockTop + strip * (stripH + stripGap)
    ctx.fillStyle = 'rgba(255,252,246,.030)'
    ctx.fillRect(0, y, w, stripH)
    ctx.strokeStyle = 'rgba(255,252,246,.06)'
    ctx.lineWidth = Math.max(1, unit * .0007)
    ctx.beginPath()
    ctx.moveTo(0, y + .5)
    ctx.lineTo(w, y + .5)
    ctx.moveTo(0, y + stripH - .5)
    ctx.lineTo(w, y + stripH - .5)
    ctx.stroke()
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.font = `600 ${markSize}px ${monoStack}`
    if ('letterSpacing' in ctx) ctx.letterSpacing = (perf * .07).toFixed(2) + 'px'
    const markWidth = ctx.measureText(marking).width
    const holeW = perf * .82
    const holeH = perf * .5
    const pitch = holeW * 1.85
    const holeEnd = w - side - markWidth - unit * .016
    const holeCount = Math.max(2, Math.floor((holeEnd - side) / pitch))
    ctx.fillStyle = 'rgba(236,228,214,.60)'
    for (let hole = 0; hole < holeCount; hole++) {
      const hx = side + hole * pitch
      roundRect(ctx, hx, y + perf * .24, holeW, holeH, holeH * .3)
      ctx.fill()
      roundRect(ctx, hx, y + stripH - perf * .74, holeW, holeH, holeH * .3)
      ctx.fill()
    }
    ctx.fillStyle = 'rgba(196,146,88,.86)'
    ctx.fillText(marking, holeEnd + unit * .006, y + perf * .5)
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px'
    const startX = (w - (frameW * perStrip + frameGap * (perStrip - 1))) / 2 + (perStrip - items.length) * (frameW + frameGap) / 2
    items.forEach((photo, index) => {
      const x = startX + index * (frameW + frameGap)
      const imageY = y + perf
      paintCover(ctx, photo, x, imageY, frameW, imageH, filter)
      ctx.strokeStyle = 'rgba(255,255,255,.05)'
      ctx.lineWidth = Math.max(1, unit * .0007)
      ctx.strokeRect(x + .5, imageY + .5, frameW - 1, imageH - 1)
      const number = String(strip * perStrip + index + 1).padStart(2, '0') + 'A'
      ctx.fillStyle = 'rgba(226,166,96,.92)'
      ctx.font = `600 ${Math.round(perf * .62)}px ${monoStack}`
      ctx.textAlign = 'right'
      ctx.textBaseline = 'middle'
      ctx.fillText(number, x + frameW - unit * .004, imageY + imageH + numberBand * .55)
      tiles.push({ photo, x, y: imageY, w: frameW, h: imageH })
    })
  }
  if (captionBand) {
    const caption = (source.title.trim() || projectName || '').trim()
    const meta = `${count} ${count === 1 ? 'FRAME' : 'FRAMES'}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'alphabetic'
    ctx.fillStyle = 'rgba(233,214,180,.96)'
    ctx.font = `500 ${Math.round(unit * .021)}px ${serifStack}`
    if ('letterSpacing' in ctx) ctx.letterSpacing = (unit * .0065).toFixed(2) + 'px'
    ctx.fillText(caption ? `${caption} · ${meta}` : meta, w / 2, h - unit * .033, w * .85)
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px'
  }
  ctx.restore()
  return tiles
}

/* ── 포토 모자이크 ── */
const mosaicSample = document.createElement('canvas')
const mosaicSampleCtx = mosaicSample.getContext('2d', {willReadFrequently: true})
const averageSample = document.createElement('canvas')
const averageSampleCtx = averageSample.getContext('2d', {willReadFrequently: true})

function averageColor(photo) {
  const { img } = photo
  if (!img || !img.width) return [128, 128, 128]
  if (img.__average) return img.__average
  averageSample.width = averageSample.height = 9
  averageSampleCtx.clearRect(0, 0, 9, 9)
  const fit = Math.max(9 / img.width, 9 / img.height)
  const sw = 9 / fit
  const sh = 9 / fit
  averageSampleCtx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, 0, 0, 9, 9)
  let r = 0, g = 0, b = 0
  try {
    const data = averageSampleCtx.getImageData(0, 0, 9, 9).data
    for (let i = 0; i < data.length; i += 4) { r += data[i]; g += data[i + 1]; b += data[i + 2] }
    const n = data.length / 4
    r /= n; g /= n; b /= n
  } catch {
    r = g = b = 128
  }
  img.__average = [r, g, b]
  return img.__average
}

function drawPhotomosaic(ctx, w, h, ordered) {
  const reference = ordered[0]
  const unit = Math.min(w, h)
  const cols = Math.max(14, Math.min(56, Math.round(Math.sqrt(1000 * w / h))))
  const rows = Math.max(1, Math.round(cols * h / w))
  const cellW = w / cols
  const cellH = h / rows
  ctx.save()
  ctx.fillStyle = '#0C0A08'
  ctx.fillRect(0, 0, w, h)
  if (!reference) { ctx.restore(); return [] }
  const gridW = cols * 3
  const gridH = rows * 3
  mosaicSample.width = gridW
  mosaicSample.height = gridH
  mosaicSampleCtx.clearRect(0, 0, gridW, gridH)
  const ref = reference.img
  let referenceGrid = null
  if (ref && ref.width) {
    const fit = Math.max(gridW / ref.width, gridH / ref.height)
    const sw = gridW / fit
    const sh = gridH / fit
    mosaicSampleCtx.drawImage(ref, (ref.width - sw) / 2, (ref.height - sh) / 2, sw, sh, 0, 0, gridW, gridH)
    try { referenceGrid = mosaicSampleCtx.getImageData(0, 0, gridW, gridH).data } catch { referenceGrid = null }
  }
  const signatures = ordered.map(averageColor)
  const tiles = []
  const picks = new Array(rows * cols).fill(0)
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      let best = (col + row * 3) % ordered.length
      if (referenceGrid) {
        let r = 0, g = 0, b = 0
        for (let dy = 0; dy < 3; dy++) {
          for (let dx = 0; dx < 3; dx++) {
            const i = ((row * 3 + dy) * gridW + col * 3 + dx) * 4
            r += referenceGrid[i]; g += referenceGrid[i + 1]; b += referenceGrid[i + 2]
          }
        }
        r /= 9; g /= 9; b /= 9
        let bestDistance = Infinity
        signatures.forEach((signature, index) => {
          const dr = (signature[0] - r) * .9
          const dg = (signature[1] - g) * 1.15
          const db = (signature[2] - b) * .8
          let distance = dr * dr + dg * dg + db * db
          if (col > 0 && picks[row * cols + col - 1] === index) distance *= 1.22
          if (row > 0 && picks[(row - 1) * cols + col] === index) distance *= 1.10
          if (distance < bestDistance) { bestDistance = distance; best = index }
        })
      }
      picks[row * cols + col] = best
      const photo = ordered[best]
      const { img } = photo
      const x = col * cellW
      const y = row * cellH
      if (img && img.width) {
        const fit = Math.max(cellW / img.width, cellH / img.height)
        const sw = cellW / fit
        const sh = cellH / fit
        ctx.drawImage(img, (img.width - sw) * (photo.cropX ?? .5), (img.height - sh) * (photo.cropY ?? .5),
          sw, sh, x, y, cellW + .6, cellH + .6)
      } else {
        ctx.fillStyle = '#1A1815'
        ctx.fillRect(x, y, cellW + .6, cellH + .6)
      }
      tiles.push({ photo, x, y, w: cellW, h: cellH })
    }
  }
  if (ref && ref.width) {
    const fit = Math.max(w / ref.width, h / ref.height)
    const sw = w / fit
    const sh = h / fit
    ctx.globalAlpha = .36
    ctx.drawImage(ref, (ref.width - sw) / 2, (ref.height - sh) / 2, sw, sh, 0, 0, w, h)
    ctx.globalAlpha = 1
  }
  ctx.restore()
  return tiles
}

function mask(ctx, w, h) {
  const radius = Math.min(w, h) * .44
  ctx.save()
  ctx.translate(w / 2, h / 2)
  ctx.beginPath()
  switch (element('shape').value) {
    case 'circle': ctx.arc(0, 0, radius, 0, Math.PI * 2); break
    case 'cross': {
      const n = radius / 3
      const points = [[-1,-3],[1,-3],[1,-1],[3,-1],[3,1],[1,1],[1,3],[-1,3],[-1,1],[-3,1],[-3,-1],[-1,-1]]
      points.forEach(([x, y], i) => i ? ctx.lineTo(x * n, y * n) : ctx.moveTo(x * n, y * n))
      break
    }
    case 'heart':
      ctx.moveTo(0, radius)
      ctx.bezierCurveTo(-2 * radius, -.35 * radius, -.65 * radius, -1.48 * radius, 0, -.47 * radius)
      ctx.bezierCurveTo(.65 * radius, -1.48 * radius, 2 * radius, -.35 * radius, 0, radius)
      break
  }
  ctx.closePath()
  ctx.restore()
  ctx.clip()
}

function draw(canvas, maxSide, composition) {
  const [targetW, targetH] = element('size').value.split(',').map(Number)
  const scale = Math.min(1, maxSide / Math.max(targetW, targetH))
  const w = canvas.width = Math.round(targetW * scale)
  const h = canvas.height = Math.round(targetH * scale)
  const ctx = canvas.getContext('2d')
  const title = composition ? compositionTitle(composition) : element('title').value.trim()
  const subtitle = element('subtitle').value.trim()
  const mode = composition?.mode || element('layout').value
  const unit = Math.min(w, h)
  const photoHeight = h - unit * ((title ? .09 : 0) + (subtitle ? .06 : 0))
  const background = element('color').value
  const ordered = element('sort').checked
    ? [...photos].sort((a, b) => a.file.lastModified - b.file.lastModified)
    : photos
  const gap = Number(element('gap').value) * unit / 1080
  const shade = element('shadow').checked
  if (mode === 'exhibition' || mode === 'contactsheet' || mode === 'photomosaic') {
    const poster = mode === 'exhibition' ? drawExhibition(ctx, w, h, ordered, { title, subtitle, gap })
      : mode === 'contactsheet' ? drawContactSheet(ctx, w, h, ordered, { title, subtitle })
        : drawPhotomosaic(ctx, w, h, ordered)
    if (canvas === preview) previewTiles = poster
    return
  }
  ctx.save()
  const letterMask = mode === 'shape' && element('shape').value === 'letter'
  if (mode === 'shape' && !letterMask) mask(ctx, w, photoHeight)
  const tiles = layout(ordered, w, photoHeight, mode)
  if (canvas === preview) previewTiles = tiles
  for (const { photo, x, y, w: tileWidth, h: tileHeight, angle, frame } of tiles) {
    const { img, file } = photo
    const width = Math.max(1, tileWidth - gap)
    const height = Math.max(1, tileHeight - gap)
    ctx.save()
    ctx.translate(x + tileWidth / 2, y + tileHeight / 2)
    if (shade) {
      ctx.shadowColor = '#0006'
      ctx.shadowBlur = unit * .008
      ctx.shadowOffsetY = unit * .004
      ctx.fillStyle = '#fff'
      ctx.fillRect(-width / 2, -height / 2, width, height)
      ctx.shadowColor = 'transparent'
    }
    if (angle) ctx.rotate(angle)
    if (angle || frame) {
      const border = unit * .012
      ctx.fillStyle = '#fff'
      ctx.fillRect(-width / 2 - border, -height / 2 - border, width + border * 2, height + border * 2)
    }
    const fit = Math.max(width / img.width, height / img.height)
    const sw = width / fit
    const sh = height / fit
    ctx.filter = element('filter').value
    if (photo.whole) {
      const factor = Math.min(width / img.width, height / img.height)
      const dw = img.width * factor
      const dh = img.height * factor
      ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh)
    } else {
      ctx.drawImage(img, (img.width - sw) * (photo.cropX ?? .5), (img.height - sh) * (photo.cropY ?? .5), sw, sh, -width / 2, -height / 2, width, height)
    }
    ctx.filter = 'none'
    if (element('date').checked && file.lastModified && Math.min(width, height) >= unit * .12) {
      ctx.font = `bold ${Math.max(8, unit * .023)}px monospace`
      ctx.fillStyle = '#ffab55'
      ctx.shadowColor = '#451d00'
      ctx.shadowBlur = 4
      ctx.textAlign = 'right'
      ctx.fillText(new Date(file.lastModified).toLocaleDateString('ko-KR'), width / 2 - 6, height / 2 - 7, width - 12)
    }
    ctx.restore()
  }
  ctx.restore()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  if (letterMask) {
    ctx.globalCompositeOperation = 'destination-in'
    const letter = element('letter').value.trim() || 'P'
    const ink = size => {
      ctx.font = `900 ${size}px system-ui`
      const box = ctx.measureText(letter)
      return { width: box.width || size, height: (box.actualBoundingBoxAscent || 0) + (box.actualBoundingBoxDescent || 0) || size,
        ascent: box.actualBoundingBoxAscent || 0, descent: box.actualBoundingBoxDescent || 0 }
    }
    let size = Math.min(w, photoHeight) * .87
    const first = ink(size)
    size *= Math.min(1, w * .88 / first.width, photoHeight * .88 / first.height)
    const fitted = ink(size)
    ctx.fillText(letter, w / 2, photoHeight / 2 + (fitted.ascent - fitted.descent) / 2)
  }
  ctx.globalCompositeOperation = 'destination-over'
  ctx.fillStyle = background
  if (backgroundMode !== 'transparent' || element('format').value === 'jpeg') ctx.fillRect(0, 0, w, h)
  ctx.globalCompositeOperation = 'source-over'
  ctx.fillStyle = ['#29292c', '#000000'].includes(background) && backgroundMode !== 'transparent' ? '#fff' : '#252620'
  if (title) {
    ctx.font = `700 ${unit * .053}px system-ui`
    ctx.fillText(title, w / 2, photoHeight + unit * .048, w * .9)
  }
  if (subtitle) {
    ctx.font = `${unit * .03}px system-ui`
    ctx.fillText(subtitle, w / 2, h - unit * .032, w * .9)
  }
}

function refresh() {
  const hasPhotos = photos.length > 0
  if (!hasPhotos) view = 'welcome'
  document.body.dataset.view = view
  element('welcome').hidden = view !== 'welcome'
  element('proofs').hidden = view !== 'proofs'
  element('editor').hidden = view !== 'editor'
  element('library').hidden = !hasPhotos || view === 'welcome'
  element('resume').hidden = !hasPhotos
  document.querySelectorAll('.project-name').forEach(node => { node.textContent = projectName || '나의 콜라주' })
  element('open-folder').textContent = '폴더 열기'
  element('add').textContent = '사진 고르기'
  if (view === 'proofs') {
    updateProofNavigation()
    for (const [idx, canvas] of [...element('proof-list').querySelectorAll('canvas')].entries()) draw(canvas, 560, compositions[idx])
  }
  preview.hidden = !hasPhotos
  element('gap-value').value = element('gap').value
  syncTiles()
  element('save').disabled = !hasPhotos || loading
  element('count').textContent = '사진 ' + photos.length + '장'
  element('grid-hint').hidden = element('layout').value !== 'grid' || photos.length < 100
  element('shapes').hidden = element('layout').value !== 'shape'
  element('letters').hidden = element('shapes').hidden || element('shape').value !== 'letter'
  if (view === 'editor' && hasPhotos) {
    draw(preview, 1200)
    if (selectedPhoto) selectPhoto(selectedPhoto)
  }
}

function compositionTitle(composition) {
  return element('title').value.trim() || (composition.mode === 'magazine' ? projectName || '나의 콜라주' : '')
}

function enterEditor() {
  view = 'editor'
  refresh()
  revealCanvas()
  element('editor-title').focus()
}
element('home').onclick = () => {
  view = 'welcome'
  hideLoupe()
  selectPhoto(undefined)
  refresh()
  window.scrollTo(0, 0)
  element('start').focus()
}
element('resume').onclick = () => enterEditor()

function revealCanvas() {
  if (preview.hidden) return
  preview.classList.remove('reveal')
  void preview.offsetWidth
  preview.classList.add('reveal')
}
preview.addEventListener('animationend', () => preview.classList.remove('reveal'))

for (const composition of compositions) {
  const button = document.createElement('button')
  button.className = 'proof'
  const mount = document.createElement('span')
  mount.className = 'mount'
  const art = document.createElement('canvas')
  art.setAttribute('aria-hidden', 'true')
  mount.append(art)
  const title = document.createElement('strong')
  title.textContent = composition.name
  const description = document.createElement('small')
  description.textContent = composition.note
  button.append(mount, title, description)
  button.onclick = () => {
    element('layout').value = composition.mode
    element('title').value = compositionTitle(composition)
    enterEditor()
    commit()
  }
  element('proof-list').append(button)
}
function updateProofNavigation() {
  Array.from(element('proof-list').children).forEach((button, index) => button.classList.toggle('current', index === proofIndex))
  element('proof-position').textContent = (proofIndex + 1) + ' / ' + compositions.length
  element('prev-proof').disabled = proofIndex === 0
  element('next-proof').disabled = proofIndex === compositions.length - 1
}
element('prev-proof').onclick = () => { proofIndex--; updateProofNavigation() }
element('next-proof').onclick = () => { proofIndex++; updateProofNavigation() }
element('back-proofs').onclick = () => {
  hideLoupe()
  view = 'proofs'
  selectPhoto(undefined)
  refresh()
  element('proof-title').focus()
}

function selectPhoto(photo) {
  selectedPhoto = photo
  element('photo-tools').hidden = !photo
  Array.from(element('photos').children).forEach((li, index) => {
    li.firstChild.setAttribute('aria-pressed', String(Boolean(photo) && photos[index] === photo))
  })
  if (!photo) return
  element('make-lead').disabled = !element('sort').checked && photos[0] === photo
  element('photo-name').textContent = photo.file.name
  element('crop-x').value = Math.round((photo.cropX ?? .5) * 100)
  element('crop-y').value = Math.round((photo.cropY ?? .5) * 100)
  element('uncrop').setAttribute('aria-pressed', String(Boolean(photo.whole)))
  const tile = previewTiles.find(item => item.photo === photo)
  if (tile) {
    const gap = Number(element('gap').value) * Math.min(preview.width,preview.height) / 1080
    const target = Math.max(1,tile.w - gap) / Math.max(1,tile.h - gap)
    const ratio = photo.img.width / photo.img.height
    element('crop-x').disabled = photo.whole || ratio <= target
    element('crop-y').disabled = photo.whole || ratio >= target
  }
}
function tileFromPoint(clientX, clientY) {
  if (!previewTiles.length) return null
  const bounds = preview.getBoundingClientRect()
  if (!bounds.width || !bounds.height) return null
  const x = (clientX - bounds.left) * preview.width / bounds.width
  const y = (clientY - bounds.top) * preview.height / bounds.height
  const tile = previewTiles.slice().reverse().find(t => {
    const dx = x - t.x - t.w / 2
    const dy = y - t.y - t.h / 2
    const angle = t.angle || 0
    return Math.abs(dx*Math.cos(angle)+dy*Math.sin(angle)) <= t.w/2 && Math.abs(dy*Math.cos(angle)-dx*Math.sin(angle)) <= t.h/2
  })
  if (!tile) return null
  const angle = tile.angle || 0
  const dx = x - tile.x - tile.w / 2
  const dy = y - tile.y - tile.h / 2
  const fx = (dx*Math.cos(angle) + dy*Math.sin(angle)) / tile.w + .5
  const fy = (dy*Math.cos(angle) - dx*Math.sin(angle)) / tile.h + .5
  return { tile, fx: Math.min(1, Math.max(0, fx)), fy: Math.min(1, Math.max(0, fy)) }
}

preview.onclick = event => {
  const hit = tileFromPoint(event.clientX, event.clientY)
  if (hit) {
    selectPhoto(hit.tile.photo)
    element('photo-tools').scrollIntoView({block:'nearest'})
  }
}

/* ── 돋보기 루페 ── */
const loupe = element('loupe')
const loupeView = element('loupe-view')
const loupeCtx = loupeView ? loupeView.getContext('2d') : null
const loupeLabel = element('loupe-label')
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
let loupeTarget = null
let loupeX = 0
let loupeY = 0
let loupeFrame = 0
let loupeActive = false
let loupeRadius = 100

function paintLoupe(tile, fx, fy) {
  if (!loupeCtx) return
  const size = loupeView.width
  const { img } = tile.photo
  loupeCtx.clearRect(0, 0, size, size)
  loupeCtx.fillStyle = '#0B0908'
  loupeCtx.fillRect(0, 0, size, size)
  if (img && img.width) {
    const fit = Math.max(tile.w / img.width, tile.h / img.height)
    const sw = tile.w / fit
    const sh = tile.h / fit
    const sx = (img.width - sw) * (tile.photo.cropX ?? .5)
    const sy = (img.height - sh) * (tile.photo.cropY ?? .5)
    const span = Math.max(size * .12, Math.min(sw, sh) * .45)
    const zx = Math.min(Math.max(sx + fx * sw - span / 2, sx), Math.max(sx, sx + sw - span))
    const zy = Math.min(Math.max(sy + fy * sh - span / 2, sy), Math.max(sy, sy + sh - span))
    loupeCtx.imageSmoothingQuality = 'high'
    loupeCtx.drawImage(img, zx, zy, span, span, 0, 0, size, size)
  }
  loupeCtx.strokeStyle = 'rgba(12,10,8,.42)'
  loupeCtx.lineWidth = size * .014
  loupeCtx.beginPath()
  loupeCtx.arc(size / 2, size / 2, size * .465, 0, Math.PI * 2)
  loupeCtx.stroke()
  loupeCtx.strokeStyle = 'rgba(255,250,240,.55)'
  loupeCtx.lineWidth = size * .005
  loupeCtx.beginPath()
  loupeCtx.arc(size / 2, size / 2, size * .458, 0, Math.PI * 2)
  loupeCtx.stroke()
  loupeCtx.strokeStyle = 'rgba(12,10,8,.55)'
  loupeCtx.lineWidth = size * .008
  loupeCtx.beginPath()
  loupeCtx.moveTo(size * .5, size * .44)
  loupeCtx.lineTo(size * .5, size * .56)
  loupeCtx.moveTo(size * .44, size * .5)
  loupeCtx.lineTo(size * .56, size * .5)
  loupeCtx.stroke()
  loupeCtx.strokeStyle = 'rgba(255,250,240,.75)'
  loupeCtx.lineWidth = size * .003
  loupeCtx.stroke()
}

function placeLoupe() {
  loupe.style.transform = `translate3d(${(loupeX - loupeRadius).toFixed(1)}px,${(loupeY - loupeRadius).toFixed(1)}px,0)`
}

function stepLoupe() {
  const dx = loupeTarget.x - loupeX
  const dy = loupeTarget.y - loupeY
  const glide = !reduceMotion.matches && (Math.abs(dx) > .35 || Math.abs(dy) > .35)
  if (glide) {
    loupeX += dx * .3
    loupeY += dy * .3
    loupeFrame = requestAnimationFrame(stepLoupe)
  } else {
    loupeX = loupeTarget.x
    loupeY = loupeTarget.y
    loupeFrame = 0
  }
  placeLoupe()
}

function showLoupe(event) {
  if (!loupe) return
  if (!loupeActive) {
    loupeActive = true
    loupeRadius = (loupe.offsetWidth || 200) / 2
    loupe.hidden = false
    void loupe.offsetWidth
    loupe.classList.add('on')
  }
  const workmat = preview.parentElement
  const bounds = workmat.getBoundingClientRect()
  const px = Math.min(Math.max(event.clientX - bounds.left, loupeRadius + 6), Math.max(loupeRadius + 6, bounds.width - loupeRadius - 6))
  const py = Math.min(Math.max(event.clientY - bounds.top, loupeRadius + 6), Math.max(loupeRadius + 6, bounds.height - loupeRadius - 6))
  const first = !loupeTarget
  loupeTarget = { x: px, y: py }
  if (first) {
    loupeX = px
    loupeY = py
    placeLoupe()
  }
  if (!loupeFrame) loupeFrame = requestAnimationFrame(stepLoupe)
}

function hideLoupe() {
  if (!loupe || !loupeActive) return
  loupeActive = false
  cancelAnimationFrame(loupeFrame)
  loupeFrame = 0
  loupeTarget = null
  loupe.classList.remove('on')
}

function moveLoupe(event) {
  if (!loupe || preview.hidden || !previewTiles.length) { hideLoupe(); return }
  const hit = tileFromPoint(event.clientX, event.clientY)
  if (!hit) { hideLoupe(); return }
  paintLoupe(hit.tile, hit.fx, hit.fy)
  const order = photos.indexOf(hit.tile.photo)
  loupeLabel.textContent = order >= 0 ? `${order + 1} / ${photos.length}` : ''
  showLoupe(event)
}

if (loupe) {
  preview.addEventListener('pointermove', moveLoupe, { passive: true })
  preview.addEventListener('pointerdown', moveLoupe, { passive: true })
  preview.addEventListener('pointerleave', hideLoupe)
  preview.addEventListener('pointercancel', hideLoupe)
  preview.addEventListener('pointerup', event => { if (event.pointerType !== 'mouse') hideLoupe() })
  window.addEventListener('blur', hideLoupe)
}
for (const [id, key] of [['crop-x','cropX'],['crop-y','cropY']]) {
  element(id).oninput = () => {
    if (!selectedPhoto) return
    selectedPhoto[key] = Number(element(id).value) / 100
    draw(preview,1200)
  }
}
element('make-lead').onclick = () => {
  const index = photos.indexOf(selectedPhoto)
  if (index < 0) return
  photos.splice(index, 1)
  photos.unshift(selectedPhoto)
  element('sort').checked = false
  showPhotos()
  commit()
}
element('uncrop').onclick = () => {
  if (!selectedPhoto) return
  selectedPhoto.whole = !selectedPhoto.whole
  refresh()
  selectPhoto(selectedPhoto)
}
element('close-tools').onclick = () => {
  const index = photos.indexOf(selectedPhoto)
  selectPhoto(undefined)
  element('photos').children[index]?.firstChild.focus()
}
element('remove-photo').onclick = () => {
  const index = photos.indexOf(selectedPhoto)
  if (index < 0) return
  if (lastRemoved) URL.revokeObjectURL(lastRemoved.photo.url)
  lastRemoved = {photo: selectedPhoto, index}
  photos.splice(index, 1)
  selectPhoto(undefined)
  showPhotos()
  refresh()
  showStatus('사진 한 장을 작품에서 뺐습니다.')
  element('restore-photo').hidden = false
  element('restore-photo').focus()
}
element('restore-photo').onclick = () => {
  if (!lastRemoved) return
  photos.splice(lastRemoved.index, 0, lastRemoved.photo)
  lastRemoved = undefined
  element('restore-photo').hidden = true
  if (view === 'welcome') view = 'editor'
  showPhotos()
  refresh()
  showStatus('사진을 다시 담았습니다.')
}
function showPhotos() {
  const list = element('photos')
  list.replaceChildren()
  for (const photo of photos) {
    const li = document.createElement('li')
    const button = document.createElement('button')
    button.setAttribute('aria-label', photo.file.name + ' 편집')
    button.setAttribute('aria-pressed', String(photo === selectedPhoto))
    const img = new Image()
    img.src = photo.url
    img.alt = ''
    button.append(img)
    button.onclick = () => {
      if (view !== 'editor') enterEditor()
      selectPhoto(photo)
      element('uncrop').focus()
    }
    li.append(button)
    list.append(li)
  }
}

const imageExtension = /\.(?:avif|bmp|gif|heic|heif|ico|jfif|jpe?g|png|tiff?|webp)$/i
const isImage = ({ name, type = '' }) => type.startsWith('image/') || imageExtension.test(name)

function showFolders(folders) {
  const summary = element('folder-summary')
  summary.hidden = folders.length === 0
  summary.replaceChildren()
  for (const { name, counts } of folders) {
    const root = counts.get('') || 0
    const subfolders = [...counts].filter(([path]) => path)
    const nested = subfolders.reduce((total, [, count]) => total + count, 0)
    const text = nested
      ? `${name} · ${root.toLocaleString('ko-KR')}장 · 하위 ${nested.toLocaleString('ko-KR')}장`
      : `${name} · ${root.toLocaleString('ko-KR')}장`
    if (!subfolders.length) {
      const line = document.createElement('p')
      line.textContent = text
      summary.append(line)
      continue
    }
    const group = document.createElement('details')
    const label = document.createElement('summary')
    label.textContent = text
    group.append(label)
    const list = document.createElement('ul')
    for (const [path, count] of subfolders.sort(([a], [b]) => a.localeCompare(b, 'ko'))) {
      const entry = document.createElement('li')
      entry.textContent = `${path} · ${count.toLocaleString('ko-KR')}장`
      list.append(entry)
    }
    group.append(list)
    summary.append(group)
  }
}

async function* scanDroppedFolder(directory, path = '') {
  const reader = directory.createReader()
  while (true) {
    const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject))
    if (!batch.length) return
    for (const child of batch) {
      if (child.isDirectory) {
        yield* scanDroppedFolder(child, path ? path + '/' + child.name : child.name)
      } else if (child.isFile && isImage(child)) {
        yield { path, read: () => new Promise((resolve, reject) => child.file(resolve, reject)) }
      }
    }
  }
}

const fileReadTimeout = 15000
const decodeTimeout = 15000
const loadConcurrency = 5

function withTimeout(task, ms, label) {
  const promise = Promise.resolve().then(() => task())
  promise.catch(() => {})
  let timer
  const timeout = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error(label)), ms)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

async function addPhotos(files, folders = [], sample = false) {
  if (loading) return
  const replacingExample = exampleProject && !sample
  const previousCount = photos.length
  const firstImport = !previousCount || replacingExample
  loading = true
  const buttons = ['start', 'pick', 'add', 'open-folder', 'demo'].map(element)
  buttons.forEach(button => button.disabled = true)
  refresh()
  let failed = 0
  let added = 0
  let incomplete = false
  const entries = Array.from(files).filter(isImage).map(file => ({ read: () => file }))
  let found = entries.length
  let lastFoundReport = 0
  const reportFound = force => {
    const now = Date.now()
    if (!force && found % 20 && now - lastFoundReport < 120) return
    lastFoundReport = now
    showStatus(`폴더에서 사진 목록을 찾는 중… (${found.toLocaleString('ko-KR')}장 발견)`)
  }
  if (folders.length) reportFound(true)
  else showStatus('사진을 불러오는 중…')
  for (const folder of folders) {
    folder.counts = new Map()
    try {
      for await (const entry of folder.scan) {
        entries.push({ ...entry, folder })
        folder.counts.set(entry.path, (folder.counts.get(entry.path) || 0) + 1)
        found++
        reportFound(false)
      }
    } catch {
      incomplete = true
    }
  }
  if (folders.length) {
    showFolders(folders)
    for (const folder of folders) folder.counts.clear()
  }
  const total = entries.length
  const loaded = new Array(total)
  let next = 0
  let done = 0
  const progress = () => {
    showStatus(`사진을 불러오는 중… (${done.toLocaleString('ko-KR')} / ${total.toLocaleString('ko-KR')}장${failed ? `, ${failed.toLocaleString('ko-KR')}장 건너뜀` : ''})`)
  }
  if (total) progress()
  const loadEntry = async index => {
    const { read, path, folder } = entries[index]
    let source
    try {
      const file = await withTimeout(read, fileReadTimeout, 'File read timed out')
      if (!isImage(file)) return
      source = URL.createObjectURL(file)
      const img = new Image()
      img.src = source
      await withTimeout(() => img.decode(), decodeTimeout, 'Image decode timed out')
      const scale = Math.min(1, 2560 / Math.max(img.naturalWidth, img.naturalHeight))
      const resized = document.createElement('canvas')
      resized.width = Math.max(1, Math.round(img.naturalWidth * scale))
      resized.height = Math.max(1, Math.round(img.naturalHeight * scale))
      resized.getContext('2d').drawImage(img, 0, 0, resized.width, resized.height)
      const blob = await withTimeout(() => new Promise(resolve => resized.toBlob(resolve, 'image/webp', .92)), decodeTimeout, 'Image encoding timed out')
      if (!blob) throw new Error('Image encoding failed')
      const url = URL.createObjectURL(blob)
      const decoded = new Image()
      decoded.src = url
      try {
        await withTimeout(() => decoded.decode(), decodeTimeout, 'Image decode timed out')
        loaded[index] = { file, img: decoded, url }
        added++
        if (folder) folder.counts.set(path, (folder.counts.get(path) || 0) + 1)
      } catch (error) {
        URL.revokeObjectURL(url)
        throw error
      }
    } catch {
      failed++
    } finally {
      if (source) URL.revokeObjectURL(source)
      done++
      progress()
    }
  }
  const workers = Array.from({ length: Math.min(loadConcurrency, total) }, async () => {
    while (next < total) await loadEntry(next++)
  })
  await Promise.all(workers)
  for (const photo of loaded) if (photo) photos.push(photo)
  loading = false
  buttons.forEach(button => button.disabled = false)
  const result = added ? `사진 ${added.toLocaleString('ko-KR')}장을 불러왔습니다.` : '열 수 있는 사진을 찾지 못했습니다.'
  showStatus([
    result,
    failed ? `열 수 없는 이미지 ${failed.toLocaleString('ko-KR')}개를 건너뛰었습니다.` : '',
    incomplete ? '일부 폴더를 읽지 못했습니다.' : ''
  ].filter(Boolean).join(' '))
  if (folders.length) showFolders(folders)
  if (added && firstImport) {
    if (replacingExample) {
      const examples = photos.splice(0, previousCount)
      examples.forEach(photo => URL.revokeObjectURL(photo.url))
      restore(history[0])
      history.splice(1)
      position = 0
      updateHistory()
      if (!folders.length) showFolders([])
    }
    if (lastRemoved) {
      URL.revokeObjectURL(lastRemoved.photo.url)
      lastRemoved = undefined
      element('restore-photo').hidden = true
    }
    proofIndex = 0
    exampleProject = sample
    projectName = folders[0]?.name || '나의 콜라주'
    view = added === 1 ? 'editor' : 'proofs'
  }
  if (added && view === 'welcome') view = photos.length === 1 ? 'editor' : 'proofs'
  showPhotos()
  refresh()
  if (added && firstImport) element(view === 'proofs' ? 'proof-title' : 'editor-title').focus()
}

element('pick').onclick = element('add').onclick = () => element('files').click()
const folderDialog = element('folder-dialog')
const directoryInput = element('directory')
element('start').onclick = element('open-folder').onclick = () => folderDialog.showModal()
element('choose-folder').onclick = () => {
  if ('webkitdirectory' in directoryInput) directoryInput.click()
  else { folderDialog.close(); element('files').click() }
}
const sampleFiles = ['coast', 'street', 'market', 'sea']
async function loadSamples() {
  const scan = sampleFiles.map(name => ({
    path: '',
    read: async () => {
      const response = await fetch('photos/' + name + '.jpg')
      if (!response.ok) throw new Error('Example photo unavailable')
      return new File([await response.blob()], name + '.jpg', {type:'image/jpeg', lastModified:0})
    }
  }))
  await addPhotos([], [{name:'이탈리아 여행', scan}], true)
}
window.picollaStartWithLayout = async ({ mode, shape, letter } = {}) => {
  if (loading || !mode) return
  await loadSamples()
  if (!photos.length) return
  element('layout').value = mode
  if (mode === 'shape') {
    element('shape').value = shape || 'heart'
    if (letter) element('letter').value = letter
    element('title').value = ''
  } else {
    element('title').value = compositionTitle({ mode })
  }
  enterEditor()
  commit()
}
element('demo').onclick = async () => {
  if (loading) return
  await loadSamples()
}
function reviewFolder(name, entries) {
  const review = element('folder-review')
  const nested = entries.filter(entry => entry.path).length
  const direct = entries.length - nested
  const include = element('include-nested')
  include.checked = nested > 0
  include.disabled = !nested
  element('review-name').textContent = name
  element('review-counts').textContent = `사진 ${direct}장` + (nested ? ` · 하위 ${nested}장` : '')
  const update = () => {
    const n = direct + (include.checked ? nested : 0)
    element('confirm-folder').textContent = `${n}장으로 시작`
    element('confirm-folder').disabled = !n
  }
  include.onchange = update
  update()
  review.returnValue = ''
  review.onclose = () => {
    review.onclose = null
    if (review.returnValue !== 'import') return
    const scan = include.checked ? entries : entries.filter(entry => !entry.path)
    addPhotos([], [{name, scan}])
  }
  review.showModal()
}
directoryInput.onchange = () => {
  const selected = Array.from(directoryInput.files)
  directoryInput.value = ''
  if (!selected.length) return
  folderDialog.close()
  const name = selected[0].webkitRelativePath.split('/')[0]
  const scan = selected.filter(isImage).map(file => ({
    path: file.webkitRelativePath.split('/').slice(1, -1).join('/'),
    read: () => file
  }))
  reviewFolder(name, scan)
}

element('files').onchange = event => {
  const files = Array.from(event.target.files)
  event.target.value = ''
  addPhotos(files)
}
const stage = element('stage')
document.ondragover = event => { event.preventDefault(); stage.classList.add('drag') }
stage.ondragleave = () => stage.classList.remove('drag')
document.ondrop = event => {
  if (folderDialog.open) folderDialog.close()
  event.preventDefault()
  stage.classList.remove('drag')
  const files = []
  const folders = []
  for (const item of event.dataTransfer.items || []) {
    if (item.kind !== 'file') continue
    const entry = item.webkitGetAsEntry?.()
    if (entry?.isDirectory) {
      folders.push({ name: entry.name, scan: scanDroppedFolder(entry) })
    } else {
      const file = item.getAsFile()
      if (file) files.push(file)
    }
  }
  addPhotos(files.length || folders.length ? files : event.dataTransfer.files, folders)
}
element('save').onclick = () => {
  const output = document.createElement('canvas')
  draw(output, Infinity)
  const format = element('format').value
  output.toBlob(blob => {
    if (!blob) {
      showStatus('저장에 실패했습니다. 출력 크기를 줄여 다시 시도해 주세요.')
      return
    }
    const link = document.createElement('a')
    const url = URL.createObjectURL(blob)
    link.href = url
    link.download = 'PICOLLA.' + (format === 'jpeg' ? 'jpg' : 'png')
    document.body.append(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 60000)
  }, 'image/' + format, .94)
}

const tileGroups = new Map()
const filters = Array.from(element('filter').options, option => {
  const button = document.createElement('button')
  button.textContent = option.label
  button.onclick = () => { element('filter').value = option.value; commit() }
  element('filter-tiles').append(button)
  return button
})
tileGroups.set('filter', filters)

const swatches = new Map()
for (const [value, label] of [['#ffffff','흰색'],['#f3eee1','크림색'],['#29292c','진회색'],['#000000','검정'],['transparent','투명']]) {
  const button = document.createElement('button')
  button.setAttribute('aria-label', label)
  button.title = label
  if (value === 'transparent') button.textContent = '◌'
  else button.style.background = value
  button.onclick = () => {
    backgroundMode = value === 'transparent' ? 'transparent' : 'color'
    if (backgroundMode === 'color') element('color').value = value
    commit()
  }
  element('custom-swatch').before(button)
  swatches.set(value, button)
}

function syncTiles() {
  for (const [id, buttons] of tileGroups) {
    buttons.forEach((button, index) => button.setAttribute('aria-pressed', index === element(id).selectedIndex))
  }
  for (const [value, button] of swatches) {
    button.setAttribute('aria-pressed', value === (backgroundMode === 'transparent' ? 'transparent' : element('color').value))
  }
  const current = element('color').value
  element('custom-dot').style.background = current
  element('custom-swatch').setAttribute('aria-pressed', String(backgroundMode === 'color' && !swatches.has(current)))

}

const settings = ['layout', 'size', 'shape', 'letter', 'title', 'subtitle', 'filter', 'color', 'date', 'gap', 'shadow', 'sort', 'format']
const snapshot = () => [backgroundMode, ...settings.map(id => {
  const input = element(id)
  return input.type === 'checkbox' ? input.checked : input.value
})]
const history = [snapshot()]
let position = 0

function updateHistory() {
  element('undo').disabled = position === 0
  element('redo').disabled = position === history.length - 1
}

function commit() {
  const next = snapshot()
  if (JSON.stringify(next) !== JSON.stringify(history[position])) {
    history.splice(position + 1, Infinity, next)
    position++
  }
  updateHistory()
  refresh()
}

function restore(state) {
  backgroundMode = state[0]
  settings.forEach((id, index) => {
    const input = element(id)
    input[input.type === 'checkbox' ? 'checked' : 'value'] = state[index + 1]
  })
  refresh()
}

for (const id of settings) {
  element(id).addEventListener('input', () => {
    if (id === 'color') backgroundMode = 'color'
    refresh()
    if (id === 'layout') revealCanvas()
  })
  element(id).addEventListener('change', commit)
}
element('undo').onclick = () => { restore(history[--position]); updateHistory() }
element('redo').onclick = () => { restore(history[++position]); updateHistory() }
element('reset').onclick = () => { restore(history[0]); commit() }

refresh()
