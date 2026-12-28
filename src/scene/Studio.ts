import { pendingLighting } from './prepareLighting'
import { tr, lightName } from '../i18n'
import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { beginScrub } from '../continuousDrag'
import {
  clamp,
  MAX_LIGHTS,
  neutralColour,
  passive,
  position,
  target,
  cameraPosition,
  cameraDefaults,
  exposureEV,
  portraitCamera,
  dimensions,
  wrap,
  localEdit,
  spacingGain,
  type Lamp,
  type Rig,
} from '../lighting'
import { StudioView } from './studioView'
import { placeSubject, placePodium } from './frameCamera'
import { cyclorama, loadHead, pedestalGeometry, release } from './model'
import { displayTransform } from './colour'
import { setLighting } from './emitters'
import {
  setUniforms,
  CameraFeed,
  studioReflections,
  studioBackground,
  stageMaterial,
  pedestalMaterial,
  studioSubject,
  aimBeam,
} from './stage'
import { fixture, photoCamera, contact } from './equipment'
import { cameraBlue, cameraGripRadius, cameraMarker } from './cameraMarker'
import { subjectBounds, measurementLabel, trackLabel, type Bounds, type Label } from './markerBounds'
import { lessonNote } from './lessonNote'
import { beginLightDrag, dragLight, lift, labelLayout, constrainGrip, type LightDrag } from './movement'

type Handlers = {
  select: (id: string) => void
  dismiss?: () => void
  isolate?: (id: string | null) => void
  toggle?: (id: string) => void
  move: (id: string, patch: Partial<Lamp>, pointer?: boolean) => void
  camera?: (angle: number) => void
  selectCamera?: () => void
  basis?: HTMLElement
  leaveTop?: () => void
  release: () => void
}
type Drag = { pointer: number; motion: LightDrag; click: boolean; wasSolo: boolean; closeOnTap: boolean }
// Layout uses the whole toolbar, but the pin and its leader live at the name.
type PinAnchor = Label & { shift: number }
const amber = 0xffb465
const rad = T.MathUtils.degToRad

function floorMarks() {
  const coords: number[] = []
  const segment = (a: number, r: number, b: number, q: number) =>
    coords.push(r * Math.sin(a), 0.006, r * Math.cos(a), q * Math.sin(b), 0.006, q * Math.cos(b))
  for (let i = 0; i < 144; i++) {
    const a = rad(i * 2.5),
      b = rad((i + 1) * 2.5)
    segment(a, 1.58, b, 1.58)
    segment(a, 1.58, a, 1.58 + (i % 18 === 0 ? 0.11 : i % 6 === 0 ? 0.068 : 0.025))
    if (i % 2 === 0) segment(a, 0.95, b, 0.95)
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(coords, 3))
  return new T.LineSegments(
    g,
    new T.LineBasicMaterial({ color: 0xeeeae3, transparent: true, opacity: 0.24, depthWrite: false }),
  )
}

function cameraTrack() {
  const points = Array.from({ length: 180 }, (_, i) => {
    const a = rad(i * 2)
    return new T.Vector3(Math.sin(a) * portraitCamera[2], 0.009, Math.cos(a) * portraitCamera[2])
  })
  return new T.LineLoop(
    new T.BufferGeometry().setFromPoints(points),
    new T.LineBasicMaterial({
      color: cameraBlue,
      toneMapped: false,
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
    }),
  )
}

