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

// Every cell keeps the same width (w / columns). A short last row is not
// stretched to span the full width on its own — it keeps normal-sized cells
// and is centered instead, so only the trailing gap looks intentional.
function grid(items, x, y, w, h, columns = Math.ceil(Math.sqrt(items.length * w / h)), gap = 0) {
  if (!items.length) return []
  columns = Math.max(1, Math.min(columns, items.length))
  const rows = Math.ceil(items.length / columns)
  const height = h / rows
  const width = w / columns
  return items.map((photo, index) => {
    const row = Math.floor(index / columns)
    const count = Math.min(columns, items.length - row * columns)
    const center = (columns - count) * width / 2
    const col = index % columns
    return { photo, x: x + center + col * width + gap, y: y + row * height + gap,
      w: Math.max(1, width - 2 * gap), h: Math.max(1, height - 2 * gap) }
  })
}

// Squarified treemap: recursively strips the remaining rectangle into rows
// (always along its current shorter side) so that every tile stays close to
// square, however many are left to place. A handful of photos get extra
// weight so their tiles come out noticeably larger, which is what makes the
// result read as an irregular, hand-built "memory wall" instead of a lattice
// of same-sized cells. No photo is skipped and no two tiles overlap, so the
// gap slider (which simply shrinks each returned tile a little) finally has
// something real to show for 'grid' mode.
function squarify(weighted, x, y, w, h) {
  if (!weighted.length) return []
  if (weighted.length === 1) return [{ photo: weighted[0].photo, x, y, w, h }]
  const totalWeight = weighted.reduce((sum, it) => sum + it.weight, 0)
  const scale = (w * h) / Math.max(.0001, totalWeight)
  const queue = weighted.map(it => ({ photo: it.photo, area: Math.max(.01, it.weight * scale) }))
  const tiles = []
  let rect = { x, y, w, h }
  const worst = (row, length) => {
    const sum = row.reduce((s, it) => s + it.area, 0)
    if (sum <= 0 || length <= 0) return Infinity
    let max = 0, min = Infinity
    for (const it of row) { if (it.area > max) max = it.area; if (it.area < min) min = it.area }
    const sum2 = sum * sum, len2 = length * length
    return Math.max((len2 * max) / sum2, sum2 / (len2 * min))
  }
  const layoutRow = row => {
    const asColumn = rect.w >= rect.h
    const length = Math.max(.01, asColumn ? rect.h : rect.w)
    const sum = row.reduce((s, it) => s + it.area, 0)
    const thickness = Math.max(.01, sum / length)
    if (asColumn) {
      let cy = rect.y
      row.forEach(it => {
        const itemH = it.area / thickness
        tiles.push({ photo: it.photo, x: rect.x, y: cy, w: thickness, h: itemH })
        cy += itemH
      })
      rect = { x: rect.x + thickness, y: rect.y, w: Math.max(.01, rect.w - thickness), h: rect.h }
    } else {
      let cx = rect.x
      row.forEach(it => {
        const itemW = it.area / thickness
        tiles.push({ photo: it.photo, x: cx, y: rect.y, w: itemW, h: thickness })
        cx += itemW
      })
      rect = { x: rect.x, y: rect.y + thickness, w: rect.w, h: Math.max(.01, rect.h - thickness) }
    }
  }
  let row = []
  let remaining = queue
  while (remaining.length) {
    const length = Math.min(rect.w, rect.h)
    const candidate = remaining[0]
    const newRow = [...row, candidate]
    if (row.length === 0 || worst(row, length) >= worst(newRow, length)) {
      row = newRow
      remaining = remaining.slice(1)
    } else {
      layoutRow(row)
      row = []
    }
  }
  if (row.length) layoutRow(row)
  return tiles
}

// A stable pseudo-random weight per photo (same photo set -> same mosaic,
// so tweaking an unrelated setting doesn't reshuffle every tile): most
// photos stay small, roughly a quarter get a modest bump, and about one in
// six becomes a larger "feature" tile, scattered irregularly by the hash.
// A handful of feature tiles reads as hand-laid with 20 photos; with 200 or
// 500 the same rule makes dozens of giants and forces slivers beside them,
// so the spread eases off as the set grows until the wall is even again.
function mosaicWeight(index, count = 1) {
  const r = Math.abs(Math.sin(index * 12.9898 + 78.233) * 43758.5453) % 1
  const raw = r < .16 ? 2.3 + r * 1.6 : r < .42 ? 1.5 : 1
  const spread = count > 220 ? .1 : count > 90 ? .15 : count > 40 ? .55 : 1
  return 1 + (raw - 1) * spread
}

function memoryWall(items, w, h) {
  if (!items.length) return []
  const weighted = items.map((photo, index) => ({ photo, weight: mosaicWeight(index, items.length) }))
  return squarify(weighted, 0, 0, w, h)
}

// Justified rows/columns: every photo keeps its own frame, each row is sized
// so it fills the full width, and the rows are then stretched together to
// fill the height. The photos are spread over the rows as evenly as the
// count allows, so the last row is never left with a handful of photos that
// would blow up wider (or taller) than every row above it.
function justified(items, w, h, vertical) {
  const count = items.length
  if (!count) return []
  const along = vertical ? h : w          // length each row fills
  const side = vertical ? w : h           // length the rows stack over
  const ratios = items.map(({ img }) => vertical ? img.height / img.width : img.width / img.height)
  const span = ratios.reduce((sum, ratio) => sum + ratio, 0) || count
  // Rows the set needs: at the height where every row fills the width, this
  // many rows add up to the frame height (a count of photos alone would put
  // the rows too tall and squash them).
  const rows = Math.max(1, Math.min(count, Math.round(Math.sqrt(span * side / along))))
  const base = Math.floor(count / rows)
  const extra = count - base * rows
  const bands = []
  let index = 0
  for (let row = 0; row < rows; row++) {
    const size = base + (row < extra ? 1 : 0)
    const group = items.slice(index, index + size)
    const groupRatios = ratios.slice(index, index + size)
    index += size
    const total = groupRatios.reduce((sum, ratio) => sum + ratio, 0) || 1
    bands.push({ group, ratios: groupRatios, cross: along / total })
  }
  const stack = bands.reduce((sum, band) => sum + band.cross, 0) || 1
  const scale = side / stack
  const result = []
  let offset = 0
  for (const { group, ratios: bandRatios, cross } of bands) {
    const size = cross * scale
    let position = 0
    group.forEach((photo, i) => {
      const length = bandRatios[i] * cross
      result.push(vertical ? { photo, x: offset, y: position, w: size, h: length }
        : { photo, x: position, y: offset, w: length, h: size })
      position += length
    })
    offset += size
  }
  return result
}

