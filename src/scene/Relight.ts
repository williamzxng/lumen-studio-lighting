import { SurfaceLight } from './Sculpture'
import { screenVertex } from './screenVertex'
import { bakedGeometry } from './bakedGeometry'
import { surfaceBake } from './prepareLighting'
import { fieldTexture } from './field'
import { hasOriginal, originalPass } from './materials'
import materialVertex from './material.vert?raw'
import materialGLSL from './material.glsl?raw'
import pbr from './pbr.glsl?raw'
import * as T from 'three'
import { shaderStructs, shaderIntersectFunction } from 'three-mesh-bvh'
import { transportSize, podiumShadowSize } from './relighting'
import surface from './surface.frag?raw'
import vertexShader from './portrait.vert?raw'
import shared from './light.glsl?raw'
import intersect from './intersect.glsl?raw'
import screen from './screen.glsl?raw'
import transfer from './transfer.frag?raw'
import filterSeat from './filterSeat.frag?raw'
import denoise from './denoise.frag?raw'
import resolve from './resolve.frag?raw'

export const rayShader =
  '#define TRACE\nprecision highp usampler2D;\n#define BVH_STACK_DEPTH 42\n' +
  shaderStructs +
  shaderIntersectFunction +
  shared +
  intersect
type Inputs = Record<string, T.IUniform>
function screenMaterial(source: string, uniforms: Inputs) {
  return new T.ShaderMaterial({
    vertexShader: screenVertex,
    fragmentShader: source,
    uniforms,
    depthTest: false,
    depthWrite: false,
  })
}
function buffer(depth = false, count = 1, filter: T.MagnificationTextureFilter = T.NearestFilter) {
  return new T.WebGLRenderTarget(1, 1, {
    type: T.HalfFloatType,
    count,
    depthBuffer: depth,
    depthTexture: depth ? new T.DepthTexture(1, 1, T.UnsignedIntType) : null,
    minFilter: filter,
    magFilter: filter,
  })
}

