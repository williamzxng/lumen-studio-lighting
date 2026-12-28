import * as T from 'three'
import surfaceLighting from './surfaceLighting.frag?raw'
import sculptureVertex from './sculpture.vert?raw'
import sculptureFragment from './sculpture.frag?raw'
import cameraMask from './cameraMask.frag?raw'
import plate from './plate.frag?raw'
import vertexShader from './portrait.vert?raw'
import shared from './light.glsl?raw'
import grain from './grain.glsl?raw'
import field from './field.glsl?raw'
import { originalPass, hasOriginal } from './materials'
import materialVertex from './material.vert?raw'
import materialGLSL from './material.glsl?raw'
import pbr from './pbr.glsl?raw'
import type { ImportField } from './importField'
import { screenVertex } from './screenVertex'

type Inputs = Record<string, T.IUniform>
const tileWidth = 1024
// Consecutive indices belong to nearby triangles. Arrange them in small
// 2D blocks so neighbouring fragment threads cast coherent shadow rays.
function texel(i: number) {
  return ((i >> 13) << 13) + ((i & 56) << 7) + ((i & 8128) >> 3) + (i & 7)
}
type Channel = T.BufferAttribute | T.InterleavedBufferAttribute
const vectors = (a: Channel, c: Channel, colorIndex: number, height: number, axial?: Channel) => {
  const data = new Float32Array(tileWidth * height * 4)
  for (let i = 0; i < a.count; i++) {
    const dest = texel(i) * 4
    data[dest] = a.getX(i)
    data[dest + 1] = a.getY(i)
    data[dest + 2] = a.getZ(i)
    // Two independent values share the fourth float when packing the
    // normal field. The high byte is the first diagonal of the tensor.
    data[dest + 3] = c.getComponent(i, colorIndex) + (axial ? 2 * Math.round(axial.getX(i) * 255) : 0)
  }
  const t = new T.DataTexture(data, tileWidth, height, T.RGBAFormat, T.FloatType)
  t.needsUpdate = true
  return t
}

// One untiled vertex index always corresponds to one point on the cast.
// The camera can move without changing the locations at which light is sampled.
export class SurfaceLight {
  protected uniforms: Inputs
  private height: number
  private offset = new T.Vector2()
  private atlas: T.WebGLRenderTarget
  private positions: T.DataTexture
  private bounce: T.DataTexture
  private normals: T.DataTexture
  private quad: T.Mesh<T.PlaneGeometry, T.ShaderMaterial>
  readonly clay: T.ShaderMaterial
  readonly original?: T.ShaderMaterial[]
  private mask: T.WebGLRenderTarget
  private visibility: T.Mesh<T.PlaneGeometry, T.ShaderMaterial>
  private view = ''
  private keys: string[] = []
  constructor(
    common: Inputs,
    plaster: T.Color,
    private volume: T.Data3DTexture,
    geometry: T.BufferGeometry,
    imported?: { source: T.BufferGeometry; field: ImportField },
  ) {
    const mapped = imported && hasOriginal(imported.source)
    const defines: Record<string, number> = {}
    if (imported) defines.IMPORT_FIELD = 1
    if (mapped) defines.MATERIAL_VISIBILITY = 1
    this.height = 8 * Math.ceil(geometry.getAttribute('position').count / (8 * tileWidth))
    this.positions = vectors(
      geometry.getAttribute('position'),
      geometry.getAttribute('color'),
      0,
      this.height,
    )
    this.normals = vectors(
      geometry.getAttribute('normal'),
      geometry.getAttribute('color'),
      1,
      this.height,
      geometry.getAttribute('_axial'),
    )
    const stride = tileWidth * this.height * 4
    const data = new Uint8Array(stride * 2)
    for (const [i, name] of ['_bounce', '_tensor'].entries()) {
      const attr = geometry.getAttribute(name)
      for (let vertex = 0; vertex < attr.count; vertex++) {
        const dest = i * stride + texel(vertex) * 4
        data[dest] = Math.round(attr.getX(vertex) * 255)
        data[dest + 1] = Math.round(attr.getY(vertex) * 255)
        data[dest + 2] = Math.round(attr.getZ(vertex) * 255)
        data[dest + 3] = Math.round(attr.getW(vertex) * 255)
      }
    }
    this.bounce = new T.DataTexture(data, tileWidth, this.height * 2)
    this.bounce.needsUpdate = true
    this.atlas = new T.WebGLRenderTarget(tileWidth * 3, this.height * 2, {
      depthBuffer: false,
      format: mapped ? T.RGBAFormat : T.RGFormat,
      type: T.HalfFloatType,
      minFilter: T.NearestFilter,
      magFilter: T.NearestFilter,
    })
    this.atlas.scissorTest = true
    this.mask = new T.WebGLRenderTarget(tileWidth, this.height, {
      depthBuffer: false,
      format: T.RedFormat,
      minFilter: T.NearestFilter,
      magFilter: T.NearestFilter,
    })
    const uniforms: Inputs = (this.uniforms = {
      visibleGrid: { value: this.mask.texture },
      ...common,
      bounceGrid: { value: this.bounce },
      positionGrid: { value: this.positions },
      normalGrid: { value: this.normals },
      sourceIndex: { value: 0 },
      tileOffset: { value: this.offset },
      tileSize: { value: new T.Vector2(tileWidth, this.height) },
      transport: { value: this.atlas.texture },
      volume: { value: volume },
      plaster: { value: plaster },
    })
    if (imported) {
      uniforms.volumeMin = { value: new T.Vector3(...imported.field.min) }
      uniforms.extent = { value: new T.Vector3(...imported.field.extent) }
    }
    this.quad = new T.Mesh(
      new T.PlaneGeometry(2, 2),
      new T.ShaderMaterial({
        vertexShader: screenVertex,
        defines,
        fragmentShader: shared + field + surfaceLighting,
        uniforms,
        depthTest: false,
        depthWrite: false,
      }),
    )
    this.quad.frustumCulled = false
    this.visibility = new T.Mesh(
      this.quad.geometry,
      new T.ShaderMaterial({
        vertexShader: screenVertex,
        defines,
        fragmentShader: shared + field + cameraMask,
        uniforms,
        depthTest: false,
        depthWrite: false,
      }),
    )
    this.visibility.frustumCulled = false
    this.clay = new T.ShaderMaterial({
      uniforms,
      defines,
      vertexShader: '#define SCULPTURE_VERTEX\n' + shared + materialVertex + sculptureVertex,
      fragmentShader: shared + grain + materialGLSL + pbr + sculptureFragment,
    })
    if (mapped) this.original = originalPass(imported.source, this.clay)
  }

