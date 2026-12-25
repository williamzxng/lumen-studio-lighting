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
  ArrowLeft,
  ArrowUpDown,
  MoveHorizontal,
  RotateCw,
  RotateCcw,
  Camera,
  ListRestart,
  ChevronRight,
  Check,
  ChevronDown,
  Ellipsis,
  Scan,
  EyeOff,
  Plus,
  Trash2,
  X,
  Copy,
} from 'lucide-react'
import { kelvin, passive, sizes, types, MAX_LIGHTS, type Lamp, type Fixture, type Rig } from './lighting'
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
}: {
  label: string
  value: number
  min: number
  max: number
  unit?: string
  step?: number
  onChange: (n: number) => void
  track?: string
}) {
  const [entry, setEntry] = useState<string | null>(null)
  const digits = step === 0.01 ? 2 : step === 0.1 ? 1 : 0
  function saveEntry() {
    if (entry?.trim() && Number.isFinite(Number(entry))) {
      const rounded = Number((Math.round(Number(entry) / step) * step).toFixed(digits))
      onChange(Math.max(min, Math.min(max, rounded)))
    }
    setEntry(null)
  }
  const percent = ((value - min) / (max - min)) * 100 + '%'
  return (
    <div className="range-row">
      <span>{label}</span>
      <input
        type="range"
        aria-label={label}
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
          aria-label={label + ' value'}
          title="Enter a value or use the arrow keys"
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
              const start = entry?.trim() && Number.isFinite(Number(entry)) ? Number(entry) : value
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
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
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
          <button aria-label="Close" onClick={close} className="icon">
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
    <label className="colour-input" title={'Choose ' + label.toLowerCase()}>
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
          aria-label="Reset camera rotation"
          title="Reset rotation and both cameras"
        >
          {value ? (
            <RotateCcw size={14} aria-hidden="true" className="turned" />
          ) : (
            <Camera size={14} aria-hidden="true" />
          )}
          <span className="turn-label">
            <span>Rotate </span>camera
          </span>
        </button>
        <input
          type="range"
          aria-label="Rotate camera"
          aria-valuetext={value + '°'}
          title="Drag past either end to keep turning. Scroll while held to continue at the screen edge."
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
            aria-label="Camera angle value"
            title="Type a camera angle in degrees"
            value={entry ?? value}
            onFocus={(e) => e.target.select()}
            onChange={(e) => setEntry(e.target.value)}
            onBlur={() => {
              if (entry?.trim() && Number.isFinite(Number(entry))) {
                const next = dialAngle(Number(entry))
                if (next !== value) update(next, false)
              }
              setEntry(null)
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                e.preventDefault()
                const start = entry?.trim() && Number.isFinite(Number(entry)) ? Number(entry) : value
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
        title="Restore the preset and keep your studio view (R)"
        onClick={resetScene}
      >
        <ListRestart size={16} aria-hidden="true" />
        Reset scene
      </button>
    </div>
  )
}

export function SceneSettings({
  rig,
  rotation,
  update,
  reset,
  close,
}: {
  rig: Rig
  rotation: ReactNode
  update: (r: Partial<Rig>, key: string) => void
  reset: () => void
  close: () => void
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true })
  }, [])
  return (
    <section id="scene-settings" className="light-editor scene-editor" aria-label="Scene settings">
      <div className="scene-head">
        <h2 tabIndex={-1} ref={heading}>
          Scene settings
        </h2>
        <button
          className="btn"
          onClick={reset}
          aria-keyshortcuts="R"
          title="Restore the preset and keep your studio view (R)"
        >
          Reset scene
        </button>
        <button className="btn primary" onClick={close}>
          Done
        </button>
      </div>
      <div className="control-panel scene-settings">
        <div className="setting-line">
          <span>Backdrop</span>
          <Colour
            label="Backdrop colour"
            value={rig.sweep}
            change={(sweep) => update({ sweep }, 'sweep')}
          />
        </div>
        <Slider
          label="Exposure"
          unit=" EV"
          min={-3}
          max={3}
          step={0.1}
          value={rig.exposure}
          onChange={(exposure) => update({ exposure }, 'exposure')}
        />
        <Slider
          label="Bust angle"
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
        <Slider
          label="Zoom"
          unit="%"
          min={65}
          max={190}
          value={rig.zoom}
          onChange={(zoom) => update({ zoom }, 'zoom')}
        />
      </div>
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
        aria-label={first ? 'Add first light' : 'Add light'}
        aria-haspopup="dialog"
      >
        <Plus size={15} />
        <span>{first ? 'Add first light' : 'Add light'}</span>
      </button>
      <div
        className="fixture-picker"
        id={id}
        popover="auto"
        ref={picker}
        role="dialog"
        aria-label="Choose a fixture"
      >
        {types
          .filter((t) => !(first || empty) || !passive(t))
          .map((t) => (
            <button
              key={t}
              aria-label={t}
              data-modifier={passive(t)}
              aria-description={lightUses[t]}
              onClick={() => {
                picker.current!.hidePopover()
                add(t)
              }}
            >
              <FixtureGlyph type={t} size={19} />
              <span>
                {t}
                <small>{lightUses[t]}</small>
              </span>
            </button>
          ))}
      </div>
    </>
  )
}

