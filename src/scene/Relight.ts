import * as T from 'three'
import { shaderStructs, shaderIntersectFunction } from 'three-mesh-bvh'
import { transportSize } from './relighting'
import surface from './surface.frag?raw'
import vertexShader from './portrait.vert?raw'
import shared from './light.glsl?raw'
import intersect from './intersect.glsl?raw'
import screen from './screen.glsl?raw'
import transfer from './transfer.frag?raw'
import denoise from './denoise.frag?raw'
import resolve from './resolve.frag?raw'

export const rayShader =
  '#define TRACE\nprecision highp usampler2D;\n#define BVH_STACK_DEPTH 42\n' +
  shaderStructs +
  shaderIntersectFunction +
  shared +
  intersect
export const screenVertex =
  'varying vec2 uvFilm; void main(){uvFilm=uv;gl_Position=vec4(position.xy,0.,1.);}'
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
function buffer(depth = false) {
  return new T.WebGLRenderTarget(1, 1, {
    type: T.HalfFloatType,
    depthBuffer: depth,
    depthTexture: depth ? new T.DepthTexture(1, 1, T.UnsignedIntType) : null,
    minFilter: T.NearestFilter,
    magFilter: T.NearestFilter,
  })
}

// Three stages with different lifetimes. Keep the high-res primary surface
// until reframing. Trace each changed light into its own atlas tile. Resolve
// sharp direct material response in screen space on every lighting change.
export class Relight {
  private surfaceData = buffer(true)
  private raw = buffer()
  private transport = buffer()
  private tileSize = new T.Vector2()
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
        vertexShader,
        fragmentShader: surface,
        uniforms: { surface: { value: index } },
      }),
  )
  private cached: string[] = []
  private frame = ''
  constructor(common: Inputs, plaster: T.Color) {
    const inputs: Inputs = {
      ...common,
      tileSize: { value: this.tileSize },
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
    this.trace = screenMaterial(rayShader + screen + transfer, inputs)
    this.filter = screenMaterial(denoise, inputs)
    this.resolve = screenMaterial(shared + screen + resolve, inputs)
    this.quad = new T.Mesh(new T.PlaneGeometry(2, 2), this.resolve)
    this.quad.frustumCulled = false
  }
  resize(w: number, h: number) {
    this.surfaceData.setSize(w, h)
    const [x, y] = transportSize(w, h)
    for (const buffer of [this.raw, this.transport]) {
      buffer.setSize(x * 3, y * 2)
      buffer.scissorTest = true
      buffer.viewport.set(0, 0, x * 3, y * 2)
    }
    this.invalidate()
  }
  invalidate() {
    this.frame = ''
    this.cached = []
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
    // Allocate storage only on resize. Smaller tiles use a subregion of
    // the same atlas, without reallocating GPU resources on preset changes.
    const [width, height] = transportSize(film.width, film.height, fixtures)
    if (width !== this.tileSize.x || height !== this.tileSize.y) {
      this.tileSize.set(width, height)
      this.cached = []
    }
    if (this.frame !== frame) {
      this.frame = frame
      this.cached = []
      camera.clearViewOffset()
      objects.forEach(({ mesh }, i) => {
        mesh.material = this.gMaterials[i]
      })
      r.setRenderTarget(this.surfaceData)
      r.clear()
      r.render(scene, camera)
      this.unproject.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse)
    }
    const { x: w, y: h } = this.tileSize
    const dirty = keys.map((key, i) => (key === this.cached[i] ? -1 : i)).filter((i) => i >= 0)
    if (dirty.length) {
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
    r.render(this.quad, camera)
    r.setRenderTarget(null)
  }
  dispose() {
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