  illuminate(r: T.WebGLRenderer, camera: T.PerspectiveCamera, frame: string, keys: string[]) {
    camera.clearViewOffset()
    camera.updateMatrixWorld()
    if (this.view !== frame) {
      this.view = frame
      this.keys = []
      r.setRenderTarget(this.mask)
      r.render(this.visibility, camera)
    }
    let active = false
    for (let i = 0; i < keys.length; i++) {
      if (keys[i] === this.keys[i]) continue
      if (!active) {
        r.setRenderTarget(this.atlas)
        active = true
      }
      this.offset.set((i % 3) * tileWidth, Math.floor(i / 3) * this.height)
      this.uniforms.sourceIndex.value = i
      this.quad.material.uniformsNeedUpdate = true
      r.setScissor(this.offset.x, this.offset.y, tileWidth, this.height)
      r.render(this.quad, camera)
    }
    this.keys = keys
  }
  invalidate() {
    this.view = ''
    this.keys = []
  }
  dispose() {
    for (const d of [
      this.mask,
      this.visibility.material,
      this.bounce,
      this.positions,
      this.normals,
      this.atlas,
      this.quad.geometry,
      this.quad.material,
      this.clay,
      this.volume,
    ])
      d.dispose()
  }
}

// David's sweep and pedestal use measured bands of the scan. Imported models
// share the surface renderer above and use their own triangle shadows on set.
export class Sculpture extends SurfaceLight {
  private sweep = new T.WebGLRenderTarget(1, 1, { depthBuffer: false, type: T.HalfFloatType })
  private sweepMaterial: T.ShaderMaterial
  private filmSize = new T.Vector2()
  private materials: T.ShaderMaterial[]
  constructor(common: Inputs, plaster: T.Color, volume: T.Data3DTexture, geometry: T.BufferGeometry) {
    super(common, plaster, volume, geometry)
    const uniforms = this.uniforms
    this.sweepMaterial = new T.ShaderMaterial({
      uniforms: { ...uniforms, surface: { value: 1 } },
      vertexShader,
      fragmentShader: shared + field + plate,
      depthTest: false,
      depthWrite: false,
    })
    this.materials = [
      this.clay,
      new T.ShaderMaterial({
        uniforms: { image: { value: this.sweep.texture }, size: { value: this.filmSize } },
        vertexShader,
        fragmentShader:
          'uniform sampler2D image;uniform vec2 size;void main(){gl_FragColor=texture(image,gl_FragCoord.xy/size);}',
      }),
      new T.ShaderMaterial({
        uniforms: { ...uniforms, surface: { value: 2 } },
        vertexShader,
        fragmentShader: shared + field + plate,
      }),
    ]
  }
  resize(w: number, h: number) {
    this.filmSize.set(w, h)
    const k = Math.min(0.5, Math.sqrt(155000 / (w * h)))
    this.sweep.setSize(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)))
  }
  render(
    r: T.WebGLRenderer,
    camera: T.PerspectiveCamera,
    scene: T.Scene,
    objects: { mesh: T.Mesh }[],
    film: T.WebGLRenderTarget,
    frame: string,
    keys: string[],
    _fixtures: number,
  ) {
    this.illuminate(r, camera, frame, keys)
    // Only the continuous paper sweep is rendered into this smaller buffer.
    // The plinth and David retain native geometry and edge coverage.
    r.setRenderTarget(this.sweep)
    const bg = objects[1].mesh
    bg.material = this.sweepMaterial
    r.render(bg, camera)
    objects.forEach(({ mesh }, i) => {
      mesh.material = this.materials[i]
      mesh.renderOrder = i === 0 ? 0 : i === 2 ? 1 : 2
    })
    r.setRenderTarget(film)
    r.clear()
    r.render(scene, camera)
    r.setRenderTarget(null)
  }
  dispose() {
    super.dispose()
    this.sweep.dispose()
    this.sweepMaterial.dispose()
    this.materials[1].dispose()
    this.materials[2].dispose()
  }
}
