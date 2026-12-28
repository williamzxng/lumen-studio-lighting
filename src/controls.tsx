import { numericEntry } from './numeric'
import { nameLight, resetLight } from './lightEdits'
import './editorExtras.css'
import { exposureOptions } from './setup'
import { tr, lightName } from './i18n'
import { lightRole, lightRoles, normalizeName } from './lightRoles'
import {
  useEffect,
  useId,
  useRef,
  useState,
  useLayoutEffect,
  type CSSProperties,
  type ReactNode,
} from 'react'
import {
  LockKeyhole,
  LockKeyholeOpen,
  Crosshair,
  ArrowLeft,
  ArrowUpDown,
  MoveHorizontal,
  RotateCw,
  RotateCcw,
  Camera,
  Lightbulb,
  ListRestart,
  ChevronRight,
  Check,
  ChevronDown,
  SlidersHorizontal,
  Scan,
  EyeOff,
  Plus,
  Trash2,
  X,
  Copy,
} from 'lucide-react'
import {
  cameraDefaults,
  cameraLimits,
  modelScaleLimits,
  sceneScaleLimits,
  defaultStage,
  exposureEV,
  type CameraSettings,
  kelvin,
  passive,
  sizes,
  types,
  MAX_LIGHTS,
  type Lamp,
  type Fixture,
  type Rig,
} from './lighting'
import type { useEditor } from './useEditor'
import { FixtureGlyph } from './FixtureGlyph'
import { minimumHeight } from './scene/clearance'
import { beginScrub } from './continuousDrag'
import { cameraKey, cameraScrub, dialAngle } from './cameraControl'

export function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  onChange,
  track,
  hint,
  metres,
  disabled = false,
}: {
  disabled?: boolean
  metres?: number
  label: string
  value: number
  min: number
  max: number
  unit?: string
  step?: number
  onChange: (n: number) => void
  track?: string
  hint?: string
}) {
  const [entry, setEntry] = useState<string | null>(null)
  label = tr(label)
  const digits = step === 0.001 ? 3 : step === 0.01 ? 2 : step === 0.1 ? 1 : 0
  function saveEntry() {
    if (entry?.trim() && Number.isFinite(numericEntry(entry))) {
      const rounded = Number((Math.round(numericEntry(entry) / step) * step).toFixed(digits))
      onChange(Math.max(min, Math.min(max, rounded)))
    }
    setEntry(null)
  }
  const percent = (max === min ? 50 : ((value - min) / (max - min)) * 100) + '%'
  return (
    <div className="range-row" title={hint}>
      <span>
        {label}
        {metres !== undefined && (
          <small className="scaled-metres" dir="ltr" title={tr('Scene spacing')}>
            → {metres.toFixed(2)} m
          </small>
        )}
      </span>
      <input
        type="range"
        disabled={disabled}
        aria-label={label}
        aria-description={hint}
        aria-valuetext={value.toFixed(digits) + unit}
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ '--pct': percent, '--track': track } as CSSProperties}
        onChange={(e) => onChange(e.target.valueAsNumber)}
      />
      <div className="numeric">
        <input
          disabled={disabled}
          aria-invalid={entry !== null && !!entry.trim() && !Number.isFinite(numericEntry(entry))}
          aria-label={tr('{0} value', label)}
          title={tr('Enter a value or use the arrow keys')}
          type="text"
          inputMode={min < 0 ? 'text' : 'decimal'}
          value={entry ?? value.toFixed(digits)}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setEntry(e.target.value)}
          onBlur={saveEntry}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault()
              const direction = e.key === 'ArrowUp' ? 1 : -1
              const start =
                entry?.trim() && Number.isFinite(numericEntry(entry)) ? numericEntry(entry) : value
              const next = start + direction * step * (e.shiftKey ? 10 : 1)
              const clamped = Math.max(min, Math.min(max, next))
              const snapped = Number((Math.round(clamped / step) * step).toFixed(digits))
              setEntry(null)
              onChange(snapped)
            }
            if (e.key === 'Enter') e.currentTarget.blur()
            if (e.key === 'Escape') {
              e.preventDefault()
              setEntry(null)
              e.currentTarget.select()
            }
          }}
        />
        <span>{unit.trim()}</span>
      </div>
    </div>
  )
}
export function ModelScaleSlider({ scale, change }: { scale: number; change: (scale: number) => void }) {
  return (
    <Slider
      label="Model scale"
      unit="%"
      min={modelScaleLimits.min * 100}
      max={modelScaleLimits.max * 100}
      value={scale * 100}
      onChange={(percent) => change(percent / 100)}
    />
  )
}

export function SceneScaleSlider({ rig, change }: { rig: Rig; change: (scale: number) => void }) {
  const { scale } = rig.stage ?? defaultStage
  const light = rig.lights.find((l) => l.on && !passive(l.type) && l.aim !== 'Backdrop')
  const metres = (distance: number) => (distance * scale).toFixed(2) + ' m'
  return (
    <>
      <Slider
        label="Scene spacing"
        hint={tr('Move the camera and lights closer or farther from the subject without resizing them.')}
        min={sceneScaleLimits.min * 100}
        max={sceneScaleLimits.max * 100}
        unit="%"
        value={Math.round(scale * 100)}
        onChange={(percent) => change(percent / 100)}
      />
      <div className="rig-distances" role="group" aria-label={tr('Distance')}>
        <span>
          <Camera size={14} />
          <bdi>{tr('Camera')}</bdi>
          <bdi dir="ltr">{metres((rig.camera ?? cameraDefaults).distance)}</bdi>
        </span>
        {light && (
          <span>
            <Lightbulb size={14} />
            <bdi>{lightName(light.name)}</bdi>
            <bdi dir="ltr">{metres(light.distance)}</bdi>
          </span>
        )}
      </div>
    </>
  )
}

