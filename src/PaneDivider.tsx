import { tr, language } from './i18n'
import { useLayoutEffect, useRef } from 'react'
import { clamp } from './lighting'

// The split belongs to the workspace. It should survive a preset change or
// a trip to full view without adding any entries to the lighting history.
function measure(handle: HTMLElement) {
  const main = handle.parentElement!
  const width = main.getBoundingClientRect().width
  const style = getComputedStyle(main)
  const min = parseFloat(style.getPropertyValue('--min-portrait'))
  const max = width - parseFloat(style.getPropertyValue('--min-studio'))
  const left = document.getElementById('portrait-pane')!.getBoundingClientRect().width
  return { main, width, min, max, left }
}

function move(bounds: ReturnType<typeof measure>, left: number) {
  const { main, width, min, max } = bounds
  const share = 100 * (1 - clamp(left, min, max) / width)
  main.style.setProperty('--studio-share', share + '%')
}

export function PaneDivider({ onDrag }: { onDrag: (active: boolean) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const drag = useRef<{
    id: number
    start: number
    bounds: ReturnType<typeof measure>
    previous: string
  } | null>(null)

  useLayoutEffect(() => {
    const handle = ref.current!
    const observer = new ResizeObserver(() => {
      if (!handle.offsetWidth) return
      const { width, min, max, left } = measure(handle)
      const percent = (px: number) => String(Math.round((100 * px) / width))
      handle.setAttribute('aria-valuemin', percent(min))
      handle.setAttribute('aria-valuemax', percent(max))
      handle.setAttribute('aria-valuenow', percent(left))
      handle.setAttribute('aria-valuetext', percent(left) + '% ' + tr('portrait'))
    })
    observer.observe(handle.parentElement!)
    observer.observe(document.getElementById('portrait-pane')!)
    return () => observer.disconnect()
  }, [language])

  function reset() {
    ref.current!.parentElement!.style.removeProperty('--studio-share')
  }
  function finish(id: number, cancel = false) {
    const d = drag.current
    if (!d || d.id !== id) return
    if (cancel) d.bounds.main.style.setProperty('--studio-share', d.previous)
    drag.current = null
    onDrag(false)
  }

  return (
    <div
      ref={ref}
      className="pane-divider"
      role="separator"
      aria-orientation="vertical"
      aria-label={tr('Resize portrait and studio')}
      aria-controls="portrait-pane"
      title={tr('Drag to resize · Double-click to reset')}
      tabIndex={0}
      onPointerDown={(e) => {
        if (e.button !== 0 || !e.isPrimary || drag.current) return
        const bounds = measure(e.currentTarget)
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current = {
          id: e.pointerId,
          start: e.clientX,
          bounds,
          previous: bounds.main.style.getPropertyValue('--studio-share'),
        }
      }}
      onPointerMove={(e) => {
        const d = drag.current
        if (!d || d.id !== e.pointerId) return
        onDrag(true)
        move(d.bounds, d.bounds.left + e.clientX - d.start)
      }}
      onPointerUp={(e) => finish(e.pointerId)}
      onPointerCancel={(e) => finish(e.pointerId, true)}
      onLostPointerCapture={(e) => finish(e.pointerId)}
      onDoubleClick={reset}
      onKeyDown={(e) => {
        if (e.altKey || e.ctrlKey || e.metaKey || drag.current) return
        const bounds = measure(e.currentTarget)
        const step = e.shiftKey ? 40 : 10
        if (e.key === 'ArrowLeft') move(bounds, bounds.left - step)
        else if (e.key === 'ArrowRight') move(bounds, bounds.left + step)
        else if (e.key === 'Home') move(bounds, bounds.min)
        else if (e.key === 'End') move(bounds, bounds.max)
        else if (e.key === 'Enter') reset()
        else return
        e.preventDefault()
      }}
    />
  )
}