type ControlProps = {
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
  const [more, setMore] = useState(false)
  const lamp = rig.lights.find((l) => l.id === selected)
  if (!lamp)
    return (
      <section className="light-editor empty-lights" aria-label="Light controls">
        <div className="lamp-strip">
          <span>No lights</span>
          <AddLight
            empty
            add={(t) => {
              add(t)
              setSection('Light')
            }}
          />
        </div>
        <p>Start with a softbox for gentle shadows or a Fresnel for a focused beam.</p>
      </section>
    )
  const limits = rig.lights.length >= MAX_LIGHTS
  const isolated = solo ? rig.lights.find((l) => l.id === solo) : undefined
  const visibleLamp = active.find((l) => l.id === selected)!
  const apply = (patch: Partial<Lamp>, field = '') => {
    if (patch.color && neutral) enableColour()
    if (solo && solo !== lamp.id && !passive(lamp.type)) setSolo(null)
    if (patch.color && !patch.temperature) patch.temperature = undefined
    setLight(lamp.id, patch, field)
  }
  const temperature = lamp.temperature ?? 5600
  const canRemove =
    rig.lights.length === 1 || rig.lights.some((l) => l.id !== lamp.id && !passive(l.type))
  const isFlag = lamp.type === 'Black flag'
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
      value={lamp.height}
      onChange={(height) => apply({ height }, 'height')}
    />
  )
  const gelButtons = (
    <div className="gels">
      {gels.map(([g, name]) => (
        <button
          key={g}
          aria-label={'Gel ' + g}
          aria-pressed={!neutral && visibleLamp.color.toLowerCase() === g}
          title={name + ' · ' + g}
          onClick={() => apply({ color: g })}
          style={{ '--gel': g } as CSSProperties}
        >
          {!neutral && visibleLamp.color.toLowerCase() === g && <Check size={13} strokeWidth={2.5} />}
        </button>
      ))}
    </div>
  )
  return (
    <section className="light-editor" aria-label="Light controls">
      <div className="lamp-strip">
        <div
          role="group"
          className="lamp-list"
          aria-label="Lights"
          onKeyDown={(e) => {
            if (!(e.target instanceof HTMLButtonElement)) return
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
            target.click()
          }}
        >
          {rig.lights.map((l, i) => (
            <button
              key={l.id}
              aria-label={'Choose light, ' + l.name}
              tabIndex={l.id === selected ? 0 : -1}
              aria-pressed={selected === l.id}
              data-lit={active[i].on}
              title={
                l.name + ' · ' + l.type + (active[i].on ? '' : solo && l.on ? ' · Muted' : ' · Off')
              }
              onClick={() => selectLight(l.id)}
            >
              {active[i].on ? (
                <i className="light-dot" style={{ background: active[i].color }} />
              ) : (
                <EyeOff size={12} />
              )}
              <span>{l.name}</span>
            </button>
          ))}
        </div>
        {limits ? (
          <span
            className="full-rig"
            role="status"
            aria-label="Six fixtures maximum"
            title="Remove a fixture to add another"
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
          <label className="fixture-type" title={lightUses[lamp.type]}>
            <FixtureGlyph type={lamp.type} size={17} />
            <span>{lamp.type}</span>
            {!passive(lamp.type) && (
              <>
                <ChevronDown size={13} />
                <select
                  aria-label="Light type"
                  value={lamp.type}
                  onChange={(e) => {
                    const type = e.target.value as Fixture
                    apply({ type, size: sizes[type] })
                  }}
                >
                  {types
                    .filter((t) => !passive(t))
                    .map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                </select>
              </>
            )}
          </label>
        ) : (
          <button
            className="return"
            onClick={() => setSection('Light')}
            aria-label="Back to light controls"
          >
            <ArrowLeft size={16} />
            {panel}
          </button>
        )}
        <div className="light-actions">
          <button
            className="visibility"
            role="switch"
            aria-checked={lamp.on}
            aria-label={lamp.name + ' in mix'}
            title={
              (lamp.on ? 'Turn off ' : 'Turn on ') + lamp.name + (solo ? ' and return to the mix' : '')
            }
            onClick={toggle}
          >
            <i aria-hidden="true" />
            {lamp.on ? 'On' : 'Off'}
          </button>
          {(isolated || !passive(lamp.type)) && (
            <button
              className={isolated ? 'solo solo-status' : 'solo'}
              aria-pressed={!!isolated}
              title={
                isolated ? isolated.name + ' only · Return to all lights' : 'Show only ' + lamp.name
              }
              aria-label={isolated ? 'Show all lights' : 'Isolate ' + lamp.name}
              aria-description={isolated ? isolated.name + ' only' : undefined}
              onClick={() => setSolo(isolated ? null : selected)}
            >
              {isolated && <span>{isolated.name} only</span>}
              <Scan size={14} aria-hidden="true" />
              {isolated ? 'Show all' : 'Isolate'}
            </button>
          )}
          <button
            className="icon"
            aria-label="Light options"
            title="Duplicate or remove"
            onClick={() => setMore(true)}
          >
            <Ellipsis size={17} />
          </button>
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
              max={145}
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
                <button onClick={() => setSection('Colour')} title="Kelvin and gel colour">
                  Colour
                </button>
                {neutral ? (
                  <button className="restore-colour" onClick={enableColour}>
                    Mono on · Restore colours
                  </button>
                ) : (
                  gelButtons
                )}
                <button
                  aria-label="Edit colour"
                  className="colour-detail"
                  title="Colour and temperature"
                  onClick={() => setSection('Colour')}
                >
                  <span style={{ background: visibleLamp.color }} />
                  <ChevronRight size={15} />
                </button>
              </div>
            )}
            <button
              className="position-detail"
              aria-label="Position"
              title="Change position and aim"
              onClick={() => setSection('Position')}
            >
              Position
              <span title="Angle">
                <RotateCw size={13} />
                {Math.round(lamp.azimuth)}°
              </span>
              <span title="Height">
                <ArrowUpDown size={14} />
                {lamp.height.toFixed(2)} m
              </span>
              <span title="Distance from David">
                <MoveHorizontal size={14} />
                {lamp.distance.toFixed(2)} m
              </span>
              <ChevronRight size={15} />
            </button>
          </>
        )}
        {panel === 'Colour' && (
          <>
            <div className="setting-line">
              <span>Gel colour</span>
              <Colour
                label={lamp.name + ' gel'}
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
                ? 'Choose a colour to switch off Monochrome.'
                : lamp.temperature
                  ? 'White light is set by temperature.'
                  : 'Adjust Kelvin to replace the current colour.'}
            </small>
          </>
        )}
        {panel === 'Position' && (
          <>
            <div className="setting-line">
              Aim at{' '}
              <label className="select-field">
                <span>{lamp.aim}</span>
                <ChevronDown size={14} />
                <select
                  aria-label="Aim at"
                  value={lamp.aim}
                  onChange={(e) => apply({ aim: e.target.value as Lamp['aim'] })}
                >
                  <option>Face</option>
                  <option>Chest</option>
                  <option>Backdrop</option>
                </select>
              </label>
            </div>
            {angle()}
            {height()}
            <Slider
              label="Distance"
              min={0.45}
              max={1.84}
              step={0.01}
              unit=" m"
              value={lamp.distance}
              onChange={(distance) => apply({ distance }, 'distance')}
            />
          </>
        )}
      </div>
      {more && (
        <Dialog name={lamp.name + ' light'} close={() => setMore(false)}>
          <div className="light-picker">
            <button
              disabled={limits}
              onClick={() => {
                add(lamp.type, lamp)
                setMore(false)
              }}
            >
              <Copy />
              Duplicate light
            </button>
            <button
              disabled={!canRemove}
              onClick={() => {
                const lights = rig.lights.filter((l) => l.id !== lamp.id)
                setSolo(null)
                setRig({ lights }, '', lights[0]?.id ?? '')
                setMore(false)
              }}
            >
              <Trash2 />
              Remove light
            </button>
          </div>
          {!canRemove && <p>Remove the reflectors and flags first, or turn this light off.</p>}
        </Dialog>
      )}
    </section>
  )
}
