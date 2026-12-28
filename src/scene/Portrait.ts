import { pendingLighting } from './prepareLighting'
import { encodePNG, type Output } from '../output'
import { subjectBounds, thumbnailCrop } from './markerBounds'
import { pickFocus } from './subject'
import { originalPass, releaseModelPasses } from './materials'
import materialVertex from './material.vert?raw'
import materialGLSL from './material.glsl?raw'
import pbr from './pbr.glsl?raw'
import * as T from 'three'
import { MeshBVH, MeshBVHUniformStruct, type SerializedBVH } from 'three-mesh-bvh'
import { cameraDefaults, exposureEV, MAX_LIGHTS, type Rig } from '../lighting.ts'
import { frameCamera, placeSubject, placePodium } from './frameCamera'
import { lightingUniforms, setLighting } from './emitters.ts'
import { extendPaper, surround, loadHead, pedestalGeometry, release } from './model.ts'
import { Relight, rayShader } from './Relight'
import { screenVertex } from './screenVertex'
import { Sculpture } from './Sculpture'
import { lightKeys } from './relighting'
import shared from './light.glsl?raw'
import shadow from './shadow.glsl?raw'
import { renderSize, portraitScale } from './resolution'
import { displayTransform } from './colour'
import { distanceField } from './field'
import vertexShader from './portrait.vert?raw'
import shade from './portrait.frag?raw'
import { grainField } from './grain'
import grain from './grain.glsl?raw'
import guide from './guide.frag?raw'
import print from './print.glsl?raw'
import developSource from './develop.frag?raw'
import display from './display.glsl?raw'
const develop = display + developSource

const radians = T.MathUtils.degToRad
const atlasSize = 768
const exportSamples = 48
const linearBuffer = (hdr: boolean, count = 1) =>
  new T.WebGLRenderTarget(1, 1, {
    type: hdr ? T.HalfFloatType : T.UnsignedByteType,
    count,
    depthBuffer: true,
    minFilter: T.LinearFilter,
    magFilter: T.LinearFilter,
  })
