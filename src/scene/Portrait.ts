import * as T from 'three'
import { MeshBVH, MeshBVHUniformStruct, type SerializedBVH } from 'three-mesh-bvh'
import { portraitAim, portraitCamera, portraitZoom, MAX_LIGHTS, type Rig } from '../lighting.ts'
import { lightingUniforms, setLighting } from './emitters.ts'
import { surround, loadHead, pedestalGeometry, release } from './model.ts'
import { Relight, rayShader, screenVertex } from './Relight'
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
  private camera = new T.PerspectiveCamera(20, 1, 0.1, 20)
  private head!: T.Mesh
  private paper!: T.Mesh
  private pedestal!: T.Mesh
  private detail!: T.BufferGeometry
  private relight?: Relight | Sculpture
  private keys: string[] = []
  private frame = ''
  private exporting = false
  private reportProgress?: (progress: number) => void
  private tree = new MeshBVHUniformStruct()
  private treeReady = false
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
  private shadowCamera = new T.PerspectiveCamera(64, 1, 0.05, 8)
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
        vertexShader,
        fragmentShader: (fine ? rayShader : shared + shadow) + shade,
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

  private buildTree(data?: SerializedBVH) {
    // Ray queries need no vertex colours or normals. Share the positions
    // but keep triangle order independent from the editing mesh.
    const rays = new T.BufferGeometry()
    rays.setAttribute('position', this.detail.getAttribute('position'))
    if (!data) rays.setIndex(this.detail.index!.clone())
    const bvh = data
      ? MeshBVH.deserialize(data, rays)
      : new MeshBVH(rays, { targetLeafSize: 6, maxDepth: 36 })
    this.tree.updateFrom(bvh)
    this.treeReady = true
  }

  private prepareTree() {
    if (this.treeReady) return this.refine()
    if (this.worker) return
    const complete = (data?: SerializedBVH) => {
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
    // Geometry is fixed until David turns. Only the moved emitter needs
    // a new tile, and power, colour and lens edits reuse the entire atlas.
    const cam = this.shadowCamera
    let started = false
    for (let i = 0; i < this.common.lampCount.value; i++) {
      const { origin } = this.common.lamps.value[i]
      const key = [this.rig.turn, origin.x, origin.y, origin.z].join('/')
      if (this.shadowKeys[i] === key) continue
      this.shadowKeys[i] = key
      if (!started) {
        started = true
        this.scene.overrideMaterial = this.depth
        r.setRenderTarget(this.atlas)
        r.setScissorTest(true)
      }
      cam.position.copy(origin)
      cam.lookAt(0, 1.39, 0)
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
    this.displayUniforms.exposure.value = rig.exposure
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
      prev.zoom === rig.zoom &&
      prev.sceneTurn === rig.sceneTurn &&
      prev.turn === rig.turn
    ) {
      // Exposure and Monochrome share the finished lighting pass. If a
      // gesture just scheduled a frame, include it before showing the switch.
      if (!this.liveRequest) {
        this.renderer.render(this.post, this.camera)
        if (modeChanged) this.notify(this.quality ? 'ready' : 'live')
      } else if (modeChanged) this.flushEdit()
      return
    }
    if (this.exporting) this.camera.clearViewOffset()
    const angle = radians(rig.turn)
    this.head.rotation.y = angle
    this.paper.rotation.y = radians(rig.sceneTurn ?? 0)
    this.pedestal.rotation.y = this.paper.rotation.y
    const { enabled, panels } = setLighting(this.common, rig)
    this.keys = lightKeys(rig, enabled, panels, this.relight instanceof Sculpture)
    this.frame =
      this.relight instanceof Sculpture
        ? String(rig.turn)
        : [rig.turn, rig.zoom, rig.sceneTurn].join('/')
    this.camera.position.fromArray(portraitCamera)
    this.camera.lookAt(...portraitAim(rig))
    this.camera.zoom = this.uniformScale * portraitZoom(rig.zoom)
    this.camera.fov = 21.9
    this.camera.updateProjectionMatrix()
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

  private display(exporting: boolean) {
    const u = this.displayUniforms
    u.film.value = exporting ? this.film.texture : this.preview.texture
    u.indirectPass.value = exporting ? this.film.textures[1] : this.preview.texture
    u.relit.value = !exporting && this.quality
    if (!exporting) {
      this.renderer.render(this.post, this.camera)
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
  capturePNG(pathTrace: boolean, done: BlobCallback) {
    this.flushEdit()
    if (pathTrace && !this.exportReady) return done(null)
    if (!pathTrace) {
      this.renderer.domElement.toBlob(done, 'image/png')
      return
    }
    try {
      this.display(true)
      this.renderer.domElement.toBlob(done, 'image/png')
    } finally {
      this.display(false)
    }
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
    this.prepareTree()
  }
  cancelExport() {
    if (!this.exporting) return
    cancelAnimationFrame(this.request)
    this.exporting = false
    this.samples = 0
    this.camera.clearViewOffset()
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
        this.notify('ready')
      }
    })
  }

  private render(fine: boolean) {
    const r = this.renderer
    const film = fine ? this.film : this.preview
    const n = fine ? this.samples++ : 0
    for (const item of this.objects) item.mesh.material = fine ? item.fine : item.live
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
    this.detail?.dispose()
    this.worker?.terminate()
    this.displayUniforms.displayLut.value?.dispose()
    release(this.post)
  }
}
