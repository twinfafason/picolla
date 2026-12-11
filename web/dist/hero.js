/* PICOLLA — hero: the acrylic ribbon is drawn through the real card positions,
   so the curved band follows the cards at every viewport size. */
(() => {
  const ribbon = document.querySelector('.pickle-hero .ribbon')
  if (!ribbon) return
  const band = ribbon.querySelector('.ribbon-band')
  const lipSvg = ribbon.querySelector('.ribbon-lip')
  if (!band || !lipSvg) return
  const slots = Array.from(ribbon.querySelectorAll('.shot-slot'))
  if (slots.length < 3) return

  const parts = {
    glow: band.querySelector('.band-glow'),
    face: band.querySelector('.band-face'),
    face2: band.querySelector('.band-face2'),
    sheen: band.querySelector('.band-sheen'),
    edge: band.querySelector('.band-edge'),
    under: band.querySelector('.band-under'),
    lip: lipSvg.querySelector('.band-lip')
  }
  if (Object.values(parts).some(el => !el)) return

  const r = n => Math.round(n * 10) / 10

  /* Catmull-Rom through the points, as a chain of cubic beziers. */
  const curve = pts => {
    if (pts.length < 2) return ''
    let d = `M${r(pts[0].x)} ${r(pts[0].y)}`
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i - 1] || pts[i]
      const p1 = pts[i]
      const p2 = pts[i + 1]
      const p3 = pts[i + 2] || p2
      d += ` C${r(p1.x + (p2.x - p0.x) / 6)} ${r(p1.y + (p2.y - p0.y) / 6)}` +
           ` ${r(p2.x - (p3.x - p1.x) / 6)} ${r(p2.y - (p3.y - p1.y) / 6)}` +
           ` ${r(p2.x)} ${r(p2.y)}`
    }
    return d
  }

  /* Shift a polyline sideways along its normal; positive goes above the line. */
  const offset = (pts, dist) => pts.map((p, i) => {
    const prev = pts[i - 1] || p
    const next = pts[i + 1] || p
    let tx = next.x - prev.x
    let ty = next.y - prev.y
    const len = Math.hypot(tx, ty) || 1
    tx /= len
    ty /= len
    let nx = ty
    let ny = -tx
    if (ny > 0) { nx = -nx; ny = -ny }
    return { x: p.x + nx * dist, y: p.y + ny * dist }
  })

  const lightGrad = band.querySelector('#bandLight')
  let lastWidth = 0

  const draw = () => {
    const box = ribbon.getBoundingClientRect()
    const width = Math.round(box.width)
    const height = Math.round(box.height)
    if (width < 20 || height < 20) return
    lastWidth = width
    band.setAttribute('viewBox', `0 0 ${width} ${height}`)
    lipSvg.setAttribute('viewBox', `0 0 ${width} ${height}`)

    const pts = slots.map(slot => {
      const s = slot.getBoundingClientRect()
      return {
        x: s.left - box.left + s.width / 2,
        y: s.top - box.top + s.height / 2,
        h: s.height
      }
    }).filter(p => p.h > 4)
    if (pts.length < 3) return

    /* run the ribbon past both ends so it leaves the frame */
    const a = pts[0]
    const b = pts[1]
    const y = pts[pts.length - 1]
    const z = pts[pts.length - 2]
    const reach = width < 801 ? 0.85 : 1.25
    const line = [
      { x: a.x - (b.x - a.x) * reach, y: a.y - (b.y - a.y) * reach },
      ...pts,
      { x: y.x + (y.x - z.x) * 0.7, y: y.y + (y.y - z.y) * 0.7 }
    ]

    const thickness = ((pts[1].h + pts[2].h + pts[3].h) / 3) * (width < 801 ? .95 : 1.12)
    if (lightGrad) lightGrad.setAttribute('x2', width)

    const paint = (el, path, w, colour, alpha) => {
      el.setAttribute('d', curve(path))
      el.setAttribute('fill', 'none')
      el.setAttribute('stroke', colour)
      el.setAttribute('stroke-width', r(w))
      el.setAttribute('stroke-linecap', 'round')
      el.setAttribute('stroke-linejoin', 'round')
      el.setAttribute('opacity', alpha)
    }

    paint(parts.glow, line, thickness * 1.5, '#FFB877', 0.045)
    paint(parts.face, line, thickness, 'url(#bandLight)', 0.045)
    paint(parts.face2, offset(line, thickness * 0.09), thickness * 0.74, 'url(#bandLight)', 0.03)
    paint(parts.sheen, offset(line, thickness * 0.27), thickness * 0.4, 'url(#bandLight)', 0.075)
    paint(parts.edge, offset(line, thickness * 0.45), thickness * 0.055, 'url(#bandLight)', 0.2)
    paint(parts.under, offset(line, -thickness * 0.47), thickness * 0.045, 'url(#bandLight)', 0.12)
    paint(parts.lip, offset(line, -thickness * 0.36), thickness * 0.22, 'url(#bandLight)', 0.09)
  }

  let frame = 0
  const schedule = () => {
    if (frame) return
    frame = requestAnimationFrame(() => { frame = 0; draw() })
  }

  draw()
  addEventListener('load', schedule, { once: true })
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(schedule)
  if ('ResizeObserver' in window) {
    new ResizeObserver(() => {
      const w = Math.round(ribbon.getBoundingClientRect().width)
      if (w !== lastWidth) schedule()
    }).observe(ribbon)
  } else {
    addEventListener('resize', schedule, { passive: true })
  }
})();

/* Pickle hero nav wiring — every control reuses an existing real action:
   brand -> the existing home button; menu circle -> the section links that the
   wide layout shows inline. No fake sign-in is added. */
(() => {
  const click = id => { const el = document.getElementById(id); if (el) el.click() }
  const brand = document.getElementById('pickle-home')
  if (brand) brand.addEventListener('click', () => click('home'))
  const menu = document.getElementById('hero-menu')
  const panel = document.getElementById('hero-menu-panel')
  if (!menu || !panel) return
  const setOpen = open => {
    panel.hidden = !open
    menu.setAttribute('aria-expanded', String(open))
  }
  menu.addEventListener('click', event => {
    event.stopPropagation()
    setOpen(panel.hidden)
  })
  panel.addEventListener('click', event => {
    if (event.target.closest('a')) setOpen(false)
  })
  document.addEventListener('click', event => {
    if (!panel.hidden && !panel.contains(event.target) && !menu.contains(event.target)) setOpen(false)
  })
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !panel.hidden) { setOpen(false); menu.focus() }
  })
})()
