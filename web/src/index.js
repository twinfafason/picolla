/* PICOLLA — 정적 자산과 자랑 갤러리 API를 함께 내보내는 Worker.
   작품은 확인을 거쳐 공개된다. 이미지는 KV에 원본 그대로 둔다. */

const MAX_IMAGE_BYTES = 8 * 1024 * 1024
const MAX_PENDING = 40
const LIMITS = { title: 60, maker: 30, note: 120, name: 20, text: 80 }

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'x-content-type-options': 'nosniff'
}

const json = (body, status = 200, extra = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...JSON_HEADERS, ...extra } })

const escapeHtml = value => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;')

const clean = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max)

const id = () => crypto.randomUUID().replace(/-/g, '').slice(0, 16)

async function readJson(env, key, fallback) {
  const raw = await env.GALLERY.get(key)
  if (!raw) return fallback
  try {
    const parsed = JSON.parse(raw)
    return parsed ?? fallback
  } catch {
    return fallback
  }
}

const list = (env, key) => readJson(env, key, [])

async function recogniseImage(bytes) {
  const head = new Uint8Array(bytes.slice(0, 16))
  const at = (i) => head[i]
  if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return 'image/jpeg'
  if (at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47) return 'image/png'
  if (at(0) === 0x52 && at(1) === 0x49 && at(2) === 0x46 && at(3) === 0x46 &&
      at(8) === 0x57 && at(9) === 0x45 && at(10) === 0x42 && at(11) === 0x50) return 'image/webp'
  return ''
}

/* ── 상수 시간 비교: 길이가 같도록 두 값을 SHA-256으로 접은 뒤 바이트 비교 ── */
async function matchesAdminKey(given, expected) {
  if (!expected) return false
  const encoder = new TextEncoder()
  const [a, b] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(String(given ?? ''))),
    crypto.subtle.digest('SHA-256', encoder.encode(String(expected)))
  ])
  const left = new Uint8Array(a)
  const right = new Uint8Array(b)
  let diff = 0
  for (let i = 0; i < left.length; i++) diff |= left[i] ^ right[i]
  return diff === 0
}

/* ── 공개 API ── */
async function publishedWorks(env) {
  const ids = await list(env, 'pub')
  const works = await Promise.all(ids.map(async key => {
    const work = await readJson(env, `w:${key}`, null)
    if (!work || work.status !== 'published') return null
    return { id: work.id, title: work.title, maker: work.maker, note: work.note || '',
      url: `/img/${work.id}`, createdAt: work.createdAt }
  }))
  return works.filter(Boolean)
}

async function createWork(request, env) {
  const form = await request.formData().catch(() => null)
  if (!form) return json({ ok: false, message: '형식을 확인해 주세요.' }, 400)

  const file = form.get('image')
  if (!file || typeof file === 'string') return json({ ok: false, message: '사진이 없습니다.' }, 400)
  const bytes = await file.arrayBuffer()
  if (bytes.byteLength === 0) return json({ ok: false, message: '사진이 비어 있습니다.' }, 400)
  if (bytes.byteLength > MAX_IMAGE_BYTES) return json({ ok: false, message: '사진은 8MB까지 올릴 수 있습니다.' }, 413)

  const type = await recogniseImage(bytes)
  if (!type) return json({ ok: false, message: 'JPEG, PNG, WebP 사진만 올릴 수 있습니다.' }, 415)

  const title = clean(form.get('title'), LIMITS.title)
  const maker = clean(form.get('maker'), LIMITS.maker)
  const note = clean(form.get('note'), LIMITS.note)
  const consent = String(form.get('consent') ?? '').toLowerCase()
  if (!['1', 'true', 'on', 'yes'].includes(consent)) {
    return json({ ok: false, message: '갤러리 공개에 동의해 주세요.' }, 400)
  }
  if (!title || !maker) return json({ ok: false, message: '제목과 이름을 적어 주세요.' }, 400)

  const pending = await list(env, 'pend')
  if (pending.length >= MAX_PENDING) {
    return json({ ok: false, message: '지금은 올릴 수 있는 작품 수가 가득 찼습니다. 조금 뒤 다시 해보세요.' }, 429)
  }

  const key = id()
  const work = {
    id: key, title, maker, note, createdAt: new Date().toISOString(),
    contentType: type, size: bytes.byteLength, status: 'pending'
  }
  await env.GALLERY.put(`img:${key}`, bytes)
  await env.GALLERY.put(`w:${key}`, JSON.stringify(work))
  await env.GALLERY.put('pend', JSON.stringify([key, ...pending.filter(item => item !== key)]))
  return json({ ok: true })
}