export function Dialog({
  name,
  close,
  children,
}: {
  name: string
  close: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    // Close before React detaches the dialog so the browser can restore
    // keyboard focus, including when one menu opens a second dialog.
    const el = ref.current!
    const opener = document.activeElement
    el.showModal()
    return () => {
      el.close()
      if (opener instanceof HTMLElement && opener.isConnected && !opener.closest('dialog'))
        opener.focus({ preventScroll: true })
    }
  }, [])
  return (
    <dialog
      aria-label={name}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="dialog-body">
        <div className="dialog-title">
          <h2>{name}</h2>
          <button aria-label={tr('Close')} onClick={close} className="icon">
            <X size={19} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

export function Colour({
  label,
  value,
  change,
}: {
  label: string
  value: string
  change: (c: string) => void
}) {
  return (
    <label className="colour-input" title={tr('Choose {0}', label.toLowerCase())}>
      <span style={{ backgroundColor: value }} />
      <span>{value.toUpperCase()}</span>
      <input type="color" value={value} aria-label={label} onChange={(e) => change(e.target.value)} />
    </label>
  )
}
export function SceneRotation({
  value,
  update,
  finish,
  reset,
  resetScene,
}: {
  value: number
  update: (value: number, dragging: boolean) => void
  finish: () => void
  reset: () => void
  resetScene: () => void
}) {
  const endScrub = useRef<(() => void) | null>(null)
  const [entry, setEntry] = useState<string | null>(null)
  useLayoutEffect(() => () => endScrub.current?.(), [])
  const pct = (value + 180) / 3.6
  return (
    <div className="scene-rotation">
      <div className="rotation-track">
        <button
          type="button"
          onClick={reset}
          aria-label={tr('Reset camera rotation')}
          title={tr('Reset rotation and both cameras')}
        >
          {value ? (
            <RotateCcw size={14} aria-hidden="true" className="turned" />
          ) : (
            <Camera size={14} aria-hidden="true" />
          )}
          <span className="turn-label">{tr('Rotate camera')}</span>
        </button>
        <input
          type="range"
          aria-label={tr('Rotate camera')}
          aria-valuetext={value + '°'}
          title={tr(
            'Drag past either end to keep turning. Scroll while held to continue at the screen edge.',
          )}
          min={-180}
          max={180}
          step={1}
          value={value}
          style={{ '--from': Math.min(50, pct) + '%', '--to': Math.max(50, pct) + '%' } as CSSProperties}
          onPointerDown={(e) => {
            if (e.button !== 0 || endScrub.current) return
            e.preventDefault()
            const input = e.currentTarget
            input.focus({ preventScroll: true })
            const { left, width } = input.getBoundingClientRect()
            const thumb = parseFloat(getComputedStyle(input).getPropertyValue('--thumb-width'))
            const angle = cameraScrub(value, e.clientX - left, width, thumb)
            let previous = value
            const move = (dx: number) => {
              const next = angle(dx)
              if (next === previous) return
              previous = next
              update(next, true)
            }
            endScrub.current = beginScrub(input, e.nativeEvent, move, () => {
              endScrub.current = null
              finish()
            })
            move(0)
          }}
          onBlur={() => endScrub.current?.()}
          onKeyDown={(e) => {
            const angle = cameraKey(value, e.key, e.shiftKey)
            if (angle === undefined) return
            e.preventDefault()
            if (!endScrub.current && angle !== value) update(angle, false)
          }}
          onChange={(e) => {
            if (!endScrub.current) update(e.target.valueAsNumber, false)
          }}
        />
        <label className="camera-degrees">
          <input
            type="text"
            aria-label={tr('Camera angle value')}
            title={tr('Type a camera angle in degrees')}
            value={entry ?? value}
            onFocus={(e) => e.target.select()}
            onChange={(e) => setEntry(e.target.value)}
            onBlur={() => {
              if (entry?.trim() && Number.isFinite(numericEntry(entry))) {
                const next = dialAngle(numericEntry(entry))
                if (next !== value) update(next, false)
              }
              setEntry(null)
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                e.preventDefault()
                const start =
                  entry?.trim() && Number.isFinite(numericEntry(entry)) ? numericEntry(entry) : value
                setEntry(null)
                update(dialAngle(start + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1)), false)
              }
              if (e.key === 'Enter') e.currentTarget.blur()
              if (e.key === 'Escape') {
                e.preventDefault()
                setEntry(null)
                e.currentTarget.select()
              }
            }}
          />
          °
        </label>
      </div>
      <button
        type="button"
        className="reset-all"
        aria-keyshortcuts="R"
        title={tr('Restore the preset and keep your studio view (R)')}
        onClick={resetScene}
      >
        <ListRestart size={16} aria-hidden="true" />
        {tr('Reset scene')}
      </button>
    </div>
  )
}

