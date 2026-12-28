import { Bookmark } from 'lucide-react'
import { tr, language, presetName } from './i18n'
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { adjacentPreset, passive, type Preset } from './lighting'

function presetImage(p: Preset, neutral: boolean) {
  // Older saved monochrome thumbnails have a baked-in contrast curve.
  // Derive saved previews from the original colour image in both cases.
  if (p.thumb) return p.thumb
  if (!p.lights.length) return import.meta.env.BASE_URL + 'blank.svg'
  return import.meta.env.BASE_URL + (neutral ? 'neutral/' : 'looks/') + p.id + '.jpg'
}

// Keep both frames mounted. Saved presets have only a colour thumbnail.
export function PresetPreview({ preset }: { preset: Preset }) {
  const colour = presetImage(preset, false)
  const neutral = presetImage(preset, true)
  // Original browser saves used a 320 × 286 crop of the entire viewport.
  // Tighten only those previews, leaving the stored JPEG and framing intact.
  const frameLegacy = preset.thumb
    ? (event: React.SyntheticEvent<HTMLImageElement>) => {
        const image = event.currentTarget
        image.style.scale =
          image.naturalWidth === 320 && image.naturalHeight === 286
            ? String(Math.max(1, Math.min(1.6, 137 / (preset.zoom || 100))))
            : ''
      }
    : undefined
  return (
    <>
      <img alt="" draggable={false} src={colour} onLoad={frameLegacy} />
      <img
        className="mono-preview"
        alt=""
        draggable={false}
        src={neutral}
        onLoad={frameLegacy}
        fetchPriority="low"
        style={colour === neutral ? { filter: "url('#display-luminance')" } : undefined}
      />
    </>
  )
}

type Hint = { x: number; y: number; name: string; count: number }

function horizontal(rail: HTMLElement) {
  return rail.scrollWidth > rail.clientWidth
}

function reveal(rail: HTMLElement, card: HTMLElement) {
  // Only move a clipped card. Leave a hint of the neighbouring card at
  // the edge and keep scroll changes inside this strip.
  const across = horizontal(rail)
  const start = across ? card.offsetLeft : card.offsetTop
  const end = start + (across ? card.offsetWidth : card.offsetHeight)
  const length = across ? rail.clientWidth : rail.clientHeight
  const offset = across ? rail.scrollLeft : rail.scrollTop
  const margin = across ? 16 : 6
  if (start >= offset + margin && end <= offset + length - 16) return
  const to = start < offset + margin ? start - margin : end - length + 16
  if (across) rail.scrollLeft = to
  else rail.scrollTop = to
}

