const element = id => document.getElementById(id)
/* Language: the Korean source string, with values for its {placeholders}.
   i18n.js holds the English copy; the node tests run without it, so Korean
   comes back unchanged there. */
const L = (source, vars) => typeof window !== 'undefined' && window.PicollaLang
  ? window.PicollaLang.text(source, vars)
  : vars
    ? source.replace(/\{(\w+)\}/g, (whole, key) => (vars[key] != null ? String(vars[key]) : whole))
    : source
const photos = []
let backgroundMode = 'color'
const preview = element('preview')
let loading = false
let view = 'welcome'
let projectName = ''
let lastFolders = null
let exampleProject = false
let selectedPhoto
let lastRemoved
let previewTiles = []
let statusTimer = 0
const layoutNotes = {
  grid: '사진을 자르지 않고 원래 비율로', rows: '가로 줄에 사진 전체 담기', columns: '세로 줄에 사진 전체 담기',
  stack: '인화 사진을 겹쳐 쌓은 판',
  mosaic: '대표 사진과 나머지 사진을 함께', magazine: '대표 사진 아래에 추억 모으기',
  exhibition: '여백과 제목이 있는 한 장', frontpage: '대표 사진과 작은 사진을 신문처럼',
  contactsheet: '사진을 차례로 담은 필름 시트', filmstrip: '사진 수에 맞춰 이어지는 필름',
  timeline: '날짜 순서대로 모아 보는 기록', 'frame-gallery': '작품 전체를 하나의 검은 액자로',
  'frame-gold': '작품 전체를 하나의 금색 액자로', 'frame-walnut': '작품 전체를 하나의 나무 액자로',
  'frame-oak': '작품 전체를 하나의 밝은 오크 액자로', arch: '둥근 아치 창으로 잘린 화보',
  diptych: '큰 사진 두 장과 나머지의 균형'
}
const compositions = Array.from(element('layout').options, option => ({
  mode: option.value, name: option.label,
  group: option.parentElement.label || '구도',
  note: layoutNotes[option.value] || '사진으로 미리 보고 선택하세요'
})).sort((a,b) => {
  const order=['grid','frame-walnut','exhibition','mosaic','rows','columns'];
  return (order.includes(a.mode)?order.indexOf(a.mode):99)-(order.includes(b.mode)?order.indexOf(b.mode):99)
})
let layoutFilter = '전체'
let layoutPreviewRun = 0


function showStatus(text) {
  const status = element('status')
  status.textContent = text
  clearTimeout(statusTimer)
  statusTimer = 0
  if (loading) return
  statusTimer = setTimeout(() => { status.textContent = ''; statusTimer = 0 }, 4000)
}

// Balance row populations before sizing cells so a short trailing row never
// leaves a handful of isolated photos beneath the main composition.
function grid(items, x, y, w, h, columns = Math.ceil(Math.sqrt(items.length * w / h)), gap = 0) {
  if (!items.length || w <= 0 || h <= 0) return []
  columns = Math.max(1, Math.min(columns, items.length))
  const rows = Math.ceil(items.length / columns)
  const base = Math.floor(items.length / rows)
  const extra = items.length % rows
  const tiles = []
  let index = 0
  for (let row = 0; row < rows; row++) {
    const count = base + (row < extra ? 1 : 0)
    const width = w / count
    const height = h / rows
    const inset = Math.min(Math.max(0, gap), Math.min(width, height) * .10)
    for (let col = 0; col < count; col++) {
      tiles.push({photo: items[index++], x: x + col * width + inset, y: y + row * height + inset,
        w: width - inset * 2, h: height - inset * 2})
    }
  }
  return tiles
}

function photoRatio(photo) {
  const ratio = Number(photo?.originalWidth || photo?.img?.width) / Number(photo?.originalHeight || photo?.img?.height)
  return Number.isFinite(ratio) && ratio > 0 ? ratio : 1
}

function fitPhotoTile(tile) {
  const ratio = photoRatio(tile.photo)
  const width = Math.min(tile.w, tile.h * ratio)
  const height = width / ratio
  return {...tile, x: tile.x + (tile.w - width) / 2, y: tile.y + (tile.h - height) / 2,
    w: width, h: height, preserveRatio: true}
}

function paintTiles(ctx, tiles, gap = 0) {
  for (const tile of tiles) {
    const inset = Math.min(Math.max(0, gap), Math.min(tile.w, tile.h) * .10)
    const shrink = 1 - inset * 2 / Math.min(tile.w, tile.h)
    const width = tile.w * shrink, height = tile.h * shrink
    fillPhoto(ctx, tile.photo, tile.x + (tile.w - width) / 2, tile.y + (tile.h - height) / 2, width, height)
  }
  return tiles
}