// macOS and touch browsers can hide native scrollbars until a gesture starts.
// Observe content as well as viewport so switching language or tabs updates the hint.
function SceneScroll({ children }: { children: ReactNode }) {
  const viewport = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState(false)
  useLayoutEffect(() => {
    const panel = viewport.current!
    const measure = () => setMore(panel.scrollHeight - panel.clientHeight - panel.scrollTop > 2)
    const observer = new ResizeObserver(measure)
    observer.observe(panel)
    observer.observe(panel.firstElementChild!)
    panel.addEventListener('scroll', measure)
    measure()
    return () => {
      observer.disconnect()
      panel.removeEventListener('scroll', measure)
    }
  }, [])
  return (
    <div className="settings-scroll" data-more={more}>
      <div ref={viewport} className="scene-settings" tabIndex={0}>
        <div className="settings-content">{children}</div>
      </div>
      {more && (
        <button
          className="scroll-more"
          aria-label={tr('Scroll down')}
          onClick={() => {
            const panel = viewport.current!
            panel.scrollBy({
              top: Math.max(50, panel.clientHeight - 44),
              behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
            })
          }}
        >
          <ChevronDown size={16} />
        </button>
      )}
    </div>
  )
}
const sections = ['Scene', 'Camera', 'Podium', 'Focus point', 'Edit model'] as const
export type SceneSection = (typeof sections)[number]