export function PresetRail({
  selected,
  presets,
  amount,
  choose,
}: {
  presets: Preset[]
  selected: string
  amount: number
  choose: (preset: Preset) => void
}) {
  const reel = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; scroll: number; moved: boolean } | null>(null)
  const [hint, setHint] = useState<Hint | null>(null)
  const current = presets.findIndex((p) => p.id === selected)
  useLayoutEffect(() => {
    const rail = reel.current
    const card = rail?.children[current] as HTMLElement | undefined
    if (!rail || !card) return
    if (rail.clientWidth) reveal(rail, card)
    const resize = new ResizeObserver(() => {
      if (rail.clientWidth) reveal(rail, card)
    })
    resize.observe(rail)
    return () => resize.disconnect()
  }, [current, language, selected])

  useLayoutEffect(() => {
    const rail = reel.current!
    const wheel = (e: WheelEvent) => {
      // Keep native horizontal trackpad scrolling and browser zoom.
      if (e.ctrlKey || e.shiftKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY) || !horizontal(rail))
        return
      e.preventDefault()
      const unit = e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? rail.clientWidth : 1
      rail.scrollLeft += e.deltaY * unit
    }
    rail.addEventListener('wheel', wheel, { passive: false })
    return () => rail.removeEventListener('wheel', wheel)
  }, [])

  // A lamp drag can update the editor every frame. Keep the thumbnails
  // unchanged for those edits, including when only the camera moves.
  const cards = useMemo(() => {
    function describe(p: Preset, tile: HTMLButtonElement) {
      const rail = reel.current!
      const across = horizontal(rail)
      const centre = tile.offsetLeft + tile.offsetWidth / 2 - rail.scrollLeft
      setHint({
        name: presetName(p),
        count: p.lights.filter((l) => !passive(l.type)).length,
        x: across
          ? Math.max(8, Math.min(rail.clientWidth - 170, centre - 81))
          : rail.offsetLeft + rail.offsetWidth + 7,
        y: across
          ? rail.offsetTop + 4
          : rail.offsetTop + tile.offsetTop + tile.offsetHeight / 2 - rail.scrollTop,
      })
    }
    return presets.map((p, i) => (
      <button
        key={p.id}
        value={i}
        aria-pressed={i === current}
        aria-label={presetName(p)}
        aria-description={p.category === 'Saved' ? tr('Lighting only') : undefined}
        data-saved={p.category === 'Saved' || undefined}
        tabIndex={i === Math.max(0, current) ? 0 : -1}
        onPointerEnter={(e) => {
          if (e.pointerType !== 'touch' && !e.buttons) describe(p, e.currentTarget)
        }}
        onPointerLeave={() => setHint(null)}
        onFocus={(e) => {
          if (e.currentTarget.matches(':focus-visible')) describe(p, e.currentTarget)
        }}
        onBlur={() => setHint(null)}
      >
        <PresetPreview preset={p} />
        {p.category === 'Saved' && <Bookmark aria-hidden="true" size={13} fill="currentColor" />}
      </button>
    ))
  }, [current, language, presets])

  return (
    <>
      <div
        id="preset-strip"
        className="reel"
        data-monochrome={amount === 1}
        style={{ '--mono': amount } as CSSProperties}
        role="group"
        ref={reel}
        aria-label={tr('Lighting presets')}
        onScroll={() => setHint(null)}
        onPointerDown={(e) => {
          setHint(null)
          drag.current =
            e.pointerType === 'mouse' && e.button === 0 && horizontal(e.currentTarget)
              ? { x: e.clientX, scroll: e.currentTarget.scrollLeft, moved: false }
              : null
        }}
        onPointerUp={() => {
          drag.current = null
        }}
        onPointerLeave={() => {
          if (!drag.current?.moved) drag.current = null
        }}
        onPointerMove={(e) => {
          const start = drag.current
          if (!start || !(e.buttons & 1)) return
          const dx = e.clientX - start.x
          if (!start.moved) {
            if (Math.abs(dx) < 5) return
            e.currentTarget.setPointerCapture(e.pointerId)
            start.moved = true
          }
          e.currentTarget.scrollLeft = start.scroll - dx
        }}
        onLostPointerCapture={() => {
          drag.current = null
        }}
        onPointerCancel={() => {
          drag.current = null
        }}
        onClick={(e) => {
          const button = (e.target as HTMLElement).closest('button')
          if (!button) return
          choose(presets[Number(button.value)])
        }}
        onKeyDown={(e) => {
          if (
            !(e.target instanceof HTMLButtonElement) ||
            e.altKey ||
            e.ctrlKey ||
            e.metaKey ||
            e.shiftKey ||
            e.nativeEvent.isComposing
          )
            return
          const last = presets.length - 1
          let to
          if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') to = adjacentPreset(selected, -1, presets)
          else if (e.key === 'ArrowDown' || e.key === 'ArrowRight')
            to = adjacentPreset(selected, 1, presets)
          else if (e.key === 'Home') to = 0
          else if (e.key === 'End') to = last
          else return
          e.preventDefault()
          const button = e.currentTarget.children[to] as HTMLButtonElement
          if (button !== e.target) button.focus({ preventScroll: true })
          if (to !== current) choose(presets[to])
        }}
      >
        {cards}
      </div>
      {hint && (
        <span className="reel-caption" aria-hidden="true" style={{ left: hint.x, top: hint.y }}>
          {hint.name}
          <small>
            {hint.count} {tr(hint.count === 1 ? 'light' : 'lights')}
          </small>
        </span>
      )}
    </>
  )
}