export class Portrait {
  private renderer: T.WebGLRenderer
  private scene = new T.Scene()
  private overlay?: T.Scene
  readonly camera = new T.PerspectiveCamera(20, 1, 0.1, 20)
  private originalLive?: T.ShaderMaterial[]
  private originalFine?: T.ShaderMaterial[]
  private head!: T.Mesh
  private paper!: T.Mesh
  private pedestal!: T.Mesh
  private detail!: T.BufferGeometry
  private relight?: Relight | Sculpture
  private keys: string[] = []
  private frame = ''
  private exporting = false
  private bakeDeferred = false
  private waitingForBake?: Promise<boolean>
  private reportProgress?: (progress: number) => void
  private tree = new MeshBVHUniformStruct()
  private treeReady = false
  private david?: {
    geometry: T.BufferGeometry
    relight?: Relight | Sculpture
    tree: MeshBVHUniformStruct
    ready: boolean
  }
  private worker?: Worker
  private modelColor = new T.Color().setRGB(0.68, 0.655, 0.62)
  private matrices = Array.from({ length: MAX_LIGHTS }, () => new T.Matrix4())
  private atlas = new T.WebGLRenderTarget(atlasSize * 3, atlasSize * 2, {
    depthTexture: new T.DepthTexture(atlasSize * 3, atlasSize * 2, T.UnsignedIntType),
  })
  private depth = new T.MeshDepthMaterial({ side: T.FrontSide })
  private prepass = new T.ShaderMaterial({
    vertexShader,
    fragmentShader:
      'layout(location=1) out highp vec4 indirectPass; void main(){gl_FragColor=vec4(0.);indirectPass=vec4(0.);}',
    colorWrite: false,
  })
  private shadowCamera = new T.PerspectiveCamera(64, 1, 0.05, 24)
  private common = {
    ...lightingUniforms(),
    tree: { value: this.tree },
    grainField: { value: grainField() },
    pixelCone: { value: 0 },
    sampleIndex: { value: 0 },
    weight: { value: 1 },
    bounceWeight: { value: 0 },
    depthAtlas: { value: this.atlas.depthTexture },
    lightMatrix: { value: this.matrices },
  }
  private displayUniforms = {
    displayLut: { value: null as T.Data3DTexture | null },
    indirectPass: { value: null as T.Texture | null },
    formGuide: { value: null as T.Texture | null },
    film: { value: null as T.Texture | null },
    exposure: { value: 0 },
    monochrome: { value: 0 },
    relit: { value: false },
  }
  private post = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.ShaderMaterial({
      uniforms: this.displayUniforms,
      fragmentShader: develop,
      vertexShader: screenVertex,
      depthTest: false,
      depthWrite: false,
    }),
  )
  // Compile the more expensive display shader only for path-traced PNGs.
  private printMaterial = new T.ShaderMaterial({
    uniforms: this.displayUniforms,
    defines: { PRINT: 1 },
    fragmentShader: develop.replace('// PRINT_SOURCE', print),
    vertexShader: screenVertex,
    depthTest: false,
    depthWrite: false,
  })
  private guideMaterials = [true, false].map(
    (isCast) =>
      new T.ShaderMaterial({
        uniforms: { ...this.common, isCast: { value: isCast } },
        vertexShader,
        fragmentShader: shared + grain + guide,
      }),
  )
  private objects: { mesh: T.Mesh; live: T.ShaderMaterial; fine: T.ShaderMaterial }[] = []
  private preview: T.WebGLRenderTarget
  private film: T.WebGLRenderTarget
  private resize: ResizeObserver
  private request = 0
  private samples = 0
  private shadowKeys: string[] = []
  private liveRequest = 0
  private fence: WebGLSync | null = null
  private stopped = false
  private suspended = false
  private rig: Rig
  readonly supportsTracing: boolean
  private quality = true
  private uniformScale = 1
  private resizing = false
  private notify: (s: 'loading' | 'live' | 'rendering' | 'ready' | 'error') => void

  constructor(canvas: HTMLCanvasElement, rig: Rig, notify: Portrait['notify']) {
    this.rig = rig
    this.notify = notify
    const r = (this.renderer = new T.WebGLRenderer({
      canvas,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    }))
    const hdr = r.extensions.has('EXT_color_buffer_float')
    this.supportsTracing = hdr
    this.quality = hdr
    this.preview = linearBuffer(hdr)
    this.film = linearBuffer(hdr, hdr ? 2 : 1)
    r.autoClear = false
    canvas.addEventListener('webglcontextlost', this.suspend)
    canvas.addEventListener('webglcontextrestored', this.restore)
    this.post.frustumCulled = false
    this.resize = new ResizeObserver(() => this.layout())
    this.resize.observe(canvas)
    this.load().catch((err) => {
      console.error(err)
      notify('error')
    })
  }

  private surface(g: T.BufferGeometry, index: number, color: T.Color) {
    const params = { surface: { value: index }, albedo: { value: color }, ...this.common }
    const makeMaterial = (fine: boolean) =>
      new T.ShaderMaterial({
        uniforms: params,
        vertexShader: materialVertex + vertexShader,
        fragmentShader: (fine ? rayShader : shared + shadow) + materialGLSL + pbr + shade,
        blending: T.CustomBlending,
        blendSrc: T.SrcAlphaFactor,
        blendDst: T.OneMinusSrcAlphaFactor,
        transparent: false,
        depthWrite: true,
      })
    const live = makeMaterial(false),
      fine = makeMaterial(true)
    const mesh = new T.Mesh(g, live)
    this.objects.push({ mesh, live, fine })
    this.scene.add(mesh)
    return mesh
  }

  private async load() {
    const gl = this.renderer.getContext() as WebGL2RenderingContext
    const hdr = this.supportsTracing
    const hasVolume =
      hdr &&
      gl.getParameter(gl.MAX_3D_TEXTURE_SIZE) >= 456 &&
      gl.getParameter(gl.MAX_TEXTURE_SIZE) >= 3072
    const [geometry, lut, volume] = await Promise.all([
      hdr ? loadHead('david-hd').catch(() => loadHead('david')) : loadHead('david'),
      displayTransform(),
      hasVolume
        ? distanceField().catch((err) => {
            console.warn('Using the ray-traced fallback', err)
            return null
          })
        : null,
    ])
    if (this.stopped) {
      lut.dispose()
      geometry.dispose()
      volume?.dispose()
      return
    }
    this.displayUniforms.displayLut.value = lut
    this.detail = geometry
    if (volume && ['_bounce', '_tensor', '_axial'].every((key) => geometry.hasAttribute(key))) {
      const samples: Int32Array = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES)
      this.preview.samples = Math.min(4, samples?.[0] || 0)
      this.preview.resolveDepthBuffer = false
      this.preview.resolveStencilBuffer = false
      this.relight = new Sculpture(this.common, this.modelColor, volume, geometry)
    } else if (hdr) {
      volume?.dispose()
      this.relight = new Relight(this.common, this.modelColor)
      this.buildTree()
    }
    this.head = this.surface(geometry, 0, this.modelColor)
    this.paper = this.surface(surround(), 1, this.common.backdrop.value)
    this.pedestal = this.surface(pedestalGeometry(), 2, this.common.basePaint.value)
    this.layout()
  }

  pickSubject(x: number, y: number) {
    if (!this.head || this.stopped || this.suspended) return
    this.head.updateMatrixWorld()
    this.camera.updateMatrixWorld()
    const ray = new T.Raycaster()
    ray.setFromCamera(new T.Vector2(x, y), this.camera)
    const hit = ray.intersectObject(this.head, false)[0]
    if (hit) return pickFocus(this.rig, hit.point)
  }

  private previousModel?: T.BufferGeometry

  acceptReplacement() {
    this.previousModel?.dispose()
    this.previousModel = undefined
  }

  // Prepare new resources before replacing a working subject. Keep David’s
  // precomputed renderer separate, including its own ray tree.
  setSubject(geometry?: T.BufferGeometry, previewReplacement = false) {
    if (!this.head || this.stopped || this.suspended) throw new Error('Renderer unavailable')
    if (!geometry && !this.david) return
    const next = geometry ? new MeshBVHUniformStruct() : undefined
    if (geometry && next && this.supportsTracing) {
      try {
        this.buildTree(undefined, geometry, next)
      } catch (error) {
        next.dispose()
        throw error
      }
    }
    this.cancelExport()
    this.worker?.terminate()
    this.worker = undefined
    if (!this.david) {
      this.david = {
        geometry: this.detail,
        relight: this.relight,
        tree: this.tree,
        ready: this.treeReady,
      }
    } else {
      this.relight?.dispose()
      this.tree.dispose()
      // Hold only the last accepted mesh across any number of previews.
      // Discard superseded previews, lighting buffers and acceleration trees.
      if (previewReplacement && !this.previousModel) {
        this.previousModel = this.detail
        releaseModelPasses(this.detail)
      } else this.detail.dispose()
    }
    if (geometry === this.previousModel) this.previousModel = undefined
    this.detail = this.head.geometry = geometry ?? this.david.geometry
    this.originalLive = originalPass(this.detail, this.objects[0].live)
    this.originalFine = originalPass(this.detail, this.objects[0].fine)
    this.tree = this.common.tree.value = next ?? this.david.tree
    this.treeReady = geometry ? this.supportsTracing : this.david.ready
    this.relight = geometry
      ? this.supportsTracing
        ? new Relight(this.common, this.modelColor, geometry)
        : undefined
      : this.david.relight
    if (!geometry) this.david = undefined
    this.bakeDeferred = false
    if (geometry)
      pendingLighting(geometry)?.then((ready) => {
        if (!ready || this.stopped || this.detail !== geometry) return
        // Never interrupt an export or replace its accumulation buffers.
        if (this.relight instanceof Relight) this.relight.lightingReady()
        this.bakeDeferred = true
        this.showBake()
      })
    this.relight?.invalidate()
    this.shadowKeys = []
    this.samples = 0
    this.displayUniforms.film.value = null
    this.sizePreview()
  }

  private showBake() {
    if (!this.bakeDeferred || this.exporting) return
    this.bakeDeferred = false
    if (!this.liveRequest) this.liveRequest = requestAnimationFrame(this.draw)
  }

  private buildTree(data?: SerializedBVH, geometry = this.detail, tree = this.tree) {
    // Ray queries need no vertex colours or normals. Share the positions
    // but keep triangle order independent from the editing mesh.
    const rays = new T.BufferGeometry()
    rays.setAttribute('position', geometry.getAttribute('position'))
    if (!data) rays.setIndex(geometry.index!.clone())
    const bvh = data
      ? MeshBVH.deserialize(data, rays)
      : new MeshBVH(rays, { targetLeafSize: 6, maxDepth: 36 })
    tree.updateFrom(bvh)
    if (tree === this.tree) this.treeReady = true
  }

  private prepareTree() {
    if (this.treeReady) return this.refine()
    if (this.worker) return
    const source = this.detail
    const complete = (data?: SerializedBVH) => {
      if (this.detail !== source) return
      this.worker?.terminate()
      this.worker = undefined
      if (this.stopped) return
      this.buildTree(data)
      if (this.exporting) this.refine()
    }
    try {
      const worker = (this.worker = new Worker(new URL('./tracer.worker.ts', import.meta.url), {
        type: 'module',
      }))
      worker.onmessage = (e: MessageEvent<SerializedBVH>) => complete(e.data)
      worker.onerror = (e) => {
        e.preventDefault()
        complete()
      }
      // Structured clone the two arrays. Transferring either of the live
      // buffers here would detach it in the middle of an edit.
      worker.postMessage({
        position: this.detail.getAttribute('position').array,
        index: this.detail.index!.array,
      })
    } catch {
      complete()
    }
  }

  private suspend = (event: Event) => {
    event.preventDefault()
    this.suspended = true
    cancelAnimationFrame(this.request)
    cancelAnimationFrame(this.liveRequest)
    this.liveRequest = 0
    this.fence = null
    this.exporting = false
    this.samples = 0
    this.camera.clearViewOffset()
    this.notify('loading')
  }

  private restore = () => {
    // Three restores its GL state, but our cached render targets are empty.
    // Rebuild every light from the current rig, even if the lens was idle.
    this.suspended = false
    this.relight?.invalidate()
    this.shadowKeys = []
    this.displayUniforms.film.value = null
    this.layout()
  }

  setResizing(active: boolean) {
    if (this.resizing === active) return
    this.resizing = active
    if (!active) this.layout()
  }

  private layout() {
    const canvas = this.renderer.domElement
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    if (!w || !h || !this.head || this.suspended) return
    // Reproject into the existing buffers while dragging. Allocate the final
    // resolution on release, instead of replacing the MSAA targets every frame.
    if (!this.resizing || this.preview.width === 1) {
      const { width, height } = renderSize(w, h, window.devicePixelRatio || 1)
      if (canvas.width !== width || canvas.height !== height) this.renderer.setSize(width, height, false)
      this.film.setSize(width, height)
      this.sizePreview()
    } else if (this.relight instanceof Relight) {
      this.relight.invalidate()
    }
    this.camera.aspect = w / h
    this.uniformScale = portraitScale(w, h)
    this.update(this.rig, this.quality, true)
    // Changing the backing dimensions clears the canvas immediately. Paint
    // in this same ResizeObserver delivery so no empty frame can escape.
    this.flushEdit()
  }

  private sizePreview() {
    const canvas = this.renderer.domElement
    const { previewWidth, previewHeight } = renderSize(
      canvas.clientWidth,
      canvas.clientHeight,
      window.devicePixelRatio || 1,
      !this.quality,
    )
    this.relight?.resize(previewWidth, previewHeight)
    this.preview.setSize(previewWidth, previewHeight)
  }

  private shadowMaps() {
    const r = this.renderer
    // Rotation and model scaling invalidate the whole atlas. A moved emitter needs
    // a new tile, and power, colour and lens edits reuse the entire atlas.
    const cam = this.shadowCamera
    const paperVisible = this.paper.visible
    let started = false
    for (let i = 0; i < this.common.lampCount.value; i++) {
      const { origin } = this.common.lamps.value[i]
      const key = [
        this.rig.turn,
        this.rig.sceneTurn,
        JSON.stringify(this.rig.modelPose),
        JSON.stringify(this.rig.stage),
        origin.x,
        origin.y,
        origin.z,
      ].join('/')
      if (this.shadowKeys[i] === key) continue
      this.shadowKeys[i] = key
      if (!started) {
        started = true
        // The inside of the convex sweep receives shadows. Including it
        // as a blocker causes self-shadow bands at grazing angles.
        this.paper.visible = false
        this.scene.overrideMaterial = this.depth
        r.setRenderTarget(this.atlas)
        r.setScissorTest(true)
      }
      cam.position.copy(origin)
      if (this.rig.modelPose || this.rig.stage) cam.lookAt(this.common.modelCentre.value)
      else cam.lookAt(0, this.rig.subjectY ?? 1.39, 0)
      cam.updateMatrixWorld()
      this.matrices[i].multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)
      const x = (i % 3) * atlasSize,
        y = Math.floor(i / 3) * atlasSize
      r.setViewport(x, y, atlasSize, atlasSize)
      r.setScissor(x, y, atlasSize, atlasSize)
      r.clearDepth()
      r.render(this.scene, cam)
    }
    if (started) {
      this.paper.visible = paperVisible
      this.scene.overrideMaterial = null
      r.setScissorTest(false)
      r.setViewport(0, 0, this.film.width, this.film.height)
      r.setRenderTarget(null)
    }
  }

  update(rig: Rig, quality = true, resized = false) {
    const prev = this.rig,
      wasTracing = this.quality
    this.rig = rig
    this.quality = quality && this.supportsTracing
    if (!this.head || this.stopped || this.suspended) return
    if (this.quality !== wasTracing) this.sizePreview()
    this.displayUniforms.exposure.value = exposureEV(rig)
    const c = rig.camera ?? cameraDefaults,
      old = prev.camera ?? cameraDefaults
    const sameLens =
      c.height === old.height &&
      c.distance === old.distance &&
      c.tilt === old.tilt &&
      c.roll === old.roll &&
      c.focalLength === old.focalLength
    const amount = Number(rig.monochrome ?? 0)
    const modeChanged = this.displayUniforms.monochrome.value !== amount
    this.displayUniforms.monochrome.value = amount
    if (
      !this.exporting &&
      !resized &&
      this.quality === wasTracing &&
      this.displayUniforms.film.value &&
      prev.lights === rig.lights &&
      prev.sweep === rig.sweep &&
      prev.stage === rig.stage &&
      prev.aimPoint === rig.aimPoint &&
      prev.modelPose === rig.modelPose &&
      prev.modelOriginal === rig.modelOriginal &&
      prev.subjectY === rig.subjectY &&
      sameLens &&
      prev.zoom === rig.zoom &&
      prev.sceneTurn === rig.sceneTurn &&
      prev.turn === rig.turn
    ) {
      // Exposure and Monochrome share the finished lighting pass. If a
      // gesture just scheduled a frame, include it before showing the switch.
      if (!this.liveRequest) {
        this.drawPreview()
        if (modeChanged) this.notify(this.quality ? 'ready' : 'live')
      } else if (modeChanged) this.flushEdit()
      return
    }
    if (this.exporting) this.camera.clearViewOffset()
    placeSubject(this.head, rig)
    placePodium(this.pedestal, rig)
    this.paper.rotation.y = radians(rig.sceneTurn ?? 0)
    this.pedestal.rotation.y = this.paper.rotation.y
    const { enabled, panels } = setLighting(this.common, rig)
    this.keys = lightKeys(rig, enabled, panels, this.relight instanceof Sculpture)
    this.frame =
      this.relight instanceof Sculpture
        ? [rig.turn, c.height, c.distance, JSON.stringify(rig.stage)].join('/')
        : [
            rig.turn,
            rig.zoom,
            rig.sceneTurn,
            JSON.stringify(rig.modelPose),
            JSON.stringify(rig.aimPoint),
            JSON.stringify(rig.stage),
            rig.modelOriginal,
            c.height,
            c.distance,
            c.focalLength,
            c.tilt,
            c.roll,
          ].join('/')
    frameCamera(this.camera, rig, 0, this.uniformScale)
    extendPaper(this.paper, this.camera, this.common.paperExtension.value, this.common.paperSpread.value)
    this.exporting = false
    this.samples = 0
    cancelAnimationFrame(this.request)
    // Both views update in the layout effect on a colour-mode switch. Don't
    // let the browser present the new controls over the previous lighting.
    if (modeChanged) {
      cancelAnimationFrame(this.liveRequest)
      this.draw()
      return
    }
    // Collapse all input since the last refresh into a single pose. Never
    // queue another lighting pass in the gap between pointer events.
    if (!this.liveRequest) this.liveRequest = requestAnimationFrame(this.draw)
  }

  private draw = () => {
    this.liveRequest = 0
    if (this.stopped || this.exporting || this.suspended) return
    this.bakeDeferred = false
    this.common.pixelCone.value = 2 / (this.preview.height * this.camera.projectionMatrix.elements[5])
    if (this.relight && (this.quality || this.relight instanceof Sculpture)) {
      this.relight.render(
        this.renderer,
        this.camera,
        this.scene,
        this.objects,
        this.preview,
        this.frame,
        this.keys,
        this.rig.lights.length,
      )
    } else {
      this.shadowMaps()
      this.render(false)
    }
    this.display(false)
    this.notify(this.quality ? 'ready' : 'live')
  }

  // Transform handles share the portrait's camera and WebGL context. Hover
  // changes only redraw the developed image, never the light transport.
  setOverlay(scene?: T.Scene) {
    this.overlay = scene
    if (!this.liveRequest && this.displayUniforms.film.value && !this.suspended && !this.stopped)
      this.drawPreview()
  }

  private drawPreview() {
    this.renderer.render(this.post, this.camera)
    if (this.overlay) this.renderer.render(this.overlay, this.camera)
  }

  private display(exporting: boolean) {
    const u = this.displayUniforms
    u.film.value = exporting ? this.film.texture : this.preview.texture
    u.indirectPass.value = exporting ? this.film.textures[1] : this.preview.texture
    u.relit.value = !exporting && this.quality
    if (!exporting) {
      this.drawPreview()
      return
    }
    // The guide exists for just one frame, after all samples have finished.
    // Keep the live image and both Monte Carlo buffers untouched.
    const guide = linearBuffer(true)
    guide.setSize(this.film.width, this.film.height)
    this.common.pixelCone.value = 2 / (guide.height * this.camera.projectionMatrix.elements[5])
    const editMaterial = this.post.material
    try {
      this.objects.forEach(({ mesh }, i) => {
        mesh.material = this.guideMaterials[i === 0 ? 0 : 1]
      })
      this.renderer.setRenderTarget(guide)
      this.renderer.clear()
      this.renderer.render(this.scene, this.camera)
      this.renderer.setRenderTarget(null)
      u.formGuide.value = guide.texture
      this.post.material = this.printMaterial
      this.renderer.render(this.post, this.camera)
    } finally {
      this.renderer.setRenderTarget(null)
      u.formGuide.value = null
      this.post.material = editMaterial
      guide.dispose()
    }
  }

  private flushEdit() {
    if (!this.liveRequest) return
    cancelAnimationFrame(this.liveRequest)
    this.draw()
  }

  // toBlob snapshots the canvas synchronously. Restore the editing image
  // in the same task so the finished path trace never flashes on screen.
  capturePNG(pathTrace: boolean, done: BlobCallback, output?: Output) {
    this.flushEdit()
    if (pathTrace && !this.exportReady) return done(null)
    if (!pathTrace) {
      encodePNG(this.renderer.domElement, done, output)
      return
    }
    try {
      this.display(true)
      encodePNG(this.renderer.domElement, done, output)
    } finally {
      this.display(false)
    }
  }

  thumbnail() {
    this.flushEdit()
    const canvas = this.renderer.domElement
    const measure = (camera: T.Camera) =>
      thumbnailCrop(subjectBounds(this.head, camera, canvas.width, canvas.height, 0))
    const crop = measure(this.camera)
    const read = (area: typeof crop) => {
      const target = document.createElement('canvas')
      target.width = 340
      target.height = 300
      const ctx = target.getContext('2d')!
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(canvas, area.x, area.y, area.width, area.height, 0, 0, 340, 300)
      return target.toDataURL('image/jpeg', 0.9)
    }
    if (
      (crop.height * this.preview.height) / canvas.height >= 450 &&
      crop.x >= 0 &&
      crop.y >= 0 &&
      crop.x + crop.width <= canvas.width &&
      crop.y + crop.height <= canvas.height
    ) {
      if (!this.rig.monochrome) return read(crop)
      return this.capturePreview({ ...this.rig, monochrome: 0 }, () => read(crop))
    }

    // When the model is tiny, off-centre or clipped, use a temporary lens.
    // If it cuts into the subject, back up only for this thumbnail.
    const geometry = this.head.geometry
    if (!geometry.boundingSphere) geometry.computeBoundingSphere()
    const bounds = geometry.boundingSphere!.clone().applyMatrix4(this.head.matrixWorld)
    const centre = bounds.center
    const settings = this.rig.camera ?? cameraDefaults
    const distance =
      this.camera.position.distanceTo(centre) <= bounds.radius + this.camera.near
        ? Math.max(settings.distance, centre.z + 2 * bounds.radius + 0.1)
        : settings.distance
    const rig: Rig = {
      ...this.rig,
      monochrome: 0,
      zoom: 100,
      aimPoint: centre.toArray(),
      camera: { ...settings, distance, tilt: 0 },
    }
    const camera = this.camera.clone()
    frameCamera(camera, rig, 0, this.uniformScale)
    camera.updateMatrixWorld()
    const frame = measure(camera)
    // Projected coordinates scale linearly about the optical centre.
    const cx = canvas.width / 2,
      cy = canvas.height / 2
    const factor =
      0.95 *
      Math.min(
        cx / (Math.abs(frame.x + frame.width / 2 - cx) + frame.width / 2),
        cy / (Math.abs(frame.y + frame.height / 2 - cy) + frame.height / 2),
      )
    if (!Number.isFinite(factor) || factor <= 0)
      return read({ x: 0, y: 0, width: canvas.width, height: canvas.height })
    rig.zoom *= factor
    return this.capturePreview(rig, () =>
      read({
        x: cx + (frame.x - cx) * factor,
        y: cy + (frame.y - cy) * factor,
        width: frame.width * factor,
        height: frame.height * factor,
      }),
    )
  }

  // Capture a thumbnail in the requested colour mode. Restore the
  // current frame before the browser can present the alternate colour mode.
  capturePreview(rig: Rig, read: (canvas: HTMLCanvasElement) => string) {
    const current = this.rig
    const draw = (next: Rig) => {
      this.update(next, this.quality)
      this.flushEdit()
    }
    try {
      draw(rig)
      return read(this.renderer.domElement)
    } finally {
      draw(current)
    }
  }

  // The export integrator works at the full film resolution. Keep the
  // relit image on screen until all path samples have accumulated.
  get exportReady() {
    return this.samples >= exportSamples
  }
  prepareExport(report?: (progress: number) => void) {
    if (this.exporting || this.exportReady) return
    cancelAnimationFrame(this.request)
    this.flushEdit()
    this.exporting = true
    this.reportProgress = report
    this.samples = 0
    this.notify('rendering')
    // A clay export uses the same cavity and relief bands as the live cast.
    // Do not change them part way through the 48 accumulated samples.
    const pending = this.rig.modelOriginal ? undefined : pendingLighting(this.detail)
    if (pending) {
      if (this.waitingForBake === pending) return
      this.waitingForBake = pending
      const source = this.detail
      void pending.then(() => {
        if (this.waitingForBake !== pending) return
        this.waitingForBake = undefined
        if (this.exporting && this.detail === source && !this.stopped) this.prepareTree()
      })
    } else this.prepareTree()
  }
  cancelExport() {
    if (!this.exporting) return
    cancelAnimationFrame(this.request)
    this.exporting = false
    this.samples = 0
    this.camera.clearViewOffset()
    this.showBake()
    this.notify('ready')
  }

  private refine() {
    if (this.stopped) return
    this.request = requestAnimationFrame(() => {
      // Keep at most one expensive trace in flight. Never block the UI
      // waiting for the GPU, so a new drag can preempt the next sample.
      const gl = this.renderer.getContext() as WebGL2RenderingContext
      if (this.fence) {
        if (gl.clientWaitSync(this.fence, 0, 0) === gl.TIMEOUT_EXPIRED) {
          this.refine()
          return
        }
        gl.deleteSync(this.fence)
        this.fence = null
      }
      if (!this.exporting) return
      this.render(true)
      this.reportProgress?.(Math.round((this.samples * 100) / exportSamples))
      this.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
      if (this.samples < exportSamples) this.refine()
      else {
        this.camera.clearViewOffset()
        this.exporting = false
        this.showBake()
        this.notify('ready')
      }
    })
  }

  private render(fine: boolean) {
    const r = this.renderer
    const film = fine ? this.film : this.preview
    const n = fine ? this.samples++ : 0
    for (const item of this.objects) item.mesh.material = fine ? item.fine : item.live
    const original = fine ? this.originalFine : this.originalLive
    if (this.rig.modelOriginal && original) this.head.material = original
    this.common.sampleIndex.value = n
    this.common.weight.value = 1 / (n + 1)
    // Diffuse bounce is smooth across nearby pixels. Accumulate it separately
    // at half the rate and only filter this buffer at display time.
    this.common.bounceWeight.value = n % 2 === 0 ? 1 / (1 + n / 2) : 0
    this.camera.clearViewOffset()
    if (fine)
      this.camera.setViewOffset(
        film.width,
        film.height,
        // A centred 48-point lattice. Both axes visit every subpixel
        // stratum and its projections remain even along diagonal edges.
        (((n * 19) % exportSamples) + 0.5) / exportSamples - 0.5,
        (((n * 19 * 7) % exportSamples) + 0.5) / exportSamples - 0.5,
        film.width,
        film.height,
      )
    r.setRenderTarget(film)
    r.clear(!n, true, false)
    // Blend only the visible fragment of each sample. Without this pass the back
    // of a curl or the shoulder would leak through the closest triangle.
    if (fine) {
      this.scene.overrideMaterial = this.prepass
      r.render(this.scene, this.camera)
      this.scene.overrideMaterial = null
    }
    r.render(this.scene, this.camera)
    r.setRenderTarget(null)
  }

  dispose() {
    this.stopped = true
    this.renderer.domElement.removeEventListener('webglcontextlost', this.suspend)
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.restore)
    this.resize.disconnect()
    cancelAnimationFrame(this.liveRequest)
    if (this.fence) (this.renderer.getContext() as WebGL2RenderingContext).deleteSync(this.fence)
    cancelAnimationFrame(this.request)
    for (const obj of this.objects) {
      if (obj.mesh !== this.head) obj.mesh.geometry.dispose()
      obj.live.dispose()
      obj.fine.dispose()
    }
    for (const disposable of [
      this.preview,
      this.film,
      this.atlas,
      this.depth,
      this.prepass,
      this.printMaterial,
      ...this.guideMaterials,
      this.common.grainField.value,
      this.tree,
      this.renderer,
    ])
      disposable.dispose()
    this.relight?.dispose()
    this.david?.geometry.dispose()
    this.david?.relight?.dispose()
    this.david?.tree.dispose()
    this.acceptReplacement()
    this.detail?.dispose()
    this.worker?.terminate()
    this.displayUniforms.displayLut.value?.dispose()
    release(this.post)
  }
}