export function SceneSettings({
  rig,
  section,
  navigate,
  modelEditor,
  cameraOnly,
  picking,
  pick,
  scaleModel,
  centreModel,
  rotation,
  resetCamera,
  update,
  reset,
  close,
}: {
  rig: Rig
  cameraOnly: boolean
  section: SceneSection
  navigate: (section: SceneSection) => void
  modelEditor?: ReactNode
  picking: boolean
  pick: (active: boolean) => void
  scaleModel: (scale: number) => void
  centreModel?: () => void
  rotation: ReactNode
  resetCamera: () => void
  update: (r: Partial<Rig>, key: string) => void
  reset: () => void
  close: () => void
}) {
  const tabs = rig.modelPose ? sections : sections.slice(0, -1)
  const stage = rig.stage ?? defaultStage
  const adjust = (values: Partial<typeof stage>, key = '') =>
    update({ stage: { ...stage, ...values } }, key)
  const exposureSlider = (
    <Slider
      label="Exposure"
      unit=" EV"
      min={-3}
      max={3}
      step={0.1}
      value={rig.exposure}
      onChange={(exposure) => update({ exposure }, 'exposure')}
    />
  )
  const zoomSlider = (
    <Slider
      label="Zoom"
      unit="%"
      {...cameraLimits.zoom}
      value={rig.zoom}
      onChange={(zoom) => update({ zoom }, 'zoom')}
    />
  )
  const panelTitle = cameraOnly ? tr('Camera') : tr('Scene settings')
  const camera = rig.camera ?? cameraDefaults
  const set = (key: keyof CameraSettings, value: number) =>
    update({ camera: { ...camera, [key]: value } }, 'camera.' + key)
  const heading = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true })
  }, [])
  return (
    <section
      id="scene-settings"
      className="light-editor scene-editor"
      data-model={rig.modelPose !== undefined}
      aria-label={panelTitle}
      data-camera={cameraOnly}
      data-placement={!!modelEditor}
    >
      {!modelEditor && (
        <div className="scene-head">
          <h2 tabIndex={-1} ref={heading}>
            {panelTitle}
          </h2>
          {cameraOnly ? (
            <button className="btn" onClick={resetCamera} aria-label={tr('Reset camera')}>
              <RotateCcw size={15} aria-hidden="true" />
              <span>{tr('Reset camera')}</span>
            </button>
          ) : (
            <button
              className="btn"
              onClick={reset}
              aria-label={tr('Reset scene')}
              aria-keyshortcuts="R"
              title={tr('Restore the preset and keep your studio view (R)')}
            >
              <RotateCcw size={15} aria-hidden="true" />
              <span>{tr('Reset scene')}</span>
            </button>
          )}
          <button className="btn primary" onClick={close}>
            {tr('Done')}
          </button>
        </div>
      )}
      {!cameraOnly && (
        <div className="settings-nav" role="group" aria-label={panelTitle}>
          {tabs.map((name) => (
            <button
              key={name}
              aria-pressed={name === section}
              onClick={() => {
                if (name !== section) navigate(name)
              }}
            >
              {tr(name)}
            </button>
          ))}
        </div>
      )}
      <SceneScroll key={section}>
        {section === 'Edit model' && modelEditor}
        {section === 'Scene' && (
          <>
            <div className="setting-line">
              <span>{tr('Backdrop')}</span>
              <Colour
                label={tr('Backdrop colour')}
                value={rig.sweep}
                change={(sweep) => update({ sweep }, 'sweep')}
              />
            </div>
            {exposureSlider}
            {rig.modelPose !== undefined && (
              <ModelScaleSlider scale={rig.modelPose.scale} change={scaleModel} />
            )}
            <SceneScaleSlider rig={rig} change={(scale) => adjust({ scale }, 'stage.scale')} />
            <Slider
              label={rig.subjectY === undefined ? 'Bust angle' : 'Subject angle'}
              unit="°"
              min={-180}
              max={180}
              value={rig.turn}
              onChange={(turn) => update({ turn }, 'turn')}
            />
            <Slider
              label="Set angle"
              unit="°"
              min={-180}
              max={180}
              value={dialAngle(rig.sceneTurn ?? 0)}
              onChange={(sceneTurn) => update({ sceneTurn }, 'sceneTurn')}
            />
            {rotation}
            {zoomSlider}
            {modelEditor && (
              <button className="btn reset-placement-scene" onClick={reset}>
                <RotateCcw size={14} />
                {tr('Reset scene')}
              </button>
            )}
          </>
        )}
        {section === 'Focus point' && (
          <div className="advanced focus-options">
            <p>{tr('Camera and subject lights')}</p>
            <div className="focus-actions">
              <button className="btn" aria-pressed={picking} onClick={() => pick(!picking)}>
                <Crosshair size={14} />
                {picking ? tr('Cancel') : tr('Pick on model')}
              </button>
              <button
                className="btn"
                aria-pressed={!!stage.focus && stage.focus.point.every((n) => n === 0)}
                onClick={() => {
                  pick(false)
                  adjust({ focus: { point: [0, 0, 0], lift: 0 } })
                }}
              >
                {tr('Track centre')}
              </button>
            </div>
            <Slider
              label="Height offset"
              unit=" m"
              min={-1.5}
              max={1.5}
              step={0.01}
              value={stage.focus?.lift ?? 0}
              onChange={(lift) =>
                adjust({ focus: { point: stage.focus?.point ?? [0, 0, 0], lift } }, 'stage.focus')
              }
            />
            <button
              className="btn"
              disabled={!stage.focus}
              onClick={() => {
                pick(false)
                adjust({ focus: undefined })
              }}
            >
              <RotateCcw size={14} />
              {tr('Reset focus')}
            </button>
          </div>
        )}
        {section === 'Podium' && (
          <div className="advanced podium-options">
            <label className="setting-line">
              {tr('Show podium')}
              <input
                type="checkbox"
                checked={stage.visible}
                onChange={(e) => adjust({ visible: e.target.checked })}
              />
            </label>
            {stage.visible && (
              <>
                <Slider
                  label="Podium height"
                  unit=" m"
                  min={0.1}
                  max={1.8}
                  step={0.01}
                  value={stage.height}
                  onChange={(height) => adjust({ height }, 'stage.height')}
                />
                <Slider
                  label="Diameter"
                  unit=" m"
                  min={0.2}
                  max={1.5}
                  step={0.01}
                  value={stage.diameter}
                  onChange={(diameter) => adjust({ diameter }, 'stage.diameter')}
                />
                {centreModel && (
                  <button className="btn" onClick={centreModel}>
                    <Scan size={14} />
                    {tr('Centre on podium')}
                  </button>
                )}
              </>
            )}
            <button
              className="btn"
              onClick={() =>
                adjust({ height: defaultStage.height, diameter: defaultStage.diameter, visible: true })
              }
            >
              <RotateCcw size={14} />
              {tr('Reset podium')}
            </button>
          </div>
        )}
        {section === 'Camera' && (
          <div className="advanced camera-options">
            {rotation}
            <Slider
              label="Camera height"
              min={0.25}
              max={2.3}
              step={0.001}
              unit=" m"
              value={camera.height}
              onChange={(v) => set('height', v)}
            />
            <Slider
              label="Camera distance"
              metres={stage.scale === 1 ? undefined : camera.distance * stage.scale}
              {...cameraLimits.distance}
              step={0.01}
              unit=" m"
              value={camera.distance}
              onChange={(v) => set('distance', v)}
            />
            <Slider
              label="Tilt"
              min={-60}
              max={60}
              step={0.1}
              unit="°"
              value={camera.tilt}
              onChange={(v) => set('tilt', v)}
            />
            <Slider
              label="Roll"
              min={-90}
              max={90}
              unit="°"
              value={camera.roll}
              onChange={(v) => set('roll', v)}
            />
            <Slider
              label="Focal length"
              {...cameraLimits.focalLength}
              unit=" mm"
              value={camera.focalLength}
              onChange={(v) => set('focalLength', v)}
            />
            {zoomSlider}
            {exposureSlider}
            <div className="lens-options">
              {!cameraOnly && (
                <button className="btn" onClick={resetCamera}>
                  {tr('Reset camera')}
                </button>
              )}
              <div className="lens-shortcuts">
                {[35, 50, 85].map((mm) => (
                  <button
                    className="btn"
                    key={mm}
                    aria-pressed={camera.focalLength === mm}
                    onClick={() => update({ camera: { ...camera, focalLength: mm } }, '')}
                  >
                    {mm} mm
                  </button>
                ))}
              </div>
            </div>
            <div className="setting-line">
              <strong>{tr('Exposure')}</strong>
              <output dir="ltr">{exposureEV(rig).toFixed(2)} EV</output>
            </div>
            {(['aperture', 'shutter', 'iso'] as const).map((key) => {
              const options = exposureOptions[key]
              const label = tr({ aperture: 'Aperture', shutter: 'Shutter speed', iso: 'ISO' }[key])
              return (
                <label className="setting-line" key={key}>
                  {label}
                  <select
                    dir="ltr"
                    aria-label={label}
                    value={camera[key]}
                    onChange={(e) => set(key, Number(e.target.value))}
                  >
                    {options.map((n) => (
                      <option key={n} value={n}>
                        {key === 'aperture' ? 'f/' + n : key === 'shutter' ? '1/' + n + ' s' : n}
                      </option>
                    ))}
                  </select>
                </label>
              )
            })}
            <p>
              {tr(
                'Aperture, shutter and ISO affect exposure only. No focus blur, motion blur or sensor noise.',
              )}
            </p>
          </div>
        )}
      </SceneScroll>
    </section>
  )
}
const gels = [
  ['#ffffff', 'White'],
  ['#ffedda', 'Warm white'],
  ['#ffc27e', 'Amber'],
  ['#ff764c', 'Orange'],
  ['#ff485e', 'Red'],
  ['#eb70f4', 'Pink'],
  ['#9c81ff', 'Violet'],
  ['#76aaff', 'Blue'],
  ['#61e5ff', 'Cyan'],
  ['#98ffbe', 'Mint'],
]
const lightUses: Record<Fixture, string> = {
  Softbox: 'Wide, soft light for portraits',
  Octabox: 'Wrap light around the face',
  Stripbox: 'Trace a thin edge along the silhouette',
  Fresnel: 'Focus a beam for defined shadows',
  'LED panel': 'Add a broad wash of fill light',
  Tube: 'Paint a narrow line of colour',
  'Bare bulb': 'Spread light in all directions',
  Reflector: 'Bounce light into the shadows',
  'Black flag': 'Block part of a light beam',
}

