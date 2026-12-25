import {
  useLayoutEffect,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react'
import { flushSync } from 'react-dom'
import {
  SquareSplitHorizontal,
  ChevronsLeftRight,
  Contrast,
  BookOpen,
  Bookmark,
  Box,
  Camera,
  Check,
  ChevronDown,
  CircleHelp,
  House,
  Lightbulb,
  Download,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  Redo2,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Undo2,
  X,
  Trash2,
  GalleryHorizontal,
  Sun,
  Orbit,
  Move,
  Mouse,
  MoreHorizontal,
} from 'lucide-react'
import {
  activeLights,
  clamp,
  modifier,
  passive,
  newLamp,
  placeLamp,
  categories,
  neutralRig,
  neutralLights,
  neutralColour,
  worldLights,
  worldRig,
  shotRig,
  shotAngle,
  localEdit,
  applyLighting,
  wrap,
  sceneChoices,
  adjacentPreset,
  type Rig,
  type Preset,
  type Fixture,
  type Lamp,
} from './lighting'
import { Lesson, LessonNote } from './Lesson'
import { useStudyFade } from './useStudyFade'
import { useMonochrome } from './useMonochrome'
import { PresetRail, PresetPreview } from './PresetRail'
import { PaneDivider } from './PaneDivider'
import { beginStudy, studyLights, keepStudy, changeStudy, type Study } from './study'
import { studioAngle, useEditor } from './useEditor'
import { createPortraitGesture } from './portraitGesture'
import { beginScrub } from './continuousDrag'
import { Portrait } from './scene/Portrait'
import { Studio } from './scene/Studio'
import { AddLight, Dialog, Lights, SceneSettings, SceneRotation } from './controls'

const shelf = 'lumen.presets.v1'
type State = 'loading' | 'live' | 'rendering' | 'ready' | 'error'
function readLibrary(): Preset[] {
  try {
    const arr = JSON.parse(localStorage.getItem(shelf) || '[]')
    return Array.isArray(arr)
      ? arr.filter((p) => Array.isArray(p?.lights) && typeof p.thumb === 'string')
      : []
  } catch {
    return []
  }
}
function thumbnail(canvas: HTMLCanvasElement) {
  const t = document.createElement('canvas')
  t.width = 320
  t.height = 286
  const width = Math.min(canvas.width, canvas.height * 1.12)
  const height = width / 1.12
  t.getContext('2d')!.drawImage(
    canvas,
    (canvas.width - width) * 0.5,
    (canvas.height - height) * 0.33,
    width,
    height,
    0,
    0,
    320,
    286,
  )
  return t.toDataURL('image/jpeg', 0.86)
}
const appBase = import.meta.env.BASE_URL
const portraitDrag = Symbol('portrait drag')
const fixtureDrag = Symbol('fixture drag')
const cameraDrag = Symbol('rotate camera')

export default function App() {
  const ed = useEditor()
  const {
    edit: { base, rig, selected, tripodAngle },
    apply,
    history,
    select,
    setLight,
    setRig,
  } = ed
  const [saved, setSaved] = useState(readLibrary)
  const [filter, setFilter] = useState('All presets')
  const [search, setSearch] = useState('')
  const [library, setLibrary] = useState(false)
  const [scene, setScene] = useState(false)
  const sceneToggle = useRef<HTMLButtonElement>(null)
  const [modal, setModal] = useState<'save' | 'help' | 'presets' | 'actions' | null>(null)
  const [solo, setSolo] = useState<string | null>(null)
  // The inspector needs a light on load. The 3D view only needs a toolbar
  // after a deliberate selection, and that choice doesn't belong in undo.
  const [openPin, setOpenPin] = useState('')
  const [study, setStudy] = useState<Study | null>(null)
  const [neutral, setNeutral] = useState(false)
  const amount = useMonochrome(neutral)
  const [expanded, setExpanded] = useState<'studio' | 'portrait' | null>(null)
  function expand(view: typeof expanded) {
    if (!document.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setExpanded(view)
      return
    }
    // Let the browser composite the two layouts. Resizing a WebGL canvas
    // for every frame would reallocate its render targets throughout.
    document.startViewTransition(() => flushSync(() => setExpanded(view)))
  }
  const [fromTop, setFromTop] = useState(false)
  const [quality, setQuality] = useState(true)
  const [supportsTracing, setSupportsTracing] = useState(true)
  const [reference, setReference] = useState<{
    name: string
    src: string
    original?: Rig
  } | null>(null)
  const [split, setSplit] = useState(50)
  const [state, setState] = useState<State>('loading')
  const [mobile, setMobile] = useState('Studio')
  const [stripOpen, setStripOpen] = useState(true)
  const drawerStart = useRef<{ x: number; y: number } | null>(null)
  const [pendingExport, queueExport] = useState(false)
  const [progress, setProgress] = useState(0)
  const [message, setMessage] = useState('')
  const nameInput = useRef<HTMLInputElement>(null)
  const [storageError, setStorageError] = useState(false)
  const editingLights = useMemo(
    () => (study ? studyLights(study) : activeLights(rig.lights, solo, null)),
    [rig.lights, solo, study],
  )
  const visibleRig = useMemo(() => ({ ...rig, lights: editingLights }), [rig, editingLights])
  const displayLights = useStudyFade(editingLights, study, base)
  // Only the control swatches change. Both cameras keep the same light
  // transport and display Monochrome after developing the colour image.
  const swatches = useMemo(
    () => (amount ? neutralLights(editingLights, amount) : editingLights),
    [editingLights, amount],
  )
  // The slider carries the studio viewer along with the portrait camera.
  // Keep the user's orbit, tilt and zoom and turn everything in the set
  // together. A physical tripod drag changes both bearings equally.
  const relativeTurn = shotAngle(rig)
  const studioTurn = studioAngle(ed.edit)
  const placedLights = useMemo(() => worldLights(displayLights, studioTurn), [displayLights, studioTurn])
  const stageRig = useMemo(
    () =>
      worldRig(
        { ...rig, sceneTurn: studioTurn, cameraAngle: tripodAngle, monochrome: amount },
        placedLights,
      ),
    [rig, studioTurn, tripodAngle, placedLights, amount],
  )
  const inspected = study ? study.lights[study.index].id : selected
  const focus = study ? inspected : openPin === inspected ? openPin : ''
  const comparingOriginal = useRef<false | 'preview' | 'trace'>(false)
  const shotLights = useMemo(
    () => (tripodAngle ? worldLights(displayLights, relativeTurn) : placedLights),
    [displayLights, placedLights, relativeTurn, tripodAngle],
  )
  const shot = useMemo(
    () => (tripodAngle ? shotRig({ ...rig, monochrome: amount }, shotLights) : stageRig),
    [rig, stageRig, shotLights, tripodAngle, amount],
  )
  const renderRig = reference?.original ?? shot
  const result = useRef<HTMLCanvasElement>(null),
    setView = useRef<HTMLCanvasElement>(null)
  const studioBasis = useRef<HTMLSpanElement>(null)
  const pins = useRef<HTMLDivElement>(null),
    studio = useRef<Studio | null>(null),
    portrait = useRef<Portrait | null>(null)
  const [gesture] = useState(createPortraitGesture)
  const endScrub = useRef<(() => void) | undefined>(undefined)
  const toastTimer = useRef(0)
  function toast(msg: string) {
    clearTimeout(toastTimer.current)
    setMessage(msg)
    toastTimer.current = window.setTimeout(() => setMessage(''), 2400)
  }
  function stop() {
    setOpenPin('')
    setStudy(null)
    setSolo(null)
  }
  function finishStudy(applyEdits = false) {
    if (study && applyEdits) setRig({ lights: keepStudy(rig, study) })
    stop()
  }
  function learn() {
    setScene(false)
    if (study) {
      finishStudy()
      return
    }
    setExpanded(null)
    setOpenPin('')
    setSolo(null)
    setMobile('Studio')
    setStudy(beginStudy(rig))
  }
  function go(p: Preset) {
    setScene(false)
    stop()
    apply(p)
    setLibrary(p.category === 'Saved')
    if (p.category !== filter) setFilter('All presets')
    setModal(null)
    if (scene) setMobile('Studio')
  }
  function navigate(back: boolean) {
    if (study) return
    stop()
    history(back)
  }
  function add(type: Fixture, duplicate?: Lamp) {
    let n = rig.lights.length + 1
    while (rig.lights.some((l) => l.name.endsWith(' ' + n))) n++
    const source =
      rig.lights.find((l) => l.id === selected && !passive(l.type) && l.aim !== 'Backdrop') ??
      rig.lights.find((l) => !passive(l.type) && l.aim === 'Face') ??
      rig.lights.find((l) => !passive(l.type))!
    const lamp = passive(type) ? modifier(type, n, source) : newLamp(type, n)
    if (!rig.lights.length) {
      lamp.name = 'Key'
      lamp.azimuth = -45
      lamp.power = 92
    }
    if (duplicate)
      Object.assign(lamp, duplicate, {
        id: lamp.id,
        name: lamp.name,
        azimuth: wrap(duplicate.azimuth + 32),
      })
    const placed = placeLamp(lamp, rig.lights, studioTurn, tripodAngle)
    stop()
    setRig({ lights: [...rig.lights, placed] }, '', lamp.id)
  }
  function selectLight(id: string) {
    setScene(false)
    if (study) {
      setMobile('Studio')
      setStudy((s) => {
        if (!s || s.lights[s.index].id === id) return s
        const index = s.lights.findIndex((l) => l.id === id)
        return index < 0 ? s : { ...s, mode: 'build', index }
      })
      return
    }
    const lamp = rig.lights.find((l) => l.id === id)
    if (!lamp) return
    setOpenPin(id)
    select(id)
    // Like the inspector, audition the chosen light and keep modifiers
    // attached to the current solo source.
    if (solo && !passive(lamp.type)) setSolo(id)
  }
  const selectInStudio = useEffectEvent(selectLight)
  const toggleInStudio = useEffectEvent((id: string) => {
    const lamp = rig.lights.find((l) => l.id === id)
    if (study || !lamp) return
    setSolo(null)
    setLight(id, { on: !lamp.on })
  })
  const moveInStudio = useEffectEvent((id: string, patch: Partial<Lamp>, pointer = false) => {
    patch = localEdit(patch, studioTurn)
    if (!study) {
      setLight(id, patch, pointer ? fixtureDrag : 'nudge')
      return
    }
    setStudy((s) => {
      if (!s) return s
      const index = s.lights.findIndex((l) => l.id === id)
      return index < 0 ? s : changeStudy({ ...s, index }, patch)
    })
  })
  useLayoutEffect(() => {
    try {
      portrait.current = new Portrait(result.current!, shot, (next) => {
        if (
          comparingOriginal.current &&
          (next === 'ready' || (next === 'live' && comparingOriginal.current === 'preview'))
        ) {
          const src = result.current!.toDataURL('image/jpeg', 0.98)
          comparingOriginal.current = false
          setReference((prev) => (prev?.original ? { name: prev.name, src } : prev))
        }
        setState(next)
      })
      setSupportsTracing(portrait.current.supportsTracing)
      if (!portrait.current.supportsTracing) setQuality(false)
      studio.current = new Studio(setView.current!, pins.current!, {
        basis: studioBasis.current!,
        select: selectInStudio,
        dismiss: () => setOpenPin(''),
        isolate: setSolo,
        toggle: toggleInStudio,
        move: moveInStudio,
        camera: (angle) => ed.moveTripod(angle, fixtureDrag),
        leaveTop: () => setFromTop(false),
        release: () => ed.finish(fixtureDrag),
      })
    } catch (e) {
      console.error(e)
      setState('error')
    }
    return () => {
      portrait.current?.dispose()
      studio.current?.dispose()
      clearTimeout(toastTimer.current)
    }
  }, [])
  useLayoutEffect(() => {
    comparingOriginal.current = reference?.original
      ? quality && renderRig.lights.some((l) => l.on && !passive(l.type) && l.power > 0)
        ? 'trace'
        : 'preview'
      : false
    portrait.current?.update(renderRig, quality)
  }, [renderRig, quality, reference?.original])
  // The tripod screen follows the portrait zoom, even during a gesture.
  useLayoutEffect(() => {
    studio.current?.update(stageRig, focus, !!study, solo, rig.lights, base.lights)
  }, [
    base.lights,
    rig.lights,
    stageRig.monochrome,
    stageRig.lights,
    stageRig.sweep,
    stageRig.turn,
    stageRig.sceneTurn,
    stageRig.cameraAngle,
    stageRig.exposure,
    stageRig.zoom,
    focus,
    !!study,
    solo,
  ])
  function finishPortrait(pointer?: { pointerId: number }) {
    if (!pointer) endScrub.current?.()
    if (gesture.end(pointer?.pointerId)) ed.finish(portraitDrag)
  }
  function closeScene() {
    setScene(false)
    sceneToggle.current?.focus({ preventScroll: true })
  }
  const keydown = useEffectEvent((e: KeyboardEvent) => {
    if (
      modal ||
      document.querySelector('dialog[open], .fixture-picker:popover-open') ||
      (e.target instanceof HTMLInputElement && e.target.type !== 'range')
    )
      return
    const plain =
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey &&
      !e.shiftKey &&
      !e.isComposing &&
      !e.defaultPrevented &&
      !(
        e.target instanceof HTMLElement &&
        (e.target.isContentEditable || e.target.closest('textarea, select, [role="textbox"]'))
      )
    if (
      plain &&
      (e.key === 'ArrowUp' || e.key === 'ArrowDown') &&
      !study &&
      !gesture.active &&
      !(
        e.target instanceof Element &&
        e.target.closest('input, [role="slider"], [role="spinbutton"], .markers')
      )
    ) {
      e.preventDefault()
      const next = sceneChoices[adjacentPreset(base.id, e.key === 'ArrowDown' ? 1 : -1)]
      if (next.id !== base.id) go(next)
      return
    }
    if (plain && !e.repeat && e.key.toLowerCase() === 'r') {
      e.preventDefault()
      resetScene()
      return
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault()
      finishPortrait()
      navigate(!e.shiftKey)
    }
    if (e.key === 'Escape') {
      setOpenPin('')
      if (gesture.active) finishPortrait()
      else if (scene) closeScene()
      else if (reference) setReference(null)
      else if (study) finishStudy()
      else if (expanded) expand(null)
      else stop()
    }
  })
  useEffect(() => {
    const cancel = () => finishPortrait()
    window.addEventListener('keydown', keydown)
    window.addEventListener('blur', cancel)
    return () => {
      endScrub.current?.()
      window.removeEventListener('keydown', keydown)
      window.removeEventListener('blur', cancel)
    }
  }, [])
  const wheelZoom = useRef(rig.zoom)
  useLayoutEffect(() => {
    wheelZoom.current = rig.zoom
  }, [rig.zoom])
  useEffect(() => {
    if (reference) return
    const el = result.current!
    function scroll(e: WheelEvent) {
      e.preventDefault()
      if (gesture.active) return
      const delta = e.deltaMode ? e.deltaY * 18 : e.deltaY
      const zoom = clamp(wheelZoom.current * Math.exp(-delta * 0.0019), 65, 190)
      if (zoom === wheelZoom.current) return
      wheelZoom.current = zoom
      setRig({ zoom }, 'zoom')
    }
    el.addEventListener('wheel', scroll, { passive: false })
    return () => el.removeEventListener('wheel', scroll)
  }, [!!reference])
  const visible =
    modal === 'presets'
      ? (library ? saved : sceneChoices).filter(
          (p) =>
            (library || filter === 'All presets' || p.category === filter) &&
            p.name.toLowerCase().includes(search.trim().toLowerCase()),
        )
      : []
  function showView(top: boolean, restore = false) {
    studio.current?.home(top, restore)
    setFromTop(top)
  }
  const dark = !editingLights.some((l) => l.on && !passive(l.type) && l.power > 0)
  const canCapture =
    state !== 'loading' &&
    state !== 'error' &&
    !reference?.original &&
    displayLights === editingLights &&
    amount === Number(neutral)
  function openPresets() {
    setSearch('')
    setModal('presets')
  }
  function neutralButton() {
    return (
      <button
        className="neutral"
        aria-pressed={neutral}
        aria-label="Monochrome"
        data-hint={neutral ? 'Restore colours' : 'Remove colour and keep brightness'}
        onClick={() => setNeutral((value) => !value)}
      >
        <Contrast size={16} />
        <span className="full-name">Monochrome</span>
        <span className="short-name">Mono</span>
      </button>
    )
  }
  function save() {
    const name = nameInput.current?.value.trim()
    if (!name) return
    // A single colour thumbnail supports both display modes. This also
    // keeps saved looks independent of past monochrome grading choices.
    const thumb = neutral
      ? portrait.current!.capturePreview(shotRig(visibleRig), thumbnail)
      : thumbnail(result.current!)
    const p: Preset = {
      ...base,
      ...visibleRig,
      id: crypto.randomUUID(),
      name,
      category: 'Saved',
      thumb,
      neutralThumb: undefined,
      tip: 'Your saved setup. Click a light to isolate it, or drag to move it.',
    }
    const next = [p, ...saved]
    try {
      localStorage.setItem(shelf, JSON.stringify(next))
    } catch {
      setStorageError(true)
      return
    }
    setSaved(next)
    go(p)
    toast('Preset saved on this device')
  }
  function remove(id: string) {
    const filtered = saved.filter((p) => p.id !== id)
    try {
      localStorage.setItem(shelf, JSON.stringify(filtered))
    } catch {
      toast('Unable to access saved presets')
      return
    }
    setSaved(filtered)
    toast('Saved preset removed')
  }
  // A pinned frame survives preset changes. For edited looks, use the
  // same renderer to make a matched original behind an opaque still.
  function compare(pin = false) {
    setModal(null)
    if (reference) {
      setReference(null)
      return
    }
    setSplit(50)
    const original = shotRig(applyLighting(base, rig))
    const changed =
      !!study ||
      !!solo ||
      rig.lights !== base.lights ||
      rig.exposure !== base.exposure ||
      rig.sweep !== base.sweep
    const matched = changed && !pin
    setReference({
      name: base.name + (neutral ? ' · Mono' : ''),
      src: result.current!.toDataURL('image/jpeg', 0.98),
      original: matched ? (neutral ? neutralRig(original) : original) : undefined,
    })
    if (!matched) toast('View pinned. Change a light or choose a preset.')
  }
  useEffect(() => {
    setReference(null)
  }, [rig.zoom, rig.turn, rig.sceneTurn, rig.cameraAngle, expanded])
  useEffect(() => {
    const canvas = result.current!
    let width = canvas.clientWidth,
      height = canvas.clientHeight
    const observer = new ResizeObserver(() => {
      if (width !== canvas.clientWidth || height !== canvas.clientHeight) setReference(null)
      width = canvas.clientWidth
      height = canvas.clientHeight
    })
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [])
  function exportImage(pathTrace = false) {
    if (pendingExport) {
      portrait.current?.cancelExport()
      queueExport(false)
      toast('Export cancelled')
      return
    }
    if (pathTrace && quality && !dark && !portrait.current?.exportReady) {
      setProgress(0)
      portrait.current?.prepareExport(setProgress)
      queueExport(true)
      toast('Rendering 48 samples. Editing the scene cancels this export.')
      return
    }
    download(pathTrace)
  }
  useEffect(() => {
    if (!pendingExport) return
    if (state === 'ready' && portrait.current?.exportReady) {
      queueExport(false)
      download(true)
    } else if (!quality || dark || state === 'loading' || state === 'error' || state === 'live') {
      portrait.current?.cancelExport()
      queueExport(false)
      toast('Export cancelled')
    }
  }, [pendingExport, state, dark, quality])
  useEffect(() => {
    // A queued download should always match the requested lighting and framing.
    if (pendingExport) {
      portrait.current?.cancelExport()
      queueExport(false)
      toast('Export cancelled')
    }
  }, [stageRig, expanded])
  function download(pathTrace: boolean) {
    portrait.current!.capturePNG(pathTrace, (blob) => {
      if (!blob) {
        toast('Image export failed')
        return
      }
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = 'Lumen - ' + base.name + '.png'
      a.click()
      window.setTimeout(() => URL.revokeObjectURL(a.href), 5000)
      toast('PNG exported')
    })
  }
  function resetScene() {
    finishPortrait()
    stop()
    setModal(null)
    setReference(null)
    setNeutral(false)
    ed.reset()
  }
  const rotation = (
    <SceneRotation
      value={Math.round(rig.cameraAngle ?? 0)}
      update={(angle, dragging) => setRig({ cameraAngle: angle }, dragging ? cameraDrag : 'cameraAngle')}
      finish={() => ed.finish(cameraDrag)}
      reset={() => {
        if (rig.sceneTurn || rig.cameraAngle || tripodAngle)
          ed.resetFrame({ sceneTurn: 0, cameraAngle: 0 })
        showView(false)
      }}
      resetScene={resetScene}
    />
  )
  return (
    <div
      className={'workspace ' + (expanded ? 'expand-' + expanded : '')}
      data-mobile={mobile}
      data-strip={stripOpen ? 'open' : 'closed'}
      data-lesson={study && !scene ? '' : undefined}
    >
      <svg width="0" height="0" aria-hidden="true" style={{ position: 'absolute' }}>
        <defs>
          <filter id="display-luminance" colorInterpolationFilters="linearRGB">
            <feColorMatrix
              type="matrix"
              values=".2126 .7152 .0722 0 0
                      .2126 .7152 .0722 0 0
                      .2126 .7152 .0722 0 0
                      0 0 0 1 0"
            />
          </filter>
        </defs>
      </svg>
      <main
        onTouchStart={(e) => {
          const touch = e.touches[0]
          drawerStart.current =
            e.touches.length === 1 &&
            e.target instanceof Element &&
            e.target.closest('.mobile-tabs, .reel')
              ? { x: touch.clientX, y: touch.clientY }
              : null
        }}
        onTouchEnd={(e) => {
          const start = drawerStart.current
          if (!start) return
          drawerStart.current = null
          const touch = e.changedTouches[0]
          const dy = touch.clientY - start.y
          if (Math.abs(dy) > Math.max(24, Math.abs(touch.clientX - start.x) * 1.5)) setStripOpen(dy < 0)
        }}
        onTouchCancel={() => {
          drawerStart.current = null
        }}
      >
        <section className="portrait" id="portrait-pane" aria-label="Portrait">
          <div className="camera" data-render={state}>
            <canvas
              ref={result}
              aria-label="Interactive 3D render of David"
              onDoubleClick={() => {
                if (gesture.canDoubleClick) setRig({ zoom: rig.zoom >= 150 ? 100 : 170 })
              }}
              onPointerDown={(e) => {
                if (e.button !== 0 || !gesture.start(e, rig)) return
                setOpenPin('')
                if (e.pointerType === 'mouse') {
                  const p = {
                    pointerId: e.pointerId,
                    pointerType: e.pointerType,
                    clientX: e.clientX,
                    clientY: e.clientY,
                  }
                  endScrub.current = beginScrub(
                    e.currentTarget,
                    e.nativeEvent,
                    (dx) => {
                      p.clientX += dx
                      const change = gesture.move(p)
                      if (change) setRig(change, portraitDrag)
                    },
                    () => {
                      endScrub.current = undefined
                      finishPortrait(p)
                    },
                  )
                  return
                }
                e.currentTarget.setPointerCapture(e.pointerId)
              }}
              onPointerMove={(e) => {
                if (endScrub.current) return
                const change = gesture.move(e)
                if (change) setRig(change, portraitDrag)
              }}
              onPointerUp={finishPortrait}
              onPointerCancel={finishPortrait}
              onLostPointerCapture={finishPortrait}
            />
            {reference && (
              <div className="compare">
                <img
                  alt={'Reference · ' + reference.name}
                  src={reference.src}
                  style={{ clipPath: 'inset(0 ' + (reference.original ? 0 : 100 - split) + '% 0 0)' }}
                />
                {reference.original ? (
                  <span className="label-a">Rendering original…</span>
                ) : (
                  <>
                    <span className="label-a">Before · {reference.name}</span>
                    <span className="label-b">
                      After ·{' '}
                      {study
                        ? study.lights[study.index].name
                        : solo
                          ? rig.lights.find((l) => l.id === solo)?.name
                          : base.name}
                      {neutral ? ' · Mono' : ''}
                    </span>
                    <div className="divider" style={{ left: split + '%' }}>
                      <ChevronsLeftRight size={18} />
                    </div>
                    <input
                      type="range"
                      className="wipe"
                      aria-label="Before and after"
                      value={split}
                      min={0}
                      max={100}
                      onChange={(e) => setSplit(e.target.valueAsNumber)}
                    />
                  </>
                )}
              </div>
            )}
            {state === 'loading' && (
              <div className="loader">
                <img src={appBase + 'lumen.svg'} alt="" />
                Loading David…
              </div>
            )}
            {state === 'error' && (
              <div className="loader">
                Unable to load the 3D studio. Check WebGL 2 and reload.
                <button className="btn" onClick={() => location.reload()}>
                  Reload
                </button>
              </div>
            )}
            <div className="viewer-heading">
              <div className="glass preset-bar">
                <button
                  className="current-look"
                  aria-label="Browse presets"
                  aria-haspopup="dialog"
                  aria-keyshortcuts="ArrowUp ArrowDown"
                  data-hint="Browse presets · ↑ ↓ to switch"
                  onClick={openPresets}
                >
                  <span>{base.name}</span>
                  <ChevronDown size={14} />
                </button>
                {neutralButton()}
              </div>
              <div className="glass tools viewer-tools">
                <button
                  className="learn"
                  data-hint={study ? 'Exit lesson' : 'Learn this setup'}
                  aria-label={study ? 'Exit lesson' : 'Learn'}
                  disabled={!rig.lights.length}
                  aria-pressed={!!study}
                  onClick={learn}
                >
                  <BookOpen size={16} />
                  <span>
                    {study ? (
                      <>
                        Exit<span> lesson</span>
                      </>
                    ) : (
                      'Learn'
                    )}
                  </span>
                </button>
                <span className="hairline" />
                <button
                  className="icon"
                  disabled={!reference && (!canCapture || pendingExport)}
                  aria-label={reference ? 'End comparison' : 'Compare lighting'}
                  data-hint={reference ? 'End comparison' : 'Compare lighting'}
                  aria-pressed={!!reference}
                  onClick={() => compare()}
                >
                  <SquareSplitHorizontal />
                </button>
                <button
                  className="icon"
                  disabled={!canCapture || (quality && !dark && state === 'live')}
                  aria-label={pendingExport ? 'Cancel export' : 'Export PNG'}
                  data-hint={pendingExport ? 'Cancel export' : 'Export PNG'}
                  onClick={() => exportImage()}
                >
                  {pendingExport ? <X /> : <Download />}
                </button>
                <button
                  className="icon"
                  aria-label="More actions"
                  data-hint="Save, undo and more"
                  onClick={() => setModal('actions')}
                >
                  <MoreHorizontal />
                </button>
              </div>
            </div>
            <div className="camera-footer">
              {state === 'rendering' && (
                <span className="export-progress" role="status">
                  Rendering {progress}%
                </span>
              )}
              <div className="tools glass lens-tools">
                <button
                  className="scene-toggle"
                  ref={sceneToggle}
                  aria-label="Scene settings"
                  aria-expanded={scene}
                  aria-controls={scene ? 'scene-settings' : undefined}
                  data-hint={scene ? 'Close settings' : 'Exposure, backdrop and framing'}
                  onClick={() => {
                    if (scene) closeScene()
                    else {
                      setMobile('Lights')
                      setScene(true)
                    }
                  }}
                >
                  <SlidersHorizontal size={15} />
                  <span>Scene</span>
                </button>
                <span className="hairline" />
                {!reference && (
                  <>
                    {' '}
                    <div className="zoom">
                      <button
                        title="Zoom out"
                        aria-label="Zoom out"
                        disabled={rig.zoom <= 65}
                        onClick={() => setRig({ zoom: Math.max(rig.zoom - 10, 65) })}
                      >
                        <Minus />
                      </button>
                      <button
                        title="Reset zoom"
                        aria-label="Reset zoom"
                        onClick={() => setRig({ zoom: 100 })}
                      >
                        {Math.round(rig.zoom)}%
                      </button>
                      <button
                        title="Zoom in"
                        aria-label="Zoom in"
                        disabled={rig.zoom >= 190}
                        onClick={() => setRig({ zoom: Math.min(rig.zoom + 10, 190) })}
                      >
                        <Plus />
                      </button>
                    </div>
                    <span className="hairline" />
                  </>
                )}
                <button
                  className="icon"
                  aria-label={expanded === 'portrait' ? 'Exit full view' : 'Expand camera'}
                  data-hint={expanded === 'portrait' ? 'Exit full view' : 'Expand camera'}
                  onClick={() => expand(expanded === 'portrait' ? null : 'portrait')}
                >
                  {expanded === 'portrait' ? <Minimize2 /> : <Maximize2 />}
                </button>
              </div>
            </div>
          </div>
          {!expanded && <PresetRail selected={base.id} amount={amount} choose={go} />}
          {!rig.lights.length && !reference && canCapture && (
            <div className="empty-portrait">
              <AddLight first add={add} />
            </div>
          )}
        </section>
        <PaneDivider onDrag={(active) => portrait.current?.setResizing(active)} />
        <span ref={studioBasis} className="studio-basis" aria-hidden="true" />
        <div className="mobile-tabs">
          <button
            className="strip-toggle"
            aria-expanded={stripOpen}
            aria-controls="preset-strip"
            onClick={() => setStripOpen(!stripOpen)}
          >
            <GalleryHorizontal size={16} />
            Presets
            <ChevronDown size={14} />
          </button>
          <div className="panel-switch" role="group" aria-label="Studio panel">
            {['Studio', 'Lights'].map((s) => (
              <button
                key={s}
                aria-pressed={mobile === s}
                onClick={() => {
                  if (s === 'Studio') setScene(false)
                  setMobile(s)
                }}
              >
                {s === 'Studio' ? <Box /> : scene ? <SlidersHorizontal /> : <Sun />}
                {s === 'Lights' ? (scene ? 'Scene' : study ? 'Lesson' : s) : s}
              </button>
            ))}
          </div>
        </div>
        <section className="sidebar" aria-label="Studio controls">
          <div className="studio-area">
            <div className="panel-heading">
              <div className="view-title">
                <div className="glass view-switch" role="group" aria-label="Studio angle">
                  <button
                    aria-pressed={!fromTop}
                    onClick={() => showView(false, true)}
                    title="Perspective view"
                  >
                    <Box size={14} />
                    3D
                  </button>
                  <button aria-pressed={fromTop} onClick={() => showView(true)} title="View from above">
                    Top
                  </button>
                </div>
              </div>
              <div className="tools">
                <button
                  className="icon"
                  aria-label="Reset studio view"
                  title="Reset studio view"
                  onClick={() => showView(false)}
                >
                  <House />
                </button>
                <button
                  className="icon"
                  aria-label={expanded ? 'Exit full view' : 'Expand studio'}
                  title={expanded ? 'Return to split view' : 'Expand studio'}
                  onClick={() => {
                    setScene(false)
                    expand(expanded ? null : 'studio')
                  }}
                >
                  {expanded === 'studio' ? <Minimize2 /> : <Maximize2 />}
                </button>
              </div>
            </div>
            <div className="studio-box">
              <canvas
                ref={setView}
                aria-label="Orbit the studio and drag lights or the portrait camera"
              />
              <div ref={pins} className="markers" />
              <div className="studio-hint" />
              {study && <LessonNote study={study} base={base} />}
            </div>
            {rotation}
          </div>
          {scene ? (
            <SceneSettings
              rig={amount ? { ...rig, sweep: neutralColour(rig.sweep, amount) } : rig}
              rotation={rotation}
              update={(values, key) => {
                if (values.sweep) setNeutral(false)
                setRig(values, key)
              }}
              reset={resetScene}
              close={closeScene}
            />
          ) : study ? (
            <Lesson study={study} base={base} original={rig} update={setStudy} close={finishStudy} />
          ) : (
            <Lights
              key={base.id}
              editor={ed}
              selectLight={selectLight}
              solo={solo}
              setSolo={setSolo}
              active={swatches}
              add={add}
              neutral={neutral}
              enableColour={() => setNeutral(false)}
            />
          )}
        </section>
      </main>
      {modal === 'actions' && (
        <Dialog name="Studio" close={() => setModal(null)}>
          <div className="light-picker">
            <button
              disabled={!canCapture || pendingExport}
              onClick={() => {
                setStorageError(false)
                setModal('save')
              }}
            >
              <Bookmark size={17} />
              Save preset
            </button>
            {supportsTracing && (
              <button
                aria-pressed={quality}
                disabled={pendingExport}
                onClick={() => setQuality(!quality)}
                title="Turn off for a faster, lower-resolution preview"
              >
                <Sun size={17} /> HD lighting <small>{quality ? 'On' : 'Off'}</small>
              </button>
            )}
            {supportsTracing && (
              <button
                disabled={!canCapture || pendingExport || !quality || dark || state !== 'ready'}
                title={
                  quality
                    ? 'Render a full-resolution still with two diffuse bounces'
                    : 'Enable HD lighting first'
                }
                onClick={() => {
                  setModal(null)
                  exportImage(true)
                }}
              >
                <Download size={17} />
                <span>Path-traced PNG</span>
                <small>48 samples</small>
              </button>
            )}
            <button disabled={!canCapture || pendingExport} onClick={() => compare(true)}>
              <SquareSplitHorizontal size={17} />
              {reference ? 'End comparison' : 'Pin current view'}
            </button>
            <button
              className="mobile-history"
              disabled={!!study || !ed.canUndo}
              onClick={() => {
                navigate(true)
                setModal(null)
              }}
            >
              <Undo2 size={17} />
              Undo
            </button>
            <button
              className="mobile-history"
              disabled={!!study || !ed.canRedo}
              onClick={() => {
                navigate(false)
                setModal(null)
              }}
            >
              <Redo2 size={17} />
              Redo
            </button>
            <button onClick={resetScene} aria-keyshortcuts="R" title="Reset scene (R)">
              <RotateCcw size={17} />
              Reset scene
            </button>
            <button
              onClick={() => {
                ed.resetFrame({
                  zoom: base.zoom,
                  turn: base.turn,
                  sceneTurn: base.sceneTurn ?? 0,
                  cameraAngle: base.cameraAngle ?? 0,
                })
                setModal(null)
              }}
            >
              <Camera size={17} />
              {base.category === 'Saved' ? 'Restore saved framing' : 'Reset framing and rotation'}
            </button>
            <button onClick={() => setModal('help')}>
              <CircleHelp size={17} />
              Studio guide
            </button>
          </div>
        </Dialog>
      )}
      {modal === 'presets' && (
        <Dialog name="Presets" close={() => setModal(null)}>
          <div className="gallery">
            <div className="browse-tools">
              <label>
                <Search size={16} />
                <input
                  aria-label="Search presets"
                  placeholder="Search"
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </label>
              {neutralButton()}
              <button
                aria-pressed={library}
                onClick={() => {
                  setLibrary(!library)
                  setSearch('')
                }}
              >
                <Bookmark size={15} fill={library ? 'currentColor' : 'none'} />
                Saved
              </button>
            </div>
            <div className="categories">
              {categories.map((c) => (
                <button
                  key={c}
                  aria-pressed={!library && filter === c}
                  onClick={() => {
                    setFilter(c)
                    setLibrary(false)
                    setSearch('')
                  }}
                >
                  {c}
                </button>
              ))}
            </div>
            <div
              className="cards"
              data-monochrome={amount === 1}
              style={{ '--mono': amount } as CSSProperties}
            >
              {visible.map((p) => (
                <div className="card-wrap" key={p.id}>
                  <button
                    className="preset"
                    onClick={() => go(p)}
                    aria-pressed={p.id === base.id}
                    title={p.name}
                  >
                    <div className="preview">
                      <PresetPreview preset={p} />
                      {p.id === base.id && (
                        <i>
                          <Check size={12} strokeWidth={3} />
                        </i>
                      )}
                    </div>
                    <span>{p.name}</span>
                  </button>
                  {library && (
                    <button
                      className="remove icon"
                      title="Remove saved preset"
                      aria-label={'Remove ' + p.name}
                      onClick={() => {
                        if (window.confirm('Remove “' + p.name + '” from saved presets?')) remove(p.id)
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              ))}
              {!visible.length && (
                <div className="empty">
                  <Bookmark size={23} />
                  {search ? 'No matching presets' : 'Save your first preset to find it here.'}
                  <button
                    className="btn"
                    onClick={() => {
                      setSearch('')
                      setLibrary(false)
                      setFilter('All presets')
                    }}
                  >
                    All presets
                  </button>
                </div>
              )}
            </div>
          </div>
        </Dialog>
      )}
      {modal === 'save' && (
        <Dialog name="Save preset" close={() => setModal(null)}>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              save()
            }}
          >
            <label>
              Preset name
              <input
                autoFocus
                type="text"
                ref={nameInput}
                required
                pattern=".*\S.*"
                maxLength={40}
                defaultValue={base.name + ' copy'}
                onFocus={(e) => e.currentTarget.select()}
              />
            </label>
            <p>
              {storageError
                ? 'This browser could not save the preset. Check available storage.'
                : 'Stored locally with the original gel colours and current framing.'}
            </p>
            <div className="dialog-actions">
              <button type="button" className="btn" onClick={() => setModal(null)}>
                Cancel
              </button>
              <button className="btn primary" type="submit">
                Save preset
              </button>
            </div>
          </form>
        </Dialog>
      )}
      {modal === 'help' && (
        <Dialog name="Studio guide" close={() => setModal(null)}>
          <p className="preset-tip">
            <strong>{base.name}</strong> · {base.tip}
          </p>
          <div className="guide">
            <div>
              <Camera />
              <p>
                <b>Frame the portrait</b>Drag David to turn him. The camera follows his face. At the
                screen edge, keep holding and scroll to continue turning. Release and scroll or pinch to
                zoom. Double-click to toggle a close-up. Switching presets keeps this framing. Open the …
                menu to reset it.
              </p>
            </div>
            <div>
              <Orbit />
              <p>
                <b>Explore the set</b>Use ↑ and ↓ to switch presets. On phones, swipe across the
                thumbnails below the portrait. Tap Presets to hide or show them. Drag the floor to orbit.
                Scroll vertically or pinch to zoom. Drag the floor in Top to tilt back into 3D. Use Scene
                → Set angle to turn the whole setup.
              </p>
            </div>
            <div>
              <Camera />
              <p>
                <b>Move the camera</b>Drag the tripod to move it around David. Use Rotate camera to
                follow the tripod as you turn. Drag past either end or scroll while holding to keep
                going. Click the label to reset the camera. Press R to restore the preset and keep your
                studio view. Use the house icon to reset that view.
              </p>
            </div>
            <div>
              <Move />
              <p>
                <b>Position a light</b>Drag a stand by its legs or inside its floor ring to reposition
                it. You can also drag the lamp or label. Drag the up/down arrow beside its name for
                height. Use Position for precise adjustments.
              </p>
            </div>
            <div>
              <Mouse />
              <p>
                <b>See the difference</b>Select a light by name for power and isolate controls. Click the
                fixture to isolate it. Click it again or choose Show all in the light controls to restore
                the mix. The yellow focus icon shows which light is isolated.
              </p>
            </div>
            <div>
              <BookOpen />
              <p>
                <b>Learn a setup</b>Choose Learn to bring up one light at a time. Click Next at the
                bottom right or pick any numbered light. Close to discard changes or choose Keep edits at
                the end.
              </p>
            </div>
            <div>
              <Lightbulb />
              <p>
                <b>Shape the light</b>Add a reflector to return light to the shadows, or slide a black
                flag between a lamp and the face to block part of its beam.
              </p>
            </div>
            <div>
              <Contrast />
              <p>
                <b>Check light and shadow</b>Monochrome (Mono) removes colour from the finished image.
                Each area keeps its brightness. Switch it off to see the original colours.
              </p>
            </div>
            <div>
              <SquareSplitHorizontal />
              <p>
                <b>Compare two looks</b>Click the split icon to compare edits with the original preset.
                Choose Pin current view in the … menu to hold a frame while switching setups.
              </p>
            </div>
            <div>
              <Sun />
              <p>
                <b>Refine the render</b>Download saves the current render. For a longer render with two
                light bounces, choose Path-traced PNG in the … menu. Turn off HD lighting in the same
                menu for a faster, lower-resolution preview.
              </p>
            </div>
          </div>
          <p className="credit">
            Head of David ·{' '}
            <a href="https://open.smk.dk/en/artwork/image/KAS2232" target="_blank" rel="noreferrer">
              SMK Open
            </a>{' '}
            /{' '}
            <a href="https://modelsxi.com/head-of-david" target="_blank" rel="noreferrer">
              ModelsXi
            </a>
          </p>
        </Dialog>
      )}
      {message && (
        <div className="toast" role="status">
          {message}
        </div>
      )}
    </div>
  )
}