// Three stages with different lifetimes. Keep the high-res primary surface
// until reframing. Trace each changed light into its own atlas tile. Resolve
// sharp direct material response in screen space on every lighting change.
export class Relight {
  private surface?: {
    light: SurfaceLight
    mesh: T.Mesh
    composite: T.Scene
    stage: T.Mesh<T.BufferGeometry, T.ShaderMaterial>[]
  }
  private filmSize = new T.Vector2()
  private surfaceData: T.WebGLRenderTarget
  private original?: T.ShaderMaterial[]
  private raw = buffer()
  // The unbroken sweep uses bilinear sampling. Other receivers still
  // use unfiltered texelFetch for their depth-aware lookup.
  private transport = buffer(false, 1, T.LinearFilter)
  private seat?: T.WebGLRenderTarget
  private filterSeat?: T.ShaderMaterial
  private seatPass = { value: false }
  private seatSize = { value: podiumShadowSize(1) }
  private seatProjection = new T.Matrix4()
  private tileSize = new T.Vector2()
  private primarySize = new T.Vector2()
  private offset = new T.Vector2()
  private source = { value: 0 }
  private softness = { value: 0 }
  private stride = { value: 1 }
  private unproject = new T.Matrix4()
  private quad: T.Mesh<T.PlaneGeometry, T.ShaderMaterial>
  private trace: T.ShaderMaterial
  private filter: T.ShaderMaterial
  private resolve: T.ShaderMaterial
  private gMaterials = [0, 1, 2].map(
    (index) =>
      new T.ShaderMaterial({
        vertexShader: materialVertex + vertexShader,
        fragmentShader: materialGLSL + surface,
        uniforms: { surface: { value: index } },
      }),
  )
  private cached: string[] = []
  private frame = ''
  private refreshMaterial = false
  constructor(
    private common: Inputs,
    private plaster: T.Color,
    private model?: T.BufferGeometry,
  ) {
    // Only material-bearing imports need the extra colour and finish buffers.
    // The full-resolution surface is reused while moving or recolouring lamps.
    const mapped = model && hasOriginal(model)
    const baked = model?.hasAttribute('importBounce')
    const slot = mapped ? 3 : 1
    this.surfaceData = buffer(true, baked ? slot + 1 : slot)
    if (baked) {
      this.surfaceData.textures[slot].type = T.UnsignedByteType
      for (const pass of this.gMaterials) pass.defines.BOUNCE_SLOT = slot
      this.gMaterials[0].defines.IMPORT_BOUNCE = 1
    }
    if (mapped) {
      for (const pass of this.gMaterials) pass.defines.MAPPED = 1
      this.original = originalPass(model, this.gMaterials[0])
    }
    const inputs: Inputs = {
      ...common,
      tileSize: { value: this.tileSize },
      tileCone: { value: 0 },
      primarySize: { value: this.primarySize },
      tileOffset: { value: this.offset },
      unproject: { value: this.unproject },
      sourceIndex: this.source,
      softness: this.softness,
      stride: this.stride,
      surfaceData: { value: this.surfaceData.texture },
      cameraDepth: { value: this.surfaceData.depthTexture },
      noisy: { value: this.raw.texture },
      transport: { value: this.transport.texture },
      plaster: { value: plaster },
    }
    if (model) {
      this.seat = buffer(false, 1, T.LinearFilter)
      this.filterSeat = screenMaterial(filterSeat, {
        raw: { value: this.raw.texture },
        tileOffset: { value: this.offset },
        seatSize: this.seatSize,
      })
      this.seat.scissorTest = true
      this.seat.setSize(3 * this.seatSize.value, 2 * this.seatSize.value)
      inputs.seatProjection = { value: this.seatProjection }
      inputs.seatMap = { value: this.seat.texture }
      inputs.seatPass = this.seatPass
      inputs.seatSize = this.seatSize
    }
    this.trace = screenMaterial(rayShader + screen + transfer, inputs)
    this.filter = screenMaterial(denoise, inputs)
    this.resolve = screenMaterial(shared + screen + pbr + resolve, inputs)
    if (model) {
      this.trace.defines.PODIUM_SHADOW = 1
      this.resolve.defines.PODIUM_SHADOW = 1
    }
    if (baked) {
      inputs.bounceData = { value: this.surfaceData.textures[slot] }
      this.resolve.defines.IMPORT_BOUNCE = 1
    }
    if (mapped) {
      this.resolve.defines.MAPPED = 1
      inputs.materialColour = { value: this.surfaceData.textures[1] }
      inputs.materialGlow = { value: this.surfaceData.textures[2] }
    }
    this.quad = new T.Mesh(new T.PlaneGeometry(2, 2), this.resolve)
    this.quad.frustumCulled = false
  }
  resize(w: number, h: number) {
    this.filmSize.set(w, h)
    const [x, y] = transportSize(w, h)
    if (this.surface) this.surfaceData.setSize(x, y)
    else this.surfaceData.setSize(w, h)
    for (const buffer of [this.raw, this.transport]) {
      const min = this.seat && buffer === this.raw ? podiumShadowSize(1) : 0
      buffer.setSize(Math.max(x, min) * 3, Math.max(y, min) * 2)
      buffer.scissorTest = true
      buffer.viewport.set(0, 0, buffer.width, buffer.height)
    }
    this.invalidate()
  }
  lightingReady() {
    this.refreshMaterial = true
  }