// A native popover stays above the canvases, dismisses on Escape or an
// outside click and keeps the studio visible while choosing equipment.
export function AddLight({
  add,
  first = false,
  empty = false,
}: {
  add: (type: Fixture) => void
  first?: boolean
  empty?: boolean
}) {
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const picker = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const menu = picker.current!
    function place() {
      const rect = trigger.current!.getBoundingClientRect()
      const w = Math.min(268, window.innerWidth - 20)
      const above = rect.top - 16,
        below = window.innerHeight - rect.bottom - 16
      const left = first ? (rect.left + rect.right - w) / 2 : rect.right - w
      const up = above > below
      menu.style.left = Math.max(10, Math.min(window.innerWidth - w - 10, left)) + 'px'
      menu.style.top = up ? 'auto' : rect.bottom + 6 + 'px'
      menu.style.bottom = up ? window.innerHeight - rect.top + 6 + 'px' : 'auto'
      menu.style.maxHeight = Math.max(70, above, below) + 'px'
    }
    function resize() {
      if (menu.matches(':popover-open')) place()
    }
    menu.addEventListener('beforetoggle', place)
    window.addEventListener('resize', resize)
    return () => {
      menu.removeEventListener('beforetoggle', place)
      window.removeEventListener('resize', resize)
    }
  }, [first])
  return (
    <>
      <button
        className={first ? 'first-light' : 'add-light'}
        ref={trigger}
        popoverTarget={id}
        title={first ? tr('Add first light') : tr('Add light')}
        aria-label={first ? tr('Add first light') : tr('Add light')}
        aria-haspopup="dialog"
      >
        <Plus size={15} />
        <span>{first ? tr('Add first light') : tr('Add light')}</span>
      </button>
      <div
        className="fixture-picker"
        id={id}
        popover="auto"
        ref={picker}
        role="dialog"
        aria-label={tr('Choose a fixture')}
      >
        {types
          .filter((t) => !(first || empty) || !passive(t))
          .map((t) => (
            <button
              key={t}
              aria-label={tr(t)}
              data-modifier={passive(t)}
              aria-description={tr(lightUses[t])}
              onClick={() => {
                picker.current!.hidePopover()
                add(t)
              }}
            >
              <FixtureGlyph type={t} size={19} />
              <span>
                {tr(t)}
                <small>{tr(lightUses[t])}</small>
              </span>
            </button>
          ))}
      </div>
    </>
  )
}

function EditLight({
  children,
  lamp,
  save,
  close,
}: {
  children: ReactNode
  lamp: Lamp
  save: (name: string) => void
  close: () => void
}) {
  const original = lightName(lamp.name)
  const [name, setName] = useState(original)
  const clean = name.trim()
  const roles = !passive(lamp.type)
  const localized = roles
    ? lightRoles.find((role) => normalizeName(tr(role)) === normalizeName(clean))
    : undefined
  const current = clean === original ? lightRole(lamp.name) : (localized ?? lightRole(clean))
  return (
    <Dialog name={tr('Edit light')} close={close}>
      <div className="editing-lamp">
        <i className="light-dot" style={{ background: lamp.color }} />
        <strong dir="auto">{original}</strong>
        <span>{tr(lamp.type)}</span>
      </div>
      {roles && (
        <div className="light-roles" role="group" aria-label={tr('Light name')}>
          {lightRoles.map((role) => (
            <button key={role} aria-pressed={current === role} onClick={() => save(role)}>
              {tr(role)}
              {current === role && <Check size={14} />}
            </button>
          ))}
        </div>
      )}
      <form
        className="light-name"
        aria-label={tr('Rename light')}
        onSubmit={(e) => {
          e.preventDefault()
          if (clean) save(clean === original ? lamp.name : (localized ?? clean))
        }}
      >
        <label>
          {tr('Custom name')}
          <input
            type="text"
            dir="auto"
            maxLength={60}
            value={name}
            placeholder={tr('Light name')}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => setName(e.target.value.replace(/[\u0000-\u001f]/g, ''))}
          />
        </label>
        <button type="submit" className="btn primary" disabled={!clean}>
          {tr('Done')}
        </button>
      </form>
      {children}
    </Dialog>
  )
}