function photoDateValue(photo) {
  const exif = new Date(photo.exifDate || NaN)
  if (Number.isFinite(exif.getTime())) return {date: exif, source: '촬영일'}
  const modified = Number(photo.file?.lastModified)
  const date = new Date(modified)
  return modified > 0 && Number.isFinite(date.getTime()) ? {date, source: '파일 날짜'} : null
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

// 그리드: 같은 크기의 셀을 빈틈없이 채우는 정갈한 격자. 줄마다 사진 수를
// 고르게 나누고(base/base+1) 셀 폭을 그 줄에 맞춰 늘리므로 마지막 줄이
// 비거나 캔버스 밖으로 넘치지 않는다. 20장이든 500장이든 여백 없이 꽉 찬다.
function uniformGrid(items, w, h) {
  const n = items.length
  if (!n || w <= 0 || h <= 0) return []
  let best = null
  const ideal = Math.sqrt(n * w / h)
  for (let columns = Math.max(1, Math.round(ideal) - 1); columns <= Math.max(1, Math.round(ideal) + 1); columns++) {
    const rows = Math.ceil(n / columns)
    const waste = (rows * columns - n) / n
    const cellAspect = (w / columns) / (h / rows)
    const score = Math.abs(Math.log(cellAspect)) + waste * .5
    if (!best || score < best.score) best = {columns, rows, score}
  }
  const cells = grid(items, 0, 0, w, h, best.columns, 0)
  return cells.map(tile => ({...tile}))
}

// '대표 사진을 조금 크게': 대표 사진이 정확히 2×2 셀(정수 배율)을 차지하고
// 나머지 사진이 1×1 셀을 채운다. 셀 수를 (장수+3)에 가장 가깝게 잡는 열 수를
// 골라 남는 칸을 최소로 줄이고, 그래도 남는 칸은 마지막 줄 사진을 조금 넓혀
// 흡수한다. 어떻게 잡아도 빈 칸이나 캔버스 밖으로 나가는 사진이 없다.
function heroGrid(items, w, h) {
  const n = items.length
  if (!n || w <= 0 || h <= 0) return []
  if (n < 5) return uniformGrid(items, w, h)
  const cells = n + 3
  const ideal = Math.sqrt(cells * w / h)
  let best = null
  for (let columns = Math.max(2, Math.round(ideal) - 5); columns <= Math.round(ideal) + 5; columns++) {
    const rows = Math.ceil(cells / columns)
    if (rows < 3 || columns < 3) continue
    const surplus = columns * rows - cells
    const cellAspect = (w / columns) / (h / rows)
    const score = Math.abs(Math.log(cellAspect)) + surplus / columns * .9
    if (!best || score < best.score) best = {columns, rows, surplus, score}
  }
  if (!best) return uniformGrid(items, w, h)
  const {columns, rows, surplus} = best
  const cellW = w / columns, cellH = h / rows
  const lastRow = columns - surplus                 // 마지막 줄에 놓는 사진 수
  // 마지막 줄도 칸 폭은 그대로 두고, 남는 칸을 그 줄의 사진들이 한 칸씩 더 차지하게
  // 나눠 가진다. 사진 크기가 들쭉날쭉해지지 않고 격자선이 끝까지 반듯하게 맞는다.
  const lastBase = Math.floor(columns / Math.max(1, lastRow))
  const lastExtra = columns - lastBase * Math.max(1, lastRow)
  const tiles = [{photo: items[0], x: 0, y: 0, w: cellW * 2, h: cellH * 2}]
  let index = 1
  for (let row = 0; row < rows; row++) {
    const wide = row === rows - 1
    const from = row < 2 ? 2 : 0                    // 위 두 줄은 대표 사진이 차지
    const to = wide ? lastRow : columns
    if (wide) {
      let x = 0
      for (let col = 0; col < to; col++) {
        const span = cellW * (lastBase + (col < lastExtra ? 1 : 0))
        tiles.push({photo: items[index++], x, y: row * cellH, w: span, h: cellH})
        x += span
      }
    } else {
      for (let col = from; col < to; col++) {
        tiles.push({photo: items[index++], x: col * cellW, y: row * cellH, w: cellW, h: cellH})
      }
    }
  }
  return index === n && tiles.length === n ? tiles : uniformGrid(items, w, h)
}

function memoryWall(items, w, h) {
  return element('feature-lead')?.checked ? heroGrid(items, w, h) : cleanGrid(items, w, h)
}

// 정갈한 격자: 모든 줄의 높이와 칸 폭이 같아 세로줄이 반듯하게 맞는다. 줄마다 사진
// 수가 달라지면(base/base+1) 칸 크기가 들쭉날쭉해져 어수선해지므로, 사진이 덜 차는
// 마지막 줄만 폭을 나눠 꽉 채우고 나머지 줄은 정확한 격자로 둔다.
function cleanGrid(items, w, h) {
  const n = items.length
  if (!n || w <= 0 || h <= 0) return []
  const ideal = Math.sqrt(n * w / h)
  let best = null
  for (let columns = Math.max(1, Math.round(ideal) - 6); columns <= Math.round(ideal) + 6; columns++) {
    const rows = Math.ceil(n / columns)
    const left = n - Math.floor(n / columns) * columns
    const cellAspect = (w / columns) / (h / rows)
    const score = Math.abs(Math.log(cellAspect)) + (left ? Math.log(columns / left) * .45 : 0)
    if (!best || score < best.score) best = { columns, rows, score }
  }
  const columns = best.columns, rows = best.rows
  const cellH = h / rows
  const tiles = []
  let index = 0
  for (let row = 0; row < rows; row++) {
    const count = Math.min(columns, n - row * columns)
    if (count <= 0) break
    const width = w / count
    for (let col = 0; col < count; col++) {
      tiles.push({ photo: items[index++], x: col * width, y: row * cellH, w: width, h: cellH })
    }
  }
  return tiles
}

// 그리드(피카사 방식): 사진을 한 장도 자르지 않고 원래 비율 그대로 잇는다. 한 줄에
// 담긴 사진의 비율을 모두 더한 값이 그 줄의 높이를 정하고(높이 = 내용 폭 ÷ 비율 합),
// 사진 폭은 비율 × 줄 높이이므로 어떤 사진도 늘어나거나 잘리지 않는다. 줄 높이의
// 합이 곧 사진 판의 높이가 되고, 캔버스 높이는 그 값에 따라 자연스럽게 늘고 줄어든다
// (정해진 높이에 맞추려고 줄을 억지로 늘이지 않으므로 아래에 빈 띠가 남지 않는다).
// 줄 나누기는 사진 수와 비율을 함께 보아 고르고, 줄마다 사진 수를 고르게 나눠
// 마지막 줄만 커지거나 작아지지 않게 한다.
function pycasaGrid(items, w, gap = 0, targetHeight = 0) {
  const n = items.length
  if (!n || !(w > 0)) return { tiles: [], height: 0, rows: 0 }
  const gutter = Math.max(0, Math.min(gap, w * .06))
  const ratio = items.map(photo => {
    const value = photoRatio(photo)
    return Number.isFinite(value) && value > 0 ? value : 1
  })
  const total = ratio.reduce((sum, value) => sum + value, 0)
  const rowHeight = row => (w - gutter * (row.count - 1)) / row.sum
  // 한 줄의 비율 합이 (남은 비율 ÷ 남은 줄)에 가까워지도록 사진을 담는다.
  const split = rows => {
    const bands = []
    let start = 0, remaining = total
    for (let row = 0; row < rows; row++) {
      const left = rows - row
      const available = n - start
      if (left === 1) { bands.push({ start, count: available, sum: remaining }); break }
      const target = remaining / left
      const mean = available / left
      const most = Math.min(available - left + 1, Math.ceil(mean * 1.45))
      const least = Math.max(1, Math.min(Math.floor(mean * .6), most))
      let best = null, sum = 0
      for (let count = 1; count <= most; count++) {
        sum += ratio[start + count - 1]
        if (count < least) continue
        const cost = Math.abs(Math.log(sum / target)) + Math.abs(count - mean) / mean * .08
        if (!best || cost < best.cost) best = { cost, count, sum }
      }
      bands.push({ start, count: best.count, sum: best.sum })
      start += best.count
      remaining -= best.sum
    }
    return bands
  }
  // 줄 나누는 자리를 동적 계획법으로 잡는다. 줄마다 (남은 비율 ÷ 남은 줄)만큼 담는
  // 자리를 좁게 살펴보며, 줄 높이의 로그가 기준값에 가장 고르게 모이는 나눔을 고른다.
  // 기준값은 원하는 판 높이를 줄 수로 나눈 값(desired)이다. 고른 작품의 틀에 줄 높이를
  // 맞추어 나누므로, 세로 틀을 고르면 세로로 길게 이어지는 판이 나온다.
  const balance = (rows, desired = 0) => {
    const mean = n / rows
    const most = Math.max(1, Math.ceil(mean * 1.7))
    const least = Math.max(1, Math.floor(mean * .5))
    const target = desired > 0 ? desired : w / (total / rows)
    const pre = new Float64Array(n + 1)
    for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + ratio[i]
    const back = new Int32Array((rows + 1) * (n + 1)).fill(-1)
    let prev = new Float64Array(n + 1).fill(Infinity)
    prev[0] = 0
    for (let row = 1; row <= rows; row++) {
      const next = new Float64Array(n + 1).fill(Infinity)
      for (let i = row; i <= n - (rows - row); i++) {
        const from = Math.max(row - 1, i - most)
        const until = Math.min(i - 1, i - least)
        for (let j = from; j <= until; j++) {
          if (prev[j] === Infinity) continue
          const count = i - j
          const height = (w - gutter * (count - 1)) / (pre[i] - pre[j])
          const value = prev[j] + Math.log(height / target) ** 2
          if (value < next[i]) { next[i] = value; back[row * (n + 1) + i] = j }
        }
      }
      prev = next
    }
    const bands = []
    let end = n
    for (let row = rows; row > 0; row--) {
      const start = back[row * (n + 1) + end]
      if (start < 0 || start >= end) break
      bands.unshift({ start, count: end - start, sum: pre[end] - pre[start] })
      end = start
    }
    return bands.length === rows ? bands : split(rows)
  }

  // 줄 수 후보: 기준 높이에 맞는 줄 수 주변을 넓게 살펴본다. 후보마다 실제로 그릴 나눔
  // (동적 계획법)을 그대로 만들어 재므로, 고른 줄 수와 그려지는 판이 어긋나지 않는다.
  // 사진 판 높이가 기준 높이에 가까운 쪽을 먼저 보고, 줄 높이가 고르게 나오는 쪽을
  // 함께 본다. 고른 작품의 가로:세로(w ÷ 기준 높이)와 결과의 가로:세로를 견주어, 세로
  // 작품을 골랐는데 결과가 세로로 충분히 길지 않으면(또는 그 반대면) 더 크게 감점한다.
  const ideal = targetHeight > 0
    ? Math.round(Math.sqrt(targetHeight * total / w))
    : Math.round(Math.sqrt(n))
  const want = targetHeight > 0 ? w / targetHeight : 1
  const shaped = Math.abs(Math.log(want)) > .02
  const plan = rows => {
    const bands = balance(rows, targetHeight > 0 ? targetHeight / rows : 0)
    if (bands.length !== rows || bands.some(band => !(band.count > 0))) return null
    const heights = bands.map(rowHeight)
    const meanHeight = heights.reduce((sum, value) => sum + value, 0) / heights.length
    const variation = heights.reduce((sum, value) => sum + Math.abs(Math.log(value / meanHeight)), 0) / heights.length
    const natural = heights.reduce((sum, value) => sum + value, 0) + gutter * (bands.length - 1)
    // 결과의 가로:세로. 고른 틀보다 납작하면(세로 틀) 또는 세로로 서면(가로 틀) 덜 찼다.
    const got = w / natural
    const short = !shaped ? 0 : want < 1
      ? .8 * Math.max(0, Math.log(got / want))
      : .8 * Math.max(0, -Math.log(got / want))
    const score = Math.abs(Math.log(got / want)) + variation + short
    return { bands, score }
  }
  let best = null
  const span = targetHeight > 0 ? 5 : 1
  for (let rows = Math.max(1, ideal - span); rows <= Math.min(n, ideal + span - 1); rows++) {
    const candidate = plan(rows)
    if (candidate && (!best || candidate.score < best.score)) best = { rows, ...candidate }
  }
  if (!best) return { tiles: [], height: 0, rows: 0 }
  // 고른 줄 수로 나눈 판을 그대로 그린다.
  const bands = best.bands
  const tiles = []
  let y = 0
  for (const band of bands) {
    const height = rowHeight(band)
    let x = 0
    for (let i = band.start; i < band.start + band.count; i++) {
      const width = ratio[i] * height
      tiles.push({ photo: items[i], x, y, w: width, h: height, inset: true })
      x += width + gutter
    }
    y += height + gutter
  }
  return { tiles, height: y - gutter, rows: bands.length }
}

// 행 맞춤(rows)·열 맞춤(columns): 사진 비율로 줄을 나누고, 그 줄들을 캔버스
// 양 끝까지 정확히 늘려 채운다. 예전에는 남는 길이를 가운데로 몰아 가장자리에
// 흰 띠가 남았다. 지금은 줄마다 폭을 꽉 채우고 줄 높이 전체를 캔버스 높이에
// 다시 맞추므로 위아래·좌우 여백이 남지 않는다. 사진은 셀 안에서 잘라 담기
// 때문에 이 조정으로 그림이 찌그러지지 않는다.
function justified(items, w, h, vertical = false) {
  if (!items.length || w <= 0 || h <= 0) return []
  const along = vertical ? h : w
  const side = vertical ? w : h
  const ratios = items.map(photo => vertical ? 1 / photoRatio(photo) : photoRatio(photo))
  const count = items.length
  const sum = ratios.reduce((a, b) => a + b, 0)
  const ideal = Math.sqrt(sum * side / along)
  let best = null
  const candidates = new Set([1, Math.min(count, Math.max(1, Math.round(ideal)))])
  for (let rows = Math.max(1, Math.floor(ideal) - 4); rows <= Math.min(count, Math.ceil(ideal) + 4); rows++) candidates.add(rows)
  for (const rows of candidates) {
    const bands = []
    let start = 0, remaining = sum
    for (let row = 0; row < rows; row++) {
      const left = rows - row
      const available = count - start
      let take = available, ratioSum = remaining
      if (left > 1) {
        const target = remaining / left
        const meanCount = available / left
        const minCount = Math.max(1, Math.floor(meanCount * .65))
        const maxCount = Math.min(available - left + 1, Math.ceil(meanCount * 1.5))
        let total = 0, score = Infinity
        for (let n = 1; n <= maxCount; n++) {
          total += ratios[start + n - 1]
          if (n < minCount) continue
          const candidate = Math.abs(Math.log(total / target)) + Math.abs(n - meanCount) / meanCount * .04
          if (candidate < score) { score = candidate; take = n; ratioSum = total }
        }
      }
      bands.push({start, count: take, sum: ratioSum, extent: along / ratioSum})
      start += take
      remaining -= ratioSum
    }
    const total = bands.reduce((v, b) => v + b.extent, 0)
    const scale = side / total                       // 항상 캔버스를 꽉 채운다
    const mean = total / rows
    const variation = bands.reduce((v, b) => v + Math.abs(Math.log(b.extent / mean)), 0) / rows
    const score = Math.abs(Math.log(scale)) + variation * .05
    if (!best || score < best.score) best = {bands, scale, score}
  }
  const result = []
  let offset = 0
  for (const band of best.bands) {
    const thickness = band.extent * best.scale
    let position = 0
    for (let i = band.start; i < band.start + band.count; i++) {
      const last = i === band.start + band.count - 1
      const length = last ? along - position : along * ratios[i] / band.sum
      result.push(vertical ? {photo: items[i], x: offset, y: position, w: thickness, h: length}
        : {photo: items[i], x: position, y: offset, w: length, h: thickness})
      position += length
    }
    offset += thickness
  }
  return result
}

// 사진 더미: 인화 사진을 조금씩 기울여 겹쳐 놓은 판. 사진은 원본 비율 그대로
// (잘라 담지 않고) 두고, 이웃과 12~15%씩 겹치게 놓아 빈 곳이 생기지 않으며
// 가장자리에서는 사진이 살짝 넘쳐 잘린다(액자에 사진을 가득 쌓은 느낌).
// 각도·위치·크기는 사진 순서로 정해지므로 같은 묶음이면 늘 같은 판이 나온다.
function photoPile(items, w, h) {
  const n = items.length
  if (!n || w <= 0 || h <= 0) return []
  const ratio = items.map(photoRatio)
  const total = ratio.reduce((sum, value) => sum + value, 0) || n
  const overlap = .9                                    // 이웃한 사진이 겹치는 폭 비율
  const rise = .74                                      // 줄 사이 세로 겹침
  // 사진 한 장이면 겹칠 것도 없으니 종이 위에 인화 사진 한 장을 놓는다(비율 그대로).
  if (n === 1) {
    const ratio1 = Math.max(.2, Math.min(5, ratio[0]))
    const height = Math.min(h * .92, w * .92 / ratio1)
    const width = height * ratio1
    return [{ photo: items[0], x: (w - width) / 2, y: (h - height) / 2, w: width, h: height,
      angle: 0, lift: true, inset: true }]
  }
  const rows = Math.max(1, Math.min(Math.max(1, Math.floor(n / 2)), Math.round(Math.sqrt(h * overlap * total / (rise * w)))))
  const wobble = (index, salt) => (Math.abs(Math.sin(index * 12.9898 + salt * 78.233) * 43758.5453) % 1) - .5
  // 사진을 행마다 비슷한 양이 되게 나눈다.
  const bands = []
  let start = 0, left = total
  for (let row = 0; row < rows; row++) {
    const bandsLeft = rows - row
    let sum = 0, count = 0
    if (bandsLeft === 1) {
      count = n - start
      for (let index = start; index < n; index++) sum += ratio[index]
    } else {
      const target = left / bandsLeft
      const floor = n >= rows * 2 ? 2 : 1        // 한 줄에 사진 한 장만 남기지 않는다
      while (start + count < n - (bandsLeft - 1)) {
        if (count >= floor && sum + ratio[start + count] > target * 1.1) break
        sum += ratio[start + count]
        count++
        if (count >= floor && sum >= target * .85) break
      }
    }
    bands.push({ start, count: Math.max(1, count), sum: Math.max(sum, .001) })
    start += count
    left -= sum
  }
  const heights = bands.map(band => w / (overlap * band.sum))
  const natural = heights.reduce((sum, value) => sum + value, 0) * rise
  const fit = h / Math.max(.001, natural) * 1.08        // 아래위로 살짝 넘치게 놓는다
  const tiles = []
  let y = -h * .06
  bands.forEach((band, row) => {
    const height = heights[row] * fit
    const bleed = height * .26
    // 홀수 줄은 오른쪽에서 왼쪽으로 놓아 쌓인 방향이 한쪽으로 쏠리지 않게 한다.
    const reverse = row % 2 === 1
    const order = []
    for (let step = 0; step < band.count; step++)
      order.push(reverse ? band.start + band.count - 1 - step : band.start + step)
    const sizes = order.map(index => height * (.95 + Math.abs(wobble(index, 11)) * .1))
    const widths = sizes.map((size, step) => size * ratio[order[step]])
    if (order.length === 1) {
      // 한 줄에 사진 한 장이면 그 사진이 줄을 가득 채운다(비율은 그대로).
      sizes[0] = (w + bleed * 2) / ratio[order[0]]
      widths[0] = w + bleed * 2
    }
    // 줄의 마지막 사진 끝이 반대쪽 가장자리를 넘도록 간격을 맞춘다(빈 곳 없음).
    const need = w + bleed * 2
    const natural2 = widths.reduce((sum, value) => sum + value, 0)
    // 줄 폭이 모자라면 사진을 조금 키워 줄을 가장자리까지 채운다(비율은 그대로).
    if (natural2 < need) {
      const grow = need / Math.max(.001, natural2)
      for (let step = 0; step < widths.length; step++) {
        widths[step] *= grow
        sizes[step] *= grow
      }
    }
    const span = widths.reduce((sum, value) => sum + value, 0) - widths[widths.length - 1]
    const fill = span > .001 ? (need - widths[widths.length - 1]) / span : 1
    const step = Math.min(1.25, Math.max(.72, fill))   // 늘 조금씩 겹치고, 줄 끝은 가장자리까지 채운다
    let x = reverse ? w + bleed - widths[0] : -bleed
    order.forEach((index, position) => {
      const tilt = wobble(index, 7) * .24                 // ±7도
      tiles.push({ photo: items[index], x, y: y + wobble(index, 3) * height * .18,
        w: widths[position], h: sizes[position], angle: tilt, lift: true, inset: true })
      x += (reverse ? -1 : 1) * widths[position] * step
    })
    y += height * rise
  })
  return tiles
}

function layout(items, w, h, mode, gap = 0) {
  if (!items.length) return []
  const [photo, ...rest] = items
  const inset = Math.min(w, h) * .025
  const inRect = (group, rect, vertical = false) => justified(group, rect.w, rect.h, vertical)
    .map(tile => ({...tile, x: tile.x + rect.x, y: tile.y + rect.y}))
  switch (mode) {
    case 'grid': return pycasaGrid(items, w, gap, h).tiles
    case 'shape': {
      const shapeName = element('shape').value
      return shapeName === 'cross' ? crossGrid(items, w, h) : shapeGrid(items, w, h, shapeName)
    }
    case 'rows': return justified(items, w, h, false)
    case 'columns': return justified(items, w, h, true)
    case 'wall': return PhotoEngine.book(items,w-inset*2,h-inset*2).map(t=>({...t,x:t.x+inset,y:t.y+inset}))
    case 'stack': return photoPile(items, w, h)
    case 'magazine': return PhotoEngine.featured(items,w,h,'bottom')
    case 'focus': return PhotoEngine.featured(items,w,h,'center')
    case 'mosaic': return PhotoEngine.featured(items,w,h)
    default: return justified(items,w,h,false)
  }
}

function paintCover(ctx, photo, x, y, width, height, filter) {
  const { img } = photo
  if (!img || !img.width) return
  const smooth = ctx.imageSmoothingQuality
  ctx.imageSmoothingQuality = 'high'
  if (filter) ctx.filter = filter
  const crop = PhotoEngine.crop(photo,width,height)
  if (crop.whole) {
    const factor = Math.min(width / img.width, height / img.height)
    const dw = img.width * factor
    const dh = img.height * factor
    ctx.drawImage(img, x + (width - dw) / 2, y + (height - dh) / 2, dw, dh)
  } else {
    const fit = Math.max(width / img.width, height / img.height)
    const sw = width / fit
    const sh = height / fit
    ctx.drawImage(img, img.width*crop.x, img.height*crop.y, img.width*crop.w, img.height*crop.h, x, y, width, height)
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

/* ── 스튜디오 배경 (가죽·벨벳·캔버스 질감 · 스포트라이트) ── */
// 다섯 가지 스튜디오 배경: 깊은 색 천 위에 중앙 스포트라이트를 비추고, 아주 고운
// 벨벳 결이나 캔버스 짜임을 겹친다. 캔버스에 그대로 그리므로 저장한 이미지에도
// 같은 분위기가 담긴다.
const STUDIO_BACKDROPS = {
  'studio-espresso': {label: '웜 에스프레소', deep: '#080503', mid: '#2A1A0E', accent: '#6B3F1C', light: '#F6C88C', texture: 'velvet'},
  'studio-burgundy': {label: '다크 버건디', deep: '#0A0204', mid: '#310910', accent: '#7A1220', light: '#FF9C86', texture: 'velvet'},
  'studio-midnight': {label: '미드나잇 블루', deep: '#02050C', mid: '#0A1526', accent: '#1C3A63', light: '#9FC8F7', texture: 'canvas'},
  'studio-emerald': {label: '다크 에메랄드', deep: '#020806', mid: '#08201A', accent: '#124434', light: '#8ADFB8', texture: 'velvet'},
  'studio-gold': {label: '앤티크 골드', deep: '#0B0702', mid: '#2A1F0C', accent: '#6C5520', light: '#F8E1A8', texture: 'canvas'}
}
// 예전 저장본의 studio-warm / studio-blue도 같은 배경으로 이어진다.
function studioOf(value) {
  if (STUDIO_BACKDROPS[value]) return value
  if (value === 'studio-warm') return 'studio-espresso'
  if (value === 'studio-blue') return 'studio-midnight'
  return null
}
function hexToRgba(hex, alpha) {
  const clean = String(hex).replace('#', '')
  const full = clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean
  const n = parseInt(full, 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`
}

const studioTiles = new Map()
function studioTexture(ctx, kind, unit) {
  const size = Math.max(128, Math.min(512, Math.round(unit / 7)))
  const key = kind + size
  let tile = studioTiles.get(key)
  if (!tile) {
    tile = document.createElement('canvas')
    tile.width = tile.height = size
    const tctx = tile.getContext('2d')
    if (kind === 'canvas') {
      // 캔버스 천: 가로·세로로 엇갈린 실
      tctx.fillStyle = '#808080'
      tctx.fillRect(0, 0, size, size)
      const step = Math.max(2, Math.round(size / 64))
      for (let i = 0; i < size; i += step) {
        const light = (i / step) % 2 < 1
        tctx.fillStyle = light ? 'rgba(255,255,255,.17)' : 'rgba(0,0,0,.15)'
        tctx.fillRect(0, i, size, Math.max(1, step / 2))
        tctx.fillStyle = light ? 'rgba(0,0,0,.13)' : 'rgba(255,255,255,.15)'
        tctx.fillRect(i, 0, Math.max(1, step / 2), size)
      }
    } else {
      // 벨벳: 고운 노이즈와 세로로 흐르는 부드러운 결
      const data = tctx.createImageData(size, size)
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const wave = Math.sin(x / size * Math.PI * 9) * 5 + Math.sin(y / size * Math.PI * 2.5) * 3
        const v = 128 + (Math.random() - .5) * 30 + wave
        const k = (y * size + x) * 4
        data.data[k] = data.data[k + 1] = data.data[k + 2] = Math.max(0, Math.min(255, v))
        data.data[k + 3] = 255
      }
      tctx.putImageData(data, 0, 0)
      for (let i = 0; i < 6; i++) {
        const x = Math.random() * size
        const g = tctx.createLinearGradient(x - size * .06, 0, x + size * .06, 0)
        g.addColorStop(0, 'rgba(128,128,128,0)')
        g.addColorStop(.5, `rgba(158,158,158,${.05 + Math.random() * .05})`)
        g.addColorStop(1, 'rgba(128,128,128,0)')
        tctx.fillStyle = g
        tctx.fillRect(x - size * .06, 0, size * .12, size)
      }
    }
    studioTiles.set(key, tile)
  }
  return ctx.createPattern(tile, 'repeat')
}

function paintStudioBackdrop(ctx, w, h, value) {
  const key = studioOf(value) || 'studio-espresso'
  const studio = STUDIO_BACKDROPS[key]
  ctx.save()
  // 1. 천 바탕: 위는 조금 밝고 아래로 깊어지는 스튜디오 벽
  const base = ctx.createLinearGradient(0, 0, 0, h)
  base.addColorStop(0, studio.mid)
  base.addColorStop(.54, studio.deep)
  base.addColorStop(1, '#000000')
  ctx.fillStyle = base
  ctx.fillRect(0, 0, w, h)
  // 2. 중앙 스포트라이트: 뒤에서 비추는 타원형 빛
  const cx = w * .5, cy = h * .38, radius = Math.max(w, h) * .8
  const spot = ctx.createRadialGradient(cx, cy, radius * .02, cx, cy, radius)
  spot.addColorStop(0, hexToRgba(studio.light, .58))
  spot.addColorStop(.2, hexToRgba(studio.accent, .5))
  spot.addColorStop(.52, hexToRgba(studio.mid, .26))
  spot.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.globalCompositeOperation = 'screen'
  ctx.save()
  ctx.translate(cx, cy)
  ctx.scale(1, .74)
  ctx.translate(-cx, -cy)
  ctx.fillStyle = spot
  ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2)
  ctx.restore()
  // 3. 바닥에 떨어지는 부드러운 빛
  const floor = ctx.createRadialGradient(w * .5, h * .92, 0, w * .5, h * .92, Math.max(w, h) * .58)
  floor.addColorStop(0, hexToRgba(studio.accent, .3))
  floor.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = floor
  ctx.fillRect(0, h * .35, w, h * .65)
  ctx.globalCompositeOperation = 'source-over'
  // 4. 천 질감 (벨벳 결 / 캔버스 짜임)
  ctx.save()
  ctx.globalCompositeOperation = 'overlay'
  ctx.globalAlpha = studio.texture === 'canvas' ? .14 : .17
  ctx.fillStyle = studioTexture(ctx, studio.texture, Math.min(w, h))
  ctx.fillRect(0, 0, w, h)
  ctx.restore()
  // 5. 가장자리를 죽여 조명을 한가운데로 모으는 비네트
  ctx.globalCompositeOperation = 'multiply'
  const vig = ctx.createRadialGradient(w * .5, h * .42, Math.min(w, h) * .1, w * .5, h * .46, Math.max(w, h) * .84)
  vig.addColorStop(0, 'rgba(255,255,255,1)')
  vig.addColorStop(.58, 'rgba(203,197,189,1)')
  vig.addColorStop(1, 'rgba(28,24,22,1)')
  ctx.fillStyle = vig
  ctx.fillRect(0, 0, w, h)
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
  // 제목이 있으면 그 자리(위·아래)에 매트 여백을 남기고, 없으면 사방 매트를 같게 둔다.
  const plan = titlePlan({
    ...source,
    title: source.titleStyle === 'none' ? '' : (source.title || projectName || L(exampleProject ? '예시 콜라주' : '나의 콜라주')),
    subtitle: source.titleStyle === 'none' ? '' : (source.subtitle.trim() || ordered.length + (ordered.length === 1 ? ' MOMENT' : ' MOMENTS'))
  }, unit, Math.round(unit * .175))
  const win = { x: mat, y: mat + plan.top, w: w - mat * 2, h: h - mat * 2 - plan.top - plan.bottom }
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
  if (plan.has) {
    if (plan.center) {
      paintCenterTitle(ctx, win, plan, unit)
    } else {
      const band = plan.placement === 'top'
        ? { x: win.x, y: mat, w: win.w, h: plan.top }
        : { x: win.x, y: win.y + win.h, w: win.w, h: plan.bottom }
      paintTitleBand(ctx, band, { ...plan, subtitle: plan.subtitle.toUpperCase() }, unit, {
        ink: '#2A2620', subInk: 'rgba(58,51,40,.66)', titleScale: .046, subScale: .0165,
        subSpacing: .0058, titleAt: .46, subAt: .82
      })
    }
  }
  ctx.restore()
  return tiles
}

/* ── 35mm 암실 밀착 인화지 ── */
function drawContactSheet(ctx,w,h,ordered,source) {
  return drawAdaptiveFilm(ctx,w,h,ordered,source,true)
}

/* ── 새 구도를 위한 공통 도구 ── */
const activeFilter = () => (element('filter').value === 'none' ? '' : element('filter').value)

function fitGrid(count,w,h) {
  let best={cols:1,rows:Math.max(1,count),score:Infinity}
  for(let cols=1;cols<=Math.max(1,count);cols++){
    const rows=Math.ceil(Math.max(1,count)/cols)
    const waste=(rows*cols-count)/Math.max(1,count)
    const score=Math.abs(Math.log((w/cols)/(h/rows)))+waste*.6
    if(score<best.score)best={cols,rows,score}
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

/* 제목 위치(위·아래·가운데)를 한 곳에서 정한다. 제목이 없으면 띠를 비우지 않아
   여백이 깔끔하고, '가운데'는 사진 위에 겹쳐 그리므로 사진 영역을 줄이지 않는다. */
function titlePlan(source, unit, band) {
  const off = source.titleStyle === 'none'
  const title = off ? '' : String(source.title || '').trim()
  const subtitle = off ? '' : String(source.subtitle || '').trim()
  const asked = source.titlePlacement
  const placement = asked === 'top' || asked === 'center' ? asked : 'bottom'
  const has = Boolean(title || subtitle)
  const reserve = has && placement !== 'center' ? Math.max(0, band || unit * .075) : 0
  return {
    title, subtitle, placement, has, band: reserve,
    top: has && placement === 'top' ? reserve : 0,
    bottom: has && placement === 'bottom' ? reserve : 0,
    center: has && placement === 'center'
  }
}

/* 구도마다 자기 종이·필름·매트에 맞는 색과 크기로 제목 띠를 채운다. */
function paintTitleBand(ctx, rect, plan, unit, look = {}) {
  if (!plan.has || !rect || rect.h <= 0 || rect.w <= 0) return
  const ink = look.ink || '#2A2620'
  const subInk = look.subInk || 'rgba(42,38,32,.66)'
  const family = look.family || serifStack
  const subFamily = look.subFamily || family
  const hasSub = Boolean(plan.subtitle)
  const titleSize = Math.max(1, Math.round(Math.min(rect.h * (hasSub ? .42 : .54), unit * (look.titleScale || .042))))
  const subSize = Math.max(1, Math.round(Math.min(rect.h * .26, unit * (look.subScale || .017))))
  const align = look.align || 'center'
  const cx = align === 'left' ? rect.x : align === 'right' ? rect.x + rect.w : rect.x + rect.w / 2
  ctx.save()
  ctx.textAlign = align
  ctx.textBaseline = 'middle'
  if (plan.title) {
    ctx.fillStyle = ink
    ctx.font = `${look.weight || 500} ${titleSize}px ${family}`
    if ('letterSpacing' in ctx) ctx.letterSpacing = (unit * (look.spacing ?? .0012)).toFixed(2) + 'px'
    ctx.fillText(plan.title, cx, rect.y + rect.h * (hasSub ? (look.titleAt ?? .40) : .52), rect.w)
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px'
  }
  if (plan.subtitle) {
    ctx.fillStyle = subInk
    ctx.font = `${look.subWeight || 500} ${subSize}px ${subFamily}`
    if ('letterSpacing' in ctx) ctx.letterSpacing = (unit * (look.subSpacing ?? .0045)).toFixed(2) + 'px'
    ctx.fillText(plan.subtitle, cx, rect.y + rect.h * (look.subAt ?? .74), rect.w)
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px'
  }
  ctx.restore()
}

/* '가운데' 제목은 사진 위에 겹쳐 그리되, 사진 영역 밖(매트·종이)으로 번지지 않도록
   그 영역에만 오려서 얹는다. */
function paintCenterTitle(ctx, rect, plan, unit) {
  if (!plan.has || !plan.center || !rect || rect.w <= 0 || rect.h <= 0) return
  ctx.save()
  ctx.beginPath()
  ctx.rect(rect.x, rect.y, rect.w, rect.h)
  ctx.clip()
  ctx.translate(rect.x, rect.y)
  // 글자 크기는 창이 아니라 작품 전체 크기를 기준으로 잡아야 작은 액자 안에서도 읽힌다.
  paintSlip(ctx, rect.w, rect.h, plan.title, plan.subtitle, 'center', undefined, unit)
  ctx.restore()
}

function paintSlip(ctx, w, h, title, subtitle, placement, color, sizeBasis) {
  if (!title && !subtitle) return
  const unit = sizeBasis || Math.min(w, h)
  ctx.save()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  if (placement === 'top') {
    const shade = ctx.createLinearGradient(0, 0, 0, unit * .12)
    shade.addColorStop(0, 'rgba(8,7,6,.66)')
    shade.addColorStop(1, 'rgba(8,7,6,0)')
    ctx.fillStyle = shade
    ctx.fillRect(0, 0, w, unit * .12)
    ctx.shadowColor = 'rgba(10,8,6,.45)'
    ctx.shadowBlur = unit * .012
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
    const bandH = Math.min(unit * (title && subtitle ? .17 : .1), h * .5)
    const cy = h / 2
    const shade = ctx.createLinearGradient(0, cy - bandH / 2, 0, cy + bandH / 2)
    shade.addColorStop(0, 'rgba(8,7,6,0)')
    shade.addColorStop(.24, 'rgba(8,7,6,.62)')
    shade.addColorStop(.5, 'rgba(8,7,6,.70)')
    shade.addColorStop(.76, 'rgba(8,7,6,.62)')
    shade.addColorStop(1, 'rgba(8,7,6,0)')
    ctx.fillStyle = shade
    ctx.fillRect(0, cy - bandH / 2, w, bandH)
    ctx.shadowColor = 'rgba(10,8,6,.5)'
    ctx.shadowBlur = unit * .014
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
    ctx.shadowColor = 'rgba(10,8,6,.45)'
    ctx.shadowBlur = unit * .012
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
function drawFrontpage(ctx,w,h,ordered,source) {
  const unit=Math.min(w,h), m=unit*.04
  ctx.save();ctx.fillStyle='#F5F0E5';ctx.fillRect(0,0,w,h)
  // 신문 1면의 제호 띠를 제목 위치에 따라 위나 아래로 옮긴다. '가운데'는 제호 없이
  // 사진을 꽉 채우고 그 위에 제목을 얹는다.
  const plan=titlePlan({
    ...source,
    title: source.titleStyle === 'none' ? '' : (source.title.trim() || 'PICOLLA'),
    subtitle: source.titleStyle === 'none' ? '' : (source.subtitle.trim() || L('우리의 순간을 기록하다'))
  },unit,unit*.13)
  const headH=plan.has&&!plan.center?plan.band:0
  const headY=plan.placement==='bottom'?h-m-headH:m
  const top=m+plan.top,bottom=h-m-plan.bottom,tiles=[]
  if(headH){
    paintTitleBand(ctx,{x:m,y:headY+unit*.004,w:w-m*2,h:headH-unit*.032},plan,unit,{
      ink:'#29251F',subInk:'rgba(58,51,40,.74)',family:serifStack,titleScale:.056,subScale:.014,
      spacing:.001,subSpacing:.001,titleAt:.28,subAt:.86
    })
    ctx.fillStyle='#29251F';ctx.fillRect(m,headY+headH*.60,w-m*2,Math.max(1,unit*.0018))
    ctx.font=`500 ${unit*.014}px ${monoStack}`;ctx.textAlign='right'
    ctx.fillStyle='#29251F'
    ctx.fillText(L('{n}장',{n:ordered.length}),w-m,headY+headH*.86)
  }
  if(!ordered.length){ctx.restore();return tiles}
  if(ordered.length<=3){
    const t=justified(ordered,w-m*2,bottom-top,false).map(t=>({...t,x:t.x+m,y:t.y+top}))
    paintTiles(ctx,t,Math.min(source.gap/2,unit*.004));tiles.push(...t)
  }else{
    const heroCount=ordered.length>30?1:3
    const heroH=(bottom-top)*(ordered.length>30?.27:.49)
    const lead=justified(ordered.slice(0,heroCount),w-m*2,heroH,false).map(t=>({...t,x:t.x+m,y:t.y+top}))
    paintTiles(ctx,lead,unit*.003);tiles.push(...lead)
    const bandY=top+heroH+unit*.025
    ctx.fillStyle='#86775F';ctx.fillRect(m,bandY-unit*.013,w-m*2,Math.max(.5,unit*.001))
    const rest=justified(ordered.slice(heroCount),w-m*2,bottom-bandY,false).map(t=>({...t,x:t.x+m,y:t.y+bandY}))
    paintTiles(ctx,rest,Math.min(source.gap/2,unit*.004));tiles.push(...rest)
  }
  if(plan.center)paintCenterTitle(ctx,{x:m,y:top,w:w-m*2,h:bottom-top},plan,unit)
  ctx.restore();return tiles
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
  const plan = titlePlan(source, unit, unit * .075)
  const panelW = (w - m * 2 - gap * 2) / 3
  const panelH = h - m * 2 - foot - plan.top - plan.bottom
  const panelY = m + plan.top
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
    ctx.fillRect(x, panelY, panelW, panelH)
    ctx.strokeStyle = 'rgba(44,39,31,.50)'
    ctx.lineWidth = Math.max(1, unit * .0014)
    ctx.strokeRect(x + .5, panelY + .5, Math.max(1, panelW - 1), Math.max(1, panelH - 1))
    const inset = unit * .011
    for (const tile of justified(group, panelW - inset * 2, panelH - inset * 2, true)) {
      const box = {photo: tile.photo, x: x + inset + tile.x, y: panelY + inset + tile.y, w: tile.w, h: tile.h}
      fillPhoto(ctx, box.photo, box.x, box.y, box.w, box.h)
      tiles.push(box)
    }
    ctx.textAlign = 'center'
    ctx.textBaseline = 'alphabetic'
    ctx.fillStyle = 'rgba(44,39,31,.62)'
    ctx.font = `500 ${Math.round(unit * .022)}px ${serifStack}`
    if ('letterSpacing' in ctx) ctx.letterSpacing = (unit * .006).toFixed(2) + 'px'
    ctx.fillText(labels[index], x + panelW / 2, panelY + panelH + unit * .046)
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px'
  })
  if (plan.has) {
    if (plan.center) paintCenterTitle(ctx, { x: m, y: m, w: w - m * 2, h: h - m * 2 }, plan, unit)
    else {
      const band = plan.placement === 'top'
        ? { x: m, y: m, w: w - m * 2, h: plan.top }
        : { x: m, y: h - m - plan.bottom, w: w - m * 2, h: plan.bottom }
      paintTitleBand(ctx, band, plan, unit, {
        ink: 'rgba(44,39,31,.86)', subInk: 'rgba(44,39,31,.62)',
        titleScale: .030, subScale: .015, titleAt: .46, subAt: .82
      })
    }
  }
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
  const plan = titlePlan(source, unit, head)
  const bodyTop = m + plan.top
  const bodyH = Math.max(1, h - m - footH - bodyTop - plan.bottom)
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
    const headY = plan.placement === 'bottom' ? h - m - footH - plan.bottom : m
    if (plan.has && !plan.center && plan.title) {
      ctx.font = `500 ${Math.round(unit * .019)}px ${serifStack}`
      if ('letterSpacing' in ctx) ctx.letterSpacing = (unit * .004).toFixed(2) + 'px'
      ctx.fillText(plan.title, m + inner, headY + head * .55, mid - m - inner * 2)
      if ('letterSpacing' in ctx) ctx.letterSpacing = '0px'
    }
    if (plan.has && !plan.center && plan.subtitle) {
      ctx.textAlign = 'right'
      ctx.font = `500 ${Math.round(unit * .015)}px ${serifStack}`
      ctx.fillText(plan.subtitle, w - m - inner, headY + head * .55, mid - m - inner * 2)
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
  if (plan.center) paintCenterTitle(ctx, { x: 0, y: 0, w, h }, plan, unit)
  ctx.restore()
  return tiles
}

/* ── 폴라로이드 산개 ── */
function drawPolaroid(ctx,w,h,ordered,source) {
  return drawPhotoCards(ctx,w,h,ordered,source,'polaroid')
}

function drawPhotoCards(ctx,w,h,ordered,source,style) {
  const unit=Math.min(w,h), margin=unit*.035
  ctx.save();paintStudioBackdrop(ctx,w,h,'#221B16')
  const plan=titlePlan(source,unit,unit*.075)
  const foot=plan.band
  const cells=grid(ordered,margin,margin+plan.top,w-margin*2,h-margin*2-plan.top-plan.bottom)
  const tiles=[]
  cells.forEach((cell,index)=>{
    const angle=style==='diagonal'?-.075:style==='fan'?((index%5)-2)*.035:(index%2?.045:-.045)
    // Card and rotated bounding box stay within their own cell.
    const radius=Math.min(cell.w,cell.h)*.075
    const cw=cell.w*.83,ch=cell.h*.83
    const cx=cell.x+cell.w/2,cy=cell.y+cell.h/2
    const pad=Math.min(cw,ch)*.045, footPad=style==='polaroid'?ch*.13:pad
    ctx.save();ctx.translate(cx,cy);ctx.rotate(angle)
    ctx.shadowColor='rgba(0,0,0,.35)';ctx.shadowBlur=radius;ctx.shadowOffsetY=radius*.2
    ctx.fillStyle='#F6F0E4';ctx.fillRect(-cw/2,-ch/2,cw,ch)
    ctx.shadowColor='transparent';ctx.shadowBlur=0;ctx.shadowOffsetY=0
    const box=fitPhotoTile({photo:cell.photo,x:-cw/2+pad,y:-ch/2+pad,w:cw-pad*2,h:ch-pad-footPad})
    fillPhoto(ctx,cell.photo,box.x,box.y,box.w,box.h)
    ctx.restore()
    const bx=box.x+box.w/2,by=box.y+box.h/2
    tiles.push({photo:cell.photo,x:cx+bx*Math.cos(angle)-by*Math.sin(angle)-box.w/2,y:cy+bx*Math.sin(angle)+by*Math.cos(angle)-box.h/2,w:box.w,h:box.h,angle,preserveRatio:true})
  })
  if(plan.has){
    if(plan.center)paintCenterTitle(ctx,{x:margin,y:margin,w:w-margin*2,h:h-margin*2},plan,unit)
    else{
      const band=plan.placement==='top'
        ?{x:margin,y:margin,w:w-margin*2,h:plan.top}
        :{x:margin,y:h-margin-plan.bottom,w:w-margin*2,h:plan.bottom}
      paintTitleBand(ctx,band,plan,unit,{ink:'#E5D3B3',subInk:'rgba(226,196,150,.74)',titleScale:.021,subScale:.014})
    }
  }
  ctx.restore();return tiles
}

/* ── 영화 필름 띠 ── */
function drawFilmstrip(ctx, w, h, ordered, source) {
  return drawAdaptiveFilm(ctx,w,h,ordered,source,false)
}

function drawAdaptiveFilm(ctx,w,h,ordered,source,contact) {
  const unit=Math.min(w,h), count=ordered.length
  ctx.save()
  ctx.fillStyle=contact ? '#131313' : '#18120E'
  ctx.fillRect(0,0,w,h)
  if(!count){ctx.restore();return []}
  const plan=titlePlan(source,unit,unit*.065)
  const margin=unit*.025, foot=plan.band
  const innerW=w-margin*2, innerH=h-margin*2-plan.top-plan.bottom
  const gap=unit*.009
  let best=null
  for(let rows=1;rows<=count;rows++){
    const columns=Math.ceil(count/rows)
    const availableH=(innerH-gap*(rows-1))/rows
    if(availableH<=0)break
    const fw=Math.min(innerW/(columns+(columns-1)*.045),availableH*.72*1.5)
    const fh=fw/1.5, stripH=fh/.72
    const score=fw*fh
    if(!best||score>best.score)best={rows,fw,fh,stripH,score}
  }
  const {rows,fw,fh,stripH}=best
  const base=Math.floor(count/rows), extra=count%rows
  const blockH=rows*stripH+(rows-1)*gap
  const top=margin+plan.top+(innerH-blockH)/2
  const tiles=[]
  let index=0
  for(let row=0;row<rows;row++){
    const used=base+(row<extra?1:0)
    const frameGap=fw*.045
    const width=used*fw+(used-1)*frameGap
    const x0=(w-width)/2
    const y=top+row*(stripH+gap), perf=(stripH-fh)/2
    ctx.fillStyle=contact?'#232322':'#282019'
    ctx.fillRect(margin,y,innerW,stripH)
    const holeW=perf*.70,holeH=perf*.40,pitch=Math.max(holeW*1.8,1)
    ctx.fillStyle=contact?'#9B978E':'#BBAA8A'
    for(let hx=margin+holeW;hx+holeW<w-margin;hx+=pitch){
      roundRect(ctx,hx,y+perf*.30,holeW,holeH,holeH*.2);ctx.fill()
      roundRect(ctx,hx,y+stripH-perf*.70,holeW,holeH,holeH*.2);ctx.fill()
    }
    for(let col=0;col<used;col++){
      const photo=ordered[index++]
      const x=x0+col*(fw+frameGap), py=y+perf
      const tile={photo,x,y:py,w:fw,h:fh}
      // The image region, perforations and strip height all scale together.
      paintCover(ctx,photo,x,py,fw,fh,activeFilter())
      ctx.strokeStyle='rgba(255,255,255,.13)';ctx.lineWidth=Math.max(.35,fw*.006)
      ctx.strokeRect(x,py,fw,fh)
      if(contact && fw>=22){
        ctx.font=`500 ${Math.min(perf*.55,fw*.12)}px ${monoStack}`
        ctx.fillStyle='#BE9B65';ctx.textAlign='right';ctx.textBaseline='middle'
        ctx.fillText(String(index).padStart(2,'0')+'A',x+fw,y+stripH-perf*.45,fw*.5)
      }
      tiles.push(tile)
    }
  }
  if(!contact){paintLightLeak(ctx,0,0,w,h,-1,.14);paintVignette(ctx,w,h,.12)}
  if(plan.has){
    if(plan.center)paintCenterTitle(ctx,{x:margin,y:margin,w:w-margin*2,h:h-margin*2},plan,unit)
    else{
      const band=plan.placement==='top'
        ?{x:margin,y:margin,w:w-margin*2,h:plan.top}
        :{x:margin,y:h-margin-plan.bottom,w:w-margin*2,h:plan.bottom}
      paintTitleBand(ctx,band,plan,unit,{ink:'#E5D3B3',subInk:'rgba(226,196,150,.74)',titleScale:.019,subScale:.013})
    }
  }
  ctx.restore()
  return tiles
}

/* ═══ 실사 액자 — 스튜디오에서 정면으로 촬영한 액자 사진 ═══
   네 액자(갤러리 블랙 애쉬, 앤티크 골드, 월넛, 화이트 오크)는 실제로 촬영한 액자
   사진이다. 매트 창 안쪽만 투명하게 뚫어 두었으므로(web/frames-source), 콜라주를
   창 자리에 먼저 그리고 그 위에 액자 사진을 덮으면 사진 속 매트 베벨과 창턱 그늘,
   벽에 드리운 액자 그림자까지 그대로 살아난다. 창·매트 좌표는 원본 PNG에서 픽셀로
   재서 넣었고, 세로 작품에서는 액자를 90도 돌려 세로 액자로 쓴다. */
const FRAME_ART = {
  'frame-gallery': {
    src: 'frames/frame-gallery.webp', imgW: 1448, imgH: 1086,
    win: { x: 339, y: 279, w: 736, h: 511 },
    mat: { x: 241, y: 181, w: 945, h: 721 },
    pad: { x: 96, y: 96 },
    ink: '#3A332B', subInk: 'rgba(58,50,40,.72)', matColor: '#E9E2D3',
    wall: ['#3C3B3D', '#2C2C2E', '#1F1F21']
  },
  'frame-gold': {
    src: 'frames/frame-gold.webp', imgW: 1448, imgH: 1086,
    win: { x: 361, y: 315, w: 732, h: 467 },
    mat: { x: 246, y: 225, w: 953, h: 648 },
    pad: { x: 104, y: 118 },
    ink: '#E3CDA2', subInk: 'rgba(227,205,162,.72)', matColor: '#2A2724',
    wall: ['#3B2E25', '#2A211A', '#1B1510']
  },
  'frame-walnut': {
    src: 'frames/frame-walnut.webp', imgW: 1448, imgH: 1086,
    win: { x: 342, y: 278, w: 759, h: 528 },
    mat: { x: 244, y: 184, w: 960, h: 716 },
    pad: { x: 100, y: 100 },
    ink: '#3B2C1E', subInk: 'rgba(62,48,34,.72)', matColor: '#E7E0D2',
    wall: ['#CBBDA8', '#BDAC94', '#A5947C']
  },
  'frame-oak': {
    src: 'frames/frame-oak.webp', imgW: 1448, imgH: 1086,
    win: { x: 336, y: 249, w: 777, h: 556 },
    mat: { x: 204, y: 155, w: 1038, h: 770 },
    pad: { x: 96, y: 96 },
    ink: '#4A3C2A', subInk: 'rgba(74,60,42,.7)', matColor: '#F1EBDD',
    wall: ['#EFE9DC', '#E7E0D1', '#DFD7C6']
  }
}

const frameArtCache = {}
function frameArt(mode) {
  const art = FRAME_ART[mode]
  if (!art || typeof Image === 'undefined') return null
  let entry = frameArtCache[mode]
  if (!entry) {
    const img = new Image()
    entry = frameArtCache[mode] = { img, ready: false, failed: false }
    img.onload = () => {
      entry.ready = true
      if (typeof photos !== 'undefined' && photos.length && element('layout').value === mode && view === 'editor') refresh()
    }
    img.onerror = () => { entry.failed = true }
    img.src = art.src
  }
  return entry
}
const frameArtReady = mode => Boolean(frameArtCache[mode]?.ready)
// 저장은 액자 사진이 다 도착한 뒤에 그려야 액자 없는 결과가 나오지 않는다.
async function ensureFrameArt(mode) {
  if (!FRAME_ART[mode]) return true
  const entry = frameArt(mode)
  if (!entry || entry.ready) return true
  if (entry.failed) return false
  try {
    if (entry.img.decode) await entry.img.decode()
  } catch {}
  return entry.ready
}

/* 액자 사진 위에 콜라주를 얹는다. 액자가 가로인 사진이므로 세로 작품에서는 논리
   좌표계를 90도 돌려 그린 뒤, 글자는 돌아가지 않도록 실제 좌표로 되돌려 쓴다. */
function drawFramedGrid(ctx, w, h, ordered, source, mode) {
  const art = FRAME_ART[mode]
  const unit = Math.min(w, h)
  const entry = frameArt(mode)
  const ready = Boolean(entry && entry.ready)
  const portrait = h > w * 1.04
  const LW = portrait ? h : w            // 논리 좌표계 폭(액자는 늘 가로)
  const LH = portrait ? w : h
  const boxW = art.mat.w + art.pad.x * 2
  const boxH = art.mat.h + art.pad.y * 2
  const margin = Math.min(LW, LH) * .026
  const scale = Math.min((LW - margin * 2) / boxW, (LH - margin * 2) / boxH)
  const imgX = (LW - boxW * scale) / 2 - (art.mat.x - art.pad.x) * scale
  const imgY = (LH - boxH * scale) / 2 - (art.mat.y - art.pad.y) * scale
  const logicalWin = { x: imgX + art.win.x * scale, y: imgY + art.win.y * scale,
    w: art.win.w * scale, h: art.win.h * scale }
  const logicalMat = { x: imgX + art.mat.x * scale, y: imgY + art.mat.y * scale,
    w: art.mat.w * scale, h: art.mat.h * scale }
  // 세로 작품: (x,y) → (w-(y+높이), x). 가로 작품은 그대로.
  const toReal = r => portrait ? { x: w - (r.y + r.h), y: r.x, w: r.h, h: r.w } : r

  ctx.save()
  if (portrait) { ctx.translate(w, 0); ctx.rotate(Math.PI / 2) }
  // 벽 — 액자 사진이 안 닿는 가장자리는 사진의 가장자리 픽셀을 늘려 이어 붙인다.
  // (단색으로 채우면 사진의 벽과 만나는 자리에 가로 띠가 보인다.)
  ctx.fillStyle = art.wall[1]
  ctx.fillRect(0, 0, LW, LH)
  if (ready) {
    const iw = art.imgW * scale, ih = art.imgH * scale
    const edge = 2
    if (imgY > 0) ctx.drawImage(entry.img, 0, 0, art.imgW, edge, imgX, 0, iw, imgY)
    if (imgY + ih < LH) ctx.drawImage(entry.img, 0, art.imgH - edge, art.imgW, edge, imgX, imgY + ih, iw, LH - imgY - ih)
    if (imgX > 0) ctx.drawImage(entry.img, 0, 0, edge, art.imgH, 0, 0, imgX, LH)
    if (imgX + iw < LW) ctx.drawImage(entry.img, art.imgW - edge, 0, edge, art.imgH, imgX + iw, 0, LW - imgX - iw, LH)
  }
  if (!ready) {
    // 액자 사진이 아직 도착하지 않았을 때: 매트와 창만 먼저 그려 둔다.
    ctx.save()
    ctx.shadowColor = 'rgba(0,0,0,.45)'
    ctx.shadowBlur = unit * .05
    ctx.shadowOffsetY = unit * .012
    ctx.fillStyle = art.matColor
    ctx.fillRect(logicalMat.x, logicalMat.y, logicalMat.w, logicalMat.h)
    ctx.restore()
  }
  // 창 가장자리까지 사진이 닿도록 창보다 살짝 넓게 그린 뒤 창 모양으로 오려 낸다.
  // (그냥 그리면 사진과 매트 사이에 배경색 실선이 남는다.)
  const bleed = Math.min(source.gap / 2, unit * .012)
  const tiles = memoryWall(ordered, logicalWin.w + bleed * 2, logicalWin.h + bleed * 2)
    .map(t => ({ ...t, x: t.x + logicalWin.x - bleed, y: t.y + logicalWin.y - bleed }))
  ctx.save()
  ctx.beginPath()
  ctx.rect(logicalWin.x, logicalWin.y, logicalWin.w, logicalWin.h)
  ctx.clip()
  ctx.fillStyle = element('color').value
  ctx.fillRect(logicalWin.x, logicalWin.y, logicalWin.w, logicalWin.h)
  paintTiles(ctx, tiles, bleed)
  ctx.restore()
  if (ready) {
    ctx.drawImage(entry.img, imgX, imgY, art.imgW * scale, art.imgH * scale)
  }
  // 매트가 사진보다 살짝 앞에 있다는 표시 — 창 안쪽 네 변에 얇은 그늘.
  const shade = Math.max(2, unit * .004)
  ctx.save()
  ctx.beginPath()
  ctx.rect(logicalWin.x, logicalWin.y, logicalWin.w, logicalWin.h)
  ctx.clip()
  const top = ctx.createLinearGradient(0, logicalWin.y, 0, logicalWin.y + shade * 1.8)
  top.addColorStop(0, 'rgba(8,7,6,.34)')
  top.addColorStop(1, 'rgba(8,7,6,0)')
  ctx.fillStyle = top
  ctx.fillRect(logicalWin.x, logicalWin.y, logicalWin.w, shade * 1.8)
  const left = ctx.createLinearGradient(logicalWin.x, 0, logicalWin.x + shade, 0)
  left.addColorStop(0, 'rgba(8,7,6,.22)')
  left.addColorStop(1, 'rgba(8,7,6,0)')
  ctx.fillStyle = left
  ctx.fillRect(logicalWin.x, logicalWin.y, shade, logicalWin.h)
  const right = ctx.createLinearGradient(logicalWin.x + logicalWin.w, 0, logicalWin.x + logicalWin.w - shade, 0)
  right.addColorStop(0, 'rgba(8,7,6,.16)')
  right.addColorStop(1, 'rgba(8,7,6,0)')
  ctx.fillStyle = right
  ctx.fillRect(logicalWin.x + logicalWin.w - shade, logicalWin.y, shade, logicalWin.h)
  const foot = ctx.createLinearGradient(0, logicalWin.y + logicalWin.h, 0, logicalWin.y + logicalWin.h - shade)
  foot.addColorStop(0, 'rgba(255,252,246,.16)')
  foot.addColorStop(1, 'rgba(255,252,246,0)')
  ctx.fillStyle = foot
  ctx.fillRect(logicalWin.x, logicalWin.y + logicalWin.h - shade, logicalWin.w, shade)
  ctx.restore()
  ctx.restore()

  const win = toReal(logicalWin)
  const mat = toReal(logicalMat)
  // 세로 작품은 논리 좌표를 실제 캔버스 좌표로 되돌려 돌려준다(미리보기·확대·내보내기가 쓴다).
  const realTiles = portrait
    ? tiles.map(t => { const r = toReal(t); return { ...t, x: r.x, y: r.y, w: r.w, h: r.h } })
    : tiles
  const plan = titlePlan(source, unit, unit * .07)
  if (plan.has) {
    if (plan.center) {
      paintCenterTitle(ctx, win, plan, unit)
    } else {
      const band = plan.placement === 'top'
        ? { x: mat.x, y: mat.y, w: mat.w, h: Math.max(0, win.y - mat.y) }
        : { x: mat.x, y: win.y + win.h, w: mat.w, h: Math.max(0, mat.y + mat.h - win.y - win.h) }
      paintMatCaption(ctx, band, plan, unit, art)
    }
  }
  return realTiles
}

// 매트 여백에 앉는 액자용 캡션 — 매트 색에 맞춘 잉크로, 매트 두께에 맞춰 크기를 줄인다.
function paintMatCaption(ctx, band, plan, unit, art) {
  if (!band || band.h <= unit * .012 || band.w <= 0) return
  const titleSize = Math.max(1, Math.round(Math.min(band.h * .40, unit * .040)))
  const subSize = Math.max(1, Math.round(Math.min(band.h * .23, unit * .019)))
  const cx = band.x + band.w / 2
  const hasSub = Boolean(plan.subtitle)
  ctx.save()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  if (plan.title) {
    ctx.fillStyle = art.ink
    ctx.font = `500 ${titleSize}px ${serifStack}`
    if ('letterSpacing' in ctx) ctx.letterSpacing = (unit * .0014).toFixed(2) + 'px'
    ctx.fillText(plan.title, cx, band.y + band.h * (hasSub ? .40 : .52), band.w * .82)
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px'
  }
  if (plan.subtitle) {
    ctx.fillStyle = art.subInk
    ctx.font = `500 ${subSize}px ${serifStack}`
    if ('letterSpacing' in ctx) ctx.letterSpacing = (unit * .0045).toFixed(2) + 'px'
    ctx.fillText(plan.subtitle, cx, band.y + band.h * .72, band.w * .74)
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px'
  }
  ctx.restore()
}

/* ── 액자: 갤러리 블랙 애쉬 ── */
function drawFrameGallery(ctx, w, h, ordered, source) {
  return drawFramedGrid(ctx, w, h, ordered, source, 'frame-gallery')
}

/* ── 액자: 브러시드 앤티크 골드 ── */
function drawFrameGold(ctx, w, h, ordered, source) {
  return drawFramedGrid(ctx, w, h, ordered, source, 'frame-gold')
}

/* ── 액자: 월넛 ── */
function drawFrameWalnut(ctx, w, h, ordered, source) {
  return drawFramedGrid(ctx, w, h, ordered, source, 'frame-walnut')
}

/* ── 액자: 화이트 오크 ── */
function drawFrameOak(ctx, w, h, ordered, source) {
  return drawFramedGrid(ctx, w, h, ordered, source, 'frame-oak')
}

/* ── 우표 시트 ── */
function drawStamp(ctx,w,h,ordered,source) {
  const unit=Math.min(w,h),m=unit*.035
  ctx.save();ctx.fillStyle='#E7DCC4';ctx.fillRect(0,0,w,h)
  const plan=titlePlan({...source, title: source.titleStyle === 'none' ? '' : (source.title.trim() || 'PICOLLA POST')},unit,unit*.07)
  const top=m+plan.top
  const cells=grid(ordered,m,top,w-m*2,h-top-m-plan.bottom)
  const tiles=[]
  for(const cell of cells){
    const pad=Math.min(cell.w,cell.h)*.075
    const x=cell.x+pad,y=cell.y+pad,cw=cell.w-pad*2,ch=cell.h-pad*2
    ctx.fillStyle='#FAF6EC';ctx.fillRect(x,y,cw,ch)
    const pitch=Math.min(cw,ch)/7,bite=pitch*.22
    ctx.fillStyle='#E7DCC4'
    for(let px=x+pitch/2;px<x+cw;px+=pitch){circlePath(ctx,px,y,bite);ctx.fill();circlePath(ctx,px,y+ch,bite);ctx.fill()}
    for(let py=y+pitch/2;py<y+ch;py+=pitch){circlePath(ctx,x,py,bite);ctx.fill();circlePath(ctx,x+cw,py,bite);ctx.fill()}
    const inset=Math.min(cw,ch)*.08
    const tile=fitPhotoTile({photo:cell.photo,x:x+inset,y:y+inset,w:cw-inset*2,h:ch-inset*2})
    fillPhoto(ctx,tile.photo,tile.x,tile.y,tile.w,tile.h);tiles.push(tile)
  }
  if(plan.has){
    if(plan.center)paintCenterTitle(ctx,{x:m,y:m,w:w-m*2,h:h-m*2},plan,unit)
    else{
      const band=plan.placement==='top'
        ?{x:m,y:m,w:w-m*2,h:plan.top}
        :{x:m,y:h-m-plan.bottom,w:w-m*2,h:plan.bottom}
      paintTitleBand(ctx,band,plan,unit,{ink:'#69563E',subInk:'rgba(105,86,62,.78)',family:monoStack,weight:600,align:'left',titleScale:.016,subScale:.012,titleAt:.52,subAt:.80})
    }
  }
  ctx.restore();return tiles
}

/* ── 부채꼴 카드 덱 ── */
function drawFandeck(ctx,w,h,ordered,source) {
  // Repeated small card fans remain legible for a large album; never stack
  // hundreds of cards onto one arc where only the last card is visible.
  return drawPhotoCards(ctx,w,h,ordered,source,'fan')
}

/* ── 대각선 띠 ── */
// 비스듬히 누운 띠마다 사진을 한 줄로 꽉 채워 캔버스를 대각선으로 가로지르는 판.
// (격자에 카드를 흩어 놓던 방식보다 이 쪽이 낫다는 판단으로 예전 배치로 되돌렸다.)
// 제목은 titlePlan을 따라 위·아래·가운데 어디에 골라도 그 자리에 놓인다.
function drawDiagonal(ctx, w, h, ordered, source) {
  const unit = Math.min(w, h)
  const plan = titlePlan(source, unit, unit * .075)
  const photoH = Math.max(1, plan.center ? h : h - plan.top - plan.bottom)
  const offsetY = !plan.center && plan.placement === 'top' ? plan.top : 0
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
    const cos = Math.cos(angle), sin = Math.sin(angle)
    const boxW = Math.abs(w * cos) + Math.abs(photoH * sin)
    const boxH = Math.abs(w * sin) + Math.abs(photoH * cos)
    const bands = count <= 4 ? 1 : count <= 9 ? 2 : count <= 20 ? 3 : 4
    const per = Math.ceil(count / bands)
    const bandGap = unit * .012
    const bandH = boxH / bands
    ctx.save()
    ctx.translate(w / 2, offsetY + photoH / 2)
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
        const localX = x + tile.w / 2, localY = y + tile.h / 2
        const centerX = w / 2 + localX * cos - localY * sin
        const centerY = offsetY + photoH / 2 + localX * sin + localY * cos
        tiles.push({ photo: tile.photo, x: centerX - tile.w / 2, y: centerY - tile.h / 2,
          w: tile.w, h: tile.h, angle })
      }
    }
    ctx.restore()
  }
  if (plan.has && !plan.center) {
    const band = plan.placement === 'top'
      ? { x: 0, y: 0, w, h: plan.top }
      : { x: 0, y: h - plan.bottom, w, h: plan.bottom }
    ctx.fillStyle = 'rgba(14,12,10,.92)'
    ctx.fillRect(band.x, band.y, band.w, band.h)
    paintTitleBand(ctx, band, plan, unit, { ink: '#F2ECE1', subInk: 'rgba(242,236,225,.68)', titleScale: .03, subScale: .0145 })
  }
  if (plan.center) paintCenterTitle(ctx, { x: 0, y: 0, w, h }, plan, unit)
  ctx.restore()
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

/* ── 육각 벌집 — 모두 같은 정육각형이 빈틈없이 맞물린다 ──
   한 변의 길이 r인 정육각형의 가로 폭은 √3·r, 세로 높이는 2r이고, 줄 사이 간격은
   1.5r, 홀수 줄은 반 칸(√3·r/2)씩 엇갈린다. 이 세 값만 정확히 지키면 육각형들이
   틈 없이 서로 물린다. 줄마다 사진 수가 다를 때도 반 칸 엇갈림이 유지되도록
   줄의 가운데를 맞춘다(수가 같은 줄끼리는 반 칸을 더 민다). */
function honeycombCells(count, w, h) {
  let best = null
  for (let rows = 1; rows <= count; rows++) {
    const base = Math.floor(count / rows)
    const extra = count % rows
    const cols = base + (extra ? 1 : 0)
    if (!cols) continue
    const r = Math.min(w / (Math.sqrt(3) * (cols + .5)), h / (2 + (rows - 1) * 1.5))
    if (!(r > 0)) continue
    const waste = (rows * cols - count) / count
    const score = r * (1 - Math.min(.35, waste * .5))
    if (!best || score > best.score) best = { rows, cols, r, score }
  }
  if (!best) return null
  const { rows, r } = best
  const base = Math.floor(count / rows)
  const extra = count % rows
  const counts = new Array(rows).fill(base)
  const order = []
  for (let i = 0; i < rows; i += 2) order.push(i)
  for (let i = 1; i < rows; i += 2) order.push(i)
  for (let e = 0; e < extra; e++) counts[order[e % rows]]++
  const pitchX = Math.sqrt(3) * r, pitchY = r * 1.5
  // 반 칸 엇갈림: 줄의 사진 수가 앞 줄과 같을 때만 반 칸씩 민다. 수가 다르면
  // 가운데를 맞추는 것만으로 이미 반 칸이 어긋나 있다.
  const shift = [0]
  for (let row = 1; row < rows; row++) {
    shift[row] = counts[row] === counts[row - 1] ? (shift[row - 1] + pitchX / 2) % pitchX : shift[row - 1]
  }
  const raw = []
  const widest = Math.max(...counts)
  let index = 0
  for (let row = 0; row < rows; row++) {
    // 줄마다 가운데를 맞춘다. 사진 수가 다른 이웃 줄은 이때 반 칸이 자연히 어긋난다.
    const rowOffset = (widest - counts[row]) * pitchX / 2
    for (let col = 0; col < counts[row] && index < count; col++) {
      raw.push({ index: index++, cx: col * pitchX + rowOffset + shift[row], cy: row * pitchY, row })
    }
  }
  // 전체 무리를 캔버스 안에 고르게 앉힌다.
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
  for (const cell of raw) {
    minX = Math.min(minX, cell.cx - pitchX / 2); maxX = Math.max(maxX, cell.cx + pitchX / 2)
    minY = Math.min(minY, cell.cy - r); maxY = Math.max(maxY, cell.cy + r)
  }
  const dx = (w - (maxX - minX)) / 2 - minX
  const dy = (h - (maxY - minY)) / 2 - minY
  const cells = raw.map(cell => ({ index: cell.index, x: cell.cx + dx, y: cell.cy + dy, row: cell.row }))
  return { cells, r, pitchX, pitchY, rows }
}

function drawHoneycomb(ctx,w,h,ordered,source) {
  const unit=Math.min(w,h),margin=unit*.03
  ctx.save();paintStudioBackdrop(ctx,w,h,'#1C1711')
  const title=titlePlan(source,unit,unit*.07)
  const plan=honeycombCells(ordered.length,w-margin*2,h-margin*2-title.top-title.bottom)
  const tiles=[]
  if(plan){
    const line=Math.max(.6,unit*.0007)
    for(const cell of plan.cells){
      const cx=cell.x+margin,cy=cell.y+margin+title.top
      clipFill(ctx,ordered[cell.index],cx-plan.pitchX/2,cy-plan.r,plan.pitchX,plan.r*2,c=>hexPath(c,cx,cy,plan.r))
      tiles.push({photo:ordered[cell.index],x:cx-plan.pitchX/2,y:cy-plan.r,w:plan.pitchX,h:plan.r*2})
    }
    // 테두리는 사진을 모두 그린 뒤 한 번에. 이웃한 육각형이 겹쳐 그려도 선이 고르다.
    ctx.save()
    for(const cell of plan.cells){
      const cx=cell.x+margin,cy=cell.y+margin+title.top
      ctx.beginPath();hexPath(ctx,cx,cy,plan.r)
      ctx.strokeStyle='rgba(8,6,4,.45)';ctx.lineWidth=line*2.2;ctx.stroke()
      ctx.strokeStyle='rgba(226,197,140,.30)';ctx.lineWidth=line;ctx.stroke()
    }
    ctx.restore()
  }
  if(title.has){
    if(title.center)paintCenterTitle(ctx,{x:margin,y:margin,w:w-margin*2,h:h-margin*2},title,unit)
    else{
      const band=title.placement==='top'
        ?{x:margin,y:margin,w:w-margin*2,h:title.top}
        :{x:margin,y:h-margin-title.bottom,w:w-margin*2,h:title.bottom}
      paintTitleBand(ctx,band,title,unit,{ink:'#E5D3B3',subInk:'rgba(226,196,150,.74)',titleScale:.021,subScale:.014})
    }
  }
  ctx.restore();return tiles
}

/* ── 마름모 격자 — 아가일처럼 엇갈려 맞물리는 정마름모 ──
   가로 대각선 2a, 세로 대각선 2b인 마름모는 중심을 (2a, 0)과 (a, b)만큼 옮겨
   찍으면 평면을 빈틈없이 덮는다(같은 줄은 2a 간격, 다음 줄은 반 칸 엇갈림). */
function diamondLattice(count, w, h) {
  let best = null
  for (let rows = 1; rows <= count; rows++) {
    const base = Math.floor(count / rows)
    const extra = count % rows
    const cols = base + (extra ? 1 : 0)
    if (!cols) continue
    const a = w / (2 * cols + 1)
    const b = h / (rows + 1)
    if (!(a > 0 && b > 0)) continue
    const aspect = b / a
    const score = Math.log(2 * Math.min(a, b)) - Math.abs(Math.log(aspect / 1.18)) * .55 - ((rows * cols - count) / count) * .25
    if (!best || score > best.score) best = { rows, cols, a, b, score }
  }
  if (!best) return null
  const { rows, a, b } = best
  const base = Math.floor(count / rows)
  const extra = count % rows
  const counts = new Array(rows).fill(base)
  const order = []
  for (let i = 0; i < rows; i += 2) order.push(i)
  for (let i = 1; i < rows; i += 2) order.push(i)
  for (let e = 0; e < extra; e++) counts[order[e % rows]]++
  const shift = [0]
  for (let row = 1; row < rows; row++) {
    shift[row] = counts[row] === counts[row - 1] ? (shift[row - 1] + a) % (2 * a) : shift[row - 1]
  }
  const raw = []
  const widest = Math.max(...counts)
  let index = 0
  for (let row = 0; row < rows; row++) {
    const rowOffset = (widest - counts[row]) * a
    for (let col = 0; col < counts[row] && index < count; col++) {
      raw.push({ index: index++, cx: col * 2 * a + rowOffset + shift[row], cy: b + row * b })
    }
  }
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
  for (const cell of raw) {
    minX = Math.min(minX, cell.cx - a); maxX = Math.max(maxX, cell.cx + a)
    minY = Math.min(minY, cell.cy - b); maxY = Math.max(maxY, cell.cy + b)
  }
  const dx = (w - (maxX - minX)) / 2 - minX
  const dy = (h - (maxY - minY)) / 2 - minY
  return { cells: raw.map(cell => ({ index: cell.index, x: cell.cx + dx, y: cell.cy + dy })), a, b }
}

function drawDiamond(ctx,w,h,ordered,source) {
  const unit=Math.min(w,h),m=unit*.03
  ctx.save();paintStudioBackdrop(ctx,w,h,'#1A1714')
  const title=titlePlan(source,unit,unit*.07)
  const plan=diamondLattice(ordered.length,w-m*2,h-m*2-title.top-title.bottom)
  const tiles=[]
  if(plan){
    const line=Math.max(.6,unit*.0007)
    for(const cell of plan.cells){
      const cx=cell.x,cy=cell.y+m+title.top
      clipFill(ctx,ordered[cell.index],cx-plan.a,cy-plan.b,plan.a*2,plan.b*2,c=>diamondPath(c,cx,cy,plan.a,plan.b))
      tiles.push({photo:ordered[cell.index],x:cx-plan.a,y:cy-plan.b,w:plan.a*2,h:plan.b*2})
    }
    // 아가일 격자선: 모든 사진을 그린 뒤 한 번에 그어야 이웃한 변도 고르다.
    ctx.save()
    for(const cell of plan.cells){
      const cx=cell.x,cy=cell.y+m+title.top
      ctx.beginPath();diamondPath(ctx,cx,cy,plan.a,plan.b)
      ctx.strokeStyle='rgba(8,6,4,.42)';ctx.lineWidth=line*2.1;ctx.stroke()
      ctx.strokeStyle='rgba(226,197,140,.28)';ctx.lineWidth=line;ctx.stroke()
    }
    ctx.restore()
  }
  if(title.has){
    if(title.center)paintCenterTitle(ctx,{x:m,y:m,w:w-m*2,h:h-m*2},title,unit)
    else{
      const band=title.placement==='top'
        ?{x:m,y:m,w:w-m*2,h:title.top}
        :{x:m,y:h-m-title.bottom,w:w-m*2,h:title.bottom}
      paintTitleBand(ctx,band,title,unit,{ink:'#E5D3B3',subInk:'rgba(226,196,150,.74)',titleScale:.021,subScale:.014})
    }
  }
  ctx.restore();return tiles
}

/* ── 한반도 — 남북한 내륙과 제주도 윤곽 안에 사진을 채우는 구도 ──
   순수 좌표 기반 내부 판별(ray casting)을 써서 브라우저와 테스트 환경 모두
   동일한 윤곽과 타일 배치를 보장한다. */
const KOREA_MAINLAND = [
  [.24, .25], [.31, .20], [.38, .16], [.48, .12], [.58, .10], [.66, .08],
  [.76, .03], [.84, .04], [.88, .09], [.84, .14], [.78, .19], [.71, .26],
  [.65, .34], [.60, .39], [.58, .43], [.64, .48], [.71, .54], [.75, .62],
  [.77, .68], [.81, .70], [.79, .74], [.76, .79], [.71, .81], [.64, .82],
  [.58, .84], [.51, .85], [.44, .86], [.40, .82], [.38, .76], [.41, .71],
  [.38, .66], [.34, .61], [.29, .57], [.35, .53], [.37, .50], [.30, .48],
  [.22, .44], [.27, .39], [.29, .34], [.21, .29]
]
const KOREA_JEJU = [
  [.32, .94], [.36, .918], [.42, .912], [.48, .92], [.52, .942],
  [.49, .966], [.42, .974], [.35, .964]
]
/* 윤곽 좌표가 차지하는 실제 범위. 상자 전체가 아니라 이 범위를 상자에
   꽉 맞춰야 한반도가 프레임 안에서 축소돼 보이지 않는다. */
const KOREA_BBOX = { minX: .21, maxX: .88, minY: .03, maxY: .974 }

function pointInPolygon(x, y, poly) {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], yi = poly[i][1]
    const xj = poly[j][0], yj = poly[j][1]
    const hit = ((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / ((yj - yi) || 1e-9) + xi)
    if (hit) inside = !inside
  }
  return inside
}

function inKorea(x, y, box) {
  const nx = KOREA_BBOX.minX + (x - box.x) / Math.max(1, box.w) * (KOREA_BBOX.maxX - KOREA_BBOX.minX)
  const ny = KOREA_BBOX.minY + (y - box.y) / Math.max(1, box.h) * (KOREA_BBOX.maxY - KOREA_BBOX.minY)
  return pointInPolygon(nx, ny, KOREA_MAINLAND) || pointInPolygon(nx, ny, KOREA_JEJU)
}

function tracePoly(ctx, poly, box) {
  poly.forEach(([px, py], i) => {
    const x = box.x + (px - KOREA_BBOX.minX) / (KOREA_BBOX.maxX - KOREA_BBOX.minX) * box.w
    const y = box.y + (py - KOREA_BBOX.minY) / (KOREA_BBOX.maxY - KOREA_BBOX.minY) * box.h
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  })
  ctx.closePath()
}

function koreaPath(ctx, box) {
  ctx.beginPath()
  tracePoly(ctx, KOREA_MAINLAND, box)
  tracePoly(ctx, KOREA_JEJU, box)
}

function koreaBox(w, h, top, bottom) {
  const availH = Math.max(20, h - top - bottom)
  const padX = w * .03, padY = availH * .02
  const maxW = Math.max(20, w - padX * 2)
  const maxH = Math.max(20, availH - padY * 2)
  /* 윤곽 범위를 상자에 맞춘 뒤의 가로:세로. 기존 윤곽 비율을 거의
     그대로 유지하면서 세로 프레임 높이를 최대한 쓴다. */
  const ratio = .56
  let bw = maxH * ratio, bh = maxH
  if (bw > maxW) { bw = maxW; bh = bw / ratio }
  return { x: (w - bw) / 2, y: top + (availH - bh) / 2, w: bw, h: bh }
}

function koreaCells(box, n) {
  if (n <= 0) return []
  if (n === 1) return [{ x: box.x, y: box.y, w: box.w, h: box.h, hits: 25 }]
  const ideal = Math.sqrt((box.w * box.h * .55) / n)
  let best = null
  for (const factor of [.55, .65, .74, .82, .9, .98, 1.08, 1.2]) {
    const cols = Math.max(1, Math.round(box.w / Math.max(1, ideal * factor)))
    const rows = Math.max(1, Math.round(box.h / Math.max(1, ideal * factor)))
    const cw = box.w / cols, ch = box.h / rows
    if (cw < 1 || ch < 1) continue
    const cells = []
    for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
      const x = box.x + col * cw, y = box.y + row * ch
      let hits = 0
      for (const t of [.1, .3, .5, .7, .9]) for (const u of [.1, .3, .5, .7, .9]) {
        if (inKorea(x + cw * t, y + ch * u, box)) hits++
      }
      if (hits > 0) cells.push({ x, y, w: cw, h: ch, hits })
    }
    if (cells.length < n) continue
    const score = Math.abs(Math.log(cells.length / n))
    if (!best || score < best.score) best = { cells, score }
    if (best.score < .1) break
  }
  if (!best) {
    const cols = Math.max(1, Math.min(n, Math.round(Math.sqrt(n * box.w / Math.max(1, box.h)))))
    const rows = Math.max(1, Math.ceil(n / cols))
    const cw = box.w / cols, ch = box.h / rows
    const cells = []
    for (let i = 0; i < n; i++) {
      const col = i % cols, row = Math.floor(i / cols)
      cells.push({ x: box.x + col * cw, y: box.y + row * ch, w: cw, h: ch, hits: 1 })
    }
    return cells
  }
  const cells = best.cells
  let guard = 0
  while (cells.length > n && guard++ < n * 6) {
    const order = cells.map((cell, i) => i).sort((a, b) => cells[a].hits - cells[b].hits)
    let merged = false
    for (const index of order) { if (absorbCell(cells, index)) { merged = true; break } }
    if (!merged) break
  }
  if (cells.length > n) cells.length = n
  return cells
}

function drawKorea(ctx, w, h, ordered, source) {
  const unit = Math.min(w, h)
  ctx.save(); paintStudioBackdrop(ctx, w, h, '#1C1711')
  const count = ordered.length, tiles = []
  const title = titlePlan(source, unit, unit * .072)
  if (count) {
    const box = koreaBox(w, h, title.top, title.bottom)
    const cells = koreaCells(box, count)
    ctx.save()
    koreaPath(ctx, box)
    ctx.fillStyle = 'rgba(24,19,14,.92)'
    ctx.fill()
    ctx.clip()
    const line = Math.max(.6, unit * .0009)
    for (let i = 0; i < count; i++) {
      const c = cells[i], photo = ordered[i]
      clipFill(ctx, photo, c.x, c.y, c.w, c.h, g => g.rect(c.x, c.y, c.w, c.h))
      tiles.push({ photo, x: c.x, y: c.y, w: c.w, h: c.h })
    }
    ctx.strokeStyle = 'rgba(18,14,10,.55)'
    ctx.lineWidth = line
    for (const c of cells) ctx.strokeRect(c.x, c.y, c.w, c.h)
    ctx.restore()
    ctx.save()
    koreaPath(ctx, box)
    ctx.strokeStyle = 'rgba(226,197,140,.46)'
    ctx.lineWidth = Math.max(1.2, unit * .002)
    ctx.lineJoin = 'round'
    ctx.stroke()
    ctx.restore()
    if (title.has) {
      if (title.center) paintCenterTitle(ctx, { x: 0, y: 0, w, h }, title, unit)
      else {
        const band = title.placement === 'top'
          ? { x: 0, y: 0, w, h: title.top }
          : { x: 0, y: h - title.bottom, w, h: title.bottom }
        paintTitleBand(ctx, band, title, unit, { ink: '#E5D3B3', subInk: 'rgba(226,196,150,.74)', titleScale: .021, subScale: .014 })
      }
    }
  }
  ctx.restore(); return tiles
}

/* ── 아치 갤러리 — 상단이 둥근 아치 창으로 잘린 에디토리얼 사진들 ── */
function archPath(ctx,x,y,w,h) {
  const r=w/2
  ctx.moveTo(x,y+h)
  ctx.lineTo(x,y+r)
  ctx.arc(x+r,y+r,r,Math.PI,0,false)
  ctx.lineTo(x+w,y+h)
  ctx.closePath()
}

function drawArch(ctx,w,h,ordered,source) {
  const unit=Math.min(w,h)
  const count=ordered.length
  ctx.save()
  // 따뜻한 화보 종이
  const paper=ctx.createLinearGradient(0,0,0,h)
  paper.addColorStop(0,'#F7F1E6')
  paper.addColorStop(.55,'#F1EADC')
  paper.addColorStop(1,'#E4D9C6')
  ctx.fillStyle=paper;ctx.fillRect(0,0,w,h)
  ctx.globalCompositeOperation='overlay';ctx.globalAlpha=.16
  ctx.fillStyle=studioTexture(ctx,'canvas',unit);ctx.fillRect(0,0,w,h)
  ctx.globalCompositeOperation='source-over';ctx.globalAlpha=1
  const tiles=[]
  const title=titlePlan(source,unit,unit*.09)
  if(count){
    const m=unit*.055,gap=unit*.026,aspect=1.34
    const W=w-m*2,H=h-m*2-title.top-title.bottom
    let best=null
    for(let cols=1;cols<=count;cols++){
      const rows=Math.ceil(count/cols)
      const cw=Math.min((W-gap*(cols-1))/cols,(H-gap*(rows-1))/rows/aspect)
      if(!(cw>0))continue
      const waste=(cols*rows-count)/count
      const score=cw*(1-Math.min(.4,waste*.6))
      if(!best||score>best.score)best={cols,rows,cw,score}
    }
    const {cols,rows,cw}=best
    const ch=cw*aspect
    const blockW=cols*cw+(cols-1)*gap,blockH=rows*ch+(rows-1)*gap
    const x0=m+(W-blockW)/2,y0=m+title.top+(H-blockH)/2
    const line=Math.max(.8,unit*.0011)
    for(let i=0;i<count;i++){
      const row=Math.floor(i/cols)
      const inRow=Math.min(cols,count-row*cols)
      const rowX=x0+(blockW-(inRow*cw+(inRow-1)*gap))/2
      const col=i-row*cols
      const x=rowX+col*(cw+gap),y=y0+row*(ch+gap)
      const radius=cw/2
      // 종이에 떨어진 창의 그림자
      ctx.save()
      ctx.shadowColor='rgba(60,44,28,.22)';ctx.shadowBlur=unit*.016;ctx.shadowOffsetY=unit*.006
      ctx.fillStyle='#FBF7EE'
      ctx.beginPath();archPath(ctx,x,y,cw,ch);ctx.fill()
      ctx.restore()
      clipFill(ctx,ordered[i],x,y,cw,ch,c=>archPath(c,x,y,cw,ch))
      ctx.save()
      ctx.beginPath();archPath(ctx,x,y,cw,ch)
      ctx.strokeStyle='rgba(58,46,32,.30)';ctx.lineWidth=line;ctx.stroke()
      // 아치 안쪽 위쪽에 내려앉는 그림자
      ctx.beginPath();archPath(ctx,x,y,cw,ch);ctx.clip()
      const shade=ctx.createLinearGradient(0,y,0,y+ch*.22)
      shade.addColorStop(0,'rgba(40,28,16,.22)');shade.addColorStop(1,'rgba(40,28,16,0)')
      ctx.fillStyle=shade;ctx.fillRect(x,y,cw,ch*.22)
      ctx.restore()
      tiles.push({photo:ordered[i],x,y,w:cw,h:ch})
    }
    if(title.has){
      if(title.center)paintCenterTitle(ctx,{x:m,y:m+title.top,w:w-m*2,h:H},title,unit)
      else{
        const band=title.placement==='top'
          ?{x:m,y:m,w:w-m*2,h:title.top}
          :{x:m,y:h-m-title.bottom,w:w-m*2,h:title.bottom}
        paintTitleBand(ctx,band,title,unit,{ink:'rgba(52,42,30,.84)',subInk:'rgba(52,42,30,.62)',titleScale:.024,subScale:.015})
      }
    }
  }
  ctx.restore();return tiles
}

/* ── 모던 2분할 — 상단 큰 2장 + 하단 균형 배치 ── */
function drawDiptych(ctx,w,h,ordered,source) {
  const unit=Math.min(w,h)
  const count=ordered.length
  ctx.save()
  ctx.fillStyle='#F5F0E4';ctx.fillRect(0,0,w,h)
  const wash=ctx.createLinearGradient(0,0,w,h)
  wash.addColorStop(0,'rgba(210,193,162,.14)')
  wash.addColorStop(.5,'rgba(245,240,228,0)')
  wash.addColorStop(1,'rgba(150,132,104,.10)')
  ctx.fillStyle=wash;ctx.fillRect(0,0,w,h)
  const tiles=[]
  const title=titlePlan(source,unit,unit*.085)
  if(count){
    const m=unit*.045,gap=unit*.012
    const area={x:m,y:m+title.top,w:w-m*2,h:h-m*2-title.top-title.bottom}
    const put=(photo,x,y,tw,th)=>{
      fillPhoto(ctx,photo,x,y,tw,th)
      tiles.push({photo,x,y,w:tw,h:th})
    }
    if(count===1){
      put(ordered[0],area.x,area.y,area.w,area.h)
    }else if(count<=4){
      const left=Math.ceil(count/2),groups=[ordered.slice(0,left),ordered.slice(left)]
      const half=(area.w-gap)/2
      groups.forEach((group,index)=>{
        if(!group.length)return
        const x=area.x+index*(half+gap)
        for(const tile of justified(group,half,area.h,true))
          put(tile.photo,x+tile.x,area.y+tile.y,tile.w,tile.h)
      })
    }else{
      const heroH=area.h*.56
      const half=(area.w-gap)/2
      put(ordered[0],area.x,area.y,half,heroH)
      put(ordered[1],area.x+half+gap,area.y,half,heroH)
      const restY=area.y+heroH+unit*.028
      const restH=area.h-heroH-unit*.028
      const hair=Math.max(.7,unit*.0009)
      ctx.fillStyle='rgba(60,48,32,.22)'
      ctx.fillRect(area.x,restY-unit*.014,area.w,hair)
      const rows=justified(ordered.slice(2),area.w,restH,false)
      for(const tile of rows) put(tile.photo,area.x+tile.x,restY+tile.y,tile.w,tile.h)
    }
    if(title.has){
      if(title.center)paintCenterTitle(ctx,area,title,unit)
      else{
        const band=title.placement==='top'
          ?{x:m,y:m,w:w-m*2,h:title.top}
          :{x:m,y:h-m-title.bottom,w:w-m*2,h:title.bottom}
        paintTitleBand(ctx,band,title,unit,{ink:'rgba(54,44,32,.86)',subInk:'rgba(54,44,32,.66)',titleScale:.022,subScale:.014,align:'left',titleAt:.52,subAt:.8})
        if(title.subtitle){
          ctx.fillStyle='rgba(54,44,32,.5)';ctx.textAlign='right';ctx.textBaseline='middle'
          ctx.font=`500 ${Math.round(unit*.014)}px ${monoStack}`
          ctx.fillText(String(count).padStart(2,'0'),m+(w-m*2),band.y+band.h*.52)
        }
      }
    }
  }
  ctx.restore();return tiles
}

/* ── 타임라인 ── */
function drawTimeline(ctx,w,h,ordered,source) {
  const unit=Math.min(w,h),margin=unit*.035
  ctx.save();ctx.fillStyle='#F3EEE3';ctx.fillRect(0,0,w,h)
  const dated=ordered.map((photo,index)=>({photo,index,stamp:photoDateValue(photo)}))
    .sort((a,b)=>(a.stamp?.date.getTime()??Infinity)-(b.stamp?.date.getTime()??Infinity)||a.index-b.index)
  const groups=[]
  for(const entry of dated){
    const d=entry.stamp?.date
    const key=d ? `${d.getFullYear()}.${String(d.getMonth()+1).padStart(2,'0')}` : L('날짜 없음')
    let group=groups[groups.length-1]
    if(!group || group.key!==key){group={key,photos:[]};groups.push(group)}
    group.photos.push(entry.photo)
  }
  const fallback=dated.filter(e=>e.stamp?.source==='파일 날짜').length
  const title=titlePlan({
    ...source,
    title: source.titleStyle === 'none' ? '' : (source.title.trim() || L('시간을 따라 모은 순간')),
    subtitle: source.titleStyle === 'none' ? '' : (source.subtitle.trim() || (fallback ? L('월별 기록 · 파일 날짜로 정리한 사진 {n}장',{n:fallback}) : L('촬영일로 정리한 월별 기록')))
  },unit,unit*.085)
  if(title.has&&!title.center){
    const band=title.placement==='top'
      ?{x:margin,y:margin,w:w-margin*2,h:title.top}
      :{x:margin,y:h-margin-title.bottom,w:w-margin*2,h:title.bottom}
    paintTitleBand(ctx,band,title,unit,{ink:'#3B342A',subInk:'#786E60',family:serifStack,subFamily:'system-ui, sans-serif',titleScale:.029,subScale:.013,align:'left',titleAt:.38,subAt:.78,spacing:.0006,subSpacing:.0004})
  }
  const y=margin+title.top,areaH=h-y-margin-title.bottom,tiles=[]
  if(groups.length){
    const regions=squarify(groups.map(group=>({photo:group,weight:Math.max(2,group.photos.length)})),margin,y,w-margin*2,areaH)
    for(const region of regions){
      const group=region.photo
      const pad=Math.min(unit*.009,Math.min(region.w,region.h)*.04)
      const labelH=Math.min(unit*.028,region.h*.15)
      ctx.fillStyle='#E7DECE';ctx.fillRect(region.x+pad,region.y+pad,region.w-pad*2,region.h-pad*2)
      ctx.fillStyle='#5B4B37';ctx.textAlign='left';ctx.textBaseline='middle'
      ctx.font=`600 ${Math.min(unit*.014,labelH*.58)}px system-ui`
      ctx.fillText(`${group.key} · ${L('{n}장',{n:group.photos.length})}`,region.x+pad*2,region.y+pad+labelH*.5,region.w-pad*4)
      const area={x:region.x+pad*2,y:region.y+pad+labelH,w:region.w-pad*4,h:region.h-pad*3-labelH}
      const boxes=justified(group.photos,area.w,area.h,false).map(t=>({...t,x:t.x+area.x,y:t.y+area.y}))
      paintTiles(ctx,boxes,Math.min(source.gap/2,unit*.0025));tiles.push(...boxes)
    }
  }
  if(title.center)paintCenterTitle(ctx,{x:0,y:0,w,h},title,unit)
  ctx.restore();return tiles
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
  korea: drawKorea,
  arch: drawArch,
  diptych: drawDiptych,
  timeline: drawTimeline,
  'frame-gallery': drawFrameGallery,
  'frame-gold': drawFrameGold,
  'frame-walnut': drawFrameWalnut,
  'frame-oak': drawFrameOak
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
  const radius = shapeRadius(w, h, element('shape').value)
  const { path, bbox } = shapeOutline(element('shape').value, radius)
  const dx = w / 2 - (bbox.x + bbox.w / 2)
  const dy = h / 2 - (bbox.y + bbox.h / 2)
  // Build the clip centered on the frame, then undo the translate so the
  // tiles drawn afterwards can keep using plain top-left-origin coordinates.
  // (No save/restore here: the clip is meant to stay until draw()'s own
  // outer restore, once every tile for this composition has been painted.)
  ctx.translate(dx, dy)
  ctx.clip(path)
  ctx.translate(-dx, -dy)
}

// 도형의 실제 외곽 상자(반지름 1 기준)에 맞춰 반지름을 잡아, 캔버스를 거의 가득
// 채우게 한다. 예전에는 늘 최소 변의 0.44배라서 4:3 화면에서 하트가 가운데 작게
// 몰려 보였다.
function shapeRadius(w, h, name) {
  const { bbox } = shapeOutline(name, 1)
  const bw = Math.max(.1, Math.abs(bbox.w)), bh = Math.max(.1, Math.abs(bbox.h))
  return Math.min(w * .92 / bw, h * .92 / bh)
}

// 도형 안쪽을 셀 단위로 채운다. 도형을 먼저 흰색으로 래스터화해 두고, 셀의 아홉
// 표본점이 모두 안쪽일 때만 쓴다(가장자리가 톱니처럼 삐죽해지지 않는다). 사진
// 수에 맞춰 셀 한 변을 잡으므로 20장처럼 적어도 도형이 큼직하게 채워진다.
function shapeField(w, h, shapeName) {
  const probe = document.createElement('canvas')
  const scale = 420 / Math.max(w, h)
  probe.width = Math.max(1, Math.round(w * scale))
  probe.height = Math.max(1, Math.round(h * scale))
  const ctx = probe.getContext('2d', { willReadFrequently: true })
  ctx.scale(scale, scale)
  paintShapeSilhouette(ctx, w, h, shapeName)
  const data = ctx.getImageData(0, 0, probe.width, probe.height).data
  let covered = 0
  for (let i = 3; i < data.length; i += 4) if (data[i] > 200) covered++
  const inside = (x, y) => {
    const px = Math.floor(x * scale), py = Math.floor(y * scale)
    return px >= 0 && py >= 0 && px < probe.width && py < probe.height && data[(py * probe.width + px) * 4 + 3] > 200
  }
  return { inside, fraction: covered / (probe.width * probe.height) }
}

// 도형의 실루엣을 현재 색으로 채운다. 글자는 캔버스에 꽉 차게 맞춰 쓰고,
// 하트·원·십자가는 shapeOutline 경로를 가운데로 옮겨 채운다.
function paintShapeSilhouette(ctx, w, h, shapeName) {
  if (shapeName === 'letter') {
    const text = (element('letter').value || 'P').trim().slice(0, 14) || 'P'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'alphabetic'
    // 글자의 실제 잉크 크기(올림·내림)에 맞춰 키우므로 받침 없는 글자도 화면을 채운다.
    let size = Math.min(w, h) * .5
    for (let pass = 0; pass < 3; pass++) {
      ctx.font = `900 ${size}px system-ui`
      const m = ctx.measureText(text)
      const inkW = Math.max(1, m.actualBoundingBoxLeft + m.actualBoundingBoxRight)
      const inkH = Math.max(1, (m.actualBoundingBoxAscent || size * .8) + (m.actualBoundingBoxDescent || 0))
      const fit = Math.min(w * .9 / inkW, h * .9 / inkH)
      size *= Math.max(.6, Math.min(1.4, fit))
    }
    ctx.font = `900 ${size}px system-ui`
    const fitted = ctx.measureText(text)
    const fa = fitted.actualBoundingBoxAscent || size * .8
    const fd = fitted.actualBoundingBoxDescent || 0
    const dx = (fitted.actualBoundingBoxLeft - fitted.actualBoundingBoxRight) / 2
    ctx.fillText(text, w / 2 + dx, h / 2 + (fa - fd) / 2)
    return
  }
  const radius = shapeRadius(w, h, shapeName)
  const { path, bbox } = shapeOutline(shapeName, radius)
  ctx.save()
  ctx.translate(w / 2 - (bbox.x + bbox.w / 2), h / 2 - (bbox.y + bbox.h / 2))
  ctx.fill(path)
  ctx.restore()
}

// 도형 안쪽을 정사각 셀로 채운다. 셀은 도형의 외곽 상자를 빈틈없이 덮게 놓고,
// 도형에 조금이라도 닿는 칸만 남긴다. 남는 칸(도형 밖 가장자리)은 이웃 칸에
// 합쳐 직사각형으로 만들고, 개수가 사진 수와 같아지면 사진을 한 장씩 담는다.
// 그릴 때는 도형 윤곽으로 잘라 내므로(하트·원) 가장자리가 부드럽고, 사진 수가
// 적어도 도형이 캔버스를 가득 채운다.
function absorbCell(cells, index) {
  const a = cells[index]
  let partner = -1, bestHits = -1
  for (let j = 0; j < cells.length; j++) {
    if (j === index) continue
    const b = cells[j]
    const horiz = Math.abs(a.y - b.y) < .5 && (Math.abs(a.x + a.w - b.x) < .5 || Math.abs(b.x + b.w - a.x) < .5)
    const vert = Math.abs(a.x - b.x) < .5 && (Math.abs(a.y + a.h - b.y) < .5 || Math.abs(b.y + b.h - a.y) < .5)
    if (!horiz && !vert) continue
    if (b.hits > bestHits) { bestHits = b.hits; partner = j }
  }
  if (partner < 0) return false
  const b = cells[partner]
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y)
  cells[partner] = { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y, hits: Math.max(a.hits, b.hits) }
  cells.splice(index, 1)
  return true
}

function shapeGrid(items,w,h,shapeName) {
  if(!items.length)return []
  const n=items.length
  const field=shapeField(w,h,shapeName)
  const area=Math.max(.05,field.fraction)*w*h
  const ideal=Math.sqrt(area/n)
  // 도형의 외곽 상자
  const step=Math.max(2,Math.min(w,h)/160)
  let minX=w,maxX=0,minY=h,maxY=0
  for(let y=0;y<h;y+=step)for(let x=0;x<w;x+=step)if(field.inside(x,y)){
    if(x<minX)minX=x;if(x>maxX)maxX=x;if(y<minY)minY=y;if(y>maxY)maxY=y
  }
  if(maxX<=minX||maxY<=minY)return justified(items,w*.8,h*.8).map(t=>({...t,x:t.x+w*.1,y:t.y+h*.1}))
  const box={x:minX-step,y:minY-step,w:maxX-minX+step*2,h:maxY-minY+step*2}
  const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v))
  box.x=clamp(box.x,0,w);box.y=clamp(box.y,0,h)
  box.w=Math.min(box.w,w-box.x);box.h=Math.min(box.h,h-box.y)
  // 글자는 획이 가늘어 셀을 골라 담으면 획이 끊긴다. 글자 상자를 가득 덮는 격자를
  // 깔고 글리프 윤곽으로 오려 내는 편이 어떤 글자든 또렷하다.
  if(shapeName==='letter'){
    const cols=Math.max(1,Math.min(n,Math.round(Math.sqrt(n*box.w/Math.max(1,box.h)))))
    return grid(items,box.x,box.y,box.w,box.h,cols)
  }
  let best=null
  for(const factor of [.78,.86,.94,1.02,1.12,1.24,1.38]){
    const cols=Math.max(1,Math.round(box.w/(ideal*factor)))
    const rows=Math.max(1,Math.round(box.h/(ideal*factor)))
    const cw=box.w/cols,ch=box.h/rows
    if(cw<2||ch<2)continue
    const cells=[]
    for(let row=0;row<rows;row++)for(let col=0;col<cols;col++){
      const x=box.x+col*cw,y=box.y+row*ch
      let hits=0
      for(const t of [.1,.3,.5,.7,.9])for(const u of [.1,.3,.5,.7,.9])if(field.inside(x+cw*t,y+ch*u))hits++
      if(hits>0)cells.push({x,y,w:cw,h:ch,hits})
    }
    if(cells.length<n)continue
    const score=Math.abs(Math.log(cells.length/n))
    if(!best||score<best.score)best={cells,score}
    if(best.score<.12)break
  }
  if(!best)return justified(items,w*.8,h*.8).map(t=>({...t,x:t.x+w*.1,y:t.y+h*.1}))
  const cells=best.cells
  // 도형에 거의 안 보이는 칸부터 이웃에 합친다.
  let guard=0
  while(cells.length>n&&guard++<n*4){
    const order=cells.map((cell,i)=>i).sort((a,b)=>cells[a].hits-cells[b].hits)
    let merged=false
    for(const index of order){ if(absorbCell(cells,index)){merged=true;break} }
    if(!merged)break
  }
  if(cells.length<n)return justified(items,w*.8,h*.8).map(t=>({...t,x:t.x+w*.1,y:t.y+h*.1}))
  return items.map((photo,i)=>({photo,x:cells[i].x,y:cells[i].y,w:cells[i].w,h:cells[i].h}))
}

// Tiles the cross's own three blocks — the vertical bar and the two arms —
// instead of a rectangle trimmed by the outline. The blocks meet the outline
// exactly, so no cell is ever cut in half by the mask and no photo is left
// out, and each block gives its rows an equal share of its width, so a block
// holding an odd photo count never stretches a last row.
function crossGrid(items, w, h) {
  if (!items.length) return []
  const radius = shapeRadius(w, h, 'cross')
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

// 캔버스 기하: 작품 크기·제목 띠·스튜디오 매트를 정하고, 그리드에는 사진에 맞는
// 자연 높이를 낸다. 미리보기와 저장이 같은 값을 쓰도록 둘 다 이 함수를 부른다.
function canvasGeometry(mode, ordered, maxSide) {
  const [targetW, targetH] = element('size').value.split(',').map(Number)
  const scale = Math.min(1, maxSide / Math.max(targetW, targetH))
  const w = Math.round(targetW * scale)
  const presetHeight = Math.round(targetH * scale)
  // 글자 크기와 간격의 기준은 고른 작품 크기로 잡는다. 그리드의 자연 높이가 달라져도
  // 제목 띠와 사진 사이 간격이 흔들리지 않는다.
  const unit = Math.min(w, presetHeight)
  const gap = Number(element('gap').value) * unit / 1080
  const titleStyle = element('title-style')?.value || 'quiet'
  const title = titleStyle === 'none' ? '' : element('title').value.trim()
  const subtitle = titleStyle === 'none' ? '' : element('subtitle').value.trim()
  const titlePlacement = element('title-placement').value
  const overlayTitle = titlePlacement === 'center'
  const poster = titleStyle === 'poster'
  const band = unit * ((title ? (poster ? .13 : .065) : 0) + (subtitle ? .04 : 0))
  // 매트는 픽셀 단위 정수로 잡는다. 위·아래 여백이 같은 수만큼 들어가므로(제목 띠가
  // 없을 때는 캔버스 위아래 여백이 정확히 같다) 반올림 때문에 한쪽이 두꺼워지지 않는다.
  const studioMat = studioOf(backgroundMode)
    ? Math.max(1, Math.round(Math.min(w, (overlayTitle ? presetHeight : presetHeight - band)) * .038)) : 0
  let h = presetHeight
  let gridPlan = null
  if (mode === 'grid' && ordered.length) {
    // 그리드는 줄 높이의 합이 곧 사진 판의 높이다. 정해진 높이에 줄을 늘여 맞추지
    // 않고, 사진 판에 캔버스 높이를 맞춘다(잘림도 남는 띠도 없이).
    const areaW = w - studioMat * 2
    const nominal = Math.max(unit * .5, (overlayTitle ? presetHeight : presetHeight - band) - studioMat * 2)
    gridPlan = pycasaGrid(ordered, areaW, gap, nominal)
    // 사진 판의 소수점 아래를 올려 담고, 그 위아래에 같은 매트를 둔다. 사진이 잘리지
    // 않도록 1px 미만의 여유만 아래에 남고, 위아래 여백은 같은 값이 된다.
    if (gridPlan.tiles.length) h = Math.ceil(gridPlan.height) + studioMat * 2 + (overlayTitle ? 0 : band)
  }
  const photoHeight = overlayTitle ? h : h - band
  const offsetY = !overlayTitle && titlePlacement === 'top' ? band : 0
  const areaW = w - studioMat * 2, areaH = photoHeight - studioMat * 2
  return { w, h, unit, gap, band, photoHeight, title, subtitle, titlePlacement, titleStyle,
    overlayTitle, poster, studioMat, areaW, areaH, offsetY, gridPlan }
}

function orderedPhotos() {
  return element('sort').checked
    ? [...photos].sort((a,b)=>(photoDateValue(a)?.date.getTime()??Infinity)-(photoDateValue(b)?.date.getTime()??Infinity))
    : PhotoEngine.arrange(photos, element('arrangement')?.value || 'color')
}

function draw(canvas, maxSide, composition) {
  const mode = composition?.mode || element('layout').value
  const ordered = orderedPhotos()
  const geometry = canvasGeometry(mode, ordered, maxSide)
  const { w, h, unit, gap, photoHeight, offsetY, areaW, areaH, studioMat, gridPlan } = geometry
  const { title, subtitle, titlePlacement, titleStyle, poster, overlayTitle } = geometry
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  const background = element('color').value
  const shade = element('shadow').checked
  const special = specialLayouts[mode]
  if (special) {
    const painted = special(ctx, w, h, ordered, { title, subtitle, gap, titlePlacement, titleStyle })
    if (canvas === preview) previewTiles = painted
    return
  }
  if (backgroundMode !== 'transparent' || element('format').value === 'jpeg') {
    if (studioOf(backgroundMode)) {
      paintStudioBackdrop(ctx, w, h, backgroundMode)
    } else {ctx.fillStyle=background;ctx.fillRect(0,0,w,h)}
  }
  ctx.save()
  ctx.translate(0, offsetY)
  // 스튜디오 배경을 골랐을 때는 사진을 아주 얇은 매트만큼 안으로 들여 배경의 조명과
  // 천 질감이 가장자리에서 보이게 한다(스튜디오 세트에 작품을 놓은 느낌).
  // 단색·투명 배경에서는 예전처럼 사진이 캔버스를 꽉 채운다.
  // Do not mask after assignment: every source photo must remain visible.
  const tiles = (gridPlan ? gridPlan.tiles : layout(ordered, areaW, areaH, mode, gap))
    .map(tile => studioMat ? {...tile, x: tile.x + studioMat, y: tile.y + studioMat} : tile)
  if (canvas === preview) previewTiles = tiles.map(tile => ({...tile, y: tile.y + offsetY}))
  // 모양 구도는 도형 윤곽으로 사진을 오려 낸다. 가장자리에 걸친 사진은 도형 선을
  // 따라 잘려 하트·원의 윤곽이 톱니 없이 살아난다(십자가는 블록이 이미 정확하다).
  const shapeClip = mode === 'shape' && ['heart', 'circle'].includes(element('shape').value)
    ? element('shape').value : null
  if (shapeClip) {
    const radius = shapeRadius(areaW, areaH, shapeClip)
    const { path, bbox } = shapeOutline(shapeClip, radius)
    const dx = areaW / 2 - (bbox.x + bbox.w / 2)
    const dy = areaH / 2 - (bbox.y + bbox.h / 2)
    ctx.save()
    ctx.translate(dx, dy)
    ctx.clip(path)
    ctx.translate(-dx, -dy)
  }
  for (const { photo, x, y, w: tileWidth, h: tileHeight, angle, frame, inset, lift } of tiles) {
    const { img, file } = photo
    // 모듈 격자(bento)는 칸을 나눌 때 틈을 이미 빼 두었으므로 다시 줄이지 않는다.
    const shrink = inset ? 1
      : 1 - Math.min(gap, Math.min(tileWidth, tileHeight) * .20) / Math.min(tileWidth, tileHeight)
    const width = tileWidth * shrink
    const height = tileHeight * shrink
    ctx.save()
    ctx.translate(x + tileWidth / 2, y + tileHeight / 2)
    if (angle) ctx.rotate(angle)
    if (shade || lift) {
      // 사진 더미는 옵션과 상관없이 인화 사진이 종이 위에 놓인 듯한 얇은 그늘을 준다.
      ctx.shadowColor = lift ? 'rgba(24,18,10,.34)' : '#0006'
      ctx.shadowBlur = unit * (lift ? .012 : .008)
      ctx.shadowOffsetY = unit * (lift ? .006 : .004)
      ctx.fillStyle = '#fff'
      ctx.fillRect(-width / 2, -height / 2, width, height)
      ctx.shadowColor = 'transparent'
      ctx.shadowBlur = 0
      ctx.shadowOffsetY = 0
    }
    if (angle || frame) {
      const border = unit * .012
      ctx.fillStyle = '#fff'
      ctx.fillRect(-width / 2 - border, -height / 2 - border, width + border * 2, height + border * 2)
    }
    const fit = Math.max(width / img.width, height / img.height)
    const sw = width / fit
    const sh = height / fit
    ctx.filter = element('filter').value
    const crop = PhotoEngine.crop(photo,width,height)
    if (crop.whole) {
      const factor = Math.min(width / img.width, height / img.height)
      const dw = img.width * factor
      const dh = img.height * factor
      ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh)
    } else {
      ctx.drawImage(img, img.width*crop.x, img.height*crop.y, img.width*crop.w, img.height*crop.h, -width / 2, -height / 2, width, height)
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
  if (shapeClip) ctx.restore()
  ctx.restore()
  // 글자 모양은 글리프 윤곽으로 오려 낸다(글자는 캔버스 경로가 없어 픽셀 마스크를 쓴다).
  if (mode === 'shape' && element('shape').value === 'letter') {
    const maskCanvas = document.createElement('canvas')
    maskCanvas.width = w; maskCanvas.height = h
    const maskCtx = maskCanvas.getContext('2d')
    maskCtx.fillStyle = '#fff'
    maskCtx.fillRect(0, 0, w, h)
    maskCtx.globalCompositeOperation = 'destination-out'
    maskCtx.fillStyle = '#000'
    paintShapeSilhouette(maskCtx, w, h, 'letter')
    ctx.save()
    ctx.globalCompositeOperation = 'destination-out'
    ctx.drawImage(maskCanvas, 0, 0)
    ctx.globalCompositeOperation = 'destination-over'
    if (studioOf(backgroundMode)) paintStudioBackdrop(ctx, w, h, backgroundMode)
    else { ctx.fillStyle = background; ctx.fillRect(0, 0, w, h) }
    ctx.restore()
    maskCanvas.width = maskCanvas.height = 1
  }
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.globalCompositeOperation = 'source-over'
  if (overlayTitle) {
    paintSlip(ctx, w, h, title, subtitle, 'center')
  } else {
    const darkBackdrop = backgroundMode.startsWith('studio-') || ['#29292c', '#000000'].includes(background)
    ctx.fillStyle = darkBackdrop && backgroundMode !== 'transparent' ? '#fff' : '#252620'
    const textTop = titlePlacement === 'top' ? 0 : photoHeight
    if (title) {
      ctx.font = `${poster ? 700 : 500} ${unit * (poster ? .072 : .028)}px system-ui`
      ctx.fillText(title, w / 2, textTop + unit * (poster ? .072 : .036), w * .9)
    }
    if (subtitle) {
      ctx.font = `${unit * .018}px system-ui`
      ctx.fillText(subtitle, w / 2, textTop + unit * (title ? (poster ? .145 : .08) : .025), w * .9)
    }
  }
}

function refresh() {
  const hasPhotos = photos.length > 0
  window.picollaWorkspace?.updateReview()
  document.querySelectorAll('[data-quick-layout]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.quickLayout === element('layout').value)))
  if (!hasPhotos) view = 'welcome'
  if (view === 'proofs') view = 'editor'
  document.body.dataset.view = view
  element('welcome').hidden = view !== 'welcome'
  element('editor').hidden = view !== 'editor'
  element('library').hidden = !hasPhotos || view === 'welcome'
  element('resume').hidden = !hasPhotos
  document.querySelectorAll('.project-name').forEach(node => { node.textContent = projectName || L(exampleProject ? '예시 콜라주' : '나의 콜라주') })
  element('open-folder').textContent = L('사진 열기')
  element('add').textContent = L('사진 추가')
  preview.hidden = !hasPhotos
  element('gap-value').value = element('gap').value
  syncTiles()
  element('save').disabled = !hasPhotos || loading || exporting
  element('count').textContent = L('사진 {n}장', { n: photos.length })
  if (element('editor-count')) element('editor-count').textContent = L('{n} / 500장', { n: photos.length })
  if (element('new-project')) element('new-project').hidden = !hasPhotos
  element('shapes').hidden = element('layout').value !== 'shape'
  element('letters').hidden = element('shapes').hidden || element('shape').value !== 'letter'
  const current = compositions.find(item => item.mode === element('layout').value)
  if (element('layout-summary')) element('layout-summary').textContent = (current ? L(current.name) : '') + ' · ' + L('사진 {n}장', { n: photos.length })
  if (element('open-layouts')) element('open-layouts').textContent = L('구도 바꾸기 · {n}개', { n: compositions.length })
  if (element('backdrop')) {
    const themed = Boolean(specialLayouts[element('layout').value])
    element('backdrop').value = themed ? 'theme' : (studioOf(backgroundMode) || backgroundMode)
    element('backdrop').disabled = themed
    element('backdrop-theme').hidden = !themed
    element('backdrop-note').hidden = !themed
    element('backdrop-note').textContent = element('layout').value.startsWith('frame-')
      ? L('이 구도는 전용 액자를 사용합니다. 아래에서 액자 안쪽 색을 바꿀 수 있어요.')
      : L('이 구도는 고유의 종이·필름·스튜디오 배경을 사용합니다.')
    element('swatches').hidden = themed && !element('layout').value.startsWith('frame-')
  }
  const studioKeyNow = studioOf(backgroundMode)
  if (element('backdrop-current')) {
    element('backdrop-current').textContent = studioKeyNow
      ? L('지금: {name} — 가운데 조명이 있는 스튜디오 배경', { name: L(STUDIO_BACKDROPS[studioKeyNow].label) })
      : backgroundMode === 'transparent' ? L('지금: 투명 (PNG로 저장할 때만)') : L('지금: 단색 {color}', { color: element('color').value })
  }
  const workmat = document.querySelector('.workmat')
  if (workmat) {
    if (studioKeyNow) workmat.dataset.studio = studioKeyNow
    else delete workmat.dataset.studio
  }
  if (view === 'editor' && hasPhotos && !loading && !exporting) {
    draw(preview, 1200)
    if (selectedPhoto) selectPhoto(selectedPhoto)
  }
}

function compositionTitle(composition) {
  return element('title').value.trim()
}

/* 편집실은 한 페이지 안의 화면이다. 그런데도 브라우저의 뒤로가기 단추와 아이폰의
   '왼쪽에서 오른쪽으로 미는' 제스처가 첫 화면으로 돌아오도록, 편집실에 들어설 때
   히스토리에 항목을 하나 쌓고 popstate에서 받는다. 열려 있는 창(모달)이 있으면
   뒤로가기는 그 창만 닫고 편집실에 그대로 머문다. */
const EDITOR_HISTORY = { picollaView: 'editor' }
function pushEditorHistory() {
  try { window.history.pushState(EDITOR_HISTORY, '') } catch {}
}
function leaveEditor() {
  view = 'welcome'
  hideLoupe()
  selectPhoto(undefined)
  refresh()
  window.scrollTo(0, 0)
  ;(element('start-photos') || element('home')).focus({ preventScroll: true })
}
window.addEventListener('popstate', event => {
  const open = Array.from(document.querySelectorAll('dialog[open]')).pop()
  if (open) {
    open.close()
    if (view === 'editor' && !event.state?.picollaView) pushEditorHistory()
    return
  }
  if (view !== 'editor' || event.state?.picollaView === 'editor') return
  leaveEditor()
})

function enterEditor() {
  if (view !== 'editor') pushEditorHistory()
  view = 'editor'
  refresh()
  revealCanvas()
  window.scrollTo({ top: 0, behavior: 'instant' })
  element('editor-title').focus({ preventScroll: true })
}
element('home').onclick = () => {
  // 바로 앞 기록이 편집실이면 뒤로가기와 같은 길로 나간다(기록이 쌓이지 않게).
  if (window.history.state?.picollaView === 'editor') { window.history.back(); return }
  leaveEditor()
}
element('resume').onclick = () => enterEditor()
if (element('start-photos')) element('start-photos').onclick = () => openImport('replace')

function revealCanvas() {
  if (preview.hidden) return
  preview.classList.remove('reveal')
  void preview.offsetWidth
  preview.classList.add('reveal')
}
preview.addEventListener('animationend', () => preview.classList.remove('reveal'))

function openLayoutChooser() {
  if (!photos.length || loading) return
  const dialog = element('layout-dialog')
  const filters = element('layout-filters')
  const list = element('layout-options')
  if (!dialog || !filters || !list) return
  const run = ++layoutPreviewRun
  filters.replaceChildren()
  const groups = ['전체', ...new Set(compositions.map(item => item.group))]
  for (const group of groups) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'layout-filter'
    const count = group === '전체' ? compositions.length : compositions.filter(item => item.group === group).length
    button.textContent = L(group) + ' ' + count
    button.setAttribute('aria-pressed', String(layoutFilter === group))
    button.onclick = () => { layoutFilter = group; openLayoutChooser() }
    filters.append(button)
  }
  list.replaceChildren()
  for (const composition of compositions.filter(item => layoutFilter === '전체' || item.group === layoutFilter)) {
    const button = document.createElement('button')
    button.className = 'layout-card'
    button.type = 'button'
    button.setAttribute('aria-label', L('{name} 구도 선택', { name: L(composition.name) }))
    button.setAttribute('aria-pressed', String(element('layout').value === composition.mode))
    // 사용자의 사진을 카드마다 다시 그리면 느리고 사진이 겹쳐 어수선하다.
    // 이미 만들어 둔 대표 예시 한 장으로 구도만 또렷하게 보여 준다.
    const art = document.createElement('img')
    art.src = 'showcase/layout-' + composition.mode + '.jpg'
    art.alt = ''
    art.loading = 'lazy'
    art.decoding = 'async'
    art.width = 900
    art.height = 675
    const name = document.createElement('strong')
    name.textContent = L(composition.name)
    const note = document.createElement('small')
    note.textContent = L(composition.note)
    button.append(art, name, note)
    button.onclick = () => {
      element('layout').value = composition.mode
      applyKoreaPortraitDefault()
      dialog.close()
      commit()
      revealCanvas()
      element('open-layouts')?.focus({ preventScroll: true })
    }
    list.append(button)
  }
  if (!dialog.open) dialog.showModal()
}
if (element('open-layouts')) element('open-layouts').onclick = openLayoutChooser
if (element('back-proofs')) element('back-proofs').onclick = openLayoutChooser
if (element('layout-dialog')) element('layout-dialog').addEventListener('close', () => { layoutPreviewRun++ })

function selectPhoto(photo) {
  selectedPhoto = photo
  element('photo-tools').hidden = !photo
  Array.from(element('photos').children).forEach((li, index) => {
    li.firstChild.setAttribute('aria-pressed', String(Boolean(photo) && photos[index] === photo))
  })
  if (!photo) return
  element('make-lead').disabled = Boolean(photo.lead)
  element('photo-name').textContent = photo.file.name
  element('crop-x').value = Math.round((photo.cropX ?? photo.analysis?.focalX ?? .5) * 100)
  element('crop-y').value = Math.round((photo.cropY ?? photo.analysis?.focalY ?? .5) * 100)
  element('uncrop').setAttribute('aria-pressed', String(Boolean(photo.whole)))
  element('uncrop').textContent = photo.whole ? L('칸에 꽉 채우기 (일부 잘림)') : L('사진 전체 담기')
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
    const crop = PhotoEngine.crop(tile.photo,tile.w,tile.h)
    const sw = crop.whole ? img.width : img.width*crop.w
    const sh = crop.whole ? img.height : img.height*crop.h
    const sx = crop.whole ? 0 : img.width*crop.x
    const sy = crop.whole ? 0 : img.height*crop.y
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
    selectedPhoto.manualCrop = true
    draw(preview,1200)
  }
}
element('make-lead').onclick = () => {
  const index = photos.indexOf(selectedPhoto)
  if (index < 0) return
  photos.splice(index, 1)
  photos.unshift(selectedPhoto)
  photos.forEach(photo => { photo.lead = photo === selectedPhoto })
  element('sort').checked = false
  showPhotos()
  commit()
}
element('uncrop').onclick = () => {
  if (!selectedPhoto) return
  selectedPhoto.whole = !selectedPhoto.whole
  selectedPhoto.manualCrop = true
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
  showStatus(L('사진 한 장을 작품에서 뺐습니다.'))
  element('restore-photo').hidden = false
  element('restore-photo').focus()
}
element('restore-photo').onclick = () => {
  if (!lastRemoved) return
  if (photos.length >= 500) { showStatus(L('한 작품에는 최대 500장까지 담을 수 있어요.')); return }
  photos.splice(lastRemoved.index, 0, lastRemoved.photo)
  lastRemoved = undefined
  element('restore-photo').hidden = true
  if (view === 'welcome') enterEditor()
  showPhotos()
  refresh()
  showStatus(L('사진을 다시 담았습니다.'))
}
function showPhotos() {
  const list = element('photos')
  list.replaceChildren()
  for (const photo of photos) {
    const li = document.createElement('li')
    const button = document.createElement('button')
    button.setAttribute('aria-label', L('{file} 편집', { file: photo.file.name }))
    button.setAttribute('aria-pressed', String(photo === selectedPhoto))
    const img = new Image()
    img.loading = 'lazy'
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
  lastFolders = folders
  const summary = element('folder-summary')
  summary.hidden = folders.length === 0
  summary.replaceChildren()
  for (const folder of folders) {
    const { name, counts } = folder
    /* The bundled sample folder carries our own name, so it follows the
       language; a folder the visitor chose keeps its own name. */
    const label = folder.sample ? L(name) : name
    const root = counts.get('') || 0
    const subfolders = [...counts].filter(([path]) => path)
    const nested = subfolders.reduce((total, [, count]) => total + count, 0)
    const text = nested
      ? L('{name} · {n}장 · 하위 {nested}장', { name: label, n: root.toLocaleString('ko-KR'), nested: nested.toLocaleString('ko-KR') })
      : L('{name} · {n}장', { name: label, n: root.toLocaleString('ko-KR') })
    if (!subfolders.length) {
      const line = document.createElement('p')
      line.textContent = text
      summary.append(line)
      continue
    }
    const group = document.createElement('details')
    const trigger = document.createElement('summary')
    trigger.textContent = text
    group.append(trigger)
    const list = document.createElement('ul')
    for (const [path, count] of subfolders.sort(([a], [b]) => a.localeCompare(b, 'ko'))) {
      const entry = document.createElement('li')
      entry.textContent = L('{path} · {n}장', { path, n: count.toLocaleString('ko-KR') })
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

// Import is a transaction: the current work stays intact until a new batch is ready.
const MAX_PHOTOS = 500
/* The import/export block is also exercised on its own by the test harness, so
   it carries its own translator instead of relying on the one at the top. */
const tr = (source, vars) => typeof window !== 'undefined' && window.PicollaLang
  ? window.PicollaLang.text(source, vars)
  : vars
    ? source.replace(/\{(\w+)\}/g, (whole, key) => (vars[key] != null ? String(vars[key]) : whole))
    : source
const fileReadTimeout = 90000
const decodeTimeout = 45000
let activeImport = null
let importSequence = 0
let importMode = 'replace'
let exporting = false
let exportSequence = 0
let preparedExport = null

function importAbortError() {
  return new DOMException('사진 불러오기를 취소했습니다.', 'AbortError')
}
function withTimeout(task, ms, label, signal) {
  if (signal?.aborted) return Promise.reject(importAbortError())
  let timer
  let abort
  const pending = Promise.resolve().then(task)
  pending.catch(() => {})
  const stop = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error(label)), ms)
    abort = () => reject(importAbortError())
    signal?.addEventListener('abort', abort, { once: true })
  })
  return Promise.race([pending, stop]).finally(() => {
    clearTimeout(timer)
    signal?.removeEventListener('abort', abort)
  })
}
function assertImport(run) {
  if (activeImport !== run || run.controller.signal.aborted) throw importAbortError()
}
function releasePhoto(photo) {
  if (!photo) return
  if (photo.url) URL.revokeObjectURL(photo.url)
  if (photo.thumbURL && photo.thumbURL !== photo.url) URL.revokeObjectURL(photo.thumbURL)
  if (photo.img) { photo.img.close?.(); photo.img.src = '' }
}
function setImportProgress(run, heading, detail, done, total) {
  if (activeImport !== run) return
  element('import-heading').textContent = heading
  element('import-detail').textContent = detail
  const meter = element('import-meter')
  if (Number.isFinite(total) && total > 0) {
    meter.max = total
    meter.value = done
    element('import-count').textContent = tr('{n} / {total}장 확인', { n: done.toLocaleString('ko-KR'), total: total.toLocaleString('ko-KR') }) + (run.failed ? ' · ' + tr('{n}장 읽기 실패', { n: run.failed }) : '')
  } else {
    meter.removeAttribute('value')
    element('import-count').textContent = total === 0 ? tr('열 수 있는 사진을 찾는 중') : tr('준비 중 · 아직 진행률을 알 수 없습니다')
  }
}
function beginImport(mode = 'replace', phase = 'loading') {
  if (activeImport || exporting) return null
  const run = { id: ++importSequence, mode, phase, controller: new AbortController(), started: Date.now(), loaded: [], failed: 0 }
  activeImport = run
  window.picollaWorkspace?.stopAnalysis()
  loading = true
  element('cancel-import').textContent = tr('불러오기 취소')
  const elapsed = () => {
    if (activeImport === run) element('import-elapsed').textContent = tr('{n}초 경과', { n: Math.floor((Date.now() - run.started) / 1000) })
  }
  elapsed()
  run.timer = setInterval(elapsed, 1000)
  setImportProgress(run, phase === 'selecting' ? tr('사진 선택을 기다리고 있어요') : tr('사진을 준비하고 있어요'),
    phase === 'selecting' ? tr('사진이나 폴더를 선택해 주세요. iCloud 사진은 기기에 내려받는 시간이 필요할 수 있어요.') : tr('기존 작업은 새 사진이 준비될 때까지 그대로 유지합니다.'))
  if (!element('import-progress').open) element('import-progress').showModal()
  refresh()
  return run
}
function finishImport(run) {
  clearInterval(run.timer)
  if (run.input?.dataset.importPicker === String(run.id)) run.input.remove()
  if (activeImport !== run) return
  activeImport = null
  loading = false
  if (element('import-progress').open) element('import-progress').close()
  refresh()
  // Cancellation, failed replacement and the 500-photo limit keep the old work.
  // Resume its face analysis too, after any synchronous project reset finishes.
  setTimeout(() => window.picollaWorkspace?.analyze(), 0)
}
function cancelImport() {
  const run = activeImport
  if (!run) return
  run.controller.abort()
  run.loaded.forEach(releasePhoto)
  run.loaded.length = 0
  finishImport(run)
  showStatus(tr('불러오기를 취소했습니다. 기존 작업은 그대로입니다.'))
}
element('cancel-import').onclick = cancelImport
element('import-progress').addEventListener('cancel', event => { event.preventDefault(); cancelImport() })

function resetProjectSettings() {
  selectedPhoto = undefined
  previewTiles = []
  hideLoupe()
  selectPhoto(undefined)
  if (lastRemoved) releasePhoto(lastRemoved.photo)
  lastRemoved = undefined
  element('restore-photo').hidden = true
  restore(history[0])
  history.splice(1)
  position = 0
  updateHistory()
}
function clearProject() {
  window.picollaWorkspace?.newProject()
  cancelImport()
  photos.splice(0).forEach(releasePhoto)
  exampleProject = false
  projectName = ''
  view = 'welcome'
  resetProjectSettings()
  showFolders([])
  showPhotos()
  if (element('import-result')) element('import-result').hidden = true
  element('files').value = ''
  element('directory').value = ''
  refresh()
  showStatus(tr('사진을 모두 비웠습니다. 새로운 사진으로 시작하세요.'))
}
function reportImportResult(text, attention = false) {
  showStatus(text)
  const result = element('import-result')
  if (result) {
    result.textContent = text
    result.hidden = !attention
  }
}
function imageSignature(file) {
  return [file.webkitRelativePath || file.name, file.size, file.lastModified].join('\u0000')
}
async function addPhotos(files, folders = [], sample = false, options = {}) {
  const run = options.run || beginImport(options.mode || 'replace')
  if (!run) return
  if (activeImport !== run || run.controller.signal.aborted) return
  run.phase = 'loading'
  const signal = run.controller.signal
  let committed = false
  let incomplete = false
  let duplicates = 0
  let total = 0
  let done = 0
  const entries = []
  const known = new Set(run.mode === 'append' ? photos.map(photo => imageSignature(photo.file)) : [])
  try {
    setImportProgress(run, tr('사진 목록을 확인하고 있어요'), tr('클라우드 파일을 기다리는 동안에는 진행률 대신 경과 시간을 보여 드립니다.'))
    for (const file of Array.from(files || []).filter(isImage)) entries.push({ read: () => file, knownFile: file })
    for (const folder of folders) {
      folder.counts = new Map()
      const scan = folder.scan[Symbol.asyncIterator]?.() || folder.scan[Symbol.iterator]()
      try {
        while (true) {
          const step = await withTimeout(() => scan.next(), fileReadTimeout, '폴더 목록을 읽는 시간이 너무 오래 걸립니다.', signal)
          assertImport(run)
          if (step.done) break
          entries.push({ ...step.value, folder })
          setImportProgress(run, tr('폴더에서 사진을 찾고 있어요'), tr('{n}장을 찾았습니다. 하위 폴더도 확인하고 있어요.', { n: entries.length.toLocaleString('ko-KR') }))
          if (entries.length % 25 === 0) await new Promise(resolve => setTimeout(resolve, 0))
        }
      } catch (error) {
        if (error.name === 'AbortError') throw error
        incomplete = true
      }
    }
    assertImport(run)
    const queued = new Set(known)
    const unique = entries.filter(entry => {
      if (!entry.knownFile) return true
      const key = imageSignature(entry.knownFile)
      if (queued.has(key)) { duplicates++; return false }
      queued.add(key); return true
    })
    entries.splice(0,entries.length,...unique)
    const remaining = MAX_PHOTOS - (run.mode === 'append' ? photos.length : 0)
    if (entries.length > remaining) {
      reportImportResult(run.mode === 'append'
        ? tr('한 작품에는 최대 {max}장까지 담을 수 있어요. 현재 {n}장으로, {left}장까지 더할 수 있습니다. 기존 작업은 그대로입니다.', { max: MAX_PHOTOS, n: photos.length, left: remaining })
        : tr('한 작품에는 최대 {max}장까지 담을 수 있어요. {n}장을 선택했습니다. 500장 이내로 다시 골라 주세요. 기존 작업은 그대로입니다.', { max: MAX_PHOTOS, n: entries.length }), true)
      return
    }
    total = entries.length
    run.loaded = new Array(total)
    const smallDevice = window.matchMedia('(max-width: 768px)').matches || (navigator.deviceMemory && navigator.deviceMemory <= 4)
    const concurrency = smallDevice ? 2 : 3
    // Budget decoded pixels across the whole project; originals remain File objects for future use.
    const finalCount = total + (run.mode === 'append' ? photos.length : 0)
    const edge = Math.max(256, Math.min(smallDevice ? 768 : 1024, Math.floor(Math.sqrt((smallDevice ? 32 : 64) * 1024 * 1024 / Math.max(1, finalCount)))))
    const progress = detail => setImportProgress(run, tr('사진을 불러오고 있어요'), detail || tr('사진을 읽고 미리보기용으로 준비합니다. 클라우드 파일은 시간이 더 걸릴 수 있어요.'), done, total)
    progress()
    let next = 0
    const loadEntry = async index => {
      const { read, path = '', folder } = entries[index]
      let source
      let image
      let resized
      let url
      let decoded
      try {
        const file = await withTimeout(read, fileReadTimeout, '파일을 읽는 시간이 너무 오래 걸립니다.', signal)
        assertImport(run)
        if (!isImage(file)) throw new Error('지원하지 않는 파일')
        const signature = imageSignature(file)
        if (known.has(signature)) { duplicates++; return }
        known.add(signature)
        source = URL.createObjectURL(file)
        image = new Image()
        image.src = source
        await withTimeout(() => image.decode(), decodeTimeout, '사진을 해석하는 시간이 너무 오래 걸립니다.', signal)
        assertImport(run)
        if (!image.naturalWidth || !image.naturalHeight) throw new Error('사진 크기를 읽지 못했습니다.')
        const scale = Math.min(1, edge / Math.max(image.naturalWidth, image.naturalHeight))
        const width = Math.max(1, Math.round(image.naturalWidth * scale))
        const height = Math.max(1, Math.round(image.naturalHeight * scale))
        // Avoid scheduling a separate main-thread idle encoding task per photo.
        resized = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(width, height) : document.createElement('canvas')
        resized.width = width
        resized.height = height
        resized.getContext('2d').drawImage(image, 0, 0, width, height)
        const previewType = /image\/(png|webp|gif|avif)/.test(file.type) ? 'image/png' : 'image/jpeg'
        const blob = await withTimeout(() => resized.convertToBlob
          ? resized.convertToBlob({type: previewType, quality: .88})
          : new Promise(resolve => resized.toBlob(resolve, previewType, .88)), decodeTimeout, '미리보기 생성 시간이 너무 오래 걸립니다.', signal)
        assertImport(run)
        if (!blob) throw new Error('미리보기를 만들지 못했습니다.')
        const originalWidth = image.naturalWidth, originalHeight = image.naturalHeight
        let analysis = null
        if (typeof PhotoEngine !== 'undefined') {
          const probe = document.createElement('canvas')
          probe.width = probe.height = 64
          const context = probe.getContext('2d', {willReadFrequently:true})
          context.drawImage(image,0,0,64,64)
          analysis = PhotoEngine.analyze(context.getImageData(0,0,64,64).data,64,64)
          probe.width = probe.height = 1
        }
        image.src = ''
        URL.revokeObjectURL(source)
        source = null
        url = URL.createObjectURL(blob)
        if (typeof resized.transferToImageBitmap === 'function') {
          decoded = resized.transferToImageBitmap()
        } else {
          decoded = new Image()
          decoded.src = url
          await withTimeout(() => decoded.decode(), decodeTimeout, '미리보기를 읽지 못했습니다.', signal)
        }
        resized.width = resized.height = 1
        assertImport(run)
        let exifDate = null
        try { exifDate = await withTimeout(() => readExifDate(file), 3000, '촬영일을 읽지 못했습니다.', signal) }
        catch (error) { if (error.name === 'AbortError') throw error }
        assertImport(run)
        run.loaded[index] = { file, img: decoded, url, previewBlob: blob, originalWidth, originalHeight, analysis, exifDate, whole: false }
        url = null
        decoded = null
        if (folder) folder.counts.set(path, (folder.counts.get(path) || 0) + 1)
      } catch (error) {
        if (error.name === 'AbortError') throw error
        run.failed++
      } finally {
        if (source) URL.revokeObjectURL(source)
        if (url) URL.revokeObjectURL(url)
        if (image) image.src = ''
        if (decoded) { decoded.close?.(); decoded.src = '' }
        if (resized) resized.width = resized.height = 1
        done++
        progress()
      }
    }
    await Promise.all(Array.from({ length: Math.min(concurrency, total) }, async () => {
      while (next < total) { assertImport(run); await loadEntry(next++); await new Promise(resolve => setTimeout(resolve, 0)) }
    }))
    assertImport(run)
    const ready = run.loaded.filter(Boolean)
    if (!ready.length) {
      reportImportResult(duplicates && !run.failed ? tr('선택한 사진 {n}장이 이미 들어 있어 추가하지 않았습니다.', { n: duplicates }) : tr('사진을 불러오지 못했습니다. 기기에 다운로드된 사진인지, 지원되는 이미지인지 확인한 뒤 다시 선택해 주세요. 기존 작업은 그대로입니다.'), true)
      return
    }
    if (run.mode !== 'append') {
      window.picollaWorkspace?.newProject()
      photos.splice(0).forEach(releasePhoto)
      resetProjectSettings()
      exampleProject = sample
      projectName = sample ? '' : (folders[0]?.name || '')
    }
    photos.push(...ready)
    if (run.mode !== 'append' && typeof PhotoEngine !== 'undefined') {
      if (folders[0]?.name && !sample) element('title').value = folders[0].name.slice(0,80)
      element('size').value = photos.length > 120 ? (smallDevice ? '4800,3200' : '6000,4000') : '3600,2400'
    }
    committed = true
    run.loaded = []
    selectedPhoto = undefined
    showPhotos()
    if (folders.length) showFolders(folders)
    else if (run.mode !== 'append') showFolders([])
    finishImport(run)
    enterEditor()
    window.picollaWorkspace?.analyze()
    reportImportResult([
      run.mode === 'append'
        ? tr('{n}장을 추가했습니다. 현재 사진 {total}장.', { n: ready.length.toLocaleString('ko-KR'), total: photos.length.toLocaleString('ko-KR') })
        : tr('{n}장을 불러왔습니다. 현재 사진 {total}장.', { n: ready.length.toLocaleString('ko-KR'), total: photos.length.toLocaleString('ko-KR') }),
      run.failed ? tr('{n}장은 읽지 못했습니다. iCloud 사진을 기기에 다운로드한 뒤 다시 시도해 주세요.', { n: run.failed }) : '',
      duplicates ? tr('중복 {n}장은 제외했습니다.', { n: duplicates }) : '',
      incomplete ? tr('일부 하위 폴더를 읽지 못했습니다.') : ''
    ].filter(Boolean).join(' '), Boolean(run.failed || incomplete || duplicates))
  } catch (error) {
    if (error.name !== 'AbortError') reportImportResult(tr('불러오는 중 문제가 생겼습니다. 기존 작업은 그대로입니다. 사진을 다시 선택해 주세요.'), true)
  } finally {
    if (!committed) run.loaded.forEach(releasePhoto)
    run.loaded.length = 0
    finishImport(run)
  }
}

const folderDialog = element('folder-dialog')
const directoryInput = element('directory')
function openImport(mode = 'replace') {
  if (loading || exporting) return
  importMode = mode === 'append' ? 'append' : 'replace'
  const note = element('import-mode-label')
  if (note) note.textContent = importMode === 'append' ? tr('현재 작품에 사진을 더합니다.') : photos.length ? tr('최대 500장. 새 사진으로 바꿉니다. 새 사진을 다 읽을 때까지 현재 작업은 유지됩니다.') : tr('최대 500장까지, 사진 보관함에서 고르거나 폴더를 열 수 있어요.')
  if (!folderDialog.open) folderDialog.showModal()
}
element('add').onclick = () => openImport('append')
element('open-folder').onclick = () => openImport('replace')
function chooseImportSource(input) {
  folderDialog.close()
  input.value = ''
  const run = beginImport(importMode, 'selecting')
  if (!run) return
  // A fresh input gives every native picker its own identity. Late change events
  // from a cancelled iCloud selection cannot be mistaken for the next selection.
  const picker = input.cloneNode(false)
  picker.removeAttribute('id')
  picker.dataset.importPicker = String(run.id)
  picker.onchange = input.onchange
  picker.addEventListener('cancel', () => { if (activeImport === run) cancelImport() })
  document.body.append(picker)
  run.input = picker
  try { picker.click() }
  catch { cancelImport(); showStatus(tr('사진 선택창을 열지 못했습니다. 다시 눌러 주세요.')) }
}
element('choose-photos').onclick = () => chooseImportSource(element('files'))
element('choose-folder').onclick = () => {
  if ('webkitdirectory' in directoryInput) chooseImportSource(directoryInput)
  else {
    showStatus(tr('이 브라우저에서는 폴더 대신 사진을 여러 장 선택해 주세요.'))
    chooseImportSource(element('files'))
  }
}
for (const input of [element('files'), directoryInput]) input.addEventListener('cancel', () => {
  if (activeImport?.phase === 'selecting' && activeImport.input === input) cancelImport()
})
window.addEventListener('focus', () => {
  setTimeout(() => {
    const run = activeImport
    if (run?.phase === 'selecting') setImportProgress(run, tr('기기에서 사진을 준비하고 있어요'), tr('사진 선택이 끝나면 자동으로 불러옵니다. iCloud 다운로드 진행률은 브라우저에서 알 수 없어요. 기다리거나 불러오기를 취소할 수 있습니다.'))
  }, 300)
})

const sampleFiles = Array.from({length: 20}, (_, index) => String(index + 1).padStart(2, '0') + '.jpg')
async function loadSamples() {
  if (photos.length) { enterEditor(); return }
  const scan = sampleFiles.map(name => ({
    path: '',
    read: async () => {
      const response = await fetch('samples/' + name)
      if (!response.ok) throw new Error('Example photo unavailable')
      return new File([await response.blob()], name, {type:'image/jpeg', lastModified:0})
    }
  }))
  await addPhotos([], [{name:'예시 사진 20장', scan, sample:true}], true)
}
/* 한반도는 세로로 긴 모양이라 가로 프레임에서는 축소돼 보인다.
   구도를 고르는 순간에만 세로 고화질 크기를 기본으로 맞추고,
   그 뒤 사용자가 크기를 직접 바꾸면 그 선택을 그대로 존중한다. */
function applyKoreaPortraitDefault() {
  if (element('layout').value !== 'korea') return
  const size = element('size')
  const [w, h] = size.value.split(',').map(Number)
  if (w < h) return
  size.value = '2700,3600'
}

window.picollaStartWithLayout = async ({ mode, shape, letter } = {}) => {
  if (loading || !mode) return
  if (!photos.length) await loadSamples()
  if (!photos.length) return
  element('layout').value = mode
  applyKoreaPortraitDefault()
  if (mode === 'shape') {
    element('shape').value = shape || 'heart'
    if (letter) element('letter').value = letter
    element('title').value = ''
  } else element('title').value = compositionTitle({ mode })
  enterEditor()
  commit()
}
element('demo').onclick = () => { if (!loading) loadSamples() }
function reviewFolder(name, entries, run) {
  assertImport(run)
  run.phase = 'review'
  const review = element('folder-review')
  if (element('import-progress').open) element('import-progress').close()
  const nested = entries.filter(entry => entry.path).length
  const direct = entries.length - nested
  const include = element('include-nested')
  include.checked = nested > 0
  include.disabled = !nested
  element('review-name').textContent = name
  element('review-counts').textContent = nested
    ? tr('이 폴더 {direct}장 · 하위 폴더 {nested}장', { direct, nested })
    : tr('이 폴더 {n}장', { n: direct })
  const update = () => {
    const n = direct + (include.checked ? nested : 0)
    element('confirm-folder').textContent = tr('총 {n}장 {action}', { n, action: tr(run.mode === 'append' ? '추가' : '불러오기') })
    element('confirm-folder').disabled = !n
  }
  include.onchange = update
  update()
  review.returnValue = ''
  review.onclose = () => {
    review.onclose = null
    if (activeImport !== run) return
    if (review.returnValue !== 'import') { cancelImport(); return }
    const scan = include.checked ? entries : entries.filter(entry => !entry.path)
    if (!element('import-progress').open) element('import-progress').showModal()
    addPhotos([], [{name, scan}], false, {run})
  }
  review.showModal()
}
directoryInput.onchange = event => {
  const selected = Array.from(event.target.files || [])
  event.target.value = ''
  const run = activeImport?.input === event.target && activeImport.phase === 'selecting' ? activeImport : null
  if (!run) return // A cancelled picker must never add files to a later project.
  if (!selected.length) { cancelImport(); return }
  const name = selected[0].webkitRelativePath.split('/')[0] || tr('선택한 폴더')
  const scan = selected.filter(isImage).map(file => ({ path: file.webkitRelativePath.split('/').slice(1, -1).join('/'), read: () => file }))
  reviewFolder(name, scan, run)
}
element('files').onchange = event => {
  const files = Array.from(event.target.files || [])
  event.target.value = ''
  const run = activeImport?.input === event.target && activeImport.phase === 'selecting' ? activeImport : null
  if (!run) return
  if (!files.length) { cancelImport(); return }
  addPhotos(files, [], false, {run})
}
element('new-project').onclick = () => {
  if (loading || exporting) return
  element('reset-project-dialog').showModal()
}
element('confirm-reset-project').onclick = () => {
  element('reset-project-dialog').close()
  clearProject()
  ;(element('start-photos') || element('open-folder')).focus()
}
const stage = element('stage')
document.ondragover = event => { event.preventDefault(); if (!loading) stage.classList.add('drag') }
stage.ondragleave = () => stage.classList.remove('drag')
document.ondrop = event => {
  event.preventDefault()
  stage.classList.remove('drag')
  if (loading || exporting) return
  if (folderDialog.open) folderDialog.close()
  const files = []
  const folders = []
  for (const item of event.dataTransfer.items || []) {
    if (item.kind !== 'file') continue
    const entry = item.webkitGetAsEntry?.()
    if (entry?.isDirectory) folders.push({ name: entry.name, scan: scanDroppedFolder(entry) })
    else { const file = item.getAsFile(); if (file) files.push(file) }
  }
  addPhotos(files.length || folders.length ? files : event.dataTransfer.files, folders)
}

function defaultExportFilename(date = new Date()) {
  const pad = v => String(v).padStart(2, '0')
  return `picolla-${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`
}
function sanitizeExportFilename(raw, ext) {
  const cleanExt = ext === 'jpg' ? 'jpg' : 'png'
  let base = String(raw ?? '').trim()
  base = base.replace(/\.(jpe?g|png)$/i, '').trim()
  base = base.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/^\.+|\.+$/g, '').trim()
  if (!base) base = defaultExportFilename()
  return { base, name: `${base}.${cleanExt}` }
}
function syncExportFilename() {
  const prepared = preparedExport
  if (!prepared) return null
  const next = sanitizeExportFilename(element('export-filename').value, prepared.ext)
  if (prepared.file.name !== next.name) {
    prepared.file = new File([prepared.blob], next.name, { type: prepared.type })
  }
  const link = element('download-export')
  if (link.dataset.openOnly) link.removeAttribute('download')
  else link.download = next.name
  return next
}
function releaseExport() {
  const previous = preparedExport
  preparedExport = null
  element('export-preview').removeAttribute('src')
  if (previous) setTimeout(() => URL.revokeObjectURL(previous.url), 60000)
}
element('export-dialog').addEventListener('close', releaseExport)
element('export-filename').addEventListener('input', syncExportFilename)
element('export-filename').addEventListener('change', () => {
  const next = syncExportFilename()
  if (next) element('export-filename').value = next.base
})
element('download-export').addEventListener('click', syncExportFilename)
element('share-export').onclick = () => {
  const prepared = preparedExport
  if (!prepared) return
  syncExportFilename()
  // 아이폰 공유 시트는 탭 제스처 안에서 바로 불러야 열린다. await 뒤로 미루지 않고
  // 파일만 넘긴다. title을 함께 넘기면 시트에서 '이미지 저장'이 빠지는 기기가 있다.
  let sharing
  try { sharing = navigator.share({ files: [prepared.file] }) }
  catch (error) { sharing = Promise.reject(error) }
  sharing.then(() => {
    element('export-note').textContent = tr('공유 메뉴에서 선택한 곳으로 보냈습니다.')
  }, error => {
    if (error.name === 'AbortError') return
    element('export-note').textContent = tr('공유를 열지 못했습니다. 아래 미리보기 이미지를 길게 눌러 ‘사진에 저장’을 고르거나, 이미지 다운로드를 이용해 주세요.')
    element('export-preview').scrollIntoView?.({ block: 'center' })
  })
}
function exportResolutionRequests(tiles, outputWidth, outputHeight, previewWidth, previewHeight) {
  const requests = new Map()
  const scaleX = outputWidth / Math.max(1, previewWidth)
  const scaleY = outputHeight / Math.max(1, previewHeight)
  for (const tile of tiles) {
    const photo = tile.photo
    if (!photo?.img?.width || !photo.img.height || !(tile.w > 0 && tile.h > 0)) continue
    const whole = typeof PhotoEngine === 'undefined' ? photo.whole : PhotoEngine.crop(photo,tile.w,tile.h).whole
    const scale = (whole ? Math.min : Math.max)(tile.w * scaleX / photo.img.width, tile.h * scaleY / photo.img.height)
    if (scale <= 1.05) continue
    const previous = requests.get(photo)
    if (!previous || scale > previous.scale) requests.set(photo, { photo, scale,
      width: Math.ceil(photo.img.width * scale), height: Math.ceil(photo.img.height * scale) })
  }
  return [...requests.values()]
}
function releaseExportImages(upgrades) {
  for (const upgrade of upgrades) {
    upgrade.img.src = ''
    URL.revokeObjectURL(upgrade.url)
  }
}
async function prepareExportImages(requests, report) {
  const upgrades = []
  let pixels = 0
  const smallDevice = window.matchMedia('(max-width: 768px)').matches || (navigator.deviceMemory && navigator.deviceMemory <= 4)
  const pixelBudget = (smallDevice ? 32 : 64) * 1024 * 1024
  try {
    for (let index = 0; index < requests.length; index++) {
      const request = requests[index]
      report(index, requests.length)
      let sourceURL
      let sourceImage
      let resized
      let url
      let decoded
      try {
        sourceURL = URL.createObjectURL(request.photo.file)
        sourceImage = new Image()
        sourceImage.src = sourceURL
        await withTimeout(() => sourceImage.decode(), decodeTimeout, '원본 사진을 다시 읽지 못했습니다.')
        if (!sourceImage.naturalWidth || !sourceImage.naturalHeight) throw new Error('원본 사진 크기를 읽지 못했습니다.')
        const scale = Math.min(1, Math.max(request.width / sourceImage.naturalWidth, request.height / sourceImage.naturalHeight))
        const width = Math.max(1, Math.round(sourceImage.naturalWidth * scale))
        const height = Math.max(1, Math.round(sourceImage.naturalHeight * scale))
        pixels += width * height
        if (pixels > pixelBudget) throw new Error('선택한 출력 크기의 원본 사진이 기기 메모리 한도를 넘습니다.')
        resized = document.createElement('canvas')
        resized.width = width
        resized.height = height
        resized.getContext('2d').drawImage(sourceImage, 0, 0, width, height)
        const blob = await withTimeout(() => new Promise(resolve => resized.toBlob(resolve, 'image/png')), decodeTimeout, '원본 사진 준비 시간이 너무 오래 걸립니다.')
        if (!blob) throw new Error('원본 사진을 준비하지 못했습니다.')
        sourceImage.src = ''
        URL.revokeObjectURL(sourceURL)
        sourceURL = null
        resized.width = resized.height = 1
        url = URL.createObjectURL(blob)
        decoded = new Image()
        decoded.src = url
        await withTimeout(() => decoded.decode(), decodeTimeout, '저장용 사진을 읽지 못했습니다.')
        upgrades.push({photo: request.photo, img: decoded, url})
        decoded = null
        url = null
      } finally {
        if (sourceURL) URL.revokeObjectURL(sourceURL)
        if (url) URL.revokeObjectURL(url)
        if (sourceImage) sourceImage.src = ''
        if (decoded) decoded.src = ''
        if (resized) resized.width = resized.height = 1
      }
      report(index + 1, requests.length)
      await new Promise(resolve => setTimeout(resolve, 0))
    }
    return upgrades
  } catch (error) {
    releaseExportImages(upgrades)
    throw error
  }
}

element('save').onclick = async () => {
  if (!photos.length || loading || exporting) return
  exporting = true
  window.picollaWorkspace?.stopAnalysis()
  const run = ++exportSequence
  const output = document.createElement('canvas')
  const button = element('save')
  const status = element('save-status')
  // 저장 캔버스는 미리보기와 같은 기하로 크기를 잡는다(그리드는 사진에 맞춘 자연 높이).
  const exportGeometry = canvasGeometry(element('layout').value, orderedPhotos(), Infinity)
  const outputWidth = exportGeometry.w, outputHeight = exportGeometry.h
  const requests = exportResolutionRequests(previewTiles.map(tile => ({...tile})), outputWidth, outputHeight, preview.width, preview.height)
  const frozen = [document.querySelector('.desk'), element('library')].filter(Boolean).map(node => ({node, inert: node.inert}))
  const disabled = ['open-layouts', 'format', 'home', 'new-project', 'open-folder'].map(element).filter(Boolean).map(node => ({node, disabled: node.disabled}))
  frozen.forEach(({node}) => { node.inert = true })
  disabled.forEach(({node}) => { node.disabled = true })
  let upgrades = []
  button.disabled = true
  status.textContent = tr('완성된 한 장을 만드는 중…')
  try {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    upgrades = await prepareExportImages(requests, (done, total) => {
      status.textContent = tr('한 장으로 담기 좋게 원본 사진을 선명하게 준비하고 있어요… {done} / {total}', { done, total })
    })
    status.textContent = tr('완성된 한 장을 만드는 중…')
    await new Promise(resolve => requestAnimationFrame(resolve))
    // 액자 구도는 액자 사진이 다 도착한 뒤에 그려야 액자 없는 결과가 나오지 않는다.
    if (typeof ensureFrameArt === 'function') await ensureFrameArt(element('layout').value)
    // Only the synchronous render sees high-resolution images. The live collage
    // and its existing preview URLs remain intact, even if rendering throws.
    const originals = upgrades.map(({photo}) => ({photo, img: photo.img}))
    try {
      upgrades.forEach(({photo, img}) => { photo.img = img })
      draw(output, Infinity)
    } finally {
      originals.forEach(({photo, img}) => { photo.img = img })
    }
    const format = element('format').value
    const blob = await withTimeout(() => new Promise(resolve => output.toBlob(resolve, 'image/' + format, .94)), 90000, '이미지 저장 시간이 너무 오래 걸립니다.')
    if (run !== exportSequence) return
    if (!blob) throw new Error('이미지를 만들지 못했습니다.')
    releaseExport()
    const ext = format === 'jpeg' ? 'jpg' : 'png'
    const baseName = defaultExportFilename()
    element('export-filename').value = baseName
    element('export-ext').textContent = '.' + ext
    const file = new File([blob], `${baseName}.${ext}`, { type: blob.type })
    const url = URL.createObjectURL(blob)
    preparedExport = {blob, type: blob.type, ext, file, url}
    const link = element('download-export')
    link.href = url
    link.download = file.name
    const image = element('export-preview')
    image.src = url
    image.hidden = false
    const share = element('share-export')
    const touch = window.matchMedia('(hover: none), (pointer: coarse)').matches
    const appleTouch = /iPhone|iPad|iPod/.test(navigator.userAgent || '')
      || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
    let canShare = false
    try { canShare = Boolean(navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) } catch {}
    if (!canShare && navigator.share && navigator.canShare) {
      // 완성 파일이 커서 canShare가 거짓이어도, 파일 공유 자체가 되는 기기에서는
      // 단추를 숨기지 않는다. 탭에서 시도하고, 실패하면 길게 눌러 저장으로 안내한다.
      try { canShare = navigator.canShare({ files: [new File(['.'], 'picolla.jpg', { type: 'image/jpeg' })] }) } catch {}
    }
    // 아이폰·안드로이드에서는 공유 시트로 바로 사진 앱에 넣는 길을 첫 단추로 둔다.
    share.hidden = !canShare
    delete link.dataset.openOnly
    link.removeAttribute('target')
    link.removeAttribute('rel')
    if (canShare) {
      share.textContent = tr('사진 앱에 저장')
      share.className = 'primary'
      link.className = 'secondary'
      link.textContent = tr('기기에 파일로 저장')
    } else if (appleTouch) {
      // 파일 공유가 안 되는 아이폰 브라우저(인앱 브라우저 등)에서는 download가
      // 사진첩이 아닌 파일 앱으로만 간다. 이미지를 새 화면으로 열어
      // 길게 눌러 사진첩에 저장하는 길을 연다.
      share.className = 'primary'
      link.className = 'primary'
      link.dataset.openOnly = '1'
      link.removeAttribute('download')
      link.target = '_blank'
      link.rel = 'noopener'
      link.textContent = tr('이미지 열어 길게 눌러 저장')
    } else {
      share.className = 'primary'
      link.className = 'primary'
      link.textContent = tr('이미지 내려받기')
    }
    const hint = element('export-hint')
    if (hint) hint.hidden = !(canShare || touch)
    element('export-note').textContent = canShare
      ? tr('‘사진 앱에 저장’을 누르면 공유 시트가 열립니다.')
      : appleTouch
        ? tr('이미지를 새 화면에 열면 길게 눌러 ‘사진에 저장’을 고를 수 있어요.')
        : tr('이미지 내려받기를 눌러 저장하세요. 사진이 새 화면에 열리면 이미지를 길게 눌러 저장할 수 있어요.')
    status.textContent = tr('완성된 한 장이 준비됐습니다. 저장 방법을 고르세요.')
    element('export-dialog').showModal()
  } catch {
    status.textContent = tr('원본 사진 또는 저장 이미지를 준비하지 못했습니다. 기존 작업은 그대로입니다. 출력 크기를 줄이거나 원본 사진을 기기에 다운로드한 뒤 다시 저장해 주세요.')
  } finally {
    releaseExportImages(upgrades)
    output.width = output.height = 1
    frozen.forEach(({node, inert}) => { node.inert = inert })
    disabled.forEach(({node, disabled}) => { node.disabled = disabled })
    exporting = false
    window.picollaWorkspace?.analyze()
    button.disabled = !photos.length || loading
    refresh()
  }
}

const tileGroups = new Map()
const filters = Array.from(element('filter').options, option => {
  const button = document.createElement('button')
  button.textContent = L(option.label)
  button.onclick = () => { element('filter').value = option.value; commit() }
  element('filter-tiles').append(button)
  return button
})
tileGroups.set('filter', filters)

const swatches = new Map()
// 스튜디오 배경은 스와치를 누르면 바로 적용된다. 색 스와치보다 앞에 놓아
// 편집실에서 가장 먼저 눈에 들어오게 한다.
for (const [key, studio] of Object.entries(STUDIO_BACKDROPS)) {
  const button = document.createElement('button')
  button.className = 'studio-swatch'
  button.dataset.studio = key
  button.setAttribute('aria-label', L(studio.label))
  button.title = L(studio.label)
  button.style.background = `radial-gradient(circle at 50% 34%,${studio.light},${studio.accent} 48%,${studio.mid} 74%,${studio.deep} 100%)`
  button.onclick = () => {
    backgroundMode = key
    commit()
  }
  element('custom-swatch').before(button)
  swatches.set(key, button)
}
for (const [value, label] of [['#ffffff','흰색'],['#f3eee1','크림색'],['#29292c','진회색'],['#000000','검정'],['transparent','투명']]) {
  const button = document.createElement('button')
  button.setAttribute('aria-label', L(label))
  button.title = L(label)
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
    const pressed = STUDIO_BACKDROPS[value]
      ? studioOf(backgroundMode) === value
      : backgroundMode === 'transparent' ? value === 'transparent' : backgroundMode === 'color' && value === element('color').value
    button.setAttribute('aria-pressed', String(pressed))
  }
  const current = element('color').value
  element('custom-dot').style.background = current
  element('custom-swatch').setAttribute('aria-pressed', String(backgroundMode === 'color' && !swatches.has(current)))

}

if (element('backdrop')) element('backdrop').onchange = () => {
  backgroundMode = studioOf(element('backdrop').value) || element('backdrop').value
  commit()
}

const settings = ['feature-lead', 'title-style', 'arrangement', 'layout', 'size', 'shape', 'letter', 'title', 'subtitle', 'title-placement', 'filter', 'color', 'date', 'gap', 'shadow', 'sort', 'format']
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
  backgroundMode = studioOf(state[0]) || state[0]
  settings.forEach((id, index) => {
    const input = element(id)
    input[input.type === 'checkbox' ? 'checked' : 'value'] = state[index + 1]
  })
  refresh()
}

for (const id of settings) {
  element(id).addEventListener('input', () => {
    if (id === 'color') backgroundMode = 'color'
    if (id === 'layout') applyKoreaPortraitDefault()
    refresh()
    if (id === 'layout') revealCanvas()
  })
  element(id).addEventListener('change', commit)
}
element('undo').onclick = () => { restore(history[--position]); updateHistory() }
element('redo').onclick = () => { restore(history[++position]); updateHistory() }
element('reset').onclick = () => { restore(history[0]); commit() }

refresh()

/* A language change redraws the collage — its default captions are painted on
   the canvas, not written into the DOM — and re-writes the editor labels
   through L(). Everything else is handled by the i18n DOM pass. */
if (typeof window !== 'undefined' && window.PicollaLang) {
  window.PicollaLang.onChange(() => {
    refresh()
    if (photos.length) showPhotos()
    if (lastFolders) showFolders(lastFolders)
  })
}