  // Promote on a preview frame, never in the middle of a path-traced export.
  // Keep the stage's triangle shadows independent of the new surface grid.
  private promote(r: T.WebGLRenderer, objects: { mesh: T.Mesh }[]) {
    if (this.surface || !this.model) return
    const bake = surfaceBake(this.model)
    if (!bake) return
    const gl = r.getContext() as WebGL2RenderingContext
    if (
      gl.getParameter(gl.MAX_TEXTURE_SIZE) < 3072 ||
      gl.getParameter(gl.MAX_3D_TEXTURE_SIZE) < Math.max(...bake.field.size)
    )
      return
    const geometry = bakedGeometry(this.model, bake)
    const volume = fieldTexture(bake.field.data, ...bake.field.size)
    const light = new SurfaceLight(this.common, this.plaster, volume, geometry, {
      source: this.model,
      field: bake.field,
    })
    const mesh = new T.Mesh(geometry, light.clay)
    mesh.matrixAutoUpdate = false
    const composite = new T.Scene()
    composite.add(mesh)
    // After the bake only the stage needs the screen-space shadow filter.
    // Rasterize it at the transport grid's resolution. The final stage is
    // drawn at full resolution, behind the sculpture, with hardware depth.
    const inputs = this.trace.uniforms
    this.surfaceData.dispose()
    this.surfaceData = buffer(true)
    this.surfaceData.setSize(...transportSize(this.filmSize.x, this.filmSize.y))
    inputs.surfaceData.value = this.surfaceData.texture
    inputs.cameraDepth.value = this.surfaceData.depthTexture
    const stage = objects.slice(1).map(({ mesh: source }, j) => {
      const pass = this.gMaterials[j + 1]
      pass.defines = {}
      pass.needsUpdate = true
      const material = new T.ShaderMaterial({
        vertexShader,
        fragmentShader: shared + screen + resolve,
        defines: { STAGE: 1, PODIUM_SHADOW: 1 },
        uniforms: { ...inputs, filmSize: { value: this.filmSize }, surface: { value: j + 1 } },
      })
      const part = new T.Mesh(source.geometry, material)
      part.matrixAutoUpdate = false
      part.renderOrder = 2 - j
      composite.add(part)
      return part
    })
    this.surface = { light, mesh, composite, stage }
    this.invalidate()
  }
  invalidate() {
    this.surface?.light.invalidate()
    this.frame = ''
    this.cached = []
  }
  // Reuse the existing scratch atlas. Finish the overhead pass for all
  // dirty lamps before screen-space samples overwrite that storage.
  private renderSeat(r: T.WebGLRenderer, camera: T.PerspectiveCamera, dirty: number[]) {
    if (!this.seat || !this.filterSeat || !this.trace.uniforms.hasPodium.value) return
    this.seatProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    const size = this.seatSize.value
    for (const tracing of [true, false]) {
      this.seatPass.value = tracing
      this.quad.material = tracing ? this.trace : this.filterSeat
      r.setRenderTarget(tracing ? this.raw : this.seat)
      for (const i of dirty) {
        this.offset.set((i % 3) * size, Math.floor(i / 3) * size)
        this.source.value = i
        r.setScissor(this.offset.x, this.offset.y, size, size)
        this.quad.material.uniformsNeedUpdate = true
        r.render(this.quad, camera)
      }
    }
  }

