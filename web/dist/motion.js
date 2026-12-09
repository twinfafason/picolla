/* PICOLLA — hero motion: pointer parallax on the glass ribbon.
   Everything degrades to a still hero when motion is reduced. */
(() => {
  const hero = document.getElementById('welcome')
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
    targetX = (event.clientX / window.innerWidth - 0.5) * 2
    targetY = (event.clientY / window.innerHeight - 0.5) * 2
    hero.style.setProperty('--gx', ((event.clientX / window.innerWidth) * 100).toFixed(1) + '%')
    hero.style.setProperty('--gy', ((event.clientY / window.innerHeight) * 100).toFixed(1) + '%')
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