function makePin() {
  const wrap = document.createElement('div')
  wrap.className = 'pin'
  const name = document.createElement('button')
  name.className = 'pin-name'
  const text = document.createElement('span')
  text.dir = 'auto'
  name.append(text)
  const up = document.createElement('button')
  up.className = 'pin-height'

  up.innerHTML =
    '<svg width="15" height="16" viewBox="0 0 16 18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2v14M4 6l4-4 4 4M4 12l4 4 4-4"/></svg>'
  function action(kind: string, path: string) {
    const button = document.createElement('button')
    button.className = 'pin-action pin-' + kind
    button.innerHTML =
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' +
      path +
      '"/></svg>'
    return button
  }
  const power = action('power', 'M12 3v9M6.1 6.1a8.5 8.5 0 1 0 11.8 0')
  power.setAttribute('role', 'switch')
  const isolate = action(
    'solo',
    'M8 3H5a2 2 0 0 0-2 2v3m13-5h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3m13-5v3a2 2 0 0 1-2 2h-3M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  )
  const tools = document.createElement('div')
  tools.className = 'pin-tools'
  tools.append(power, isolate, up)
  wrap.append(name, tools)
  return wrap
}

export class Studio {
  private canvas: HTMLCanvasElement
  private renderer: T.WebGLRenderer
  private camera = new T.PerspectiveCamera(22, 1, 0.08, 90)
  private controls: OrbitControls
  private scene = new T.Scene()
  private lighting = setUniforms()
  private reflections: T.WebGLRenderTarget
  private markers: HTMLDivElement
  private lamps: ReturnType<typeof fixture>[] = []
  private feed = new CameraFeed(this.lighting)
  private photo = photoCamera(this.feed.target.texture)
  private head?: ReturnType<typeof studioSubject>
  editingModel = false
  private subjectRig?: Rig
  private david?: T.BufferGeometry
  private custom?: T.BufferGeometry
  private current: Lamp[] = []
  private spill: T.SpotLight[] = []
  private selected = ''
  private observer: ResizeObserver
  private handlers: Handlers
  private ray = new T.Raycaster()
  private drag?: Drag
  private endOrbit?: () => void
  private previousLabels?: Label[]
  private anchors?: PinAnchor[]
  private displayed?: Label[]
  private labelsAt = 0
  private settle = 0
  private reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  private subject?: Bounds
  private readout?: Label
  private labelGrip?: Pick<LightDrag, 'lamp' | 'grip'>
  private stopped = false
  private raf = 0
  private view: StudioView
  private get top() {
    return this.view.top
  }
  private stage = new T.Group()
  private cove: T.Mesh
  private podium: T.Mesh
  private podiumShadow: T.Mesh
  private cameraDrag?: {
    start: T.Vector2
    moved: boolean
    pointer: number
    plane: T.Plane
    offset: T.Vector3
    last: T.Vector3
    angle: number
  }
  private topTouch?: { pointer: number; x: number; y: number }
  private cameraHover = false
  private baseHover?: string
  private floorPlane = new T.Plane(new T.Vector3(0, 1, 0), 0)
  private lesson = false
  private noteAt?: ReturnType<typeof lessonNote>
  private solo: string | null = null
  private coarse = window.matchMedia('(pointer: coarse)')
  private aim = new T.Line(
    new T.BufferGeometry().setFromPoints([new T.Vector3(), new T.Vector3()]),
    new T.LineDashedMaterial({
      color: amber,
      transparent: true,
      opacity: 0.88,
      dashSize: 0.05,
      gapSize: 0.033,
      depthWrite: false,
    }),
  )
  private marks = floorMarks()
  private track = cameraTrack()
  private cameraFoot = cameraMarker()
  private beam = aimBeam()

  constructor(canvas: HTMLCanvasElement, markers: HTMLDivElement, handlers: Handlers) {
    this.handlers = handlers
    this.canvas = canvas
    this.markers = markers
    const r = (this.renderer = new T.WebGLRenderer({ canvas, antialias: true }))
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1.5, 2))
    r.toneMapping = T.ACESFilmicToneMapping
    r.toneMappingExposure = 1.06
    r.shadowMap.enabled = true
    r.shadowMap.autoUpdate = false
    r.shadowMap.needsUpdate = true
    r.shadowMap.type = T.PCFShadowMap
    this.scene.background = studioBackground
    this.reflections = studioReflections(r)
    this.scene.environment = this.reflections.texture
    this.scene.environmentIntensity = 0.95
    const floor = new T.Mesh(new T.PlaneGeometry(52, 52), stageMaterial(this.lighting))
    floor.rotation.x = -Math.PI / 2
    floor.receiveShadow = true
    const cove = (this.cove = new T.Mesh(cyclorama(), stageMaterial(this.lighting, true)))
    // The first two triangles are the portrait floor. Keep just the
    // curved return and wall, joining a full floor at the tangent.
    cove.geometry.setDrawRange(6, Infinity)
    cove.receiveShadow = true
    cove.renderOrder = -5
    this.stage.add(cove, floor, this.marks)
    this.scene.add(this.stage)
    for (let i = 0; i < MAX_LIGHTS; i++) {
      const spot = new T.SpotLight(0xffffff, 0, 6)
      this.spill.push(spot)
      this.scene.add(spot, spot.target)
    }
    const plinth = (this.podium = new T.Mesh(pedestalGeometry(), pedestalMaterial(this.lighting)))
    plinth.name = 'Stone pedestal'
    this.stage.add(plinth)
    plinth.castShadow = plinth.receiveShadow = true
    this.podiumShadow = contact(this.scene, 0.59, 0.86)
    const overhead = new T.DirectionalLight(0xfff3e3, 1.06)
    overhead.position.set(-2.5, 6, 1.5)
    overhead.castShadow = true
    overhead.shadow.mapSize.set(1536, 1536)
    Object.assign(overhead.shadow.camera, { left: -3, right: 3, bottom: -3, top: 3, near: 0.5, far: 14 })
    overhead.shadow.normalBias = 0.005
    overhead.shadow.bias = -0.00025
    overhead.shadow.radius = 4.25
    const edge = new T.DirectionalLight(0xdfeaff, 1.48)
    edge.position.set(2, 0.85, -3)
    const pool = new T.SpotLight(0xfff8ed, 26, 7, 0.67, 0.98)
    pool.position.set(-0.2, 3.9, 0.65)
    this.aim.frustumCulled = false
    this.aim.renderOrder = 5
    this.aim.visible = false
    this.photo.add(this.cameraFoot)
    this.scene.add(
      new T.HemisphereLight(0xf5f6ff, 0xbabac5, 0.42),
      edge,
      overhead,
      pool,
      this.aim,
      this.track,
      this.beam,
      this.photo,
    )
    this.controls = new OrbitControls(this.camera, canvas)
    this.controls.enablePan = false
    this.controls.maxPolarAngle = 1.33
    this.controls.rotateSpeed = 0.66
    this.controls.zoomSpeed = 0.58
    this.view = new StudioView(this.camera, this.controls)
    this.controls.addEventListener('change', () => {
      this.subject = undefined
      this.labelGrip = undefined
      if (!this.view.moving) this.draw()
    })
    this.resize()
    this.observer = new ResizeObserver(this.resize)
    this.observer.observe(canvas)
    if (handlers.basis) this.observer.observe(handlers.basis)
    canvas.addEventListener('webglcontextlost', this.suspend)
    canvas.addEventListener('webglcontextrestored', this.restore)
    canvas.addEventListener('pointerdown', this.down, true)
    canvas.addEventListener('wheel', this.wheel, { capture: true, passive: false })
    canvas.addEventListener('pointermove', this.move, true)
    canvas.addEventListener('pointerleave', this.unhover)
    canvas.addEventListener('pointerup', this.up, true)
    canvas.addEventListener('pointercancel', this.up, true)
    canvas.addEventListener('lostpointercapture', this.up, true)
    markers.addEventListener('pointerdown', this.down, true)
    markers.addEventListener('click', this.pinClick)
    markers.addEventListener('keydown', this.nudge)
    Promise.all([loadHead('stand-in'), displayTransform()]).then(([g, lut]) => {
      if (this.stopped) {
        lut.dispose()
        g.dispose()
        return
      }
      this.lighting.displayLut.value = lut
      this.david = g
      this.head = studioSubject(this.custom ?? g, this.lighting)
      this.feed.mount(this.custom ?? g)
      this.renderer.shadowMap.needsUpdate = true
      if (this.subjectRig) placeSubject(this.head, this.subjectRig)
      this.head.castShadow = this.head.receiveShadow = true
      this.scene.add(this.head)
      this.draw()
    })
  }

  setSubject(geometry?: T.BufferGeometry) {
    this.custom = geometry
    if (geometry)
      pendingLighting(geometry)?.then((ready) => {
        if (!ready || this.stopped || this.custom !== geometry) return
        this.feed.restore()
        this.draw()
      })
    const next = geometry ?? this.david
    if (!this.head || !next) return
    this.head.mount(next)
    this.feed.mount(next)
    this.subject = undefined
    this.renderer.shadowMap.needsUpdate = true
    this.draw()
  }

  home = (top = false, restore = false) => {
    this.endOrbit?.()
    this.view.go(top, !this.reducedMotion.matches, restore && !top && this.top)
    this.draw()
  }

  private fitObjects = () => {
    const objects: T.Object3D[] = [this.photo, ...this.lamps.map((lamp) => lamp.group)]
    if (this.podium.visible) objects.push(this.podium)
    if (this.head) objects.push(this.head)
    return objects
  }

  private orbit(dx: number, dy: number) {
    if (this.top) {
      this.view.go(false, !this.reducedMotion.matches, true)
      this.handlers.leaveTop?.()
      this.draw()
    }
    this.view.rotate(dx, dy)
  }

  // A horizontal trackpad swipe (or Shift + wheel) has no screen edge.
  // Leave pinch and vertical wheel events entirely to OrbitControls.
  private wheel = (e: WheelEvent) => {
    if (e.ctrlKey || e.metaKey) return
    const horizontal = Math.abs(e.deltaX) > Math.abs(e.deltaY)
    const dx = horizontal ? e.deltaX : e.shiftKey ? e.deltaY : 0
    if (!dx) return
    e.preventDefault()
    e.stopImmediatePropagation()
    if (this.drag || this.cameraDrag || this.endOrbit) return
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? this.canvas.clientWidth : 1
    this.orbit(-dx * unit * 0.55, 0)
  }

  private suspend = (event: Event) => {
    event.preventDefault()
    this.endOrbit?.()
    cancelAnimationFrame(this.raf)
    this.raf = 0
    cancelAnimationFrame(this.settle)
    // Drop the lost target while its old context still owns it.
    this.scene.environment = null
    this.reflections.dispose()
  }

  private restore = () => {
    // The work-light reflection map, unlike uploaded textures, lives
    // only in a render target and needs to be painted again.
    this.feed.restore()
    this.reflections = studioReflections(this.renderer)
    this.scene.environment = this.reflections.texture
    this.renderer.shadowMap.needsUpdate = true
    this.draw()
  }

  private resize = () => {
    const w = this.canvas.clientWidth,
      h = this.canvas.clientHeight
    if (!w || !h) return
    this.labelGrip = undefined
    this.subject = undefined
    this.previousLabels = undefined
    this.displayed = undefined
    cancelAnimationFrame(this.settle)
    const dpr = this.renderer.getPixelRatio()
    const changed =
      this.canvas.width !== Math.floor(w * dpr) || this.canvas.height !== Math.floor(h * dpr)
    if (changed) this.renderer.setSize(w, h, false)
    const baseline = this.handlers.basis?.clientWidth
    this.view.project(baseline ? w / baseline : 1)
    if (changed && this.current.length) {
      cancelAnimationFrame(this.raf)
      this.paint()
    } else this.draw()
  }

  update(
    rig: Rig,
    selected: string,
    lesson = false,
    solo: string | null = null,
    mix = rig.lights,
    setup?: Lamp[],
  ) {
    const settings = rig.camera ?? cameraDefaults
    const spread = Math.max(1, rig.stage?.scale ?? 1)
    this.cove.position.z = -2.55 * (spread - 1)
    this.cove.scale.x = spread
    this.view.frameTripod(settings.distance, Math.max(0, ...rig.lights.map((l) => l.distance)))
    if (setup && this.view.frameSetup(setup)) {
      this.subject = undefined
      this.previousLabels = undefined
      this.displayed = undefined
    }
    if (!lesson || selected !== this.selected) this.noteAt = undefined
    this.lesson = lesson
    this.solo = solo
    const stageAngle = rad(rig.sceneTurn ?? 0)
    if (this.stage.rotation.y !== stageAngle) {
      this.stage.rotation.y = stageAngle
      this.renderer.shadowMap.needsUpdate = true
    }
    const cameraAngle = rad(rig.cameraAngle ?? 0)
    if (
      this.photo.rotation.y !== cameraAngle ||
      this.subjectRig?.stage?.scale !== rig.stage?.scale ||
      this.photo.body.position.y !== settings.height ||
      this.track.scale.x !== settings.distance / portraitCamera[2]
    ) {
      this.photo.position.fromArray(cameraPosition(rig.cameraAngle, settings)).setY(0)
      this.photo.fit(settings.height, 1)
      this.track.scale.setScalar(settings.distance / portraitCamera[2])
      this.photo.rotation.y = cameraAngle
      this.renderer.shadowMap.needsUpdate = true
    }
    // Reuse the same stand and head through all property edits, including size.
    const amount = Number(rig.monochrome ?? 0)
    const modeChanged = this.lighting.monochrome.value !== amount
    this.lighting.exposure.value = exposureEV(rig)
    this.lighting.monochrome.value = amount
    this.lighting.emptySet.value = rig.lights.length === 0
    placePodium(this.podium, rig)
    this.podiumShadow.visible = this.podium.visible
    this.podiumShadow.scale.setScalar(this.podium.scale.x)
    setLighting(this.lighting, rig)
    this.head?.finish(!!rig.modelOriginal)
    // Swivel just the camera head. The legs stay planted on the rail.
    const aim = this.feed.update(rig)
    this.photo.body.quaternion.copy(this.photo.quaternion).invert().multiply(aim)
    const poseChanged =
      this.subjectRig?.turn !== rig.turn ||
      this.subjectRig.stage !== rig.stage ||
      this.subjectRig.modelPose !== rig.modelPose ||
      (rig.modelPose && this.subjectRig.sceneTurn !== rig.sceneTurn)
    if (
      poseChanged ||
      this.current.length !== rig.lights.length ||
      this.current.some((l, i) => {
        const next = rig.lights[i]
        return (
          l.type !== next.type ||
          l.height !== next.height ||
          l.azimuth !== next.azimuth ||
          l.distance !== next.distance ||
          l.aim !== next.aim ||
          l.aimTurn !== next.aimTurn ||
          l.roll !== next.roll ||
          l.aimPoint !== next.aimPoint ||
          l.size !== next.size
        )
      })
    )
      this.renderer.shadowMap.needsUpdate = true
    if (poseChanged) this.subject = undefined
    if (
      this.current.length !== rig.lights.length ||
      this.current.some((l, i) => l.id !== rig.lights[i].id)
    ) {
      this.previousLabels = undefined
      this.displayed = undefined
      cancelAnimationFrame(this.settle)
    }
    this.subjectRig = rig
    if (this.head) placeSubject(this.head, rig)
    if (this.labelGrip && !this.drag) {
      // Compare with the drop pose, since the last edit may arrive after up.
      const old = this.labelGrip.lamp
      const next = rig.lights.find((l) => l.id === selected)
      if (
        old.id !== selected ||
        !next ||
        Math.abs(wrap(old.azimuth - next.azimuth)) > 1e-7 ||
        old.distance !== next.distance ||
        old.height !== next.height
      )
        this.labelGrip = undefined
    }
    this.current = rig.lights
    this.selected = selected
    for (let i = 0; i < Math.max(this.lamps.length, this.current.length); i++) {
      const l = this.current[i],
        old = this.lamps[i]
      const spill = this.spill[i]
      if (old && old.type !== l?.type) {
        this.scene.remove(old.group)
        release(old.group)
      }
      if (!l) {
        spill.intensity = 0
        continue
      }
      const active = l.id === selected
      if (!old || old.type !== l.type) {
        this.lamps[i] = fixture(l.type)
        this.scene.add(this.lamps[i].group)
      }
      // The miniature bust and LCD are shaded with the original gels.
      // Only the physical indicator, diffuser and label need a grey swatch.
      const colour = neutralColour(l.color, amount)
      this.lamps[i].update(rig.monochrome ? { ...l, color: colour } : l, active)
      spill.position.fromArray(position(l))
      spill.target.position.fromArray(target(l))
      spill.distance = 6 * spread
      spill.intensity =
        l.on && !passive(l.type) ? l.power * spacingGain(l) * (l.aim === 'Backdrop' ? 0.24 : 0.065) : 0
      spill.color.set(colour)
      spill.angle = l.type === 'Fresnel' ? rad(l.beam / 2) : 1.18
      spill.penumbra = 0.93

      const pin = (this.markers.children[i] as HTMLElement) || makePin()
      const name = pin.firstElementChild as HTMLButtonElement
      const tools = pin.lastElementChild as HTMLElement
      const handle = tools.lastElementChild as HTMLButtonElement
      pin.dataset.id = l.id
      pin.classList.toggle('selected', active)
      pin.classList.toggle('off', !l.on)
      pin.classList.toggle('modifier', passive(l.type))
      const label = lightName(l.name)
      handle.disabled = !!l.locked
      pin.classList.toggle('locked', !!l.locked)
      handle.title = l.locked ? tr('Position locked') : tr('Drag up or down to change height')
      const action = lesson
        ? tr('Step {0} of {1}', i + 1, this.current.length)
        : active
          ? tr('Click to hide controls')
          : tr('Click to select')
      const state =
        (l.locked ? tr('Position locked') + ' · ' : '') +
        tr(l.type) +
        (l.on ? '' : ' · ' + tr(solo && !passive(l.type) ? 'Muted' : 'Off')) +
        ' · ' +
        action
      if (name.dataset.state !== state || name.textContent !== label) {
        name.dataset.state = state
        name.title =
          label + ' · ' + state + (l.locked ? '' : ' · ' + tr('Drag to move or use the arrow keys'))
        name.setAttribute('aria-description', state)
        name.firstElementChild!.textContent = label
      }
      if (lesson) name.dataset.step = String(i + 1)
      else delete name.dataset.step
      if (lesson && active) name.setAttribute('aria-current', 'step')
      else name.removeAttribute('aria-current')
      name.setAttribute(
        'aria-label',
        lesson ? tr('Step {0}, {1}', i + 1, label) : tr('Select {0} in studio', label),
      )
      name.setAttribute('aria-pressed', String(active))
      tools.inert = !active
      const power = tools.children[0] as HTMLButtonElement
      const isolate = tools.children[1] as HTMLButtonElement
      power.hidden = lesson
      isolate.hidden = lesson || passive(l.type)
      isolate.setAttribute('aria-pressed', String(solo === l.id))
      if (active && !lesson) {
        const on = mix[i]?.on ?? l.on
        power.setAttribute('aria-checked', String(on))
        power.setAttribute('aria-label', tr('{0} power in studio', label))
        power.title =
          tr(on ? 'Turn off {0}' : 'Turn on {0}', label) + (solo ? tr(' and return to the mix') : '')
        isolate.title = solo === l.id ? tr('Show all lights') : tr('Isolate {0}', label)
        isolate.setAttribute('aria-label', tr('{0} in studio', isolate.title))
      }
      handle.setAttribute('aria-label', tr('Adjust {0} height', label))
      pin.style.setProperty('--tint', colour)
      if (!pin.parentElement) this.markers.append(pin)
    }
    while (this.markers.childElementCount > this.current.length) this.markers.lastElementChild!.remove()
    this.lamps.length = this.current.length
    if (modeChanged && !this.stopped) {
      cancelAnimationFrame(this.raf)
      this.paint()
      return
    }
    this.draw()
  }

  private draw = () => {
    cancelAnimationFrame(this.settle)
    if (this.raf || this.stopped) return
    this.raf = requestAnimationFrame(this.paint)
  }

  private paint = () => {
    cancelAnimationFrame(this.settle)
    this.raf = 0
    const width = this.canvas.clientWidth,
      height = this.canvas.clientHeight
    if (!width || !height) return
    if (this.view.advance(performance.now())) {
      this.subject = undefined
      if (this.view.moving) this.draw()
    }
    // Fit once per visible frame after the fixtures and viewport have updated.
    // A hidden mobile studio picks up the latest spacing when it reopens.
    this.view.fitSpacing(this.subjectRig?.stage?.scale ?? 1, this.fitObjects)
    const i = this.current.findIndex((l) => l.id === this.selected)
    const selected = this.lamps[i],
      l = this.current[i]
    const dragging = !!this.drag?.motion.changed
    this.marks.material.opacity = this.top || dragging ? 0.38 : 0.16
    for (const lamp of this.lamps) {
      const id = lamp.group.userData.id
      lamp.collar.visible = id === this.selected || id === this.baseHover
      lamp.collar.material.color.setHex(id === this.selected ? amber : 0xf5dfbd)
    }
    this.track.visible = this.cameraHover || !!this.cameraDrag
    this.cameraFoot.visible = this.track.visible
    this.aim.visible = !!selected && l.on && !this.cameraDrag
    this.beam.visible = this.aim.visible && l.power > 0 && !passive(l.type)
    if (selected) {
      const origin = selected.pivot.position
      const beam = this.beam,
        u = beam.material.uniforms
      const size = dimensions(l),
        distance = selected.aim.distanceTo(origin)
      beam.position.copy(origin)
      beam.lookAt(selected.aim)
      if (l.roll) beam.rotateZ(-rad(l.roll))
      beam.scale.z = distance
      u.tint.value.set(l.color).convertLinearToSRGB()
      u.energy.value =
        (dragging ? 0.092 : this.top ? 0.057 : 0.03) * Math.min(1, Math.sqrt(l.power / 55))
      const cone = l.type === 'Fresnel' ? Math.min(0.48, Math.tan(rad(l.beam) * 0.5) * distance) : 0.22
      u.shape.value.set(Math.max(0.04, size[0] * 0.45), Math.max(0.04, size[1] * 0.45), cone)
      this.aim.geometry.setFromPoints([selected.pivot.position, selected.aim])
      this.aim.computeLineDistances()
      this.aim.material.opacity = dragging || this.top ? 0.97 : 0.77
    }
    const lifting = this.drag?.motion.lifting
    const measurement =
      dragging && l
        ? lifting
          ? tr('{0} m high', l.height.toFixed(2))
          : Math.round(localEdit(l, l.aimTurn).azimuth!) + '°  ·  ' + l.distance.toFixed(2) + ' m'
        : ''
    this.feed.render(this.renderer)
    this.renderer.render(this.scene, this.camera)
    if (this.editingModel) return
    if (this.head && !this.subject) this.subject = subjectBounds(this.head, this.camera, width, height)
    // A low backdrop light often sits directly behind a large softbox.
    // In perspective, point to the visible lower stand beneath it.
    const onStand = (j: number) => !this.top && this.current[j].aim === 'Backdrop'
    const monitor = this.photo.position.clone().setY(this.photo.body.position.y).project(this.camera)
    const hardware = [{ x: (monitor.x * 0.5 + 0.5) * width, y: (0.5 - monitor.y * 0.5) * height }]
    const anchors = this.lamps.map(({ anchor, foot }, index) => {
      if (onStand(index)) {
        const head = anchor.clone().project(this.camera)
        hardware.push({ x: (head.x * 0.5 + 0.5) * width, y: (0.5 - head.y * 0.5) * height })
      }
      const point = onStand(index) ? foot.clone().setY(foot.y * 0.5) : anchor.clone()
      point.project(this.camera)
      const pin = this.markers.children[index] as HTMLElement
      const nameWidth = pin.offsetWidth
      const toolsWidth = index === i ? (pin.lastElementChild as HTMLElement).offsetWidth : 0
      // Choose the side only when opening. Keep it throughout a drag.
      const previous = this.displayed?.[index]
      if (toolsWidth && (!previous || !this.anchors?.[index]?.shift)) {
        const x = previous?.x ?? width / 2
        const room = nameWidth / 2 + toolsWidth + 6
        pin.classList.toggle('opens-left', width - x < room && x >= room)
      }
      return {
        x: (point.x * 0.5 + 0.5) * width,
        y: (0.5 - point.y * 0.5) * height,
        w: nameWidth + toolsWidth,
        shift: (pin.classList.contains('opens-left') ? -toolsWidth : toolsWidth) / 2,
      }
    })
    // Releasing a label keeps it where it was dropped, even if the
    // lamp has crossed the centre and automatic layout would flip sides.
    const fixed =
      this.labelGrip && i >= 0
        ? constrainGrip(
            this.labelGrip.grip,
            anchors[i],
            width,
            height,
            this.subject,
            this.previousLabels?.[i],
            anchors[i].shift,
          )
        : undefined
    this.readout =
      fixed && measurement
        ? measurementLabel(
            fixed,
            lifting ? 82 : 103,
            width,
            height,
            this.subject,
            this.previousLabels?.filter((_, j) => j !== i),
            this.readout,
          )
        : undefined
    // Compare against the previous slot in lamp-relative coordinates so a
    // moving light doesn't repeatedly lose its slot to a stationary one.
    const prior = this.previousLabels?.map((p, j) => ({
      x: p.x + anchors[j].x - this.anchors![j].x + anchors[j].shift - this.anchors![j].shift,
      y: p.y + anchors[j].y - this.anchors![j].y,
      w: anchors[j].w,
    }))
    // The lesson moves the current number to make room for the caption.
    // Feeding that change back into the pin layout can cause oscillation.
    const layout = labelLayout(
      anchors,
      width,
      height,
      i,
      fixed,
      this.lesson && !dragging ? undefined : prior,
      this.subject,
      this.readout,
      hardware,
    )
    if (this.lesson && i >= 0) {
      const note = this.markers.parentElement?.querySelector<HTMLElement>('.lesson-note')
      if (note) {
        const hide = dragging || this.view.moving || !!this.cameraDrag
        note.classList.toggle('moving', hide)
        if (!hide) {
          const foot = this.photo.position.clone().project(this.camera)
          const camera = [
            hardware[0],
            { x: (foot.x * 0.5 + 0.5) * width, y: (0.5 - foot.y * 0.5) * height },
          ]
          this.noteAt = lessonNote(
            i,
            layout,
            anchors,
            this.subject,
            width,
            height,
            note.offsetWidth,
            note.offsetHeight,
            this.noteAt,
            camera,
          )
          const { x, y, pin } = this.noteAt
          layout[i] = pin
          note.style.transform = `translate3d(${Math.round(x)}px,${Math.round(y)}px,0) translate(-50%, -50%)`
          note.style.setProperty('--tip', pin.x - x + 'px')
          note.classList.toggle('below', pin.y < y)
        }
      }
    }
    const hint = this.markers.nextElementSibling
    if (hint) {
      // Keep the same unobtrusive line, but explain a drag that
      // cannot change the portrait while the inspector is out of view.
      const off = l && !this.lesson && !l.on
      const zero = l && !this.lesson && l.on && l.type !== 'Black flag' && !l.power
      const click = tr(this.coarse.matches ? 'Tap a name for controls' : 'Click a name for controls')
      const floor = tr(this.top ? 'Drag floor for 3D' : 'Drag floor to orbit')
      let text = this.current.length && width >= 415 ? click + '  ·  ' + floor : floor
      if (this.lesson) text = ''
      if (off) text = tr('{0} is off', lightName(l.name))
      if (zero)
        text = tr(
          '{0} is at 0%  ·  Raise {1}',
          lightName(l.name),
          tr(l.type === 'Reflector' ? 'Reflectivity' : 'Power'),
        )
      if (dragging) text = this.readout ? '' : measurement
      if (this.baseHover) text = tr('Drag the stand to move the light along the floor')
      if (this.cameraHover) text = tr('Click for camera controls or drag to rotate.')
      if (this.cameraDrag) text = tr('Camera angle') + ' · ' + Math.round(this.cameraDrag.angle) + '°'
      hint.classList.toggle('inactive', !dragging && !!(off || zero))
      if (hint.textContent !== text) hint.textContent = text
      hint.classList.toggle(
        'moving',
        dragging || !!this.cameraDrag || this.cameraHover || !!this.baseHover,
      )
    }
    this.previousLabels = layout
    this.placeLabels(anchors, fixed ? i : -1, performance.now())
    layout.forEach((_, j) => {
      const pin = this.markers.children[j] as HTMLElement
      if (i === j && this.readout) {
        const { x, y } = this.displayed![j]
        if (pin.dataset.measure !== measurement) pin.dataset.measure = measurement
        pin.style.setProperty('--measure-x', this.readout.x - x + anchors[j].shift + 'px')
        pin.style.setProperty('--measure-y', this.readout.y - y + 'px')
        pin.style.setProperty('--measure-width', this.readout.w + 'px')
      } else if (pin.dataset.measure) delete pin.dataset.measure
    })
  }

  // Settle layout corrections on the DOM alone. No extra WebGL frames or
  // shadow passes are needed once the studio stops moving.
  private placeLabels(anchors: PinAnchor[], fixed: number, start: number) {
    const layout = this.previousLabels
    if (!layout || layout.length !== anchors.length) return
    const now = performance.now()
    const elapsed = now - this.labelsAt
    this.labelsAt = now
    let moving = false
    // Only count higher-priority labels, so two moving names never chase
    // one another. In tight corners let the final slots take precedence.
    const neighbours = fixed < 0 || now - start >= 160 ? [] : [layout[fixed]]
    const width = this.canvas.clientWidth,
      height = this.canvas.clientHeight
    this.displayed = layout.map((to, j) => {
      const last = this.displayed?.[j]
      // Rebase both centres onto the same name before easing any corrections.
      const shift = anchors[j].shift
      const from = last && { x: last.x + shift - this.anchors![j].shift, y: last.y, w: to.w }
      const next =
        from && !(j === fixed && this.drag?.motion.changed) && !this.reducedMotion.matches
          ? trackLabel(
              from,
              to,
              anchors[j],
              this.anchors![j],
              elapsed > 80 ? 16 : elapsed,
              now - start < 400 ? this.subject : undefined,
              j === fixed ? [] : neighbours,
            )
          : to
      if (next !== to) {
        next.x = clamp(next.x, next.w / 2 + 5, width - next.w / 2 - 5)
        next.y = clamp(next.y, 16, height - 16)
      }
      if (j !== fixed && now - start < 160) neighbours.push(next)
      if (next !== to) moving = true
      const { x, y } = next
      const pin = this.markers.children[j] as HTMLElement
      const dx = anchors[j].x - (x - shift),
        dy = anchors[j].y - y
      pin.style.transform = `translate3d(${x - shift}px,${y}px,0) translate(-50%, -50%)`
      pin.style.setProperty('--angle', Math.atan2(dy, dx) + 'rad')
      const stand = !this.top && this.current[j].aim === 'Backdrop'
      pin.style.setProperty('--leader', String(clamp(Math.hypot(dx, dy) - (stand ? 1 : 8), 0, 150)))
      return next
    })
    this.anchors = anchors
    // A camera flight queues its next paint before we get here. Never
    // start a second chain of label callbacks alongside those frames.
    if (moving && !this.raf && !this.stopped)
      this.settle = requestAnimationFrame(() => this.placeLabels(anchors, fixed, start))
  }

  private pointRay(e: PointerEvent) {
    const rect = this.canvas.getBoundingClientRect()
    this.ray.setFromCamera(
      new T.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        1 - ((e.clientY - rect.top) / rect.height) * 2,
      ),
      this.camera,
    )
  }
  private pick(e: PointerEvent) {
    this.pointRay(e)
    const hit = this.ray.intersectObjects([...this.lamps.map((l) => l.group), this.photo], true)[0]
    if (hit) {
      let object: T.Object3D | null = hit.object
      while (object && object !== this.photo && !object.userData.id) object = object.parent
      if (object === this.photo) return { camera: hit.point }
      if (object)
        return {
          lamp: object.userData.id as string,
          base: hit.object.userData.standBase ? hit.point : undefined,
        }
    }
    // The full disc inside the foot ring is a handle, including the gaps
    // between the legs. Give any visible fixture in front of it priority.
    const point = this.ray.ray.intersectPlane(this.floorPlane, new T.Vector3())
    if (point) {
      let nearest = 0.37,
        id: string | undefined
      for (const { foot, group } of this.lamps) {
        const distance = Math.hypot(foot.x - point.x, foot.z - point.z)
        if (distance < nearest) {
          nearest = distance
          id = group.userData.id
        }
      }
      const cameraDistance = this.photo.position.distanceTo(point)
      if (cameraDistance <= cameraGripRadius && (!id || cameraDistance < nearest))
        return { camera: point }
      if (id) return { lamp: id, base: point }
    }
    const depth = this.camera.position.distanceTo(this.photo.position)
    const pixel = (2 * depth) / (this.canvas.clientHeight * this.camera.projectionMatrix.elements[5])
    const grip = this.photo.grip(
      this.ray.ray,
      Math.min(0.14, pixel * (e.pointerType === 'touch' ? 12 : 6)),
    )
    if (grip) return { camera: grip }
  }

  // Intersect at the height of the grabbed part. This keeps a grabbed
  // tripod leg under the cursor just as well as the lens in either view.
  private dragCamera(e: PointerEvent) {
    const drag = this.cameraDrag!
    this.pointRay(e)
    const p = this.ray.ray.intersectPlane(drag.plane, new T.Vector3())
    if (!p) return
    p.add(drag.offset)
    const travel = p.distanceTo(drag.last)
    drag.last.copy(p)
    if (Math.hypot(p.x, p.z) < 0.08) return
    const target = T.MathUtils.radToDeg(Math.atan2(p.x, p.z))
    // Travel along a short orbit covers more degrees per pixel. Keep
    // the usual guard against flips when the pointer crosses the centre.
    const limit = T.MathUtils.radToDeg(travel / Math.min(0.8, this.photo.position.length()))
    const angle = wrap(drag.angle + clamp(wrap(target - drag.angle), -limit, limit))
    if (Math.abs(wrap(angle - drag.angle)) < 0.01) return
    drag.angle = angle
    this.handlers.camera?.(angle)
  }

  private pinClick = (e: MouseEvent) => {
    const target = e.target as Element
    const id = target.closest<HTMLElement>('.pin')?.dataset.id
    if (!id) return
    if (!this.lesson && target.closest('.pin-power')) this.handlers.toggle?.(id)
    else if (!this.lesson && target.closest('.pin-solo'))
      this.handlers.isolate?.(this.solo === id ? null : id)
    else if (e.detail === 0) {
      if (!this.lesson && id === this.selected && target.closest('.pin-name')) this.handlers.dismiss?.()
      else this.handlers.select(id)
    }
  }
  private nudge = (e: KeyboardEvent) => {
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return
    const button = e.target as HTMLElement
    if (button.closest('.pin-action')) return
    const id = button.closest<HTMLElement>('.pin')?.dataset.id
    const l = this.current.find((light) => light.id === id)
    if (!l) return
    e.preventDefault()
    const sign = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? 1 : -1
    const height = !!button.closest('.pin-height') || e.shiftKey
    this.handlers.select(l.id)
    if (l.locked) return
    this.handlers.move(
      l.id,
      height
        ? lift(l.height + sign * 0.02)
        : e.key === 'ArrowLeft' || e.key === 'ArrowRight'
          ? { azimuth: wrap(l.azimuth + sign) }
          : {
              distance: clamp(
                Math.round(l.distance * 100 - sign * 2) / (100 * (l.stage?.scale ?? 1)),
                0.45,
                1.84,
              ),
            },
    )
  }

  private down = (e: PointerEvent) => {
    if (!e.isPrimary) this.topTouch = undefined
    if (
      e.button !== 0 ||
      this.drag ||
      this.cameraDrag ||
      this.endOrbit ||
      (e.pointerType === 'touch' && !e.isPrimary)
    )
      return
    const el = e.target as HTMLElement
    if (el.closest('.pin-action')) return
    const grabbed = el.closest<HTMLElement>('.pin')
    const hit = grabbed || this.editingModel ? undefined : this.pick(e)
    this.unhover()
    if (!grabbed && !hit?.lamp && this.selected) this.handlers.dismiss?.()
    if (hit?.camera && this.handlers.camera) {
      e.preventDefault()
      e.stopImmediatePropagation()
      this.controls.enabled = false
      this.canvas.setPointerCapture(e.pointerId)
      this.canvas.style.cursor = 'grabbing'
      this.cameraDrag = {
        pointer: e.pointerId,
        start: new T.Vector2(e.clientX, e.clientY),
        moved: false,
        plane: new T.Plane(new T.Vector3(0, 1, 0), -hit.camera.y),
        offset: this.photo.position.clone().sub(hit.camera),
        last: this.photo.position.clone(),
        angle: T.MathUtils.radToDeg(this.photo.rotation.y),
      }
      this.draw()
      return
    }
    const id = grabbed?.dataset.id ?? hit?.lamp
    const index = this.current.findIndex((l) => l.id === id)
    const lamp = this.current[index]
    if (!lamp) {
      if (e.pointerType !== 'mouse') {
        // OrbitControls owns multi-touch zoom. A single drag can still
        // tilt away from its otherwise rotation-locked overhead view.
        if (this.top) this.topTouch = { pointer: e.pointerId, x: e.clientX, y: e.clientY }
        return
      }
      e.stopImmediatePropagation()
      this.endOrbit = beginScrub(
        this.canvas,
        e,
        (dx, dy) => this.orbit(dx, dy),
        () => {
          this.endOrbit = undefined
        },
      )
      return
    }
    e.preventDefault()
    e.stopImmediatePropagation()
    this.controls.enabled = false
    this.canvas.setPointerCapture(e.pointerId)
    const mode = el.closest('.pin-height')
      ? 'height'
      : grabbed
        ? 'label'
        : hit?.base
          ? 'base'
          : 'fixture'
    const pin = this.markers.children[index] as HTMLElement
    const rect = pin.getBoundingClientRect()
    const area = this.markers.getBoundingClientRect()
    const grip = {
      x: rect.left + rect.width / 2 - area.left,
      y: rect.top + rect.height / 2 - area.top,
    }
    const motion = beginLightDrag(
      lamp,
      e,
      grip,
      mode,
      {
        camera: this.camera,
        width: this.canvas.clientWidth,
        height: this.canvas.clientHeight,
        top: this.top,
      },
      hit?.base,
    )
    this.canvas.style.cursor = motion.lifting ? 'ns-resize' : 'grabbing'
    this.drag = {
      pointer: e.pointerId,
      motion,
      wasSolo: this.solo === lamp.id,
      closeOnTap: !this.lesson && mode === 'label' && this.selected === lamp.id,
      click: mode === 'fixture' && !this.lesson && !motion.lifting && !passive(lamp.type),
    }
    this.labelGrip = motion
    this.handlers.select(lamp.id)
  }
  private unhover = () => {
    if (!this.cameraHover && !this.baseHover) return
    this.baseHover = undefined
    this.cameraHover = false
    this.draw()
  }
  private move = (e: PointerEvent) => {
    if (this.endOrbit) return
    if (this.cameraDrag?.pointer === e.pointerId) {
      e.stopImmediatePropagation()
      const drag = this.cameraDrag
      if (!drag.moved && Math.hypot(e.clientX - drag.start.x, e.clientY - drag.start.y) < 4) return
      drag.moved = true
      this.dragCamera(e)
      return
    }
    const finger = this.topTouch
    if (finger?.pointer === e.pointerId) {
      const dx = e.clientX - finger.x,
        dy = e.clientY - finger.y
      if (this.top && Math.hypot(dx, dy) < 4) return
      this.orbit(dx, dy)
      finger.x = e.clientX
      finger.y = e.clientY
      return
    }
    const d = this.drag
    if (!d) {
      if (!e.buttons) {
        const hit = this.editingModel ? undefined : this.pick(e)
        const hover = !!hit?.camera
        const base = hit?.base ? hit.lamp : undefined
        if (this.cameraHover !== hover || this.baseHover !== base) {
          this.baseHover = base
          this.cameraHover = hover
          this.draw()
        }
        this.canvas.style.cursor = hover ? 'ew-resize' : hit ? 'move' : 'grab'
      }
      return
    }
    if (e.pointerId !== d.pointer) return
    e.stopImmediatePropagation()
    if (d.click) {
      if (
        Math.hypot(e.clientX - d.motion.x, e.clientY - d.motion.y) < (e.pointerType === 'touch' ? 5 : 3)
      )
        return
      d.click = false
    }
    if (d.motion.lamp.locked) return
    const wasLifting = d.motion.lifting
    const patch = dragLight(d.motion, e)
    if (wasLifting !== d.motion.lifting) {
      this.canvas.style.cursor = d.motion.lifting ? 'ns-resize' : 'grabbing'
      if (!patch) this.draw()
    }
    if (patch) this.handlers.move(d.motion.lamp.id, patch, true)
  }
  private up = (e: PointerEvent) => {
    if (this.topTouch?.pointer === e.pointerId) this.topTouch = undefined
    if (this.cameraDrag?.pointer === e.pointerId) {
      const select = !this.cameraDrag.moved && e.type === 'pointerup' && !this.lesson
      this.cameraDrag = undefined
      this.controls.enabled = true
      if (select) this.handlers.selectCamera?.()
      this.canvas.style.cursor = 'grab'
      this.handlers.release()
      this.draw()
      e.stopImmediatePropagation()
      return
    }
    if (this.drag?.pointer !== e.pointerId) return
    this.controls.enabled = true
    this.canvas.style.cursor = 'grab'
    const { motion, click, wasSolo, closeOnTap } = this.drag
    if (motion.changed) this.markers.nextElementSibling?.classList.add('used')
    this.drag = undefined
    if (closeOnTap && !motion.changed && e.type === 'pointerup') this.handlers.dismiss?.()
    if (click && e.type === 'pointerup' && !this.lesson)
      this.handlers.isolate?.(wasSolo ? null : motion.lamp.id)
    this.handlers.release()
    this.draw()
    e.stopImmediatePropagation()
  }
  dispose() {
    this.stopped = true
    this.endOrbit?.()
    cancelAnimationFrame(this.raf)
    cancelAnimationFrame(this.settle)
    this.controls.dispose()
    this.observer.disconnect()
    this.canvas.removeEventListener('webglcontextlost', this.suspend)
    this.canvas.removeEventListener('webglcontextrestored', this.restore)
    this.canvas.removeEventListener('pointerdown', this.down, true)
    this.canvas.removeEventListener('wheel', this.wheel, true)
    this.canvas.removeEventListener('pointermove', this.move, true)
    this.canvas.removeEventListener('pointerleave', this.unhover)
    this.canvas.removeEventListener('pointerup', this.up, true)
    this.canvas.removeEventListener('pointercancel', this.up, true)
    this.canvas.removeEventListener('lostpointercapture', this.up, true)
    this.markers.removeEventListener('pointerdown', this.down, true)
    this.markers.removeEventListener('click', this.pinClick)
    this.markers.removeEventListener('keydown', this.nudge)
    this.head?.finish(false)
    if (this.custom) this.david?.dispose()
    release(this.scene)
    this.scene.traverse((o) => {
      if (o instanceof T.Light) o.dispose()
    })
    this.reflections.dispose()
    this.feed.dispose()
    this.lighting.displayLut.value?.dispose()
    this.renderer.dispose()
  }
}
