/* PICOLLA — hero motion: pointer parallax on the glass ribbon.
   Everything degrades to a still hero when motion is reduced. */
(() => {
  const hero = document.querySelector('.hero')
  if (!hero) return

  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)')
  const fine = window.matchMedia('(pointer: fine)')
  let targetX = 0, targetY = 0, curX = 0, curY = 0, frame = 0

  const render = () => {
    curX += (targetX - curX) * 0.075
    curY += (targetY - curY) * 0.075
    hero.style.setProperty('--mx', curX.toFixed(4))
    hero.style.setProperty('--my', curY.toFixed(4))
    if (Math.abs(targetX - curX) > 0.0015 || Math.abs(targetY - curY) > 0.0015) {
      frame = requestAnimationFrame(render)
    } else {
      frame = 0
    }
  }

  const kick = () => { if (!frame) frame = requestAnimationFrame(render) }

  const onMove = event => {
    if (reduce.matches || !fine.matches) return
    const bounds = hero.getBoundingClientRect()
    const x = (event.clientX - bounds.left) / Math.max(1, bounds.width)
    const y = (event.clientY - bounds.top) / Math.max(1, bounds.height)
    targetX = (x - 0.5) * 2
    targetY = (y - 0.5) * 2
    hero.style.setProperty('--gx', (x * 100).toFixed(1) + '%')
    hero.style.setProperty('--gy', (y * 100).toFixed(1) + '%')
    kick()
  }

  const onLeave = () => {
    targetX = 0
    targetY = 0
    hero.style.setProperty('--gx', '74%')
    hero.style.setProperty('--gy', '4%')
    kick()
  }

  hero.addEventListener('pointermove', onMove, { passive: true })
  hero.addEventListener('pointerleave', onLeave, { passive: true })
  window.addEventListener('blur', onLeave)
})()