function layout(items, w, h, mode) {
  if (items.length === 1 && mode !== 'shape' && mode !== 'wall') return grid(items, 0, 0, w, h)
  const [photo, ...rest] = items
  const inset = Math.min(w, h) * .035
  switch (mode) {
    case 'grid': return memoryWall(items, w, h)
    case 'shape': {
      const shapeName = element('shape').value
      // Letters are masked afterwards with a destination-in composite, so they
      // keep the plain full-area grid. The cross is filled block by block so
      // every cell sits entirely inside the outline; heart/circle are tiled to
      // their own outline so no cell straddles the clip edge by more than a sliver.
      if (shapeName === 'letter') return grid(items, 0, 0, w, h)
      return shapeName === 'cross' ? crossGrid(items, w, h) : shapeGrid(items, w, h, shapeName)
    }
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

/* ── 필름 질감 (그레인 · 빛샘 · 비네트) ── */
let grainTile
function grainPattern(ctx) {
  if (!grainTile) {
    const size = 180
    grainTile = document.createElement('canvas')
    grainTile.width = grainTile.height = size
    const gctx = grainTile.getContext('2d')
    const data = gctx.createImageData(size, size)
    for (let i = 0; i < data.data.length; i += 4) {
      const v = 128 + (Math.random() - .5) * 2 * 64
      data.data[i] = data.data[i + 1] = data.data[i + 2] = v
      data.data[i + 3] = 255
    }
    gctx.putImageData(data, 0, 0)
  }
  return ctx.createPattern(grainTile, 'repeat')
}

function paintFilmGrain(ctx, x, y, w, h, opacity = .1) {
  ctx.save()
  ctx.beginPath()
  ctx.rect(x, y, w, h)
  ctx.clip()
  ctx.globalCompositeOperation = 'overlay'
  ctx.globalAlpha = opacity
  ctx.fillStyle = grainPattern(ctx)
  ctx.fillRect(x, y, w, h)
  ctx.restore()
}

function paintLightLeak(ctx, x, y, w, h, side, strength = 1) {
  ctx.save()
  ctx.beginPath()
  ctx.rect(x, y, w, h)
  ctx.clip()
  ctx.globalCompositeOperation = 'screen'
  const cx = x + w * (side < 0 ? .06 : side > 0 ? .94 : .5)
  const cy = y + h * (.35 + (side === 0 ? .3 : 0))
  const r = Math.max(w, h) * .62
  const leak = ctx.createRadialGradient(cx, cy, 0, cx, cy, r)
  leak.addColorStop(0, `rgba(255,150,70,${.4 * strength})`)
  leak.addColorStop(.45, `rgba(255,95,55,${.16 * strength})`)
  leak.addColorStop(1, 'rgba(255,95,55,0)')
  ctx.fillStyle = leak
  ctx.fillRect(x, y, w, h)
  ctx.restore()
}

function paintVignette(ctx, w, h, strength = .34) {
  ctx.save()
  ctx.globalCompositeOperation = 'multiply'
  const r = Math.max(w, h) * .75
  const vig = ctx.createRadialGradient(w / 2, h / 2, r * .45, w / 2, h / 2, r)
  vig.addColorStop(0, 'rgba(255,255,255,1)')
  vig.addColorStop(1, `rgba(${255 - strength * 255},${255 - strength * 255},${255 - strength * 255},1)`)
  ctx.fillStyle = vig
  ctx.fillRect(0, 0, w, h)
  ctx.restore()
}

/* ── 스튜디오 배경 (가죽 질감 · 조명) ── */
let leatherTile
function leatherPattern(ctx) {
  if (!leatherTile) {
    const size = 240
    leatherTile = document.createElement('canvas')
    leatherTile.width = leatherTile.height = size
    const lctx = leatherTile.getContext('2d')
    lctx.fillStyle = '#808080'
    lctx.fillRect(0, 0, size, size)
    for (let i = 0; i < 46; i++) {
      const bx = Math.random() * size
      const by = Math.random() * size
      const br = size * (.07 + Math.random() * .12)
      const shade = 128 + (Math.random() - .5) * 64
      const blot = lctx.createRadialGradient(bx, by, 0, bx, by, br)
      blot.addColorStop(0, `rgba(${shade},${shade},${shade},.5)`)
      blot.addColorStop(1, 'rgba(128,128,128,0)')
      lctx.fillStyle = blot
      lctx.beginPath()
      lctx.arc(bx, by, br, 0, Math.PI * 2)
      lctx.fill()
    }
    const data = lctx.getImageData(0, 0, size, size)
    for (let i = 0; i < data.data.length; i += 4) {
      const n = (Math.random() - .5) * 26
      data.data[i] = Math.max(0, Math.min(255, data.data[i] + n))
      data.data[i + 1] = Math.max(0, Math.min(255, data.data[i + 1] + n))
      data.data[i + 2] = Math.max(0, Math.min(255, data.data[i + 2] + n))
    }
    lctx.putImageData(data, 0, 0)
    lctx.strokeStyle = 'rgba(0,0,0,.08)'
    lctx.lineWidth = 1
    for (let i = 0; i < 6; i++) {
      const y0 = Math.random() * size
      lctx.beginPath()
      lctx.moveTo(0, y0)
      lctx.bezierCurveTo(size * .3, y0 + (Math.random() - .5) * 40, size * .7, y0 + (Math.random() - .5) * 40, size, y0 + (Math.random() - .5) * 20)
      lctx.stroke()
    }
  }
  return ctx.createPattern(leatherTile, 'repeat')
}

function paintStudioBackdrop(ctx, w, h, baseColor) {
  ctx.save()
  const cx = w * .5
  const cy = h * .38
  const r = Math.max(w, h) * .85
  const base = ctx.createRadialGradient(cx, cy, 0, cx, cy, r)
  base.addColorStop(0, shadeHex(baseColor, 22))
  base.addColorStop(.55, baseColor)
  base.addColorStop(1, shadeHex(baseColor, -26))
  ctx.fillStyle = base
  ctx.fillRect(0, 0, w, h)
  ctx.globalCompositeOperation = 'overlay'
  ctx.globalAlpha = .5
  ctx.fillStyle = leatherPattern(ctx)
  ctx.fillRect(0, 0, w, h)
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = 'source-over'
  paintVignette(ctx, w, h, .3)
  ctx.restore()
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

/* ── 새 구도를 위한 공통 도구 ── */
const activeFilter = () => (element('filter').value === 'none' ? '' : element('filter').value)

function fitGrid(count, w, h) {
  let best = {cols: Math.max(1, count), rows: 1, score: Infinity}
  for (let cols = 1; cols <= Math.max(1, count); cols++) {
    const rows = Math.ceil(count / cols)
    const waste = rows * cols - count
    const aspect = (cols / rows) / Math.max(.0001, w / h)
    const score = waste * 0.9 + Math.abs(Math.log(aspect)) * 2
    if (score < best.score) best = {cols, rows, score}
  }
  return best
}

function seeded(seed) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6D2B79F5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function fillPhoto(ctx, photo, x, y, w, h) {
  paintCover(ctx, photo, x, y, w, h, activeFilter())
}

function clipFill(ctx, photo, x, y, w, h, path) {
  ctx.save()
  ctx.beginPath()
  path(ctx)
  ctx.clip()
  fillPhoto(ctx, photo, x, y, w, h)
  ctx.restore()
}

function circlePath(ctx, cx, cy, r) {
  ctx.beginPath()
  ctx.arc(cx, cy, Math.max(.5, r), 0, Math.PI * 2)
}

function hexPath(ctx, cx, cy, r) {
  ctx.moveTo(cx, cy - r)
  for (let k = 1; k < 6; k++) {
    const angle = -Math.PI / 2 + k * Math.PI / 3
    ctx.lineTo(cx + Math.cos(angle) * r, cy + Math.sin(angle) * r)
  }
  ctx.closePath()
}

function diamondPath(ctx, cx, cy, halfW, halfH) {
  ctx.moveTo(cx, cy - halfH)
  ctx.lineTo(cx + halfW, cy)
  ctx.lineTo(cx, cy + halfH)
  ctx.lineTo(cx - halfW, cy)
  ctx.closePath()
}

function wrapLines(ctx, text, maxWidth, maxLines) {
  const words = String(text).trim().split(/\s+/)
  const lines = []
  let line = ''
  for (const word of words) {
    const next = line ? line + ' ' + word : word
    if (line && ctx.measureText(next).width > maxWidth) {
      lines.push(line)
      line = word
      if (lines.length === maxLines) return lines
    } else {
      line = next
    }
  }
  if (line && lines.length < maxLines) lines.push(line)
  return lines
}

function paintSlip(ctx, w, h, title, subtitle, placement, color) {
  if (!title && !subtitle) return
  const unit = Math.min(w, h)
  ctx.save()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  if (placement === 'top') {
    const shade = ctx.createLinearGradient(0, 0, 0, unit * .12)
    shade.addColorStop(0, 'rgba(8,7,6,.66)')
    shade.addColorStop(1, 'rgba(8,7,6,0)')
    ctx.fillStyle = shade
    ctx.fillRect(0, 0, w, unit * .12)
    if (title) {
      ctx.fillStyle = color || '#F6F0E4'
      ctx.font = `500 ${Math.round(unit * .028)}px ${serifStack}`
      ctx.fillText(title, w / 2, unit * .078, w * .86)
    }
    if (subtitle) {
      ctx.fillStyle = 'rgba(242,236,225,.72)'
      ctx.font = `500 ${Math.round(unit * .015)}px ${serifStack}`
      if ('letterSpacing' in ctx) ctx.letterSpacing = (unit * .0045).toFixed(2) + 'px'
      ctx.fillText(subtitle, w / 2, unit * .108, w * .8)
      if ('letterSpacing' in ctx) ctx.letterSpacing = '0px'
    }
  } else if (placement === 'center') {
    const bandH = unit * (title && subtitle ? .17 : .1)
    const cy = h / 2
    const shade = ctx.createLinearGradient(0, cy - bandH / 2, 0, cy + bandH / 2)
    shade.addColorStop(0, 'rgba(8,7,6,0)')
    shade.addColorStop(.5, 'rgba(8,7,6,.58)')
    shade.addColorStop(1, 'rgba(8,7,6,0)')
    ctx.fillStyle = shade
    ctx.fillRect(0, cy - bandH / 2, w, bandH)
    if (title) {
      ctx.fillStyle = color || '#F6F0E4'
      ctx.font = `500 ${Math.round(unit * .034)}px ${serifStack}`
      ctx.fillText(title, w / 2, cy + (subtitle ? -unit * .01 : unit * .011), w * .86)
    }
    if (subtitle) {
      ctx.fillStyle = 'rgba(242,236,225,.78)'
      ctx.font = `500 ${Math.round(unit * .016)}px ${serifStack}`
      if ('letterSpacing' in ctx) ctx.letterSpacing = (unit * .0045).toFixed(2) + 'px'
      ctx.fillText(subtitle, w / 2, cy + unit * .03, w * .8)
      if ('letterSpacing' in ctx) ctx.letterSpacing = '0px'
    }
  } else {
    const shade = ctx.createLinearGradient(0, h - unit * .12, 0, h)
    shade.addColorStop(0, 'rgba(8,7,6,0)')
    shade.addColorStop(1, 'rgba(8,7,6,.66)')
    ctx.fillStyle = shade
    ctx.fillRect(0, h - unit * .12, w, unit * .12)
    if (title) {
      ctx.fillStyle = color || '#F6F0E4'
      ctx.font = `500 ${Math.round(unit * .028)}px ${serifStack}`
      ctx.fillText(title, w / 2, h - unit * .05 - (subtitle ? unit * .026 : 0), w * .86)
    }
    if (subtitle) {
      ctx.fillStyle = 'rgba(242,236,225,.72)'
      ctx.font = `500 ${Math.round(unit * .015)}px ${serifStack}`
      if ('letterSpacing' in ctx) ctx.letterSpacing = (unit * .0045).toFixed(2) + 'px'
      ctx.fillText(subtitle, w / 2, h - unit * .026, w * .8)
      if ('letterSpacing' in ctx) ctx.letterSpacing = '0px'
    }
  }
  ctx.restore()
}

/* ── 신문 1면 ── */
function drawFrontpage(ctx, w, h, ordered, source) {
  const unit = Math.min(w, h)
  const m = unit * .045
  const line = Math.max(1, unit * .0018)
  const ink = '#241F18'
  ctx.save()
  const paper = ctx.createLinearGradient(0, 0, 0, h)
  paper.addColorStop(0, '#FBF7EE')
  paper.addColorStop(1, '#ECE4D3')
  ctx.fillStyle = paper
  ctx.fillRect(0, 0, w, h)
  const mastSize = Math.round(unit * .082)
  const masthead = (source.title.trim() || 'PICOLLA').toUpperCase()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = ink
  ctx.font = `500 ${mastSize}px ${serifStack}`
  if ('letterSpacing' in ctx) ctx.letterSpacing = (unit * .009).toFixed(2) + 'px'
  ctx.fillText(masthead, w / 2, m + mastSize * .84, w - m * 2)
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px'
  let y = m + mastSize * 1.02
  ctx.fillStyle = ink
  ctx.fillRect(m, y, w - m * 2, line * 1.6)
  ctx.fillRect(m, y + line * 3.4, w - m * 2, line * .7)
  y += line * 3.4 + unit * .034
  const today = new Date()
  const stamp = `${today.getFullYear()}.${String(today.getMonth() + 1).padStart(2, '0')}.${String(today.getDate()).padStart(2, '0')}`
  ctx.font = `600 ${Math.round(unit * .0155)}px ${monoStack}`
  if ('letterSpacing' in ctx) ctx.letterSpacing = (unit * .0022).toFixed(2) + 'px'
  ctx.fillStyle = 'rgba(36,31,24,.62)'
  ctx.textAlign = 'left'
  ctx.fillText(stamp, m, y)
  ctx.textAlign = 'right'
  ctx.fillText(`${ordered.length} ${ordered.length === 1 ? 'MOMENT' : 'MOMENTS'}`, w - m, y)
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px'
  const tiles = []
  if (!ordered.length) { ctx.restore(); return tiles }
  const top = y + unit * .022
  const bottom = h - m
  const gap = unit * .014
  const heroH = (bottom - top) * .46
  const leadW = (w - m * 2) * .62
  const lead = ordered[0]
  fillPhoto(ctx, lead, m, top, leadW, heroH)
  ctx.strokeStyle = 'rgba(36,31,24,.30)'
  ctx.lineWidth = line
  ctx.strokeRect(m + line / 2, top + line / 2, Math.max(1, leadW - line), Math.max(1, heroH - line))
  tiles.push({photo: lead, x: m, y: top, w: leadW, h: heroH})
  let rest = ordered.slice(1)
  const rightX = m + leadW + gap
  const rightW = w - m - rightX
  let contentTop = top
  if (source.subtitle.trim()) {
    ctx.textAlign = 'left'
    ctx.textBaseline = 'top'
    ctx.fillStyle = ink
    ctx.font = `500 ${Math.round(unit * .029)}px ${serifStack}`
    const lines = wrapLines(ctx, source.subtitle.trim(), rightW, 3)
    for (const text of lines) {
      ctx.fillText(text, rightX, contentTop, rightW)
      contentTop += unit * .037
    }
    ctx.fillRect(rightX, contentTop + unit * .006, rightW, line * 1.4)
    contentTop += unit * .028
  }
  const columnArea = top + heroH - contentTop
  if (rest.length && columnArea > unit * .06 && rightW > unit * .06) {
    const take = Math.min(rest.length, columnArea > heroH * .5 ? 2 : 1)
    const group = rest.slice(0, take)
    rest = rest.slice(take)
    for (const tile of grid(group, rightX, contentTop, rightW, columnArea, 1, gap * .5)) {
      fillPhoto(ctx, tile.photo, tile.x, tile.y, tile.w, tile.h)
      tiles.push(tile)
    }
  }
  const bandTop = top + heroH + unit * .028
  if (rest.length && bottom - bandTop > unit * .05) {
    ctx.fillStyle = ink
    ctx.fillRect(m, bandTop - unit * .015, w - m * 2, line * .7)
    const columns = rest.length <= 2 ? rest.length : rest.length <= 6 ? 3 : rest.length <= 12 ? 4 : 5
    for (const tile of grid(rest, m, bandTop, w - m * 2, bottom - bandTop, columns, gap * .45)) {
      fillPhoto(ctx, tile.photo, tile.x, tile.y, tile.w, tile.h)
      tiles.push(tile)
    }
  }
  ctx.restore()
  return tiles
}

/* ── 3폭 트립틱 ── */
function drawTriptych(ctx, w, h, ordered, source) {
  const unit = Math.min(w, h)
  ctx.save()
  const wall = ctx.createLinearGradient(0, 0, 0, h)
  wall.addColorStop(0, '#EBE4D5')
  wall.addColorStop(.55, '#E2DAC9')
  wall.addColorStop(1, '#D3C9B4')
  ctx.fillStyle = wall
  ctx.fillRect(0, 0, w, h)
  const m = unit * .06
  const gap = unit * .026
  const foot = unit * .085
  const panelW = (w - m * 2 - gap * 2) / 3
  const panelH = h - m * 2 - foot
  const tiles = []
  const count = ordered.length
  const base = Math.floor(count / 3)
  const extra = count - base * 3
  const sizes = [base + (extra > 0 ? 1 : 0), base + (extra > 1 ? 1 : 0), base]
  const labels = ['I', 'II', 'III']
  let start = 0
  sizes.forEach((size, index) => {
    if (!size) return
    const group = ordered.slice(start, start + size)
    start += size
    const x = m + index * (panelW + gap)
    ctx.fillStyle = '#F9F5EC'
    ctx.fillRect(x, m, panelW, panelH)
    ctx.strokeStyle = 'rgba(44,39,31,.50)'
    ctx.lineWidth = Math.max(1, unit * .0014)
    ctx.strokeRect(x + .5, m + .5, Math.max(1, panelW - 1), Math.max(1, panelH - 1))
    const inset = unit * .011
    for (const tile of justified(group, panelW - inset * 2, panelH - inset * 2, true)) {
      const box = {photo: tile.photo, x: x + inset + tile.x, y: m + inset + tile.y, w: tile.w, h: tile.h}
      fillPhoto(ctx, box.photo, box.x, box.y, box.w, box.h)
      tiles.push(box)
    }
    ctx.textAlign = 'center'
    ctx.textBaseline = 'alphabetic'
    ctx.fillStyle = 'rgba(44,39,31,.62)'
    ctx.font = `500 ${Math.round(unit * .022)}px ${serifStack}`
    if ('letterSpacing' in ctx) ctx.letterSpacing = (unit * .006).toFixed(2) + 'px'
    ctx.fillText(labels[index], x + panelW / 2, m + panelH + unit * .046)
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px'
  })
  ctx.restore()
  return tiles
}

/* ── 양면 화보 ── */
function drawSpread(ctx, w, h, ordered, source) {
  const unit = Math.min(w, h)
  ctx.save()
  const paper = ctx.createLinearGradient(0, 0, w, 0)
  paper.addColorStop(0, '#EDE5D6')
  paper.addColorStop(.46, '#F6F1E6')
  paper.addColorStop(.54, '#F6F1E6')
  paper.addColorStop(1, '#EDE5D6')
  ctx.fillStyle = paper
  ctx.fillRect(0, 0, w, h)
  const tiles = []
  const mid = w / 2
  const m = unit * .045
  const head = unit * .058
  const footH = unit * .048
  const inner = unit * .018
  const bodyTop = m + head
  const bodyH = Math.max(1, h - m - footH - bodyTop)
  if (ordered.length) {
    const half = Math.ceil(ordered.length / 2)
    const pages = [ordered.slice(0, half), ordered.slice(half)]
    const rects = [
      {x: m + inner, y: bodyTop, w: mid - m - inner * 2, h: bodyH},
      {x: mid + inner, y: bodyTop, w: w - m - mid - inner * 2, h: bodyH}
    ]
    const seam = Math.max(1, unit * .005)
    pages.forEach((group, index) => {
      if (!group.length) return
      const rect = rects[index]
      for (const tile of justified(group, rect.w, rect.h, false)) {
        const box = {photo: tile.photo, x: rect.x + tile.x + seam / 2, y: rect.y + tile.y + seam / 2,
          w: Math.max(1, tile.w - seam), h: Math.max(1, tile.h - seam)}
        fillPhoto(ctx, box.photo, box.x, box.y, box.w, box.h)
        tiles.push(box)
      }
    })
    ctx.textBaseline = 'alphabetic'
    ctx.textAlign = 'left'
    ctx.fillStyle = 'rgba(58,48,34,.62)'
    if (source.title.trim()) {
      ctx.font = `500 ${Math.round(unit * .019)}px ${serifStack}`
      if ('letterSpacing' in ctx) ctx.letterSpacing = (unit * .004).toFixed(2) + 'px'
      ctx.fillText(source.title.trim(), m + inner, m + head * .55, mid - m - inner * 2)
      if ('letterSpacing' in ctx) ctx.letterSpacing = '0px'
    }
    if (source.subtitle.trim()) {
      ctx.textAlign = 'right'
      ctx.font = `500 ${Math.round(unit * .015)}px ${serifStack}`
      ctx.fillText(source.subtitle.trim(), w - m - inner, m + head * .55, mid - m - inner * 2)
    }
    ctx.textAlign = 'center'
    ctx.font = `500 ${Math.round(unit * .015)}px ${serifStack}`
    ctx.fillStyle = 'rgba(58,48,34,.48)'
    ctx.fillText('1', m + inner * 2, h - m * .55)
    ctx.fillText('2', w - m - inner * 2, h - m * .55)
  }
  const shade = ctx.createLinearGradient(mid - unit * .075, 0, mid + unit * .075, 0)
  shade.addColorStop(0, 'rgba(58,46,32,0)')
  shade.addColorStop(.46, 'rgba(52,41,28,.10)')
  shade.addColorStop(.5, 'rgba(36,28,18,.30)')
  shade.addColorStop(.54, 'rgba(52,41,28,.10)')
  shade.addColorStop(1, 'rgba(58,46,32,0)')
  ctx.fillStyle = shade
  ctx.fillRect(mid - unit * .075, 0, unit * .15, h)
  ctx.fillStyle = 'rgba(48,38,26,.16)'
  ctx.fillRect(mid - .5, 0, 1, h)
  ctx.restore()
  return tiles
}

/* ── 폴라로이드 산개 ── */
function drawPolaroid(ctx, w, h, ordered, source) {
  const unit = Math.min(w, h)
  ctx.save()
  const surface = ctx.createRadialGradient(w * .44, h * .32, unit * .08, w * .5, h * .52, Math.max(w, h) * .8)
  surface.addColorStop(0, '#2A231B')
  surface.addColorStop(.6, '#191410')
  surface.addColorStop(1, '#0C0A08')
  ctx.fillStyle = surface
  ctx.fillRect(0, 0, w, h)
  const tiles = []
  const count = ordered.length
  if (count) {
    const rand = seeded(7919 + count * 13)
    const cols = Math.max(1, Math.round(Math.sqrt(count * (w / h) * 1.05)))
    const rows = Math.ceil(count / cols)
    const cellW = w / cols
    const cellH = h / rows
    const cardW = Math.min(cellW * 1.04, cellH * 1.04 * .84)
    const cardH = cardW * 1.2
    const edge = Math.max(2, cardW * .045)
    const bottomEdge = Math.max(4, cardW * .155)
    const photoW = Math.max(1, cardW - edge * 2)
    const photoH = Math.max(1, cardH - edge - bottomEdge)
    for (let row = 0; row < rows; row++) {
      const items = ordered.slice(row * cols, row * cols + cols)
      if (!items.length) break
      const slot = w / cols
      const offset = (w - items.length * slot) / 2
      items.forEach((photo, index) => {
        const cx = offset + (index + .5) * slot + (rand() - .5) * slot * .10
        const cy = (row + .5) * cellH + (rand() - .5) * cellH * .09
        const angle = (rand() - .5) * (count > 24 ? .16 : .26)
        ctx.save()
        ctx.translate(cx, cy)
        ctx.rotate(angle)
        ctx.shadowColor = 'rgba(0,0,0,.58)'
        ctx.shadowBlur = cardW * .12
        ctx.shadowOffsetY = cardW * .05
        ctx.fillStyle = '#FCF9F1'
        roundRect(ctx, -cardW / 2, -cardH / 2, cardW, cardH, cardW * .012)
        ctx.fill()
        ctx.shadowColor = 'transparent'
        ctx.shadowBlur = 0
        ctx.shadowOffsetY = 0
        ctx.save()
        roundRect(ctx, -cardW / 2 + edge, -cardH / 2 + edge, photoW, photoH, cardW * .004)
        ctx.clip()
        fillPhoto(ctx, photo, -photoW / 2, -cardH / 2 + edge, photoW, photoH)
        ctx.restore()
        ctx.strokeStyle = 'rgba(0,0,0,.14)'
        ctx.lineWidth = Math.max(1, cardW * .006)
        ctx.strokeRect(-photoW / 2, -cardH / 2 + edge, photoW, photoH)
        ctx.restore()
        tiles.push({photo, x: cx - cardW / 2, y: cy - cardH / 2, w: cardW, h: cardH, angle})
      })
    }
  }
  ctx.restore()
  paintSlip(ctx, w, h, source.title.trim(), source.subtitle.trim(), source.titlePlacement)
  return tiles
}

/* ── 영화 필름 띠 ── */
function drawFilmstrip(ctx, w, h, ordered, source) {
  const unit = Math.min(w, h)
  ctx.save()
  ctx.fillStyle = '#0A0908'
  ctx.fillRect(0, 0, w, h)
  const tiles = []
  const count = ordered.length
  if (count) {
    const stripCount = count <= 4 ? 1 : count <= 10 ? 2 : count <= 24 ? 3 : 4
    const per = Math.ceil(count / stripCount)
    const bandGap = unit * .024
    const stripH = (h - bandGap * (stripCount - 1)) / stripCount
    const perf = stripH * .135
    const side = unit * .024
    const frameGap = Math.max(1, unit * .004)
    const avail = w - side * 2
    let frameW = (stripH - perf * 2 - stripH * .05) * 1.5
    if (frameW * per + frameGap * (per - 1) > avail) frameW = (avail - frameGap * (per - 1)) / per
    const frameH = frameW / 1.5
    const holeW = perf * .78
    const holeH = perf * .46
    const pitch = holeW * 1.85
    for (let strip = 0; strip < stripCount; strip++) {
      const items = ordered.slice(strip * per, strip * per + per)
      if (!items.length) continue
      const y = strip * (stripH + bandGap)
      ctx.fillStyle = '#141210'
      ctx.fillRect(0, y, w, stripH)
      ctx.fillStyle = 'rgba(238,231,216,.70)'
      for (let hx = unit * .008; hx < w - holeW; hx += pitch) {
        roundRect(ctx, hx, y + perf * .22, holeW, holeH, holeH * .28)
        ctx.fill()
        roundRect(ctx, hx, y + stripH - perf * .68, holeW, holeH, holeH * .28)
        ctx.fill()
      }
      const totalW = frameW * items.length + frameGap * (items.length - 1)
      let x = (w - totalW) / 2
      const imageY = y + (stripH - frameH) / 2
      const filmFilter = [activeFilter(), 'contrast(1.16)', 'saturate(.84)', 'brightness(.96)', 'sepia(.1)'].filter(Boolean).join(' ')
      items.forEach(photo => {
        paintCover(ctx, photo, x, imageY, frameW, frameH, filmFilter)
        ctx.strokeStyle = 'rgba(255,255,255,.06)'
        ctx.lineWidth = Math.max(1, unit * .0008)
        ctx.strokeRect(x + .5, imageY + .5, Math.max(1, frameW - 1), Math.max(1, frameH - 1))
        tiles.push({photo, x, y: imageY, w: frameW, h: frameH})
        x += frameW + frameGap
      })
    }
    paintLightLeak(ctx, 0, 0, w, h, -1, .95)
    paintLightLeak(ctx, 0, 0, w, h, 1, .5)
    paintVignette(ctx, w, h, .32)
    paintFilmGrain(ctx, 0, 0, w, h, .12)
  }
  ctx.restore()
  paintSlip(ctx, w, h, source.title.trim(), source.subtitle.trim(), source.titlePlacement)
  return tiles
}

function shadeHex(hex, amount) {
  const n = parseInt(hex.slice(1), 16)
  const clamp = v => Math.max(0, Math.min(255, v))
  const r = clamp(((n >> 16) & 255) + amount)
  const g = clamp(((n >> 8) & 255) + amount)
  const b = clamp((n & 255) + amount)
  return `rgb(${r},${g},${b})`
}

// 액자: each photo sits behind its own frame band and mat, like a print
// bought from a photo studio rather than a loose photo taped to a page.
function drawFramedGrid(ctx, w, h, ordered, source, style) {
  const unit = Math.min(w, h)
  ctx.save()
  ctx.fillStyle = style.backdrop
  ctx.fillRect(0, 0, w, h)
  const tiles = []
  const count = ordered.length
  if (count) {
    const margin = unit * .052
    const cellGap = unit * .03
    const innerW = Math.max(1, w - margin * 2)
    const innerH = Math.max(1, h - margin * 2)
    const columns = Math.max(1, Math.min(count, Math.round(Math.sqrt(count * innerW / innerH))))
    const cells = grid(ordered, margin, margin, innerW, innerH, columns, cellGap / 2)
    const frameW = Math.max(1, unit * style.frameWidth)
    const matW = Math.max(1, unit * style.matWidth)
    cells.forEach(({ photo, x, y, w: cw, h: ch }) => {
      if (cw <= 0 || ch <= 0) return
      ctx.save()
      ctx.shadowColor = 'rgba(0,0,0,.4)'
      ctx.shadowBlur = unit * .013
      ctx.shadowOffsetY = unit * .006
      const sheen = ctx.createLinearGradient(x, y, x + cw, y + ch)
      sheen.addColorStop(0, shadeHex(style.frameColor, 18))
      sheen.addColorStop(.55, style.frameColor)
      sheen.addColorStop(1, shadeHex(style.frameColor, -22))
      ctx.fillStyle = sheen
      ctx.fillRect(x, y, cw, ch)
      ctx.restore()
      const mx = x + frameW, my = y + frameW, mw = cw - frameW * 2, mh = ch - frameW * 2
      if (mw > 0 && mh > 0) {
        ctx.fillStyle = style.matColor
        ctx.fillRect(mx, my, mw, mh)
      }
      const ix = mx + matW, iy = my + matW, iw = mw - matW * 2, ih = mh - matW * 2
      if (iw > 0 && ih > 0) {
        fillPhoto(ctx, photo, ix, iy, iw, ih)
        tiles.push({ photo, x: ix, y: iy, w: iw, h: ih })
      }
    })
  }
  ctx.restore()
  paintSlip(ctx, w, h, source.title.trim(), source.subtitle.trim(), source.titlePlacement)
  return tiles
}

/* ── 액자: 갤러리 블랙 ── */
function drawFrameGallery(ctx, w, h, ordered, source) {
  return drawFramedGrid(ctx, w, h, ordered, source, {
    backdrop: '#111010', frameColor: '#1E1C19', frameWidth: .013, matColor: '#F5F0E6', matWidth: .024
  })
}

/* ── 액자: 골드 라인 ── */
function drawFrameGold(ctx, w, h, ordered, source) {
  return drawFramedGrid(ctx, w, h, ordered, source, {
    backdrop: '#15120E', frameColor: '#C9A765', frameWidth: .007, matColor: '#15120E', matWidth: .013
  })
}

/* ── 액자: 월넛 우드 ── */
function drawFrameWalnut(ctx, w, h, ordered, source) {
  return drawFramedGrid(ctx, w, h, ordered, source, {
    backdrop: '#0E0C0A', frameColor: '#5B3A24', frameWidth: .02, matColor: '#EDE3D0', matWidth: .018
  })
}

/* ── 우표 시트 ── */
function drawStamp(ctx, w, h, ordered, source) {
  const unit = Math.min(w, h)
  ctx.save()
  ctx.fillStyle = '#E7DCC4'
  ctx.fillRect(0, 0, w, h)
  const tiles = []
  const count = ordered.length
  const m = unit * .045
  const head = unit * .052
  ctx.fillStyle = 'rgba(74,60,42,.72)'
  ctx.font = `600 ${Math.round(unit * .016)}px ${monoStack}`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  if ('letterSpacing' in ctx) ctx.letterSpacing = (unit * .0034).toFixed(2) + 'px'
  ctx.fillText('PICOLLA POST', m, m + head * .34)
  ctx.textAlign = 'right'
  ctx.fillText(`${count} ${count === 1 ? 'STAMP' : 'STAMPS'}`, w - m, m + head * .34)
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px'
  if (count) {
    const areaY = m + head
    const areaH = Math.max(1, h - m - areaY)
    const {cols, rows} = fitGrid(count, w - m * 2, areaH)
    const cellW = (w - m * 2) / cols
    const cellH = areaH / rows
    const ratio = 1.26
    const stampW = Math.min(cellW * .86, cellH * .86 * ratio)
    const stampH = stampW / ratio
    const pitch = stampW / 9
    const bite = pitch * .30
    let index = 0
    for (let row = 0; row < rows && index < count; row++) {
      const used = Math.min(cols, count - index)
      const rowX = m + (w - m * 2 - used * cellW) / 2
      for (let col = 0; col < used; col++) {
        const x = rowX + (col + .5) * cellW - stampW / 2
        const y = areaY + (row + .5) * cellH - stampH / 2
        const photo = ordered[index++]
        ctx.fillStyle = '#FCF8EE'
        ctx.fillRect(x, y, stampW, stampH)
        ctx.fillStyle = '#E7DCC4'
        for (let px = x + pitch / 2; px < x + stampW; px += pitch) {
          circlePath(ctx, px, y, bite)
          ctx.fill()
          circlePath(ctx, px, y + stampH, bite)
          ctx.fill()
        }
        for (let py = y + pitch / 2; py < y + stampH; py += pitch) {
          circlePath(ctx, x, py, bite)
          ctx.fill()
          circlePath(ctx, x + stampW, py, bite)
          ctx.fill()
        }
        const inset = stampW * .07
        fillPhoto(ctx, photo, x + inset, y + inset, stampW - inset * 2, stampH - inset * 2)
        ctx.strokeStyle = 'rgba(74,60,42,.30)'
        ctx.lineWidth = Math.max(1, unit * .0008)
        ctx.strokeRect(x + inset, y + inset, stampW - inset * 2, stampH - inset * 2)
        tiles.push({photo, x, y, w: stampW, h: stampH})
      }
    }
  }
  ctx.restore()
  return tiles
}

/* ── 부채꼴 카드 덱 ── */
function drawFandeck(ctx, w, h, ordered, source) {
  const unit = Math.min(w, h)
  ctx.save()
  const surface = ctx.createRadialGradient(w * .5, h * .92, unit * .08, w * .5, h * .6, Math.max(w, h) * .9)
  surface.addColorStop(0, '#2A2219')
  surface.addColorStop(.55, '#171310')
  surface.addColorStop(1, '#0A0807')
  ctx.fillStyle = surface
  ctx.fillRect(0, 0, w, h)
  const tiles = []
  const count = ordered.length
  if (count) {
    const sweep = Math.max(1.5, Math.min(2.35, 2.6 - count * .03))
    const cardH = Math.max(unit * .22, Math.min(unit * .48, unit * .44 * Math.pow(18 / Math.max(4, count), .28)))
    const cardW = cardH * .74
    const radius = Math.max(cardH * 1.1, w * 1.06 / (2 * Math.sin(sweep / 2)))
    const pivotY = radius + h * .34
    const pad = cardW * .05
    ordered.forEach((photo, index) => {
      const t = count === 1 ? .5 : index / (count - 1)
      const angle = -sweep / 2 + sweep * t
      const cx = w / 2 + Math.sin(angle) * radius
      const cy = pivotY - Math.cos(angle) * radius
      ctx.save()
      ctx.translate(cx, cy)
      ctx.rotate(angle)
      ctx.shadowColor = 'rgba(0,0,0,.6)'
      ctx.shadowBlur = cardW * .18
      ctx.shadowOffsetY = cardW * .05
      ctx.fillStyle = '#FBF7EE'
      roundRect(ctx, -cardW / 2, -cardH / 2, cardW, cardH, cardW * .05)
      ctx.fill()
      ctx.shadowColor = 'transparent'
      ctx.shadowBlur = 0
      ctx.shadowOffsetY = 0
      ctx.save()
      roundRect(ctx, -cardW / 2 + pad, -cardH / 2 + pad, cardW - pad * 2, cardH - pad * 2, cardW * .035)
      ctx.clip()
      fillPhoto(ctx, photo, -cardW / 2 + pad, -cardH / 2 + pad, cardW - pad * 2, cardH - pad * 2)
      ctx.restore()
      ctx.restore()
      tiles.push({photo, x: cx - cardW / 2, y: cy - cardH / 2, w: cardW, h: cardH, angle})
    })
  }
  ctx.restore()
  paintSlip(ctx, w, h, source.title.trim(), source.subtitle.trim(), source.titlePlacement)
  return tiles
}

/* ── 대각선 띠 ── */
function drawDiagonal(ctx, w, h, ordered, source) {
  const unit = Math.min(w, h)
  ctx.save()
  const base = ctx.createLinearGradient(0, 0, w, h)
  base.addColorStop(0, '#161310')
  base.addColorStop(1, '#0A0807')
  ctx.fillStyle = base
  ctx.fillRect(0, 0, w, h)
  const tiles = []
  const count = ordered.length
  if (count) {
    const angle = -.26
    const cos = Math.cos(angle)
    const sin = Math.sin(angle)
    const boxW = Math.abs(w * cos) + Math.abs(h * sin)
    const boxH = Math.abs(w * sin) + Math.abs(h * cos)
    const bands = count <= 4 ? 1 : count <= 9 ? 2 : count <= 20 ? 3 : 4
    const per = Math.ceil(count / bands)
    const bandGap = unit * .012
    const bandH = boxH / bands
    ctx.translate(w / 2, h / 2)
    ctx.rotate(angle)
    let start = 0
    for (let band = 0; band < bands; band++) {
      const group = ordered.slice(start, start + per)
      start += per
      if (!group.length) continue
      const top = -boxH / 2 + band * bandH
      for (const tile of justified(group, boxW, Math.max(1, bandH - bandGap), false)) {
        const x = -boxW / 2 + tile.x
        const y = top + bandGap / 2 + tile.y
        fillPhoto(ctx, tile.photo, x, y, tile.w, tile.h)
        const cxr = x + tile.w / 2
        const cyr = y + tile.h / 2
        const cx = w / 2 + cxr * cos - cyr * sin
        const cy = h / 2 + cxr * sin + cyr * cos
        tiles.push({photo: tile.photo, x: cx - tile.w / 2, y: cy - tile.h / 2, w: tile.w, h: tile.h, angle})
      }
    }
  }
  ctx.restore()
  paintSlip(ctx, w, h, source.title.trim(), source.subtitle.trim(), source.titlePlacement)
  return tiles
}

/* ── 황금비율 ── */
function goldenRegions(w, h) {
  const p = .618
  const heroW = w * p
  const heroH = h * p
  return [
    {x: 0, y: 0, w: heroW, h: heroH},
    {x: heroW, y: 0, w: w - heroW, h: heroH},
    {x: 0, y: heroH, w: heroW, h: h - heroH},
    {x: heroW, y: heroH, w: w - heroW, h: h - heroH}
  ]
}

function drawGolden(ctx, w, h, ordered, source) {
  const unit = Math.min(w, h)
  ctx.save()
  ctx.fillStyle = '#F4EFE4'
  ctx.fillRect(0, 0, w, h)
  const tiles = []
  const count = ordered.length
  if (count) {
    const regions = goldenRegions(w, h)
    const gap = Math.max(1, unit * .007)
    const inset = region => ({x: region.x, y: region.y, w: Math.max(1, region.w - gap), h: Math.max(1, region.h - gap)})
    const hero = inset(regions[0])
    const lead = ordered[0]
    fillPhoto(ctx, lead, hero.x, hero.y, hero.w, hero.h)
    tiles.push({photo: lead, x: hero.x, y: hero.y, w: hero.w, h: hero.h})
    const rest = ordered.slice(1)
    const zones = [regions[1], regions[2], regions[3]].map(inset)
    if (rest.length) {
      const weights = zones.map(zone => zone.w * zone.h)
      const totalWeight = weights.reduce((a, b) => a + b, 0)
      const counts = []
      let assigned = 0
      weights.forEach((weight, index) => {
        if (index === weights.length - 1) {
          counts.push(rest.length - assigned)
          return
        }
        const share = Math.min(rest.length - assigned, Math.max(1, Math.round(rest.length * weight / totalWeight)))
        counts.push(share)
        assigned += share
      })
      let cursor = 0
      zones.forEach((zone, index) => {
        const take = Math.max(0, Math.min(counts[index], rest.length - cursor))
        if (!take) return
        const group = rest.slice(cursor, cursor + take)
        cursor += take
        const fit = fitGrid(take, zone.w, zone.h)
        for (const tile of grid(group, zone.x, zone.y, zone.w, zone.h, fit.cols, gap * .35)) {
          fillPhoto(ctx, tile.photo, tile.x, tile.y, tile.w, tile.h)
          tiles.push(tile)
        }
      })
    }
    ctx.strokeStyle = 'rgba(210,180,134,.34)'
    ctx.lineWidth = Math.max(1, unit * .0012)
    const p = .618
    ctx.beginPath()
    ctx.moveTo(w * p, 0)
    ctx.lineTo(w * p, h)
    ctx.moveTo(0, h * p)
    ctx.lineTo(w, h * p)
    ctx.stroke()
  }
  ctx.restore()
  paintSlip(ctx, w, h, source.title.trim(), source.subtitle.trim(), source.titlePlacement)
  return tiles
}

/* ── 육각 벌집 ── */
function drawHoneycomb(ctx, w, h, ordered, source) {
  const unit = Math.min(w, h)
  ctx.save()
  const base = ctx.createLinearGradient(0, 0, w, h)
  base.addColorStop(0, '#191208')
  base.addColorStop(1, '#0A0806')
  ctx.fillStyle = base
  ctx.fillRect(0, 0, w, h)
  const tiles = []
  const count = ordered.length
  if (count) {
    const {cols, rows} = fitGrid(count, w, h)
    const sqrt3 = Math.sqrt(3)
    const r = Math.min(w / (cols * sqrt3 + .5), h / (2 + (rows - 1) * 1.5))
    const pitchX = sqrt3 * r
    const pitchY = 1.5 * r
    let index = 0
    for (let row = 0; row < rows && index < count; row++) {
      const used = Math.min(cols, count - index)
      const rowWidth = used * pitchX
      const rowStart = (w - rowWidth) / 2 + pitchX / 2
      const cy = (h - (2 * r + (rows - 1) * pitchY)) / 2 + r + row * pitchY
      for (let col = 0; col < used; col++) {
        const cx = rowStart + col * pitchX
        const photo = ordered[index++]
        clipFill(ctx, photo, cx - pitchX / 2, cy - r, pitchX, 2 * r, c => hexPath(c, cx, cy, r * .955))
        tiles.push({photo, x: cx - pitchX / 2, y: cy - r, w: pitchX, h: 2 * r})
      }
    }
  }
  ctx.restore()
  paintSlip(ctx, w, h, source.title.trim(), source.subtitle.trim(), source.titlePlacement)
  return tiles
}

/* ── 마름모 격자 ── */
function drawDiamond(ctx, w, h, ordered, source) {
  const unit = Math.min(w, h)
  ctx.save()
  const base = ctx.createLinearGradient(0, 0, 0, h)
  base.addColorStop(0, '#16130F')
  base.addColorStop(1, '#0A0806')
  ctx.fillStyle = base
  ctx.fillRect(0, 0, w, h)
  const tiles = []
  const count = ordered.length
  if (count) {
    const {cols, rows} = fitGrid(count, w, h)
    const cellW = w / cols
    const cellH = h / rows
    const halfW = cellW * .47
    const halfH = cellH * .47
    let index = 0
    for (let row = 0; row < rows && index < count; row++) {
      const used = Math.min(cols, count - index)
      for (let col = 0; col < used; col++) {
        const cx = (w - used * cellW) / 2 + (col + .5) * cellW
        const cy = (row + .5) * cellH
        const photo = ordered[index++]
        clipFill(ctx, photo, cx - halfW, cy - halfH, halfW * 2, halfH * 2, c => diamondPath(c, cx, cy, halfW, halfH))
        ctx.save()
        ctx.beginPath()
        diamondPath(ctx, cx, cy, halfW, halfH)
        ctx.strokeStyle = 'rgba(210,180,134,.26)'
        ctx.lineWidth = Math.max(1, unit * .0014)
        ctx.stroke()
        ctx.restore()
        tiles.push({photo, x: cx - halfW, y: cy - halfH, w: halfW * 2, h: halfH * 2})
      }
    }
  }
  ctx.restore()
  paintSlip(ctx, w, h, source.title.trim(), source.subtitle.trim(), source.titlePlacement)
  return tiles
}

/* ── 방사형 ── */
function drawMandala(ctx, w, h, ordered, source) {
  const unit = Math.min(w, h)
  const cx = w / 2
  const cy = h / 2
  ctx.save()
  const bg = ctx.createRadialGradient(cx, cy, unit * .03, cx, cy, Math.max(w, h) * .72)
  bg.addColorStop(0, '#2C2218')
  bg.addColorStop(.5, '#17120D')
  bg.addColorStop(1, '#0A0806')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, w, h)
  const tiles = []
  const count = ordered.length
  if (count) {
    const lead = ordered[0]
    const rest = ordered.slice(1)
    const r0 = unit * (rest.length <= 3 ? .21 : rest.length <= 8 ? .18 : .15)
    circlePath(ctx, cx, cy, r0 * 1.045)
    ctx.fillStyle = 'rgba(210,180,134,.26)'
    ctx.fill()
    clipFill(ctx, lead, cx - r0, cy - r0, r0 * 2, r0 * 2, c => { c.arc(cx, cy, r0, 0, Math.PI * 2) })
    tiles.push({photo: lead, x: cx - r0, y: cy - r0, w: r0 * 2, h: r0 * 2})
    if (rest.length) {
      const maxR = Math.min(w, h) * .5 - unit * .018
      let rad = Math.sqrt(Math.max(1, maxR * maxR - Math.pow(r0 * 1.75, 2)) / rest.length) * .86
      let rings = []
      for (let attempt = 0; attempt < 8; attempt++) {
        rings = []
        const step = Math.max(unit * .02, rad * 2.18)
        for (let orbit = r0 * 1.75; orbit <= maxR + .5; orbit += step) {
          const cap = Math.max(3, Math.floor(2 * Math.PI * orbit / (rad * 2.15)))
          rings.push({orbit, cap})
        }
        const totalCap = rings.reduce((sum, ring) => sum + ring.cap, 0)
        if (totalCap >= rest.length && (rings.length >= 2 || rest.length <= 7)) break
        rad *= .84
      }
      const totalCap = Math.max(1, rings.reduce((sum, ring) => sum + ring.cap, 0))
      ctx.strokeStyle = 'rgba(210,180,134,.12)'
      ctx.lineWidth = Math.max(1, unit * .0008)
      rings.forEach(ring => {
        circlePath(ctx, cx, cy, ring.orbit)
        ctx.stroke()
      })
      let index = 0
      rings.forEach((ring, ringIndex) => {
        const share = ringIndex === rings.length - 1
          ? rest.length - index
          : Math.round(rest.length * ring.cap / totalCap)
        const n = Math.max(0, Math.min(ring.cap, share, rest.length - index))
        if (!n) return
        const rr = Math.min(rad, ring.orbit * Math.sin(Math.PI / Math.max(2, n)) * .92)
        for (let j = 0; j < n; j++) {
          const angle = -Math.PI / 2 + (j + .5) * Math.PI * 2 / n
          const px = cx + Math.cos(angle) * ring.orbit
          const py = cy + Math.sin(angle) * ring.orbit
          const photo = rest[index++]
          clipFill(ctx, photo, px - rr, py - rr, rr * 2, rr * 2, c => { c.arc(px, py, rr, 0, Math.PI * 2) })
          tiles.push({photo, x: px - rr, y: py - rr, w: rr * 2, h: rr * 2})
        }
      })
    }
  }
  ctx.restore()
  paintSlip(ctx, w, h, source.title.trim(), source.subtitle.trim(), source.titlePlacement)
  return tiles
}

/* ── 타임라인 ── */
function drawTimeline(ctx, w, h, ordered, source) {
  const unit = Math.min(w, h)
  ctx.save()
  const paper = ctx.createLinearGradient(0, 0, 0, h)
  paper.addColorStop(0, '#F3EDE0')
  paper.addColorStop(1, '#E5DCCA')
  ctx.fillStyle = paper
  ctx.fillRect(0, 0, w, h)
  const tiles = []
  const count = ordered.length
  const top = unit * .075
  const bottom = h - unit * .075
  const axisX = w * .5
  const line = Math.max(1, unit * .0012)
  const photoDate = photo => photo.exifDate || (photo.file.lastModified ? new Date(photo.file.lastModified) : null)
  const fmt = d => `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`
  const stamps = ordered.map(photoDate).filter(Boolean)
  const rangeLabel = stamps.length
    ? (() => {
        const min = fmt(new Date(Math.min(...stamps)))
        const max = fmt(new Date(Math.max(...stamps)))
        return min === max ? min : `${min}  –  ${max}`
      })()
    : ''
  ctx.strokeStyle = 'rgba(58,48,34,.35)'
  ctx.lineWidth = line
  ctx.beginPath()
  ctx.moveTo(axisX, top - unit * .02)
  ctx.lineTo(axisX, bottom + unit * .02)
  ctx.stroke()
  if (count) {
    const wide = count > 8
    const perSide = wide ? 2 : 1
    const rows = Math.max(1, Math.ceil(count / (perSide * 2)))
    const rowH = (bottom - top) / rows
    const offAxis = unit * .038
    const sideSpace = axisX - unit * .05
    const photoW = wide
      ? Math.max(6, Math.min(sideSpace / 2 - unit * .012, rowH * 1.5))
      : Math.max(6, Math.min(w * .34, rowH * 1.5))
    const photoH = Math.max(4, rowH * .86)
    const slotGap = unit * .008
    let index = 0
    for (let row = 0; row < rows && index < count; row++) {
      const cy = top + (row + .5) * rowH
      const left = []
      const right = []
      for (let j = 0; j < perSide && index < count; j++) left.push(ordered[index++])
      for (let j = 0; j < perSide && index < count; j++) right.push(ordered[index++])
      const lead = row % 2 === 0 ? 'right' : 'left'
      circlePath(ctx, axisX, cy, Math.max(1.5, unit * .0055))
      ctx.fillStyle = '#8C6E42'
      ctx.fill()
      const place = (group, side) => {
        group.forEach((photo, slot) => {
          const y = cy - photoH / 2
          const x = side === 'left'
            ? axisX - offAxis - (group.length - slot) * (photoW + slotGap) + slotGap
            : axisX + offAxis + slot * (photoW + slotGap)
          fillPhoto(ctx, photo, x, y, photoW, photoH)
          ctx.strokeStyle = 'rgba(58,48,34,.22)'
          ctx.lineWidth = line
          ctx.strokeRect(x + .5, y + .5, Math.max(1, photoW - 1), Math.max(1, photoH - 1))
          const near = side === 'left' ? x + photoW : x
          ctx.strokeStyle = 'rgba(58,48,34,.30)'
          ctx.beginPath()
          ctx.moveTo(near, cy)
          ctx.lineTo(side === 'left' ? axisX - unit * .012 : axisX + unit * .012, cy)
          ctx.stroke()
          tiles.push({photo, x, y, w: photoW, h: photoH})
        })
      }
      if (lead === 'left') {
        place(left, 'left')
        place(right, 'right')
      } else {
        place(right, 'right')
        place(left, 'left')
      }
    }
    if (rangeLabel) {
      ctx.font = `600 ${Math.round(unit * .0165)}px ${monoStack}`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      const textW = ctx.measureText(rangeLabel).width
      const padX = unit * .016
      const pillH = unit * .032
      const pillW = textW + padX * 2
      const cy = h / 2
      roundRect(ctx, axisX - pillW / 2, cy - pillH / 2, pillW, pillH, pillH / 2)
      ctx.fillStyle = '#E5DCCA'
      ctx.fill()
      ctx.strokeStyle = 'rgba(58,48,34,.4)'
      ctx.lineWidth = line
      ctx.stroke()
      ctx.fillStyle = '#4A3D28'
      ctx.fillText(rangeLabel, axisX, cy + unit * .0015)
    }
    if (source.title.trim() || source.subtitle.trim()) {
      ctx.textAlign = 'left'
      ctx.textBaseline = 'alphabetic'
      ctx.fillStyle = 'rgba(58,48,34,.66)'
      if (source.title.trim()) {
        ctx.font = `500 ${Math.round(unit * .021)}px ${serifStack}`
        ctx.fillText(source.title.trim(), unit * .045, unit * .05, w * .6)
      }
      if (source.subtitle.trim()) {
        ctx.font = `500 ${Math.round(unit * .014)}px ${serifStack}`
        ctx.fillStyle = 'rgba(58,48,34,.5)'
        ctx.fillText(source.subtitle.trim(), unit * .045, unit * .05 + unit * .026, w * .6)
      }
    }
  }
  ctx.restore()
  return tiles
}

const specialLayouts = {
  exhibition: drawExhibition,
  contactsheet: drawContactSheet,
  frontpage: drawFrontpage,
  triptych: drawTriptych,
  spread: drawSpread,
  polaroid: drawPolaroid,
  filmstrip: drawFilmstrip,
  stamp: drawStamp,
  fandeck: drawFandeck,
  diagonal: drawDiagonal,
  golden: drawGolden,
  honeycomb: drawHoneycomb,
  diamond: drawDiamond,
  mandala: drawMandala,
  timeline: drawTimeline,
  'frame-gallery': drawFrameGallery,
  'frame-gold': drawFrameGold,
  'frame-walnut': drawFrameWalnut
}

// The heart is drawn as two bezier curves with no closed-form bounding box,
// so its extent (at radius 1) is found once by sampling both curves.
const heartUnitBBox = (() => {
  const p0 = { x: 0, y: 1 }, c1 = { x: -2, y: -.35 }, c2 = { x: -.65, y: -1.48 }, p1 = { x: 0, y: -.47 }
  const c3 = { x: .65, y: -1.48 }, c4 = { x: 2, y: -.35 }, p2 = { x: 0, y: 1 }
  let minX = 0, maxX = 0, minY = 1, maxY = 1
  const sample = (a, b, c, d) => {
    for (let i = 1; i <= 48; i++) {
      const t = i / 48, mt = 1 - t
      const x = mt ** 3 * a.x + 3 * mt * mt * t * b.x + 3 * mt * t * t * c.x + t ** 3 * d.x
      const y = mt ** 3 * a.y + 3 * mt * mt * t * b.y + 3 * mt * t * t * c.y + t ** 3 * d.y
      if (x < minX) minX = x; if (x > maxX) maxX = x
      if (y < minY) minY = y; if (y > maxY) maxY = y
    }
  }
  sample(p0, c1, c2, p1)
  sample(p1, c3, c4, p2)
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY }
})()

// The clip path for a shape composition, in coordinates centered on (0,0),
// plus its own tight bounding box (not the full canvas) so a photo grid can
// be sized to the shape instead of to the whole frame.
function shapeOutline(name, radius) {
  const path = new Path2D()
  const square = { x: -radius, y: -radius, w: radius * 2, h: radius * 2 }
  switch (name) {
    case 'circle':
      path.arc(0, 0, radius, 0, Math.PI * 2)
      return { path, bbox: square }
    case 'cross': {
      const n = radius / 3
      const points = [[-1,-3],[1,-3],[1,-1],[3,-1],[3,1],[1,1],[1,3],[-1,3],[-1,1],[-3,1],[-3,-1],[-1,-1]]
      points.forEach(([x, y], i) => i ? path.lineTo(x * n, y * n) : path.moveTo(x * n, y * n))
      path.closePath()
      return { path, bbox: square }
    }
    case 'heart':
      path.moveTo(0, radius)
      path.bezierCurveTo(-2 * radius, -.35 * radius, -.65 * radius, -1.48 * radius, 0, -.47 * radius)
      path.bezierCurveTo(.65 * radius, -1.48 * radius, 2 * radius, -.35 * radius, 0, radius)
      path.closePath()
      return { path, bbox: { x: heartUnitBBox.x * radius, y: heartUnitBBox.y * radius,
        w: heartUnitBBox.w * radius, h: heartUnitBBox.h * radius } }
    default:
      return { path, bbox: square }
  }
}

function mask(ctx, w, h) {
  const radius = Math.min(w, h) * .44
  const { path } = shapeOutline(element('shape').value, radius)
  // Build the clip centered on the frame, then undo the translate so the
  // tiles drawn afterwards can keep using plain top-left-origin coordinates.
  // (No save/restore here: the clip is meant to stay until draw()'s own
  // outer restore, once every tile for this composition has been painted.)
  ctx.translate(w / 2, h / 2)
  ctx.clip(path)
  ctx.translate(-w / 2, -h / 2)
}

// Tiles the cross's own three blocks — the vertical bar and the two arms —
// instead of a rectangle trimmed by the outline. The blocks meet the outline
// exactly, so no cell is ever cut in half by the mask and no photo is left
// out, and each block gives its rows an equal share of its width, so a block
// holding an odd photo count never stretches a last row.
function crossGrid(items, w, h) {
  if (!items.length) return []
  const radius = Math.min(w, h) * .44
  const arm = radius * 2 / 3          // arm width; the cross spans 3 arms each way
  const cx = w / 2, cy = h / 2
  const blocks = [
    { x: cx - arm / 2, y: cy - arm * 1.5, w: arm, h: arm * 3 },
    { x: cx - arm * 1.5, y: cy - arm / 2, w: arm, h: arm },
    { x: cx + arm / 2, y: cy - arm / 2, w: arm, h: arm }
  ]
  // Both arms take the same count so the cross stays symmetric; the bar takes
  // the rest, which keeps its photos the same size as the arms' on average.
  const armCount = Math.min(Math.round(items.length / 5), Math.floor((items.length - 1) / 2))
  const counts = [items.length - armCount * 2, armCount, armCount]
  const tiles = []
  let taken = 0
  blocks.forEach((block, b) => {
    const count = counts[b]
    if (!count) return
    const columns = Math.max(1, Math.round(Math.sqrt(count * block.w / block.h)))
    const rows = Math.ceil(count / columns)
    const base = Math.floor(count / rows)
    const extra = count - base * rows
    let y = block.y
    let index = taken
    for (let row = 0; row < rows; row++) {
      const inRow = base + (row < extra ? 1 : 0)
      const cellW = block.w / Math.max(1, inRow)
      const cellH = block.h / rows
      for (let col = 0; col < inRow && index < taken + count; col++) {
        tiles.push({ photo: items[index++], x: block.x + col * cellW, y, w: cellW, h: cellH })
      }
      y += cellH
    }
    taken += count
  })
  return tiles.length ? tiles : grid(items, 0, 0, w, h)
}

// Tiles a heart/circle composition over the shape's own bounding box
// (instead of the whole canvas) and drops any cell whose center falls
// outside the outline, so the global clip only ever trims a cell's edge
// rather than cutting a tile roughly in half.
function shapeGrid(items, w, h, shapeName) {
  if (!items.length) return []
  const cx = w / 2, cy = h / 2
  const radius = Math.min(w, h) * .44
  const { path, bbox } = shapeOutline(shapeName, radius)
  if (!shapeGrid._probe) shapeGrid._probe = document.createElement('canvas').getContext('2d')
  const probe = shapeGrid._probe
  const inside = (x, y) => probe.isPointInPath(path, x - cx, y - cy)
  const tiles = grid(items, cx + bbox.x, cy + bbox.y, bbox.w, bbox.h)
  const kept = tiles.filter(t => inside(t.x + t.w / 2, t.y + t.h / 2))
  return kept.length ? kept : tiles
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
  const titlePlacement = element('title-placement').value
  const overlayTitle = titlePlacement === 'center'
  const band = unit * ((title ? .09 : 0) + (subtitle ? .06 : 0))
  const photoHeight = overlayTitle ? h : h - band
  const offsetY = !overlayTitle && titlePlacement === 'top' ? band : 0
  const background = element('color').value
  const ordered = element('sort').checked
    ? [...photos].sort((a, b) => a.file.lastModified - b.file.lastModified)
    : photos
  const gap = Number(element('gap').value) * unit / 1080
  const shade = element('shadow').checked
  const special = specialLayouts[mode]
  if (special) {
    const painted = special(ctx, w, h, ordered, { title, subtitle, gap, titlePlacement })
    if (canvas === preview) previewTiles = painted
    return
  }
  ctx.save()
  ctx.translate(0, offsetY)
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
    ctx.save()
    ctx.translate(0, offsetY)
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
    ctx.restore()
  }
  ctx.globalCompositeOperation = 'destination-over'
  if (backgroundMode !== 'transparent' || element('format').value === 'jpeg') {
    if (mode === 'grid') {
      paintStudioBackdrop(ctx, w, h, background)
    } else {
      ctx.fillStyle = background
      ctx.fillRect(0, 0, w, h)
    }
  }
  ctx.globalCompositeOperation = 'source-over'
  if (overlayTitle) {
    paintSlip(ctx, w, h, title, subtitle, 'center')
  } else {
    ctx.fillStyle = ['#29292c', '#000000'].includes(background) && backgroundMode !== 'transparent' ? '#fff' : '#252620'
    if (titlePlacement === 'top') {
      const pad = unit * .055
      if (title) {
        ctx.font = `700 ${unit * .053}px system-ui`
        ctx.fillText(title, w / 2, pad + unit * .04, w * .9)
      }
      if (subtitle) {
        ctx.font = `${unit * .03}px system-ui`
        ctx.fillText(subtitle, w / 2, pad + (title ? unit * .082 : unit * .022), w * .9)
      }
    } else {
      if (title) {
        ctx.font = `700 ${unit * .053}px system-ui`
        ctx.fillText(title, w / 2, photoHeight + unit * .048, w * .9)
      }
      if (subtitle) {
        ctx.font = `${unit * .03}px system-ui`
        ctx.fillText(subtitle, w / 2, h - unit * .032, w * .9)
      }
    }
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
  element('open-folder').textContent = '사진 열기'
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
  const homeTarget = element('browse') || element('home')
  if (homeTarget) homeTarget.focus()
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

// Minimal EXIF reader: pulls just DateTimeOriginal (falling back to DateTime)
// out of a JPEG's APP1 segment, so the timeline composition can show when
// the photos were actually taken instead of whenever the file happens to
// have been last touched on disk. Reads from the original file, since the
// app re-encodes every photo to WebP for memory, which drops all EXIF.
async function readExifDate(file) {
  try {
    const buf = await file.slice(0, 131072).arrayBuffer()
    const view = new DataView(buf)
    if (view.getUint16(0) !== 0xFFD8) return null
    let offset = 2
    while (offset + 4 <= view.byteLength) {
      const marker = view.getUint16(offset)
      if ((marker & 0xFF00) !== 0xFF00) break
      const segLength = view.getUint16(offset + 2)
      if (marker === 0xFFE1 && offset + 4 + 6 <= view.byteLength && view.getUint32(offset + 4) === 0x45786966) {
        const tiffStart = offset + 4 + 6
        const little = view.getUint16(tiffStart) === 0x4949
        const u16 = o => view.getUint16(o, little)
        const u32 = o => view.getUint32(o, little)
        const readIFD = ifdOffset => {
          const count = u16(ifdOffset)
          const entries = {}
          for (let i = 0; i < count; i++) {
            const entryOffset = ifdOffset + 2 + i * 12
            entries[u16(entryOffset)] = { numValues: u32(entryOffset + 4), valueOffset: entryOffset + 8 }
          }
          return entries
        }
        const readAscii = entry => {
          if (!entry) return null
          const len = entry.numValues
          const dataOffset = len <= 4 ? entry.valueOffset : tiffStart + u32(entry.valueOffset)
          let str = ''
          for (let i = 0; i < len - 1; i++) str += String.fromCharCode(view.getUint8(dataOffset + i))
          return str
        }
        const ifd0 = readIFD(tiffStart + u32(tiffStart + 4))
        const exifIFD = ifd0[0x8769] ? readIFD(tiffStart + u32(ifd0[0x8769].valueOffset)) : null
        const dateStr = (exifIFD && readAscii(exifIFD[0x9003])) || readAscii(ifd0[0x0132])
        const m = dateStr && dateStr.match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/)
        if (!m) return null
        const [, Y, Mo, D, h, mi, s] = m.map(Number)
        return new Date(Y, Mo - 1, D, h, mi, s)
      }
      offset += 2 + segLength
    }
  } catch {}
  return null
}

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
  const buttons = ['add', 'open-folder', 'demo'].map(element).filter(Boolean)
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
      const exifDate = await readExifDate(file)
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
        loaded[index] = { file, img: decoded, url, exifDate }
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

element('add').onclick = () => element('files').click()
const folderDialog = element('folder-dialog')
const directoryInput = element('directory')
element('open-folder').onclick = () => folderDialog.showModal()
element('choose-folder').onclick = () => {
  if ('webkitdirectory' in directoryInput) directoryInput.click()
  else { folderDialog.close(); element('files').click() }
}
const sampleFiles = Array.from({length: 20}, (_, index) => String(index + 1).padStart(2, '0') + '.jpg')
async function loadSamples() {
  const scan = sampleFiles.map(name => ({
    path: '',
    read: async () => {
      const response = await fetch('samples/' + name)
      if (!response.ok) throw new Error('Example photo unavailable')
      return new File([await response.blob()], name, {type:'image/jpeg', lastModified:0})
    }
  }))
  await addPhotos([], [{name:'예시 사진 20장', scan}], true)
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

const settings = ['layout', 'size', 'shape', 'letter', 'title', 'subtitle', 'title-placement', 'filter', 'color', 'date', 'gap', 'shadow', 'sort', 'format']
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
