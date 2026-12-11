/* Optional face review. The image export remains the only output; nothing is
   stored in the browser. */
;(() => {
  let generation = 0, worker = null, pending = null, sequence = 0
  let excluded = [], beforeReview = [], analysisRunning = false
  let reviewedPhotos = [], cachedSuggestions = []
  const pause = () => new Promise(resolve => setTimeout(resolve, 0))
  /* Korean source strings, rendered in the reader's language by i18n.js. */
  const L = (source, vars) => typeof window !== 'undefined' && window.PicollaLang
    ? window.PicollaLang.text(source, vars)
    : vars
      ? source.replace(/\{(\w+)\}/g, (whole, key) => (vars[key] != null ? String(vars[key]) : whole))
      : source
  /* The review line is our own copy, so it is written through L() and re-said
     when the reader changes language. */
  let lastSaid = null
  const say = (source, vars) => {
    lastSaid = { source, vars }
    element('photo-review-status').textContent = L(source, vars)
  }

  function stopAnalysis() {
    generation++
    analysisRunning = false
    worker?.terminate(); worker = null
    if (pending) clearTimeout(pending.timer)
    pending?.reject(new Error('cancelled')); pending = null
  }
  function newProject() {
    stopAnalysis()
    excluded.forEach(releasePhoto); excluded = []; beforeReview = []
    reviewedPhotos = []; cachedSuggestions = []
    element('restore-reviewed').hidden = true
  }
  async function detect(photo) {
    if (!worker) {
      worker = new Worker('face-worker.js?v=2')
      worker.onmessage = ({data}) => {
        if (pending?.id !== data.id) return
        const request = pending; pending = null; clearTimeout(request.timer)
        data.error ? request.reject(new Error(data.error)) : request.resolve(data.faces)
      }
      worker.onerror = () => { if (pending) clearTimeout(pending.timer); pending?.reject(new Error('face worker unavailable')); pending = null }
    }
    const current = worker
    const bitmap = await createImageBitmap(photo.img)
    if (current !== worker) { bitmap.close(); throw new Error('cancelled') }
    return new Promise((resolve, reject) => {
      const id = ++sequence
      const timer = setTimeout(() => {
        if (pending?.id !== id) return
        pending = null; current.terminate(); if (worker === current) worker = null
        reject(new Error('face analysis timeout'))
      }, 20000)
      pending = {id, resolve, reject, timer}
      current.postMessage({id, bitmap}, [bitmap])
    })
  }
  function suggestions() {
    if (photos.length !== reviewedPhotos.length || photos.some((photo, i) => photo !== reviewedPhotos[i])) {
      reviewedPhotos = photos.slice(); cachedSuggestions = PhotoEngine.suggestions(photos)
    }
    return cachedSuggestions
  }
  function updateReview() {
    const n = suggestions().length
    element('review-photos').textContent = n ? L('사진 살펴보기 · 추천 {n}장', { n }) : L('사진 살펴보기')
    element('review-photos').disabled = !photos.length || loading || exporting
  }
  async function analyze() {
    if (!photos.length || loading || exporting || analysisRunning) return
    if (photos.every(photo => photo.facesChecked)) {
      updateReview(); say('얼굴 위치 확인 완료 · 단체사진과 대표로 고른 사진을 우선합니다.'); return
    }
    const run = ++generation
    analysisRunning = true
    updateReview()
    const batch = photos.slice()
    let completed = 0, failed = false
    say('작품이 완성됐어요. 얼굴 위치와 사진 후보를 확인하고 있어요.')
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    for (const photo of batch) {
      if (run !== generation || loading || exporting) break
      try {
        if (!photo.facesChecked) {
          const faces = await detect(photo)
          if (run !== generation) break
          photo.faces = faces; photo.facesChecked = true
        }
      } catch { if (run !== generation) break; failed = true; break }
      completed++
      if (completed % 10 === 0) say('얼굴 위치 확인 {done} / {total}장 · 지금도 편집하고 저장할 수 있어요', { done: completed, total: batch.length })
      await pause()
    }
    if (run !== generation) return
    analysisRunning = false
    worker?.terminate(); worker = null
    updateReview()
    say(failed ? '얼굴 위치를 자동 확인하지 못했어요. 사진을 눌러 잘린 부분을 살펴볼 수 있어요.' : '얼굴 위치 확인 완료 · 단체사진과 대표로 고른 사진을 우선합니다.')
    if (!loading && !exporting) refresh()
  }

  function showOriginal(photo) {
    const dialog = element('inspect-photo'), image = element('inspect-image')
    const url = URL.createObjectURL(photo.file)
    image.src = url; element('inspect-name').textContent = photo.file.name
    dialog.addEventListener('close', () => { image.removeAttribute('src'); URL.revokeObjectURL(url) }, {once: true})
    dialog.showModal()
  }
  element('review-photos').onclick = () => {
    const candidates = suggestions()
    const list = element('review-list'); list.replaceChildren()
    element('review-empty').hidden = Boolean(candidates.length)
    const boxes = []
    const update = () => {
      const n = boxes.filter(entry => entry.input.checked).length
      element('apply-review').textContent = L('선택한 {n}장 빼기', { n })
      element('apply-review').disabled = !n || n >= photos.length
    }
    for (const item of candidates) {
      const card = document.createElement('article'); card.className = 'review-card'
      const label = document.createElement('label'), input = document.createElement('input')
      input.type = 'checkbox'; input.checked = item.kind === 'similar' && !item.photo.lead
      input.onchange = update
      const text = document.createElement('span'); text.textContent = item.reason
      label.append(input, text); card.append(label)
      const pair = document.createElement('div'); pair.className = 'review-pair'
      for (const [photo, caption] of [[item.photo, L('제외 후보')], ...(item.match ? [[item.match, L('남길 비교 사진')]] : [])]) {
        const button = document.createElement('button'); button.type = 'button'; button.className = 'review-image'
        const image = new Image(); image.src = photo.url; image.alt = photo.file.name
        const title = document.createElement('span'); title.textContent = caption
        button.append(image, title); button.onclick = () => showOriginal(photo); pair.append(button)
      }
      card.append(pair); list.append(card); boxes.push({input, photo: item.photo})
    }
    update()
    element('apply-review').onclick = () => {
      const chosen = new Set(boxes.filter(entry => entry.input.checked).map(entry => entry.photo))
      if (!chosen.size || chosen.size >= photos.length) return
      stopAnalysis()
      if (!excluded.length) beforeReview = photos.slice()
      const kept = photos.filter(photo => !chosen.has(photo))
      excluded.push(...photos.filter(photo => chosen.has(photo)))
      photos.splice(0, photos.length, ...kept)
      selectPhoto(undefined); showPhotos(); refresh(); updateReview()
      element('restore-reviewed').hidden = false
      element('photo-review-dialog').close()
      say('{n}장을 작품에서 뺐어요. 원본은 그대로이며 되돌릴 수 있어요.', { n: chosen.size })
      analyze()
    }
    element('photo-review-dialog').showModal()
  }
  element('keep-all').onclick = () => element('photo-review-dialog').close()
  element('restore-reviewed').onclick = () => {
    if (photos.length + excluded.length > MAX_PHOTOS) { showStatus(L('되돌리면 500장을 넘습니다. 추가한 사진을 먼저 정리해 주세요.')); return }
    const active = new Set([...photos, ...excluded])
    const original = new Set(beforeReview)
    const restored = [...beforeReview.filter(p => active.has(p)), ...photos.filter(p => !original.has(p)), ...excluded.filter(p => !original.has(p))]
    photos.splice(0, photos.length, ...restored); excluded = []; beforeReview = []
    element('restore-reviewed').hidden = true
    showPhotos(); refresh(); updateReview(); analyze()
  }

  for (const button of document.querySelectorAll('[data-quick-layout]')) button.onclick = () => {
    if (loading || exporting || !photos.length) return
    element('layout').value = button.dataset.quickLayout; commit(); revealCanvas()
  }
  window.picollaWorkspace = {stopAnalysis, newProject, analyze, updateReview}
  if (typeof window !== 'undefined' && window.PicollaLang) {
    window.PicollaLang.onChange(() => {
      if (!lastSaid) return
      element('photo-review-status').textContent = L(lastSaid.source, lastSaid.vars)
    })
  }
})()