async function thanksState(env) {
  return readJson(env, 'thanks', { count: 0, notes: [] })
}

async function updateThanks(request, env) {
  const body = await request.json().catch(() => null)
  if (!body) return json({ ok: false, message: '형식을 확인해 주세요.' }, 400)
  const state = await thanksState(env)
  state.notes = Array.isArray(state.notes) ? state.notes : []
  state.count = Number(state.count) || 0

  if (body.kind === 'clap') {
    state.count += 1
    await env.GALLERY.put('thanks', JSON.stringify(state))
    return json({ ok: true, count: state.count })
  }

  const text = clean(body.text, LIMITS.text)
  const name = clean(body.name, LIMITS.name) || '지나가는 사람'
  if (!text) return json({ ok: false, message: '한마디를 적어 주세요.' }, 400)
  const pendingNotes = state.notes.filter(note => note.status === 'pending')
  if (pendingNotes.length >= MAX_PENDING) {
    return json({ ok: false, message: '한마디가 가득 찼습니다. 조금 뒤 다시 해보세요.' }, 429)
  }
  state.notes.unshift({ id: id(), name, text, at: new Date().toISOString(), status: 'pending' })
  state.notes = state.notes.slice(0, 300)
  await env.GALLERY.put('thanks', JSON.stringify(state))
  return json({ ok: true })
}

async function publicThanks(env) {
  const state = await thanksState(env)
  const notes = (Array.isArray(state.notes) ? state.notes : [])
    .filter(note => note.status === 'published')
    .slice(0, 40)
    .map(note => ({ name: note.name, text: note.text, at: note.at }))
  return json({ count: Number(state.count) || 0, notes }, 200, { 'cache-control': 'public, max-age=15' })
}
/* ── 관리 화면 ── */
const adminStyles = `
:root{color-scheme:dark;--gold:#D2B486;--gold-soft:#E4CBA6;--ivory:#F2ECE1;--line:rgba(242,236,225,.14);--panel:#1B1611}
*{box-sizing:border-box}
body{margin:0;background:#0F0D0B;color:var(--ivory);font:16px/1.6 "Apple SD Gothic Neo","Noto Sans KR",system-ui,sans-serif;
  background-image:radial-gradient(120% 80% at 80% -10%,#2A2018,#0C0A08 70%)}
main{max-width:820px;margin:0 auto;padding:28px 18px 72px}
h1{font:400 1.5rem/1.2 Georgia,"Noto Serif KR",serif;letter-spacing:-.02em;margin:0 0 4px}
h2{font:400 1.05rem/1.3 Georgia,"Noto Serif KR",serif;color:var(--gold-soft);margin:38px 0 12px;letter-spacing:.02em}
p.meta{color:rgba(242,236,225,.5);font-size:.86rem;margin:0 0 18px}
.card{display:grid;grid-template-columns:104px 1fr;gap:14px;border:1px solid var(--line);border-radius:6px;padding:12px;margin-bottom:12px;background:var(--panel)}
.card img{width:104px;height:104px;object-fit:cover;border-radius:3px;background:#000}
.card h3{font-size:1rem;margin:0 0 4px;font-weight:600;word-break:break-word}
.card .who{color:var(--gold);font-size:.82rem;letter-spacing:.04em;margin:0 0 6px}
.card .note{color:rgba(242,236,225,.72);font-size:.9rem;margin:0 0 8px;word-break:break-word}
.card .when{color:rgba(242,236,225,.4);font-size:.76rem}
.actions{display:flex;gap:8px;margin-top:10px;flex-wrap:wrap}
button{font:inherit;font-weight:600;border-radius:4px;padding:.6rem 1rem;border:1px solid var(--line);background:transparent;color:var(--ivory);cursor:pointer;min-width:96px}
button.ok{background:var(--gold);border-color:var(--gold);color:#191410}
button.no{border-color:rgba(220,140,120,.5);color:#E7B4A8}
.empty{border:1px dashed var(--line);border-radius:6px;padding:22px;color:rgba(242,236,225,.5);font-size:.9rem}
.note-card{border:1px solid var(--line);border-radius:6px;padding:12px;margin-bottom:10px;background:var(--panel)}
.note-card p{margin:0 0 6px;word-break:break-word}
form.inline{display:inline}
a{color:var(--gold)}
@media(max-width:520px){.card{grid-template-columns:1fr}.card img{width:100%;height:auto;max-height:240px}button{flex:1 1 auto}}
`

