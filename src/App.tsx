import { nativeOutput } from './output'
import { Vector3 } from 'three'
import { usePresets } from './usePresets'
import { LibraryStatus, SavedTools, SaveDialog } from './Library'
import { DraftRecovery } from './DraftRecovery'
import type { SavedPreset } from './presetStorage'
import { forgetPlacement, savedPlacement } from './modelPlacement'
import { fromFragment, setup } from './setup'
import { tr, language, setLanguage, lightName, presetName } from './i18n'
import { ModelEditor, ModelGizmo, type ModelTool } from './ModelEditor'
import { seatModel } from './scene/frameCamera'
import { workLightRig } from './scene/modelTransform'
import type { ImportedModel } from './scene/clay'
import { pendingLighting } from './scene/prepareLighting'
import { LanguagePicker } from './LanguagePicker'
import { ModelDialog, ReplaceModelButton } from './ModelDialog'
import { Export, ImportJSON, downloadFile } from './Export'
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
  Circle,
  Palette,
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
  Trash2,
  Undo2,
  X,
  GalleryHorizontal,
  Sun,
  Orbit,
  Move,
  Mouse,
  Globe,
  MoreHorizontal,
} from 'lucide-react'
import {
  activeLights,
  cameraDefaults,
  cameraLimits,
  defaultStage,
  defaultFrame,
  portraitAim,
  fittedModel,
  type ModelPose,
  scaledHeight,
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
import { AddLight, Dialog, Lights, SceneSettings, type SceneSection, SceneRotation } from './controls'

type State = 'loading' | 'live' | 'rendering' | 'ready' | 'error'
const appBase = import.meta.env.BASE_URL
const portraitDrag = Symbol('portrait drag')
const fixtureDrag = Symbol('fixture drag')
const cameraDrag = Symbol('rotate camera')

export default function App() {
  const [locale, selectLocale] = useState(language)
  useLayoutEffect(() => setLanguage(locale), [locale])
  const [incoming] = useState(() => {
    if (!location.hash.startsWith('#lumen=')) return
    try {
      return fromFragment(location.hash)
    } catch {
      return null
    }
  })
  const ed = useEditor(incoming ?? undefined)
  const {
    edit: { base, rig, selected, tripodAngle },
    apply,
    history,
    select,
    setLight,
    setRig,
  } = ed
  // Recovery follows the committed scene, never a partially placed model.
  const { base: storedBase, rig: storedRig } = ed.committed
  const baselines = useMemo(() => {
    const frames = [JSON.stringify(setup(storedBase))]
    if (storedBase.category === 'Saved')
      frames.push(JSON.stringify(setup(applyLighting(storedBase, defaultFrame))))
    return frames
  }, [storedBase])
  const edited = useMemo(
    () => !baselines.includes(JSON.stringify(setup(storedRig))),
    [baselines, storedRig],
  )
  const [acceptedModel, setAcceptedModel] = useState<ImportedModel>()
  const [replacement, setReplacement] = useState<{ subject: ImportedModel; keepTargets: boolean }>()
  const model = replacement?.subject ?? acceptedModel
  const [preparingLight, setPreparingLight] = useState(false)
  useEffect(() => {
    const pending = model && pendingLighting(model.geometry)
    setPreparingLight(!!pending)
    if (!pending) return
    let active = true
    void pending.then(() => {
      if (active) setPreparingLight(false)
    })
    return () => {
      active = false
    }
  }, [model])
  const [draft, setDraft] = useState<ModelPose>()
  const [tool, setTool] = useState<ModelTool>('translate')
  const [draftOriginal, setDraftOriginal] = useState(false)
  const [modelTab, setModelTab] = useState<SceneSection>('Edit model')
  const transforming = !!draft && modelTab === 'Edit model'
  const modelOriginal = draft ? draftOriginal : !!ed.edit.modelOriginal
  const modelPose = model ? (draft ?? ed.edit.modelPose ?? fittedModel) : undefined
  const subjectY = model && scaledHeight(model.subjectY, modelPose!.scale)
  const libraryStore = usePresets()
  const { saved, choices } = libraryStore
  const [renamePreset, setRenamePreset] = useState<SavedPreset>()
  const [preview, setPreview] = useState('')
  const [filter, setFilter] = useState('All presets')
  const [search, setSearch] = useState('')
  const [library, setLibrary] = useState(false)
  const [scene, setScene] = useState<boolean | 'camera'>(false)
  const [sceneTab, setSceneTab] = useState<SceneSection>('Scene')
  const section = draft ? modelTab : scene === 'camera' ? 'Camera' : sceneTab
  const showFocus = !!(scene || draft) && section === 'Focus point'
  const reticle = useRef<HTMLSpanElement>(null)
  const [picking, pick] = useState(false)
  const [pickingLamp, pickLamp] = useState('')
  const targeting = picking || !!pickingLamp
  const originalLights = useRef(new Map<string, Lamp>())
  const [cursor, setCursor] = useState([0.5, 0.5])
  const sceneToggle = useRef<HTMLButtonElement>(null)
  const [modal, setModal] = useState<
    'save' | 'help' | 'presets' | 'actions' | 'export' | 'model' | 'languages' | null
  >(null)
  useEffect(() => {
    if (!showFocus || modal) pick(false)
  }, [showFocus, modal])
  const [solo, setSolo] = useState<string | null>(null)
  // The inspector needs a light on load. The 3D view only needs a toolbar
  // after a deliberate selection, and that choice doesn't belong in undo.
  const [openPin, setOpenPin] = useState('')
  const [study, setStudy] = useState<Study | null>(null)
  useEffect(() => {
    if (
      scene ||
      draft ||
      modal ||
      study ||
      pickingLamp !== selected ||
      !rig.lights.some((l) => l.id === pickingLamp && !l.locked)
    )
      pickLamp('')
  }, [scene, draft, modal, study, pickingLamp, selected, rig.lights])
  const [neutral, setNeutral] = useState(false)
  const placementUI = useRef({ neutral, openPin, study, solo })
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
    preset: Preset
    mono: boolean
    src?: string
    original?: Rig
  } | null>(null)
  const [split, setSplit] = useState(50)
  // The first load can accept work. A later WebGL context loss must still
  // suspend tools until the renderer has restored its buffers.
  const [renderState, setRenderState] = useState<State | 'starting'>('starting')
  const starting = renderState === 'starting'
  const state = starting ? 'loading' : renderState
  const [mobile, setMobile] = useState('Studio')
  const [stripOpen, setStripOpen] = useState(true)
  const drawerStart = useRef<{ x: number; y: number } | null>(null)
  const [pendingExport, queueExport] = useState(false)
  const [progress, setProgress] = useState(0)
  const [message, setMessage] = useState('')
  const editingLights = useMemo(
    () => (study ? studyLights(study) : activeLights(rig.lights, solo, null)),
    [rig.lights, solo, study],
  )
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
  const displayRig = useMemo(
    () => (model ? { ...rig, subjectY, modelPose, modelOriginal } : rig),
    [rig, subjectY, modelPose, modelOriginal, model],
  )
  const relativeTurn = shotAngle(rig)
  const studioTurn = studioAngle(ed.edit)
  const placedLights = useMemo(
    () => worldLights(displayLights, studioTurn, subjectY, rig.stage),
    [displayLights, studioTurn, subjectY, rig.stage],
  )
  const stageRig = useMemo(
    () =>
      worldRig(
        { ...displayRig, sceneTurn: studioTurn, cameraAngle: tripodAngle, monochrome: amount },
        placedLights,
      ),
    [displayRig, studioTurn, tripodAngle, placedLights, amount],
  )
  const inspected = study ? study.lights[study.index].id : selected
  const focus = study ? inspected : openPin === inspected ? openPin : ''
  const comparingOriginal = useRef<false | 'preview' | 'trace'>(false)
  const shotLights = useMemo(
    () => (tripodAngle ? worldLights(displayLights, relativeTurn, subjectY, rig.stage) : placedLights),
    [displayLights, placedLights, relativeTurn, tripodAngle, subjectY, rig.stage],
  )
  const shot = useMemo(
    () => (tripodAngle ? shotRig({ ...displayRig, monochrome: amount }, shotLights) : stageRig),
    [displayRig, stageRig, shotLights, tripodAngle, amount],
  )
  const dark = !editingLights.some((l) => l.on && !passive(l.type) && l.power > 0)
  const workLight = !!draft && dark
  const renderRig = useMemo(
    () => reference?.original ?? (workLight ? workLightRig(shot) : shot),
    [reference?.original, workLight, shot],
  )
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
  function importSetup(p: Preset) {
    if (draft) finishModel(false)
    finishPortrait()
    stop()
    setScene(false)
    setModal(null)
    setReference(null)
    setNeutral(false)
    setLibrary(false)
    ed.importSetup(p)
    toast('Setup loaded')
  }
  const onLink = useEffectEvent(() => {
    if (!location.hash.startsWith('#lumen=')) return
    try {
      importSetup(fromFragment(location.hash))
    } catch {
      toast('Invalid setup')
    }
  })
  useEffect(() => {
    if (incoming === null) toast('Invalid setup')
    const load = () => onLink()
    window.addEventListener('hashchange', load)
    return () => window.removeEventListener('hashchange', load)
  }, [])
  function finishStudy(applyEdits = false) {
    if (study && applyEdits) setRig({ lights: keepStudy(rig, study) })
    stop()
  }
  function learn() {
    stopPicking()
    setScene(false)
    if (study) {
      finishStudy()
      return
    }
    setExpanded(null)
    setOpenPin('')
    setSolo(null)
    setMobile('Studio')
    setStudy(beginStudy(rig, base))
  }
  function go(p: Preset, mode: 'lighting' | 'setup' = 'lighting') {
    if (mode === 'lighting' && p.id === base.id) {
      setOpenPin('')
      stopPicking()
      setModal(null)
      return
    }
    setScene(false)
    stop()
    if (mode === 'setup') apply(p, { placement: model && savedPlacement(model, p.id) })
    else apply(p)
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
        locked: false,
      })
    const placed = placeLamp(lamp, rig.lights, studioTurn, tripodAngle, rig.camera)
    const defaults = originalLights.current
    defaults.set(placed.id, placed)
    if (defaults.size > 128) {
      const old = [...defaults.keys()].find(
        (id) => id !== placed.id && !rig.lights.some((l) => l.id === id),
      )
      if (old) defaults.delete(old)
    }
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
  function openCamera() {
    if (study || draft) return
    setOpenPin('')
    setMobile('Lights')
    setScene('camera')
    if (expanded === 'studio') setExpanded(null)
  }
  const selectCamera = useEffectEvent(openCamera)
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
    const dispose = () => {
      portrait.current?.dispose()
      studio.current?.dispose()
      portrait.current = null
      studio.current = null
      clearTimeout(toastTimer.current)
    }
    // Fast Refresh replays effects but keeps the model in React state. Its
    // textures belong to these renderers and are closed when they dispose.
    const release = () => {
      if (!import.meta.hot) return dispose()
      queueMicrotask(() => {
        if (!result.current) dispose()
      })
    }
    if (import.meta.hot && portrait.current) {
      if (model && studio.current) return release
      dispose()
    }
    try {
      portrait.current = new Portrait(result.current!, shot, (next) => {
        if (
          comparingOriginal.current &&
          (next === 'ready' || (next === 'live' && comparingOriginal.current === 'preview'))
        ) {
          const src = result.current!.toDataURL('image/jpeg', 0.98)
          comparingOriginal.current = false
          setReference((prev) => (prev?.original ? { preset: prev.preset, mono: prev.mono, src } : prev))
        }
        if (next === 'error') {
          setReference(null)
          setModal((open) => (open === 'model' ? null : open))
        }
        setRenderState(next)
      })
      setSupportsTracing(portrait.current.supportsTracing)
      if (!portrait.current.supportsTracing) setQuality(false)
      studio.current = new Studio(setView.current!, pins.current!, {
        basis: studioBasis.current!,
        select: selectInStudio,
        selectCamera,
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
      setRenderState('error')
    }
    return release
  }, [])
  useLayoutEffect(() => {
    comparingOriginal.current = reference?.original
      ? quality && renderRig.lights.some((l) => l.on && !passive(l.type) && l.power > 0)
        ? 'trace'
        : 'preview'
      : false
    portrait.current?.update(renderRig, quality)
  }, [renderRig, quality, reference?.original])
  useLayoutEffect(() => {
    const mark = reticle.current
    const camera = portrait.current?.camera
    if (!mark || !camera || targeting) return
    const project = () => {
      camera.updateMatrixWorld()
      const p = new Vector3(...portraitAim(renderRig)).project(camera)
      mark.hidden = p.z > 1 || p.z < -1
      mark.style.left = 50 + 50 * p.x + '%'
      mark.style.top = 50 - 50 * p.y + '%'
    }
    project()
    const observer = new ResizeObserver(project)
    observer.observe(result.current!)
    return () => observer.disconnect()
  }, [renderRig, state, showFocus, reference, draft, targeting])
  // The tripod screen follows the portrait zoom, even during a gesture.
  useLayoutEffect(() => {
    if (studio.current) studio.current.editingModel = !!draft
    studio.current?.update(stageRig, focus, !!study, solo, rig.lights, base.lights)
  }, [
    base.lights,
    rig.lights,
    stageRig.monochrome,
    stageRig.subjectY,
    stageRig.modelPose,
    stageRig.stage,
    stageRig.modelOriginal,
    !!draft,
    model,
    stageRig.lights,
    stageRig.sweep,
    stageRig.turn,
    stageRig.sceneTurn,
    stageRig.cameraAngle,
    stageRig.camera,
    stageRig.exposure,
    stageRig.zoom,
    locale,
    focus,
    !!study,
    solo,
  ])
  function finishPortrait(pointer?: { pointerId: number }) {
    if (!pointer) endScrub.current?.()
    if (gesture.end(pointer?.pointerId)) ed.finish(portraitDrag)
  }
  function stopPicking() {
    pick(false)
    pickLamp('')
  }
  useLayoutEffect(() => {
    if (!targeting) return
    const opener = document.activeElement
    const canvas = result.current!
    setCursor([0.5, 0.5])
    canvas.focus({ preventScroll: true })
    return () => {
      if (
        (document.activeElement === canvas || document.activeElement === document.body) &&
        opener instanceof HTMLElement
      )
        opener.focus({ preventScroll: true })
    }
  }, [targeting])
  function aimAt(x: number, y: number) {
    const point = portrait.current?.pickSubject(2 * x - 1, 1 - 2 * y)
    if (!point) return toast('Pick on model')
    if (pickingLamp) setLight(pickingLamp, { aim: 'Face', pick: point })
    else setRig({ stage: { ...(rig.stage ?? defaultStage), focus: point } })
    stopPicking()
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
    if (targeting && e.key === 'Escape') {
      stopPicking()
      return
    }
    if (draft) {
      if (!plain || e.repeat) return
      const key = e.key.toLowerCase()
      if (key === 'escape') finishModel(false)
      else if (key === 'enter' && !(e.target instanceof HTMLButtonElement)) finishModel(true)
      else if (key === 'w' || key === 'e' || key === 'r') {
        stopPicking()
        setModelTab('Edit model')
        setTool(key === 'w' ? 'translate' : key === 'e' ? 'rotate' : 'scale')
      } else return
      e.preventDefault()
      return
    }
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
      const next = choices[adjacentPreset(base.id, e.key === 'ArrowDown' ? 1 : -1, choices)]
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
    if (reference || transforming) return
    const el = result.current!
    function scroll(e: WheelEvent) {
      e.preventDefault()
      if (gesture.active) return
      const delta = e.deltaMode ? e.deltaY * 18 : e.deltaY
      const zoom = clamp(
        wheelZoom.current * Math.exp(-delta * 0.0019),
        cameraLimits.zoom.min,
        cameraLimits.zoom.max,
      )
      if (zoom === wheelZoom.current) return
      wheelZoom.current = zoom
      setRig({ zoom }, 'zoom')
    }
    el.addEventListener('wheel', scroll, { passive: false })
    return () => el.removeEventListener('wheel', scroll)
  }, [!!reference, transforming])
  const visible =
    modal === 'presets'
      ? (library ? saved : choices).filter(
          (p) =>
            (library || filter === 'All presets' || p.category === filter) &&
            [p.name, presetName(p)].some((name) =>
              name.toLocaleLowerCase(locale).includes(search.trim().toLocaleLowerCase(locale)),
            ),
        )
      : []
  function showView(top: boolean, restore = false) {
    studio.current?.home(top, restore)
    setFromTop(top)
  }
  const viewerReady =
    state !== 'loading' && state !== 'error' && !reference?.original && displayLights === editingLights
  const canUseTools = (starting || viewerReady) && !pendingExport
  const canCapture = viewerReady && !pendingExport && amount === Number(neutral)
  function openPresets() {
    setSearch('')
    setModal('presets')
  }
  function neutralButton() {
    return (
      <button
        className="neutral"
        aria-pressed={neutral}
        aria-label={tr('Monochrome')}
        data-hint={neutral ? tr('Restore colours') : tr('Remove colour and keep brightness')}
        onClick={() => setNeutral((value) => !value)}
      >
        <Contrast size={16} />
        <span className="full-name">{tr('Monochrome')}</span>
        <span className="short-name">{tr('Mono')}</span>
      </button>
    )
  }
  function openSave() {
    const viewer = portrait.current!
    const thumb =
      solo || study
        ? viewer.capturePreview(shotRig(displayRig), () => viewer.thumbnail())
        : viewer.thumbnail()
    setRenamePreset(undefined)
    setPreview(thumb)
    setModal('save')
  }
  function savedCard(p: SavedPreset, placementError: boolean) {
    if (renamePreset || base.id === p.id) ed.libraryChange(p.id, p)
    else if (!study) ed.markSaved(p)
    if (!renamePreset) {
      setStripOpen(true)
      setLibrary(true)
    }
    setModal(renamePreset ? 'presets' : null)
    setRenamePreset(undefined)
    setPreview('')
    toast(
      placementError
        ? 'This browser could not save the preset. Check available storage.'
        : 'Preset saved on this device',
    )
  }
  function remove(preset: Preset) {
    const p = saved.find((card) => card.id === preset.id)
    if (!p || preset.category !== 'Saved') return
    if (!window.confirm(tr('Remove “{0}” from saved presets?', p.name))) return
    try {
      if (modal === 'actions') setModal(null)
      libraryStore.remove(p)
      ed.libraryChange(p.id)
      try {
        forgetPlacement(p.id)
      } catch {
        /* Storage permission revoked. */
      }
      toast('Saved preset removed')
    } catch {
      toast('Unable to access saved presets')
    }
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
    const original = shotRig({ ...applyLighting(base, rig), subjectY, modelPose, modelOriginal })
    const changed =
      !!study ||
      !!solo ||
      rig.lights !== base.lights ||
      rig.exposure !== base.exposure ||
      rig.sweep !== base.sweep
    const matched = changed && !pin
    const before = matched ? (neutral ? neutralRig(original) : original) : undefined
    // Keep the exact lighting requested during startup. The first portrait
    // draw will capture it through the same path as an edited preset.
    if (starting) {
      setReference({ preset: base, mono: neutral, original: before ?? { ...shot, monochrome: neutral } })
      return
    }
    // A click during the fade should pin the chosen colour mode, not a partial mix.
    const snapshot = (canvas: HTMLCanvasElement) => canvas.toDataURL('image/jpeg', 0.98)
    setReference({
      preset: base,
      mono: neutral,
      src:
        amount === Number(neutral)
          ? snapshot(result.current!)
          : portrait.current!.capturePreview({ ...shot, monochrome: neutral }, snapshot),
      original: before,
    })
    if (!matched) toast('View pinned. Change a light or choose a preset.')
  }
  // Clear stale framing before the toolbar becomes interactive. A passive
  // mount effect can otherwise discard a click from the very first paint.
  useLayoutEffect(() => {
    setReference(null)
  }, [
    rig.zoom,
    rig.turn,
    rig.sceneTurn,
    rig.cameraAngle,
    rig.camera?.height,
    rig.camera?.distance,
    rig.camera?.tilt,
    rig.camera?.roll,
    rig.camera?.focalLength,
    modelPose,
    modelOriginal,
    rig.stage,
    expanded,
  ])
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
  const output = useRef(nativeOutput)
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
    portrait.current!.capturePNG(
      pathTrace,
      (blob) => {
        if (!blob) {
          toast('Image export failed')
          return
        }
        downloadFile(base.name + '.png', blob)
        toast('PNG exported')
      },
      output.current,
    )
  }
  function frameSubject() {
    const { aperture, shutter, iso } = rig.camera ?? cameraDefaults
    ed.resetFrame(
      {
        camera: { ...cameraDefaults, aperture, shutter, iso },
        cameraAngle: 0,
        zoom: 100,
        stage: rig.stage ? { ...rig.stage, focus: undefined } : undefined,
      },
      true,
    )
    setReference(null)
    setModal(null)
  }
  function editModel(
    pose: ModelPose,
    original = false,
    initialTool: ModelTool = 'translate',
    replacing?: { original: boolean; keepTargets: boolean },
  ) {
    finishPortrait()
    stopPicking()
    if (!draft) placementUI.current = { neutral, openPin, study, solo }
    ed.beginPlacement(replacing)
    setModelTab('Edit model')
    setModal(null)
    setReference(null)
    setOpenPin('')
    setTool(initialTool)
    setDraftOriginal(original)
    setDraft(pose)
  }
  function clearInitialTargets() {
    for (const [id, lamp] of originalLights.current)
      if (lamp.pick) originalLights.current.set(id, { ...lamp, pick: undefined })
  }
  function finishModel(accept: boolean) {
    finishPortrait()
    stopPicking()
    if (!accept) {
      setNeutral(placementUI.current.neutral)
      setOpenPin(placementUI.current.openPin)
      setStudy(placementUI.current.study)
      setSolo(placementUI.current.solo)
    }
    if (replacement) {
      if (accept) {
        portrait.current!.acceptReplacement()
        setAcceptedModel(replacement.subject)
        if (!replacement.keepTargets) clearInitialTargets()
      } else {
        portrait.current!.setSubject(acceptedModel?.geometry)
        studio.current!.setSubject(acceptedModel?.geometry)
      }
      setReplacement(undefined)
    }
    ed.finishPlacement(
      accept ? draft : undefined,
      draftOriginal,
      replacement && {
        original: replacement.subject.hasMaterials,
        keepTargets: replacement.keepTargets,
      },
    )
    setDraft(undefined)
  }
  function swapSubject(subject?: ImportedModel) {
    if (subject?.missing?.length)
      toast(
        tr('Select the model and its supporting files together.') +
          ' · ' +
          subject.missing.slice(0, 3).join(' · '),
      )
    else if (subject?.reduced) {
      const { triangles, vertices } = subject.reduced
      const faces = subject.geometry.index!.count / 3
      const [symbol, before, after] =
        triangles !== faces
          ? (['△', triangles, faces] as const)
          : (['●', vertices, subject.geometry.getAttribute('position').count] as const)
      toast(
        tr('Simplified') +
          ' · ' +
          symbol +
          ' ' +
          before.toLocaleString(language) +
          ' → ' +
          after.toLocaleString(language),
      )
    }
    const placement = subject && savedPlacement(subject, base.id)
    const keepTargets =
      !!subject && (!!placement || (!acceptedModel && !replacement && base.id === 'shared'))
    portrait.current!.setSubject(subject?.geometry, !!subject && !!acceptedModel)
    studio.current!.setSubject(subject?.geometry)
    // Until Set, the previous mesh and all editor history are still valid.
    if (subject) setReplacement({ subject, keepTargets })
    else {
      clearInitialTargets()
      ed.forgetModelPose()
      setAcceptedModel(undefined)
      setReplacement(undefined)
    }
    setReference(null)
    setModal(null)
    if (subject)
      editModel(
        placement?.pose ?? fittedModel,
        subject.hasMaterials && (placement?.original ?? true),
        'scale',
        { original: subject.hasMaterials, keepTargets },
      )
  }
  function resetScene() {
    finishPortrait()
    stop()
    setModal(null)
    setReference(null)
    setNeutral(false)
    stopPicking()
    ed.reset(!!model)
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
      className={'workspace ' + (expanded && !draft ? 'expand-' + expanded : '')}
      data-model-edit={draft ? '' : undefined}
      data-mobile={draft ? 'Lights' : mobile}
      data-strip={stripOpen ? 'open' : 'closed'}
      data-lesson={study && !scene && !draft ? '' : undefined}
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
        <section className="portrait" id="portrait-pane" aria-label={tr('Portrait')}>
          <div className="camera" data-render={state}>
            <canvas
              ref={result}
              className={targeting ? 'picking' : undefined}
              tabIndex={targeting ? 0 : undefined}
              aria-describedby={targeting ? 'pick-tip' : undefined}
              onKeyDown={(e) => {
                if (!targeting) return
                const delta = e.shiftKey ? 0.003 : 0.02
                const dx = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft')
                const dy = Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp')
                if (dx || dy)
                  setCursor(([x, y]) => [clamp(x + dx * delta, 0, 1), clamp(y + dy * delta, 0, 1)])
                else if (e.key === 'Enter' || e.key === ' ') aimAt(cursor[0], cursor[1])
                else return
                e.stopPropagation()
                e.preventDefault()
              }}
              aria-label={
                subjectY === undefined
                  ? tr('Interactive 3D render of David')
                  : modelOriginal
                    ? tr('Original materials')
                    : tr('Clay model')
              }
              onDoubleClick={() => {
                if (gesture.canDoubleClick) setRig({ zoom: rig.zoom >= 150 ? 100 : 170 })
              }}
              onPointerDown={(e) => {
                if (targeting) {
                  if (e.button !== 0) return
                  e.preventDefault()
                  const box = e.currentTarget.getBoundingClientRect()
                  aimAt((e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height)
                  return
                }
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
            {showFocus && !reference && !targeting && (
              <span aria-hidden="true" className="focus-reticle" ref={reticle} />
            )}
            {targeting && (
              <span
                className="focus-reticle cursor-point"
                aria-hidden="true"
                style={{ left: cursor[0] * 100 + '%', top: cursor[1] * 100 + '%' }}
              />
            )}
            {targeting && (
              <div className="glass focus-hint" role="status" id="pick-tip">
                <span>
                  {tr('Pick on model')}
                  <small>{tr('Move with arrow keys. Press Enter to pick.')}</small>
                </span>
                <button className="icon" aria-label={tr('Cancel')} onClick={stopPicking}>
                  <X size={16} />
                </button>
              </div>
            )}
            {draft && portrait.current && (
              <>
                {transforming && !targeting && (
                  <ModelGizmo
                    portrait={portrait.current}
                    shot={shot}
                    tool={tool}
                    pose={draft}
                    change={setDraft}
                  />
                )}
                <div className="viewer-heading model-heading">
                  <h2 className="glass">
                    <Box size={16} />
                    {tr('Edit model')}
                  </h2>
                  <div className="glass">
                    <ReplaceModelButton apply={swapSubject} error={toast} />
                    <button onClick={() => finishModel(false)} aria-keyshortcuts="Escape">
                      {tr('Cancel')}
                    </button>
                    <button
                      className="btn primary"
                      onClick={() => finishModel(true)}
                      aria-keyshortcuts="Enter"
                    >
                      <Check size={15} />
                      {tr('Set')}
                    </button>
                  </div>
                </div>
                {workLight && !targeting && (
                  <div className="model-work-light" role="status">
                    <Sun size={14} />
                    {tr('Temporary work light')}
                  </div>
                )}
              </>
            )}
            {reference?.src && (
              <div className="compare">
                <img
                  alt={
                    tr('Reference') +
                    ' · ' +
                    (presetName(reference.preset) + (reference.mono ? ' · ' + tr('Mono') : ''))
                  }
                  src={reference.src}
                  style={{ clipPath: 'inset(0 ' + (reference.original ? 0 : 100 - split) + '% 0 0)' }}
                />
                {reference.original ? (
                  <span className="label-a">{tr('Rendering original…')}</span>
                ) : (
                  <>
                    <span className="label-a">
                      {tr('Before')} ·{' '}
                      {presetName(reference.preset) + (reference.mono ? ' · ' + tr('Mono') : '')}
                    </span>
                    <span className="label-b">
                      {tr('After ·')}{' '}
                      {study
                        ? lightName(study.lights[study.index].name)
                        : solo
                          ? lightName(rig.lights.find((l) => l.id === solo)?.name ?? '')
                          : presetName(base)}
                      {neutral ? ' · ' + tr('Mono') : ''}
                    </span>
                    <div className="divider" style={{ left: split + '%' }}>
                      <ChevronsLeftRight size={18} />
                    </div>
                    <input
                      type="range"
                      className="wipe"
                      aria-label={tr('Before and after')}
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
                {tr('Loading David…')}
              </div>
            )}
            {state === 'error' && (
              <div className="loader">
                {tr('Unable to load the 3D studio. Check WebGL 2 and reload.')}
                <button className="btn" onClick={() => location.reload()}>
                  {tr('Reload')}
                </button>
              </div>
            )}
            <div className="viewer-heading">
              <div className="glass preset-bar">
                <button
                  className="current-look"
                  aria-label={tr('Browse presets')}
                  aria-haspopup="dialog"
                  aria-keyshortcuts="ArrowUp ArrowDown"
                  data-hint={tr('Browse presets · ↑ ↓ to switch')}
                  onClick={openPresets}
                >
                  <span>{presetName(base)}</span>
                  <ChevronDown size={14} />
                </button>
                {neutralButton()}
              </div>
              <div className="glass tools viewer-tools">
                <button
                  className="learn"
                  data-hint={study ? tr('Exit lesson') : tr('Learn this setup')}
                  aria-label={study ? tr('Exit lesson') : tr('Learn')}
                  disabled={!rig.lights.length}
                  aria-pressed={!!study}
                  onClick={learn}
                >
                  <BookOpen size={16} />
                  <span>{tr(study ? 'Exit lesson' : 'Learn')}</span>
                </button>
                <span className="hairline" />
                <button
                  className="icon"
                  disabled={!reference && !canUseTools}
                  aria-label={reference ? tr('End comparison') : tr('Compare lighting')}
                  data-hint={reference ? tr('End comparison') : tr('Compare lighting')}
                  aria-pressed={!!reference}
                  onClick={() => compare()}
                >
                  <SquareSplitHorizontal />
                </button>
                <button
                  className="icon"
                  aria-label={pendingExport ? tr('Cancel export') : tr('Export')}
                  aria-haspopup={pendingExport ? undefined : 'dialog'}
                  data-hint={pendingExport ? tr('Cancel export') : tr('Export')}
                  onClick={() => (pendingExport ? exportImage() : setModal('export'))}
                >
                  {pendingExport ? <X /> : <Download />}
                </button>
                <button
                  className="icon"
                  disabled={!canUseTools}
                  aria-label={model ? tr('Edit model') : tr('Import model')}
                  aria-haspopup="dialog"
                  data-hint={model ? tr('Edit model') : tr('Import model')}
                  onClick={() => setModal('model')}
                >
                  <Box />
                </button>
                <button
                  className="icon"
                  aria-label={tr('More actions')}
                  data-hint={tr('Save, undo and more')}
                  onClick={() => setModal('actions')}
                >
                  <MoreHorizontal />
                </button>
              </div>
            </div>
            <div className="camera-footer">
              {preparingLight && quality && (
                <span className="export-progress lighting-progress" role="status">
                  <img src={appBase + 'lumen.svg'} alt="" />
                  {tr('HD lighting')}…
                </span>
              )}
              {state === 'rendering' && !(preparingLight && quality) && (
                <span className="export-progress" role="status">
                  {tr('Rendering')} {progress}%
                </span>
              )}
              <div className="tools glass lens-tools">
                <button
                  className="icon"
                  aria-label={tr('Language')}
                  data-hint={tr('Language')}
                  onClick={() => setModal('languages')}
                >
                  <Globe size={15} />
                </button>
                <span className="hairline" />
                <button
                  className="scene-toggle"
                  ref={sceneToggle}
                  aria-label={tr('Scene settings')}
                  aria-expanded={scene === true}
                  aria-controls={scene ? 'scene-settings' : undefined}
                  data-hint={
                    scene === true ? tr('Close settings') : tr('Exposure, backdrop and framing')
                  }
                  onClick={() => {
                    if (scene === true) closeScene()
                    else {
                      setMobile('Lights')
                      setSceneTab('Scene')
                      setScene(true)
                    }
                  }}
                >
                  <SlidersHorizontal size={15} />
                  <span>{tr('Scene')}</span>
                </button>
                <span className="hairline" />
                {!reference && (
                  <>
                    {' '}
                    <div className="zoom">
                      <button
                        title={tr('Zoom out')}
                        aria-label={tr('Zoom out')}
                        disabled={rig.zoom <= cameraLimits.zoom.min}
                        onClick={() => setRig({ zoom: Math.max(rig.zoom - 10, cameraLimits.zoom.min) })}
                      >
                        <Minus />
                      </button>
                      <button
                        title={tr('Reset zoom')}
                        aria-label={tr('Reset zoom')}
                        onClick={() => setRig({ zoom: 100 })}
                      >
                        {Math.round(rig.zoom)}%
                      </button>
                      <button
                        title={tr('Zoom in')}
                        aria-label={tr('Zoom in')}
                        disabled={rig.zoom >= cameraLimits.zoom.max}
                        onClick={() => setRig({ zoom: Math.min(rig.zoom + 10, cameraLimits.zoom.max) })}
                      >
                        <Plus />
                      </button>
                    </div>
                    <span className="hairline" />
                  </>
                )}
                <button
                  className="icon"
                  aria-label={expanded === 'portrait' ? tr('Exit full view') : tr('Expand camera')}
                  data-hint={expanded === 'portrait' ? tr('Exit full view') : tr('Expand camera')}
                  onClick={() => expand(expanded === 'portrait' ? null : 'portrait')}
                >
                  {expanded === 'portrait' ? <Minimize2 /> : <Maximize2 />}
                </button>
              </div>
            </div>
          </div>
          {draft && (
            <div className="model-hint">
              <div className="glass material-switch" role="group" aria-label={tr('Material')}>
                <button aria-pressed={!draftOriginal} onClick={() => setDraftOriginal(false)}>
                  <Circle size={14} />
                  {tr('Clay')}
                </button>
                <button
                  aria-pressed={draftOriginal}
                  onClick={() => setDraftOriginal(true)}
                  disabled={!model?.hasMaterials}
                  title={
                    model?.hasMaterials
                      ? tr('Original materials')
                      : tr('No supported materials in this file.')
                  }
                >
                  <Palette size={14} />
                  {tr('Original')}
                </button>
              </div>
              {!model?.hasMaterials && <span>{tr('No supported materials in this file.')}</span>}
            </div>
          )}
          {!expanded && !draft && (
            <PresetRail presets={choices} selected={base.id} amount={amount} choose={go} />
          )}
          {!rig.lights.length && !reference && !draft && viewerReady && (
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
            <span>{tr('Presets')}</span>
            <ChevronDown size={14} />
          </button>
          <div className="panel-switch" role="group" aria-label={tr('Studio panel')}>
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
                {tr(
                  s === 'Lights'
                    ? scene === 'camera'
                      ? 'Camera'
                      : scene
                        ? 'Scene'
                        : study
                          ? 'Lesson'
                          : s
                    : s,
                )}
              </button>
            ))}
          </div>
        </div>
        <section className="sidebar" aria-label={tr('Studio controls')}>
          <div className="studio-area">
            <div className="panel-heading">
              <div className="view-title">
                <div className="glass view-switch" role="group" aria-label={tr('Studio angle')}>
                  <button
                    aria-pressed={!fromTop}
                    onClick={() => showView(false, true)}
                    title={tr('Perspective view')}
                  >
                    <Box size={14} />
                    3D
                  </button>
                  <button
                    aria-pressed={fromTop}
                    onClick={() => showView(true)}
                    title={tr('View from above')}
                  >
                    {tr('Top')}
                  </button>
                </div>
              </div>
              <div className="tools">
                <button
                  className="icon"
                  aria-label={tr('Reset studio view')}
                  title={tr('Reset studio view')}
                  onClick={() => showView(false)}
                >
                  <House />
                </button>
                <button
                  className="icon"
                  hidden={!!draft}
                  aria-label={expanded ? tr('Exit full view') : tr('Expand studio')}
                  title={expanded ? tr('Return to split view') : tr('Expand studio')}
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
                aria-label={tr('Orbit the studio and drag lights or the portrait camera')}
              />
              <div ref={pins} className="markers" />
              <div className="studio-hint" />
              {study && <LessonNote study={study} base={base} />}
            </div>
            {rotation}
          </div>
          {draft || scene ? (
            <SceneSettings
              key={draft ? 'placement' : String(scene)}
              cameraOnly={!draft && scene === 'camera'}
              section={section}
              navigate={(tab) => {
                finishPortrait()
                stopPicking()
                if (draft) setModelTab(tab)
                else if (tab === 'Edit model' && modelPose) editModel(modelPose, modelOriginal)
                else setSceneTab(tab)
              }}
              modelEditor={
                draft &&
                model && (
                  <ModelEditor
                    model={model}
                    rig={displayRig}
                    scaleScene={(scale) => setRig({ stage: { ...(rig.stage ?? defaultStage), scale } })}
                    showPodium={(visible) =>
                      setRig({ stage: { ...(rig.stage ?? defaultStage), visible } })
                    }
                    pose={draft}
                    change={setDraft}
                    tool={tool}
                    select={setTool}
                  />
                )
              }
              rig={amount ? { ...displayRig, sweep: neutralColour(rig.sweep, amount) } : displayRig}
              picking={picking}
              pick={(enabled) => {
                if (enabled) {
                  finishPortrait()
                  setReference(null)
                }
                pick(enabled)
              }}
              scaleModel={draft ? (scale) => setDraft({ ...draft, scale }) : ed.scaleModel}
              centreModel={
                model && modelPose
                  ? () => {
                      const centred = seatModel(model.geometry, model.subjectY, modelPose)
                      if (draft) setDraft(centred)
                      else ed.placeModel(centred, modelOriginal)
                    }
                  : undefined
              }
              rotation={rotation}
              update={(values, key) => {
                if (values.sweep) setNeutral(false)
                setRig(values, key)
              }}
              resetCamera={() =>
                ed.resetFrame({ cameraAngle: 0, zoom: 100, camera: undefined, exposure: 0 })
              }
              reset={resetScene}
              close={closeScene}
            />
          ) : study ? (
            <Lesson study={study} base={base} original={rig} update={setStudy} close={finishStudy} />
          ) : (
            <Lights
              initial={
                base.lights.find((l) => l.id === selected) ?? originalLights.current.get(selected)
              }
              pickingLamp={pickingLamp}
              pickLamp={(id) => {
                if (id) {
                  finishPortrait()
                  setReference(null)
                }
                pickLamp(id)
              }}
              key={base.id}
              custom={!!model}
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
      <DraftRecovery
        edited={edited || storedBase.id === 'draft'}
        rig={storedRig}
        recover={importSetup}
      />
      {modal === 'languages' && (
        <Dialog name={tr('Language')} close={() => setModal(null)}>
          <LanguagePicker
            value={locale}
            choose={(code) => {
              setLanguage(code)
              selectLocale(code)
              setModal(null)
            }}
          />
        </Dialog>
      )}
      {modal === 'model' && (
        <ModelDialog
          close={() => setModal(null)}
          waiting={state === 'loading'}
          apply={swapSubject}
          custom={!!model}
          frame={frameSubject}
          edit={() => editModel(modelPose!, modelOriginal)}
        />
      )}
      {modal === 'export' && (
        <Export
          source={result.current!}
          rig={displayRig}
          name={base.name}
          viewport={portrait.current?.camera}
          supported={supportsTracing}
          quality={quality}
          toast={toast}
          close={() => setModal(null)}
          quick={canCapture}
          trace={supportsTracing && canCapture && quality && !dark && state === 'ready'}
          png={(trace, size) => {
            output.current = size
            setModal(null)
            exportImage(trace)
          }}
        />
      )}
      {modal === 'actions' && (
        <Dialog name={tr('Studio')} close={() => setModal(null)}>
          <div className="light-picker menu-list">
            <button disabled={!canCapture || !!draft} onClick={openSave}>
              <Bookmark size={17} />
              {tr('Save preset')}
            </button>
            {base.category === 'Saved' && saved.some((p) => p.id === base.id) && (
              <button
                className="remove-preset"
                aria-label={tr('Remove saved preset')}
                aria-description={base.name}
                onClick={() => remove(base)}
              >
                <Trash2 size={17} />
                <span>{tr('Remove saved preset')}</span>
                <small dir="auto">{base.name}</small>
              </button>
            )}
            <button aria-label={tr('Export')} onClick={() => setModal('export')}>
              <Download size={17} />
              <span>{tr('Export')}</span>
              <small>USD · PNG · JSON</small>
            </button>
            <button disabled={!canUseTools} onClick={() => setModal('model')}>
              <Box size={17} />
              {model ? tr('Edit model') : tr('Import model')}
            </button>
            <ImportJSON
              load={importSetup}
              loadCamera={(frame) => {
                finishPortrait()
                setReference(null)
                ed.resetFrame(frame)
                setModal(null)
                toast('Camera loaded')
              }}
            />
            <hr />
            <button disabled={!canUseTools} onClick={() => compare(true)}>
              <SquareSplitHorizontal size={17} />
              {reference ? tr('End comparison') : tr('Pin current view')}
            </button>
            {supportsTracing && (
              <button
                aria-pressed={quality}
                disabled={pendingExport}
                onClick={() => setQuality(!quality)}
                title={tr('Turn off for a faster, lower-resolution preview')}
              >
                <Sun size={17} /> <span>{tr('HD lighting')}</span>{' '}
                <small>{quality ? tr('On') : tr('Off')}</small>
              </button>
            )}
            <hr />
            <div className="history-row">
              <button
                disabled={!!study || !ed.canUndo}
                onClick={() => {
                  navigate(true)
                  setModal(null)
                }}
              >
                <Undo2 size={17} />
                {tr('Undo')}
              </button>
              <button
                disabled={!!study || !ed.canRedo}
                onClick={() => {
                  navigate(false)
                  setModal(null)
                }}
              >
                <Redo2 size={17} />
                {tr('Redo')}
              </button>
            </div>
            <button onClick={resetScene} aria-keyshortcuts="R" title={tr('Reset scene (R)')}>
              <RotateCcw size={17} />
              {tr('Reset scene')}
            </button>
            <button
              onClick={() => {
                ed.resetFrame({
                  zoom: base.zoom,
                  camera: base.camera,
                  turn: base.turn,
                  stage: base.stage,
                  sceneTurn: base.sceneTurn ?? 0,
                  cameraAngle: base.cameraAngle ?? 0,
                })
                setModal(null)
              }}
            >
              <Camera size={17} />
              {base.category === 'Saved'
                ? tr('Restore saved framing')
                : tr('Reset framing and rotation')}
            </button>
            <hr />
            <button onClick={() => setModal('help')}>
              <CircleHelp size={17} />
              {tr('Studio guide')}
            </button>
          </div>
        </Dialog>
      )}
      {modal === 'presets' && (
        <Dialog name={tr('Presets')} close={() => setModal(null)}>
          <div className="gallery">
            <div className="browse-tools">
              <label>
                <Search size={16} />
                <input
                  aria-label={tr('Search presets')}
                  placeholder={tr('Search')}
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
                {tr('Saved')}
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
                  {tr(c)}
                </button>
              ))}
            </div>
            {library && <LibraryStatus store={libraryStore} />}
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
                    aria-description={p.category === 'Saved' ? tr('Lighting only') : undefined}
                    aria-pressed={p.id === base.id}
                    title={presetName(p)}
                  >
                    <div className="preview">
                      <PresetPreview preset={p} />
                      {p.category === 'Saved' && (
                        <Bookmark
                          className="saved-badge"
                          aria-hidden="true"
                          size={14}
                          fill="currentColor"
                        />
                      )}
                      {p.id === base.id && (
                        <i>
                          <Check size={12} strokeWidth={3} />
                        </i>
                      )}
                    </div>
                    <span>{presetName(p)}</span>
                  </button>
                  {p.category === 'Saved' && (
                    <SavedTools
                      preset={p as SavedPreset}
                      restore={() => go(p, 'setup')}
                      rename={() => {
                        setRenamePreset(p as SavedPreset)
                        setModal('save')
                      }}
                      remove={() => remove(p)}
                    />
                  )}
                </div>
              ))}
              {!visible.length && (!library || search || !libraryStore.damaged) && (
                <div className="empty">
                  <Bookmark size={23} />
                  {search ? tr('No matching presets') : tr('Save your first preset to find it here.')}
                  <button
                    className="btn"
                    onClick={() => {
                      setSearch('')
                      setLibrary(false)
                      setFilter('All presets')
                    }}
                  >
                    {tr('All presets')}
                  </button>
                </div>
              )}
            </div>
          </div>
        </Dialog>
      )}
      {modal === 'save' && (
        <SaveDialog
          store={libraryStore}
          base={base}
          rename={renamePreset}
          rig={displayRig}
          model={model}
          preview={preview}
          temporary={!!study || !!solo || neutral}
          close={() => {
            setModal(renamePreset ? 'presets' : null)
            setRenamePreset(undefined)
            setPreview('')
          }}
          done={savedCard}
        />
      )}
      {modal === 'help' && (
        <Dialog name={tr('Studio guide')} close={() => setModal(null)}>
          <p className="preset-tip">
            <strong>{presetName(base)}</strong> · {tr(base.tip)}
          </p>
          <div className="guide">
            <div>
              <Camera />
              <p>
                <b>{tr('Frame the portrait')}</b>
                {tr(
                  'Drag David to turn him. The camera follows his face. At the screen edge, keep holding and scroll to continue turning. Release and scroll or pinch to zoom. Double-click to toggle a close-up. Switching presets keeps this framing. Open the … menu to reset it.',
                )}
              </p>
            </div>
            <div>
              <SlidersHorizontal />
              <p>
                <b>{tr('Scene settings')}</b>
                {tr('Camera')} → {tr('Camera distance')} · {tr('Tilt')} · {tr('Roll')}
                <br />
                {tr('Podium')} → {tr('Show podium')} · {tr('Podium height')}
                <br />
                {tr('Focus point')} → {tr('Track centre')} · {tr('Pick on model')}
              </p>
            </div>
            <div>
              <Box />
              <p>
                <b>{tr('Import model')} · GLB / glTF / FBX / OBJ / STL</b>
                <kbd>W</kbd> {tr('Move')} · <kbd>E</kbd> {tr('Rotate')} · <kbd>R</kbd> {tr('Scale')} →{' '}
                {tr('Set')}
                <br />
                {tr('Edit model')} → {tr('Replace model')} · {tr('Original')} / {tr('Clay')}
                <br />
                {tr('The thumbnail shows your model. Reopen the file to use it again.')}
              </p>
            </div>
            <div>
              <Lightbulb />
              <p>
                <b>{tr('Edit light')} · F2</b>
                {tr('Rename light')} · {tr('Lock position')} · {tr('Reset light')} ·{' '}
                {tr('Duplicate light')} · {tr('Remove light')}
                <br />
                {tr('Position')} → {tr('Roll')} · {tr('Pick on model')}.{' '}
                {tr('Move with arrow keys. Press Enter to pick.')}
              </p>
            </div>
            <div>
              <Bookmark />
              <p>
                <b>… → {tr('Save preset')}</b>
                {tr('Save includes the full lighting setup, without temporary previews.')}
                <br />
                {tr('Saved')} → {tr('Restore saved framing')} · {tr('Rename')} ·{' '}
                {tr('Remove saved preset')}
              </p>
            </div>
            <div>
              <Download />
              <p>
                <b>{tr('Export')}</b>
                {tr('Output size')} → {tr('Aspect ratio')} · {tr('Resolution')}
                <br />
                {tr('Copy setup link')} · {tr('Export JSON')} · {tr('Export camera JSON')}
                <br />
                {tr(
                  'Blender → File → Import → Universal Scene Description. Enable Create Collection, disable Set Frame Range and move the parent Empty to your subject.',
                )}
              </p>
            </div>
            <div>
              <Orbit />
              <p>
                <b>{tr('Explore the set')}</b>
                {tr(
                  'Use ↑ and ↓ to switch presets. On phones, swipe across the thumbnails below the portrait. Tap Presets to hide or show them. Drag the floor to orbit. Scroll vertically or pinch to zoom. Drag the floor in Top to tilt back into 3D. Use Scene → Set angle to turn the whole setup.',
                )}
              </p>
            </div>
            <div>
              <Camera />
              <p>
                <b>{tr('Move the camera')}</b>
                {tr(
                  'Drag the tripod to move it around David. Use Rotate camera to follow the tripod as you turn. Drag past either end or scroll while holding to keep going. Click the label to reset the camera. Press R to restore the preset and keep your studio view. Use the house icon to reset that view.',
                )}
              </p>
            </div>
            <div>
              <Move />
              <p>
                <b>{tr('Position a light')}</b>
                {tr(
                  'Drag a stand by its legs or inside its floor ring to reposition it. You can also drag the lamp or label. Drag the up/down arrow beside its name for height. Use Position for precise adjustments.',
                )}
              </p>
            </div>
            <div>
              <Mouse />
              <p>
                <b>{tr('See the difference')}</b>
                {tr(
                  'Select a light by name for power and isolate controls. Click the fixture to isolate it. Click it again or choose Show all in the light controls to restore the mix. The yellow focus icon shows which light is isolated.',
                )}
              </p>
            </div>
            <div>
              <BookOpen />
              <p>
                <b>{tr('Learn a setup')}</b>
                {tr(
                  'Choose Learn to bring up one light at a time. Click Next at the bottom right or pick any numbered light. Close to discard changes or choose Keep edits at the end.',
                )}
              </p>
            </div>
            <div>
              <Lightbulb />
              <p>
                <b>{tr('Shape the light')}</b>
                {tr(
                  'Add a reflector to return light to the shadows, or slide a black flag between a lamp and the face to block part of its beam.',
                )}
              </p>
            </div>
            <div>
              <Contrast />
              <p>
                <b>{tr('Check light and shadow')}</b>
                {tr(
                  'Monochrome (Mono) removes colour from the finished image. Each area keeps its brightness. Switch it off to see the original colours.',
                )}
              </p>
            </div>
            <div>
              <SquareSplitHorizontal />
              <p>
                <b>{tr('Compare two looks')}</b>
                {tr(
                  'Click the split icon to compare edits with the original preset. Choose Pin current view in the … menu to hold a frame while switching setups.',
                )}
              </p>
            </div>
            <div>
              <Sun />
              <p>
                <b>{tr('Refine the render')}</b>
                {tr(
                  'Download saves the current image. For two light bounces, choose {0}. Turn off {1} for a faster preview.',
                  ['…', tr('Export'), tr('Path-traced PNG')].join(' → '),
                  '… → ' + tr('HD lighting'),
                )}
              </p>
            </div>
          </div>
          <p className="credit">
            {tr('Head of David ·')}{' '}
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
          {tr(message)}
        </div>
      )}
    </div>
  )
}