  render(
    r: T.WebGLRenderer,
    camera: T.PerspectiveCamera,
    scene: T.Scene,
    objects: { mesh: T.Mesh }[],
    film: T.WebGLRenderTarget,
    frame: string,
    keys: string[],
    fixtures: number,
  ) {
    if (!this.frame || this.refreshMaterial) this.promote(r, objects)
    const surface = this.surface
    if (surface) surface.light.illuminate(r, camera, frame, keys)
    // Allocate storage only on resize. Smaller tiles use a subregion of
    // the same atlas, without reallocating GPU resources on preset changes.
    // Only the baked stage has a dedicated grid. Before baking, the same
    // tile also carries the model's silhouette and needs square pixels.
    const floor = !!surface && !this.common.hasPodium.value
    const [width, height] = transportSize(film.width, film.height, fixtures, floor)
    const side = podiumShadowSize(fixtures)
    if (width !== this.tileSize.x || height !== this.tileSize.y || side !== this.seatSize.value) {
      if (surface) this.frame = ''
      this.seatSize.value = side
      this.tileSize.set(width, height)
      this.cached = []
    }
    if (this.frame !== frame || this.refreshMaterial) {
      if (this.frame !== frame) this.cached = []
      this.frame = frame
      this.refreshMaterial = false
      camera.clearViewOffset()
      objects.forEach(({ mesh }, i) => {
        mesh.material = this.gMaterials[i]
      })
      if (this.original && this.resolve.uniforms.useMaterials.value)
        objects[0].mesh.material = this.original
      // After baking, rasterize the stage on the exact grid used to trace
      // each light. The allocation is sized for one light, but rigs with
      // several lights use smaller tiles. Snapping one grid to another
      // makes the shadow origins jump on grazing floors and curved walls.
      const data = this.surfaceData
      if (surface) this.primarySize.copy(this.tileSize)
      else this.primarySize.set(data.width, data.height)
      data.viewport.set(0, 0, this.primarySize.x, this.primarySize.y)
      r.setRenderTarget(this.surfaceData)
      r.clear()
      const head = objects[0].mesh
      const shown = head.visible
      if (surface) head.visible = false
      try {
        r.render(scene, camera)
      } finally {
        head.visible = shown
      }
      this.unproject.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse)
    }
    const { x: w, y: h } = this.tileSize
    const dirty = keys.map((key, i) => (key === this.cached[i] ? -1 : i)).filter((i) => i >= 0)
    if (dirty.length) {
      this.trace.uniforms.tileCone.value = 2 / (h * camera.projectionMatrix.elements[5])
      this.renderSeat(r, camera, dirty)
      for (const stride of [0, 1, 2, 5]) {
        const target = stride === 0 || stride === 2 ? this.raw : this.transport
        this.quad.material = stride === 0 ? this.trace : this.filter
        this.stride.value = stride
        this.filter.uniforms.noisy.value =
          target === this.raw ? this.transport.texture : this.raw.texture
        r.setRenderTarget(target)
        for (const i of dirty) {
          this.offset.set((i % 3) * w, Math.floor(i / 3) * h)
          this.source.value = i
          // Preserve crisp contact edges under small sources. Use a wider
          // reconstruction for large softboxes and diffuse reflectors.
          const light = this.trace.uniforms.lamps.value[i]
          this.softness.value = T.MathUtils.smoothstep(
            Math.max(light.side.length(), light.up.length()),
            0.07,
            0.43,
          )
          r.setScissor(this.offset.x, this.offset.y, w, h)
          this.quad.material.uniformsNeedUpdate = true
          r.render(this.quad, camera)
        }
      }
      this.cached = keys
    }
    this.quad.material = this.resolve
    r.setRenderTarget(film)
    if (surface) {
      const { mesh, light } = surface
      mesh.matrix.copy(objects[0].mesh.matrixWorld)
      mesh.matrixWorldNeedsUpdate = true
      mesh.material = this.common.useMaterials.value && light.original ? light.original : light.clay
      mesh.visible = objects[0].mesh.visible
      surface.stage.forEach((part, j) => {
        const source = objects[j + 1].mesh
        part.visible = source.visible
        part.matrix.copy(source.matrixWorld)
        part.matrixWorldNeedsUpdate = true
      })
      r.clear()
      r.render(surface.composite, camera)
    } else r.render(this.quad, camera)
    r.setRenderTarget(null)
  }
  dispose() {
    this.surface?.mesh.geometry.dispose()
    this.surface?.light.dispose()
    this.surface?.stage.forEach((part) => part.material.dispose())
    this.filterSeat?.dispose()
    this.seat?.dispose()
    this.quad.geometry.dispose()
    for (const res of [
      this.surfaceData,
      this.raw,
      this.transport,
      this.trace,
      this.filter,
      this.resolve,
      ...this.gMaterials,
    ])
      res.dispose()
  }
}