const formatWhen = iso => {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'medium', timeStyle: 'short' })
}

function adminShell(key, bodyHtml) {
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>PICOLLA 관리</title><style>${adminStyles}</style></head>
<body><main>
<h1>PICOLLA 관리</h1>
<p class="meta">갤러리 확인 · 승인하면 바로 걸립니다.</p>
${bodyHtml}
</main></body></html>`
}

function hiddenKey(key) {
  return `<input type="hidden" name="key" value="${escapeHtml(key)}">`
}

async function adminPage(key, env) {
  const [pendingIds, publishedIds, thanks] = await Promise.all([
    list(env, 'pend'), list(env, 'pub'), thanksState(env)
  ])
  const pending = (await Promise.all(pendingIds.map(async item => readJson(env, `w:${item}`, null))))
    .filter(work => work && work.status === 'pending')
  const published = (await Promise.all(publishedIds.map(async item => readJson(env, `w:${item}`, null))))
    .filter(work => work && work.status === 'published')
  const notes = Array.isArray(thanks.notes) ? thanks.notes : []
  const pendingNotes = notes.filter(note => note.status === 'pending')
  const shownNotes = notes.filter(note => note.status === 'published')

  const workCard = work => `
<article class="card">
<img src="/img/${escapeHtml(work.id)}" alt="" loading="lazy">
<div>
<h3>${escapeHtml(work.title)}</h3>
<p class="who">${escapeHtml(work.maker)}</p>
${work.note ? `<p class="note">${escapeHtml(work.note)}</p>` : ''}
<p class="when">${escapeHtml(formatWhen(work.createdAt))} · ${Math.round((Number(work.size) || 0) / 1024)}KB</p>
<form class="inline actions" method="post">${hiddenKey(key)}<input type="hidden" name="kind" value="work">
<input type="hidden" name="id" value="${escapeHtml(work.id)}">
${work.status === 'pending'
  ? `<button class="ok" name="action" value="approve">승인</button><button class="no" name="action" value="reject">거절</button>`
  : `<button name="action" value="unpublish">내리기</button>`}
</form>
</div></article>`

  const noteCard = (note, pendingNote) => `
<article class="note-card">
<p>${escapeHtml(note.text)}</p>
<p class="when">${escapeHtml(note.name || '지나가는 사람')} · ${escapeHtml(formatWhen(note.at))}</p>
<form class="inline actions" method="post">${hiddenKey(key)}<input type="hidden" name="kind" value="thanks">
<input type="hidden" name="id" value="${escapeHtml(note.id)}">
${pendingNote
  ? `<button class="ok" name="action" value="approve">표시</button><button class="no" name="action" value="reject">거절</button>`
  : `<button name="action" value="unpublish">내리기</button>`}
</form></article>`

  return adminShell(key, `
<p class="meta">박수 ${Number(thanks.count) || 0}번 · 대기 작품 ${pending.length} · 게시 중 ${published.length}</p>
<h2>대기 중인 작품 (${pending.length})</h2>
${pending.length ? pending.map(workCard).join('') : '<p class="empty">대기 중인 작품이 없습니다.</p>'}

<h2>대기 중인 한마디 (${pendingNotes.length})</h2>
${pendingNotes.length ? pendingNotes.map(note => noteCard(note, true)).join('') : '<p class="empty">대기 중인 한마디가 없습니다.</p>'}

<h2>게시 중인 작품 (${published.length})</h2>
${published.length ? published.map(workCard).join('') : '<p class="empty">게시 중인 작품이 없습니다.</p>'}

<h2>게시 중인 한마디 (${shownNotes.length})</h2>
${shownNotes.length ? shownNotes.map(note => noteCard(note, false)).join('') : '<p class="empty">게시 중인 한마디가 없습니다.</p>'}
`)
}

async function handleAdminPost(request, env, url) {
  const form = await request.formData().catch(() => null)
  if (!form) return new Response('형식을 확인해 주세요.', { status: 400 })
  const key = String(form.get('key') ?? url.searchParams.get('key') ?? '')
  if (!(await matchesAdminKey(key, env.ADMIN_KEY))) return new Response('열쇠가 맞지 않습니다.', { status: 403 })

  const action = String(form.get('action') ?? '')
  const kind = String(form.get('kind') ?? '')
  const target = String(form.get('id') ?? '')
  if (!target || !['approve', 'reject', 'unpublish'].includes(action)) {
    return new Response('무엇을 할지 알 수 없습니다.', { status: 400 })
  }

  if (kind === 'work') {
    const work = await readJson(env, `w:${target}`, null)
    if (!work) return new Response('작품을 찾지 못했습니다.', { status: 404 })
    let pending = await list(env, 'pend')
    let published = await list(env, 'pub')
    if (action === 'approve') {
      work.status = 'published'
      await env.GALLERY.put(`w:${target}`, JSON.stringify(work))
      pending = pending.filter(item => item !== target)
      published = [target, ...published.filter(item => item !== target)]
    } else if (action === 'unpublish') {
      work.status = 'pending'
      await env.GALLERY.put(`w:${target}`, JSON.stringify(work))
      published = published.filter(item => item !== target)
      pending = [target, ...pending.filter(item => item !== target)]
    } else {
      pending = pending.filter(item => item !== target)
      published = published.filter(item => item !== target)
      await env.GALLERY.delete(`img:${target}`)
      await env.GALLERY.delete(`w:${target}`)
    }
    await env.GALLERY.put('pend', JSON.stringify(pending))
    await env.GALLERY.put('pub', JSON.stringify(published))
  } else if (kind === 'thanks') {
    const state = await thanksState(env)
    state.notes = Array.isArray(state.notes) ? state.notes : []
    const note = state.notes.find(item => item.id === target)
    if (!note) return new Response('한마디를 찾지 못했습니다.', { status: 404 })
    if (action === 'approve') note.status = 'published'
    else if (action === 'unpublish') note.status = 'pending'
    else state.notes = state.notes.filter(item => item.id !== target)
    await env.GALLERY.put('thanks', JSON.stringify(state))
  } else {
    return new Response('무엇을 할지 알 수 없습니다.', { status: 400 })
  }

  return Response.redirect(new URL(`/admin?key=${encodeURIComponent(key)}&done=${action}`, url).toString(), 303)
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    const { pathname } = url
    const method = request.method

    if (pathname === '/api/works') {
      if (method === 'GET') return json(await publishedWorks(env), 200, { 'cache-control': 'public, max-age=30' })
      if (method === 'POST') return createWork(request, env)
      return json({ ok: false, message: '지원하지 않는 방식입니다.' }, 405)
    }

    if (pathname === '/api/thanks') {
      if (method === 'GET') return (await publicThanks(env))
      if (method === 'POST') return updateThanks(request, env)
      return json({ ok: false, message: '지원하지 않는 방식입니다.' }, 405)
    }

    if (pathname.startsWith('/img/')) {
      if (method !== 'GET' && method !== 'HEAD') return new Response('not allowed', { status: 405 })
      const key = pathname.slice(5).replace(/[^a-z0-9]/gi, '').slice(0, 32)
      const stored = key ? await env.GALLERY.getWithMetadata(`img:${key}`, 'arrayBuffer') : null
      if (!stored || !stored.value) return new Response('이미지를 찾지 못했습니다.', { status: 404 })
      const work = await readJson(env, `w:${key}`, null)
      return new Response(stored.value, {
        headers: {
          'content-type': (work && work.contentType) || 'image/jpeg',
          'cache-control': 'public, max-age=31536000, immutable',
          'x-content-type-options': 'nosniff',
          'content-security-policy': "default-src 'none'; img-src data:"
        }
      })
    }

    if (pathname === '/admin') {
      if (!env.ADMIN_KEY) {
        return new Response('관리 열쇠가 아직 설정되지 않았습니다. Cloudflare 대시보드의 Worker 설정에서 ADMIN_KEY 시크릿을 넣어 주세요.', {
          status: 503,
          headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }
        })
      }
      if (method === 'POST') return handleAdminPost(request, env, url)
      if (method !== 'GET') return new Response('not allowed', { status: 405 })
      if (!(await matchesAdminKey(url.searchParams.get('key'), env.ADMIN_KEY))) {
        return new Response('열쇠가 필요합니다. /admin?key=… 로 열어 주세요.', {
          status: 403,
          headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }
        })
      }
      return new Response(await adminPage(url.searchParams.get('key'), env), {
        headers: {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'no-store',
          'referrer-policy': 'no-referrer',
          'x-content-type-options': 'nosniff',
          'x-frame-options': 'DENY'
        }
      })
    }

    return env.ASSETS.fetch(request)
  }
}