type ControlProps = {
  initial: Lamp | undefined
  pickLamp: (id: string) => void
  pickingLamp: string
  custom: boolean
  editor: ReturnType<typeof useEditor>
  selectLight: (id: string) => void
  solo: string | null
  setSolo: (v: string | null) => void
  active: Lamp[]
  add: (t: Fixture, duplicate?: Lamp) => void
  neutral: boolean
  enableColour: () => void
}
export function Lights({
  initial,
  pickLamp,
  pickingLamp,
  custom,
  editor,
  selectLight,
  solo,
  setSolo,
  active,
  add,
  neutral,
  enableColour,
}: ControlProps) {
  const {
    edit: { rig, selected },
    setLight,
    setRig,
  } = editor
  const [section, setSection] = useState('Light')
  const [editing, setEditing] = useState(false)
  const lamp = rig.lights.find((l) => l.id === selected)
  if (!lamp)
    return (
      <section className="light-editor empty-lights" aria-label={tr('Light controls')}>
        <div className="lamp-strip">
          <span>{tr('No lights')}</span>
          <AddLight
            empty
            add={(t) => {
              add(t)
              setSection('Light')
            }}
          />
        </div>
        <p>{tr('Start with a softbox for gentle shadows or a Fresnel for a focused beam.')}</p>
      </section>
    )
  const limits = rig.lights.length >= MAX_LIGHTS
  const isolated = solo ? rig.lights.find((l) => l.id === solo) : undefined
  const visibleLamp = active.find((l) => l.id === selected)!
  const scale = rig.stage?.scale ?? 1
  const worldDistance = lamp.distance * scale
  const apply = (patch: Partial<Lamp>, field = '') => {
    if (lamp.locked && minimumHeight({ ...lamp, ...patch }) > lamp.height) return
    if (patch.color && neutral) enableColour()
    if (solo && solo !== lamp.id && !passive(lamp.type)) setSolo(null)
    if (patch.color && !patch.temperature) patch.temperature = undefined
    setLight(lamp.id, patch, field)
  }
  // Never advertise a larger size than can be fitted without raising a locked stand.
  let maxSize = 145
  if (lamp.locked) {
    let low = Math.ceil(lamp.size)
    while (low < maxSize) {
      const size = Math.ceil((low + maxSize) / 2)
      if (minimumHeight({ ...lamp, size }) <= lamp.height) low = size
      else maxSize = size - 1
    }
  }
  const temperature = lamp.temperature ?? 5600
  const canRemove =
    rig.lights.length === 1 || rig.lights.some((l) => l.id !== lamp.id && !passive(l.type))
  const faceTarget = rig.stage?.focus ? tr('Focus point') : tr('Face')
  const isFlag = lamp.type === 'Black flag'
  const lockLabel = lamp.locked ? tr('Unlock position') : tr('Lock position')
  const LockIcon = lamp.locked ? LockKeyhole : LockKeyholeOpen
  const flipLock = () => {
    pickLamp('')
    setLight(lamp.id, { locked: !lamp.locked })
  }
  const panel = isFlag && section === 'Colour' ? 'Light' : section
  const toggle = () => {
    setSolo(null)
    setLight(lamp.id, { on: !lamp.on })
  }
  const angle = () => (
    <Slider
      label="Angle"
      min={-180}
      max={180}
      disabled={lamp.locked}
      value={lamp.azimuth}
      unit="°"
      onChange={(azimuth) => apply({ azimuth }, 'azimuth')}
    />
  )
  const height = () => (
    <Slider
      label="Height"
      min={minimumHeight(lamp)}
      max={2.85}
      step={0.01}
      unit=" m"
      disabled={lamp.locked}
      value={lamp.height}
      onChange={(height) => apply({ height }, 'height')}
    />
  )
  const gelButtons = (
    <div className="gels">
      {gels.map(([g, name]) => (
        <button
          key={g}
          aria-label={tr('Gel') + ' ' + g}
          aria-pressed={!neutral && visibleLamp.color.toLowerCase() === g}
          title={tr(name) + ' · ' + g}
          onClick={() => apply({ color: g })}
          style={{ '--gel': g } as CSSProperties}
        >
          {!neutral && visibleLamp.color.toLowerCase() === g && <Check size={13} strokeWidth={2.5} />}
        </button>
      ))}
    </div>
  )
  return (
    <section className="light-editor" aria-label={tr('Light controls')}>
      <div className="lamp-strip">
        <div
          role="group"
          className="lamp-list"
          aria-label={tr('Lights')}
          onKeyDown={(e) => {
            if (!(e.target instanceof HTMLButtonElement)) return
            if (e.key === 'F2') {
              e.preventDefault()
              const index = Array.from(e.currentTarget.children).indexOf(e.target)
              if (index >= 0 && rig.lights[index].id !== selected) selectLight(rig.lights[index].id)
              pickLamp('')
              setEditing(true)
              return
            }
            const buttons = e.currentTarget.children
            const index = Array.from(buttons).indexOf(e.target)
            let next
            if (e.key === 'ArrowRight') next = (index + 1) % buttons.length
            else if (e.key === 'ArrowLeft') next = (index + buttons.length - 1) % buttons.length
            else if (e.key === 'Home') next = 0
            else if (e.key === 'End') next = buttons.length - 1
            else return
            e.preventDefault()
            const target = buttons[next] as HTMLButtonElement
            target.focus({ preventScroll: true })
            selectLight(rig.lights[next].id)
          }}
        >
          {rig.lights.map((l, i) => (
            <button
              key={l.id}
              aria-label={tr('Choose light, {0}', lightName(l.name))}
              tabIndex={l.id === selected ? 0 : -1}
              aria-pressed={selected === l.id}
              aria-keyshortcuts="F2"
              aria-description={selected === l.id ? tr('Edit light') + ' · F2' : undefined}
              data-lit={active[i].on}
              title={
                lightName(l.name) +
                ' · ' +
                tr(l.type) +
                (active[i].on ? '' : ' · ' + tr(solo && l.on ? 'Muted' : 'Off'))
              }
              onClick={() => selectLight(l.id)}
            >
              {active[i].on ? (
                <i className="light-dot" style={{ background: active[i].color }} />
              ) : (
                <EyeOff size={12} />
              )}
              {l.locked && <LockKeyhole size={12} aria-label={tr('Position locked')} />}
              <span className="lamp-name" dir="auto">
                {lightName(l.name)}
              </span>
            </button>
          ))}
        </div>
        <button
          className="add-light edit-light"
          title={tr('Edit light')}
          aria-label={tr('Edit light')}
          aria-haspopup="dialog"
          onClick={() => setEditing(true)}
        >
          <SlidersHorizontal size={14} />
          <span>{tr('Edit light')}</span>
        </button>
        {limits ? (
          <span
            className="full-rig"
            role="status"
            aria-label={tr('Six fixtures maximum')}
            title={tr('Remove a fixture to add another')}
          >
            {MAX_LIGHTS} / {MAX_LIGHTS}
          </span>
        ) : (
          <AddLight
            add={(t) => {
              add(t)
              setSection('Light')
            }}
          />
        )}
      </div>
      <div className="inspector-head">
        {panel === 'Light' ? (
          <label className="fixture-type" title={tr(lightUses[lamp.type])}>
            <FixtureGlyph type={lamp.type} size={17} />
            <span>{tr(lamp.type)}</span>
            {!passive(lamp.type) && (
              <>
                <ChevronDown size={13} />
                <select
                  aria-label={tr('Light type')}
                  value={lamp.type}
                  onChange={(e) => {
                    const type = e.target.value as Fixture
                    apply({ type, size: sizes[type] })
                  }}
                >
                  {types
                    .filter((t) => !passive(t))
                    .map((t) => (
                      <option value={t} key={t}>
                        {tr(t)}
                      </option>
                    ))}
                </select>
              </>
            )}
          </label>
        ) : (
          <button
            className="return"
            onClick={() => {
              pickLamp('')
              setSection('Light')
            }}
            aria-label={tr('Back to light controls')}
          >
            <ArrowLeft size={16} />
            {tr(panel)}
          </button>
        )}
        <div className="light-actions">
          <button
            className="visibility"
            role="switch"
            aria-checked={lamp.on}
            aria-label={tr('{0} in mix', lightName(lamp.name))}
            title={
              tr(lamp.on ? 'Turn off {0}' : 'Turn on {0}', lightName(lamp.name)) +
              (solo ? tr(' and return to the mix') : '')
            }
            onClick={toggle}
          >
            <i aria-hidden="true" />
            {lamp.on ? tr('On') : tr('Off')}
          </button>
          {(isolated || !passive(lamp.type)) && (
            <button
              className={isolated ? 'solo solo-status' : 'solo'}
              aria-pressed={!!isolated}
              title={
                isolated
                  ? tr('{0} only · Return to all lights', lightName(isolated.name))
                  : tr('Show only {0}', lightName(lamp.name))
              }
              aria-label={isolated ? tr('Show all lights') : tr('Isolate {0}', lightName(lamp.name))}
              aria-description={isolated ? tr('{0} only', lightName(isolated.name)) : undefined}
              onClick={() => setSolo(isolated ? null : selected)}
            >
              {isolated && <span>{tr('{0} only', lightName(isolated.name))}</span>}
              <Scan size={14} aria-hidden="true" />
              {isolated ? tr('Show all') : tr('Isolate')}
            </button>
          )}
        </div>
      </div>
      <div key={lamp.id} className="control-panel">
        {panel === 'Light' && (
          <>
            {isFlag ? (
              angle()
            ) : (
              <Slider
                label={lamp.type === 'Reflector' ? 'Reflectivity' : 'Power'}
                min={0}
                max={lamp.type === 'Reflector' ? 100 : 200}
                value={lamp.power}
                unit="%"
                onChange={(power) => apply({ power }, 'power')}
              />
            )}
            <Slider
              label="Size"
              min={4}
              max={maxSize}
              value={lamp.size}
              unit=" cm"
              onChange={(size) => apply({ size }, 'size')}
            />
            {lamp.type === 'Fresnel' && (
              <Slider
                label="Beam"
                min={10}
                max={105}
                unit="°"
                value={lamp.beam}
                onChange={(beam) => apply({ beam }, 'beam')}
              />
            )}

            {isFlag ? (
              height()
            ) : (
              <div className="quick-colours">
                <button onClick={() => setSection('Colour')} title={tr('Kelvin and gel colour')}>
                  {tr('Colour')}
                </button>
                {neutral ? (
                  <button className="restore-colour" onClick={enableColour}>
                    {tr('Mono on · Restore colours')}
                  </button>
                ) : (
                  gelButtons
                )}
                <button
                  aria-label={tr('Edit colour')}
                  className="colour-detail"
                  title={tr('Colour and temperature')}
                  onClick={() => setSection('Colour')}
                >
                  <span style={{ background: visibleLamp.color }} />
                  <ChevronRight size={15} />
                </button>
              </div>
            )}
            <button
              className="position-detail"
              aria-label={tr('Position')}
              title={tr('Change position and aim')}
              onClick={() => setSection('Position')}
            >
              {tr('Position')}
              {lamp.locked && <LockKeyhole size={12} />}
              <span title={tr('Angle')}>
                <RotateCw size={13} />
                {Math.round(lamp.azimuth)}°
              </span>
              <span title={tr('Height')}>
                <ArrowUpDown size={14} />
                {lamp.height.toFixed(2)} m
              </span>
              <span title={tr(custom ? 'Distance' : 'Distance from David')}>
                <MoveHorizontal size={14} />
                {worldDistance.toFixed(2)} m
              </span>
              <ChevronRight size={15} />
            </button>
          </>
        )}
        {panel === 'Colour' && (
          <>
            <div className="setting-line">
              <span>{tr('Gel colour')}</span>
              <Colour
                label={tr('{0} gel', lightName(lamp.name))}
                value={visibleLamp.color}
                change={(color) => apply({ color }, 'color')}
              />
            </div>
            {gelButtons}
            <Slider
              label="White light"
              unit=" K"
              min={2000}
              max={10000}
              step={100}
              value={temperature}
              track="linear-gradient(90deg,#ff952d,#ffdeb7,#fff,#8bbdff)"
              onChange={(k) => apply({ color: kelvin(k), temperature: k }, 'temp')}
            />
            <small className="colour-note">
              {neutral
                ? tr('Choose a colour to switch off Monochrome.')
                : lamp.temperature
                  ? tr('White light is set by temperature.')
                  : tr('Adjust Kelvin to replace the current colour.')}
            </small>
          </>
        )}
        {panel === 'Position' && (
          <>
            <div className="setting-line light-target">
              <button
                className="icon"
                title={lockLabel}
                aria-label={lockLabel}
                aria-pressed={!!lamp.locked}
                onClick={flipLock}
              >
                <LockIcon size={15} />
              </button>
              <span>{tr('Aim at')}</span>
              <label className="select-field">
                <span>
                  {lamp.pick ? tr('Picked point') : lamp.aim === 'Face' ? faceTarget : tr(lamp.aim)}
                </span>
                <ChevronDown size={14} />
                <select
                  aria-label={tr('Aim at')}
                  value={lamp.pick ? 'picked' : lamp.aim}
                  disabled={lamp.locked}
                  onChange={(e) => {
                    pickLamp('')
                    apply({ aim: e.target.value as Lamp['aim'], pick: undefined })
                  }}
                >
                  {lamp.pick && (
                    <option disabled value="picked">
                      {tr('Picked point')}
                    </option>
                  )}
                  <option value="Face">{faceTarget}</option>
                  <option value="Chest">{tr('Chest')}</option>
                  <option value="Backdrop">{tr('Backdrop')}</option>
                </select>
              </label>
              <button
                className="pick-light"
                aria-label={tr('Pick on model')}
                title={tr('Pick on model')}
                disabled={lamp.locked}
                aria-pressed={pickingLamp === lamp.id}
                onClick={() => pickLamp(pickingLamp === lamp.id ? '' : lamp.id)}
              >
                <Crosshair size={15} />
                <span>{tr('Pick on model')}</span>
              </button>
            </div>
            {angle()}
            {height()}
            <Slider
              label="Distance"
              metres={scale === 1 ? undefined : worldDistance}
              min={0.45}
              max={1.84}
              step={0.01}
              unit=" m"
              disabled={lamp.locked}
              value={lamp.distance}
              onChange={(distance) => apply({ distance }, 'distance')}
            />
            <Slider
              label="Roll"
              min={-180}
              max={180}
              unit="°"
              disabled={lamp.locked}
              value={lamp.roll ?? 0}
              onChange={(roll) => apply({ roll }, 'roll')}
            />
          </>
        )}
      </div>
      {editing && (
        <EditLight
          key={'edit-' + lamp.id}
          lamp={lamp}
          close={() => setEditing(false)}
          save={(name) => {
            if (name !== lamp.name) setLight(lamp.id, nameLight(lamp, name, rig.lights))
            setEditing(false)
          }}
        >
          <div className="edit-light-actions">
            <button aria-pressed={!!lamp.locked} onClick={flipLock}>
              <LockIcon size={15} />
              {lockLabel}
            </button>
            <button
              disabled={!initial}
              onClick={() => {
                if (initial) setLight(lamp.id, resetLight(lamp, initial))
                setEditing(false)
              }}
            >
              <RotateCcw size={15} />
              {tr('Reset light')}
            </button>
            <button
              disabled={limits}
              onClick={() => {
                add(lamp.type, lamp)
                setSection('Light')
                setEditing(false)
              }}
            >
              <Copy size={15} />
              {tr('Duplicate light')}
            </button>
            <button
              disabled={!canRemove}
              onClick={() => {
                const lights = rig.lights.filter((l) => l.id !== lamp.id)
                const next = lights[Math.min(rig.lights.indexOf(lamp), lights.length - 1)]
                setSolo(null)
                setRig({ lights }, '', next?.id ?? '')
                setSection('Light')
                setEditing(false)
              }}
            >
              <Trash2 size={15} />
              {tr('Remove light')}
            </button>
          </div>
          {!canRemove && <p>{tr('Remove the reflectors and flags first, or turn this light off.')}</p>}
        </EditLight>
      )}
    </section>
  )
}
