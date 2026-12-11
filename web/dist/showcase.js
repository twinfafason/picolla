/* PICOLLA — 첫 페이지의 자랑 갤러리와 작품 올리기.
   편집기(app.js)와는 window.picollaStartWithLayout 하나로만 이어진다. */
(() => {
  const $ = id => document.getElementById(id)
  /* Korean source strings, rendered in the reader's language by i18n.js. */
  const L = (source, vars) => window.PicollaLang
    ? window.PicollaLang.text(source, vars)
    : vars
      ? source.replace(/\{(\w+)\}/g, (whole, key) => (vars[key] != null ? String(vars[key]) : whole))
      : source
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)')

  /* ── 예시 사진으로 구도 시작 ── */
  const startWith = (button) => {
    const start = window.picollaStartWithLayout
    if (!start || button.dataset.busy) return
    button.dataset.busy = '1'
    start({ mode: button.dataset.layout, shape: button.dataset.shape, letter: button.dataset.letter })
      .catch(() => {})
      .finally(() => { delete button.dataset.busy })
  }
  document.querySelectorAll('[data-layout]').forEach(button => {
    button.addEventListener('click', () => startWith(button))
  })
  /* ── 실제 작품 둘러보기 ── */
  const browse = $('browse')
  const uses = $('uses')
  if (browse && uses) {
    browse.addEventListener('click', () => {
      uses.scrollIntoView({ behavior: reduceMotion.matches ? 'auto' : 'smooth', block: 'start' })
    })
  }

  document.querySelectorAll('[data-open-folder]').forEach(button => {
    button.addEventListener('click', () => {
      const opener = $('open-folder')
      if (opener) opener.click()
    })
  })
  document.querySelectorAll('[data-pick-photos]').forEach(button => {
    button.addEventListener('click', () => {
      const picker = $('open-folder')
      if (picker) picker.click()
    })
  })

  /* ── 자랑 갤러리 ── */
  const grid = $('gallery-grid')
  const empty = $('gallery-empty')
  const retry = $('gallery-retry')
  /* The gallery and the notes hold what people wrote, so the DOM pass leaves
     them alone; the one piece of our own copy in there is redrawn on a
     language change instead. */
  let lastWorks = null
  let lastNotes = null
  if (window.PicollaLang) {
    window.PicollaLang.onChange(() => {
      if (lastWorks) renderWorks(lastWorks)
      if (lastNotes) renderNotes(lastNotes)
      if (clap && clap.getAttribute('aria-pressed') === 'true') clap.textContent = L('박수 보냈습니다')
    })
  }

  function showEmpty(text) {
    if (!empty) return
    empty.textContent = text
    empty.hidden = false
  }

  function renderWorks(works) {
    if (!grid) return
    lastWorks = works
    grid.textContent = ''
    if (!works.length) {
      showEmpty(L('아직 첫 작품을 기다리고 있어요. 멋진 결과도, 소박한 기록도 환영합니다.'))
      return
    }
    if (empty) empty.hidden = true
    for (const work of works) {
      const figure = document.createElement('figure')
      figure.className = 'gallery-item'
      const image = document.createElement('img')
      image.loading = 'lazy'
      image.decoding = 'async'
      image.src = work.url
      image.alt = L('{title} — {maker}님이 만든 콜라주', { title: work.title, maker: work.maker })
      image.width = 960
      image.height = 1200
      const caption = document.createElement('figcaption')
      const title = document.createElement('strong')
      title.textContent = work.title
      const maker = document.createElement('span')
      maker.className = 'by'
      maker.textContent = work.maker
      caption.append(title, maker)
      if (work.note) {
        const note = document.createElement('span')
        note.className = 'note'
        note.textContent = work.note
        caption.append(note)
      }
      figure.append(image, caption)
      grid.append(figure)
    }
  }

  async function loadWorks() {
    if (!grid) return
    if (retry) retry.hidden = true
    showEmpty(L('작품을 불러오는 중입니다…'))
    try {
      const response = await fetch('/api/works', { headers: { accept: 'application/json' } })
      if (!response.ok) throw new Error(String(response.status))
      const works = await response.json()
      if (!Array.isArray(works)) throw new Error('Invalid gallery response')
      renderWorks(works)
    } catch {
      showEmpty(L('갤러리를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.'))
      if (retry) retry.hidden = false
    }
  }
  if (retry) retry.addEventListener('click', loadWorks)

  /* ── 박수와 한마디 ── */
  const clap = $('clap')
  const clapCount = $('clap-count')
  const noteForm = $('note-form')
  const noteName = $('note-name')
  const noteText = $('note-text')
  const noteStatus = $('note-status')
  const noteList = $('note-list')
  const CLAP_KEY = 'picolla-clapped'

  function renderNotes(notes) {
    if (!noteList) return
    lastNotes = notes || []
    noteList.textContent = ''
    for (const note of notes || []) {
      const item = document.createElement('li')
      const who = document.createElement('b')
      who.textContent = note.name || L('지나가는 사람')
      item.append(who, document.createTextNode(note.text || ''))
      noteList.append(item)
    }
  }

  async function loadThanks() {
    try {
      const response = await fetch('/api/thanks', { headers: { accept: 'application/json' } })
      if (!response.ok) throw new Error(String(response.status))
      const data = await response.json()
      if (clapCount) clapCount.textContent = Number(data.count || 0).toLocaleString('ko-KR')
      renderNotes(data.notes)
    } catch {
      if (clapCount) clapCount.textContent = '—'
    }
  }

  try {
    if (clap && localStorage.getItem(CLAP_KEY)) {
      clap.setAttribute('aria-pressed', 'true')
      clap.textContent = L('박수 보냈습니다')
    }
  } catch {}

  if (clap) {
    clap.addEventListener('click', async () => {
      if (clap.getAttribute('aria-pressed') === 'true') return
      clap.disabled = true
      try {
        const response = await fetch('/api/thanks', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ kind: 'clap' })
        })
        if (!response.ok) throw new Error(String(response.status))
        const data = await response.json().catch(() => ({}))
        if (clapCount && typeof data.count === 'number') clapCount.textContent = data.count.toLocaleString('ko-KR')
        clap.setAttribute('aria-pressed', 'true')
        clap.textContent = L('박수 보냈습니다')
        try { localStorage.setItem(CLAP_KEY, '1') } catch {}
      } catch {
        clap.textContent = L('잠시 뒤 다시')
        setTimeout(() => { clap.textContent = L('박수 보내기') }, 2600)
      } finally {
        clap.disabled = false
      }
    })
  }

  if (noteForm) {
    noteForm.addEventListener('submit', async (event) => {
      event.preventDefault()
      const text = (noteText?.value || '').trim()
      if (!text) return
      const name = (noteName?.value || '').trim()
      const button = noteForm.querySelector('button')
      if (button) button.disabled = true
      if (noteStatus) noteStatus.textContent = L('남기는 중')
      try {
        const response = await fetch('/api/thanks', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ name, text })
        })
        const data = await response.json().catch(() => ({}))
        if (!response.ok) throw new Error(data.message || L('남기지 못했습니다.'))
        if (noteStatus) noteStatus.textContent = L('남겼습니다. 확인 후 표시됩니다.')
        if (noteText) noteText.value = ''
      } catch (error) {
        if (noteStatus) noteStatus.textContent = error.message || L('남기지 못했습니다. 잠시 뒤 다시 해보세요.')
      } finally {
        if (button) button.disabled = false
      }
    })
  }

  /* ── 작품 올리기 ── */
  const shareDialog = $('share-dialog')
  const shareOpen = $('share-open')
  const shareForm = $('share-form')
  const shareFile = $('share-file')
  const shareLabel = $('share-pick-label')
  const sharePick = $('share-pick')
  const sharePreview = $('share-preview')
  const shareSubmit = $('share-submit')
  const shareStatus = $('share-status')
  let previewUrl = ''

  if (shareOpen && shareDialog && typeof shareDialog.showModal === 'function') {
    shareOpen.addEventListener('click', () => shareDialog.showModal())
  }

  function longSide(bitmap) {
    return Math.max(bitmap.width || bitmap.naturalWidth || 0, bitmap.height || bitmap.naturalHeight || 0)
  }

  async function reencode(file) {
    let bitmap
    try {
      bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    } catch {
      bitmap = await new Promise((resolve, reject) => {
        const image = new Image()
        const url = URL.createObjectURL(file)
        image.onload = () => { URL.revokeObjectURL(url); resolve(image) }
        image.onerror = () => { URL.revokeObjectURL(url); reject(new Error(L('이 사진을 읽지 못했습니다.'))) }
        image.src = url
      })
    }
    const width = bitmap.width || bitmap.naturalWidth
    const height = bitmap.height || bitmap.naturalHeight
    const scale = Math.min(1, 2400 / Math.max(width, height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(width * scale))
    canvas.height = Math.max(1, Math.round(height * scale))
    const context = canvas.getContext('2d')
    context.imageSmoothingQuality = 'high'
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    if (typeof bitmap.close === 'function') bitmap.close()
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.88))
    if (!blob) throw new Error(L('사진을 준비하지 못했습니다.'))
    return new File([blob], 'work.jpg', { type: 'image/jpeg' })
  }

  if (shareFile) {
    shareFile.addEventListener('change', () => {
      const file = shareFile.files && shareFile.files[0]
      if (previewUrl) { URL.revokeObjectURL(previewUrl); previewUrl = '' }
      if (!file) {
        if (sharePreview) sharePreview.hidden = true
        if (sharePick) sharePick.classList.remove('has-file')
        if (shareLabel) shareLabel.textContent = L('저장한 완성작 고르기')
        return
      }
      previewUrl = URL.createObjectURL(file)
      if (sharePreview) {
        sharePreview.src = previewUrl
        sharePreview.hidden = false
      }
      if (sharePick) sharePick.classList.add('has-file')
      if (shareLabel) shareLabel.textContent = L('다른 완성작 고르기')
    })
  }

  if (shareForm) {
    shareForm.addEventListener('submit', async (event) => {
      event.preventDefault()
      const file = shareFile?.files && shareFile.files[0]
      if (!file) {
        if (shareStatus) shareStatus.textContent = L('저장한 완성작을 먼저 골라 주세요.')
        return
      }
      if (shareSubmit) shareSubmit.disabled = true
      if (shareStatus) shareStatus.textContent = L('완성작을 준비하고 있어요…')
      try {
        const prepared = await reencode(file)
        const body = new FormData()
        body.append('image', prepared, 'work.jpg')
        body.append('title', ($('share-title-input')?.value || '').trim())
        body.append('maker', ($('share-maker')?.value || '').trim())
        body.append('note', ($('share-note')?.value || '').trim())
        body.append('consent', $('share-consent')?.checked ? '1' : '')
        if (shareStatus) shareStatus.textContent = L('완성작을 보내는 중입니다…')
        const response = await fetch('/api/works', { method: 'POST', body })
        const data = await response.json().catch(() => ({}))
        if (!response.ok) throw new Error(data.message || L('올리지 못했습니다. 잠시 뒤 다시 해보세요.'))
        if (shareStatus) shareStatus.textContent = L('완성작을 받았습니다. 운영자가 확인한 뒤 갤러리에 공개합니다.')
        shareForm.reset()
        if (sharePreview) sharePreview.hidden = true
        if (sharePick) sharePick.classList.remove('has-file')
        if (shareLabel) shareLabel.textContent = L('저장한 완성작 고르기')
        if (previewUrl) { URL.revokeObjectURL(previewUrl); previewUrl = '' }
      } catch (error) {
        if (shareStatus) shareStatus.textContent = error.message || L('올리지 못했습니다. 잠시 뒤 다시 해보세요.')
      } finally {
        if (shareSubmit) shareSubmit.disabled = false
      }
    })
  }

  loadWorks()
  loadThanks()
})()
