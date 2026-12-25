// Keep the visible cursor captured across both panels. Only actual motion
// changes the pose, even while the cursor is against a display edge.
export function beginScrub(
  surface: HTMLElement,
  down: PointerEvent,
  move: (dx: number, dy: number) => void,
  finish: () => void,
) {
  const { pointerId } = down
  let x = down.clientX,
    y = down.clientY,
    held = true
  surface.setPointerCapture(pointerId)
  surface.style.cursor = 'grabbing'

  function drag(e: PointerEvent) {
    if (e.pointerId !== pointerId) return
    if (!(e.buttons & 1)) return end()
    // Use hardware deltas only if a host still reports movement while
    // clamping the cursor. Never replay that travel when reversing.
    const dx = e.clientX - x || (x <= 0 || x >= window.innerWidth - 1 ? e.movementX || 0 : 0)
    const dy = e.clientY - y || (y <= 0 || y >= window.innerHeight - 1 ? e.movementY || 0 : 0)
    x = e.clientX
    y = e.clientY
    if (dx || dy) move(dx, dy)
  }
  // At a physical screen limit some browsers stop sending pointer events.
  // Keep the same gesture alive with the wheel, even over the other panel.
  function roll(e: WheelEvent) {
    if (e.ctrlKey || e.metaKey) return
    const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY
    if (!delta) return
    e.preventDefault()
    e.stopImmediatePropagation()
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? surface.clientWidth : 1
    move(-delta * unit * 0.55, 0)
  }
  function released(e: PointerEvent) {
    if (e.pointerId === pointerId) end()
  }
  function mouseUp(e: MouseEvent) {
    if (e.button === 0) end()
  }
  function escape(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.stopImmediatePropagation()
      end()
    }
  }
  function end() {
    if (!held) return
    held = false
    document.removeEventListener('pointermove', drag, true)
    document.removeEventListener('wheel', roll, true)
    document.removeEventListener('pointerup', released, true)
    document.removeEventListener('pointercancel', released, true)
    document.removeEventListener('lostpointercapture', released, true)
    document.removeEventListener('mouseup', mouseUp, true)
    window.removeEventListener('keydown', escape, true)
    window.removeEventListener('blur', end)
    if (surface.hasPointerCapture(pointerId)) surface.releasePointerCapture(pointerId)
    surface.style.cursor = ''
    finish()
  }
  document.addEventListener('pointermove', drag, true)
  document.addEventListener('wheel', roll, { capture: true, passive: false })
  document.addEventListener('pointerup', released, true)
  document.addEventListener('pointercancel', released, true)
  document.addEventListener('lostpointercapture', released, true)
  document.addEventListener('mouseup', mouseUp, true)
  window.addEventListener('keydown', escape, true)
  window.addEventListener('blur', end)
  return end
}
