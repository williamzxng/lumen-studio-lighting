import * as T from 'three'

type Reference = {
  index: number
  texCoord?: number
  extensions?: {
    KHR_texture_transform?: {
      texCoord?: number
      scale?: number[]
      offset?: number[]
      rotation?: number
    }
  }
}
type Material = {
  pbrMetallicRoughness?: {
    baseColorFactor?: number[]
    metallicFactor?: number
    roughnessFactor?: number
    baseColorTexture?: Reference
    metallicRoughnessTexture?: Reference
  }
  normalTexture?: Reference & { scale?: number }
  occlusionTexture?: Reference & { strength?: number }
  emissiveTexture?: Reference
  emissiveFactor?: number[]
  extensions?: { KHR_materials_emissive_strength?: { emissiveStrength: number } }
}
export type MaterialDocument = {
  bufferViews: { buffer: number; byteLength: number; byteOffset?: number }[]
  materials?: Material[]
  textures?: { source: number; sampler?: number }[]
  images?: { bufferView: number; mimeType: string }[]
  samplers?: { wrapS?: number; wrapT?: number }[]
  extensionsRequired?: string[]
}
type Inputs = Record<string, T.IUniform>
const sources = new WeakMap<T.BufferGeometry, Inputs[]>()
const passes = new WeakMap<T.BufferGeometry, T.ShaderMaterial[]>()
export const hasOriginal = (g: T.BufferGeometry) => sources.has(g)

// A replacement preview may be cancelled. Release per-renderer programs
// without closing the original image bitmaps until the user accepts it.
export function releaseModelPasses(g: T.BufferGeometry) {
  for (const pass of passes.get(g) ?? []) pass.dispose()
  passes.delete(g)
}

function check(value: unknown): asserts value {
  if (!value) throw new Error('Unsupported GLB material')
}

// Inspect the encoded dimensions before handing a binary view to a decoder.
// Never resolve URLs, embedded scripts or arbitrary image types.
export function imageSize(data: Uint8Array, type: string) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  if (type === 'image/png') {
    check(
      view.getUint32(0) === 0x89504e47 &&
        view.getUint32(4) === 0x0d0a1a0a &&
        view.getUint32(12) === 0x49484452,
    )
    return [view.getUint32(16), view.getUint32(20)]
  }
  check(type === 'image/jpeg' && view.getUint16(0) === 0xffd8)
  let p = 2
  while (p < data.length) {
    check(data[p++] === 255)
    while (data[p] === 255) p++
    const tag = data[p++]
    const size = view.getUint16(p)
    check(size >= 2 && p + size <= data.length && tag !== 0xda && tag !== 0xd9)
    if (tag >= 0xc0 && tag <= 0xc2) {
      check(size >= 8)
      return [view.getUint16(p + 5), view.getUint16(p + 3)]
    }
    p += size
  }
  throw new Error('Missing image size')
}

function wrap(mode = 10497) {
  return mode === 33071
    ? T.ClampToEdgeWrapping
    : mode === 33648
      ? T.MirroredRepeatWrapping
      : T.RepeatWrapping
}
function factor(n = 1, limit = 1) {
  check(Number.isFinite(n) && n >= 0 && n <= limit)
  return n
}
function rgb(a = [1, 1, 1]) {
  return new T.Vector3(factor(a[0]), factor(a[1]), factor(a[2]))
}

export async function prepareMaterials(
  geometry: T.BufferGeometry,
  doc: MaterialDocument,
  binary: Uint8Array<ArrayBuffer>,
  slots: { id?: number; uv: boolean; uv1: boolean }[],
) {
  const images = new Map<
    number,
    { bytes: Uint8Array<ArrayBuffer>; type: string; width: number; height: number; bitmap?: ImageBitmap }
  >()
  const maps = new Map<string, { map: T.Texture; source: number }>()
  let pixels = 0,
    texturePixels = 0
  function dispose() {
    releaseModelPasses(geometry)
    sources.delete(geometry)
    for (const { map } of maps.values()) map.dispose()
    for (const image of images.values()) image.bitmap?.close()
    geometry.removeEventListener('dispose', dispose)
  }
  function texture(ref: Reference, srgb: boolean) {
    check(Number.isInteger(ref.index))
    const info = doc.textures?.[ref.index]
    check(info && Number.isInteger(info.source))
    const sampler = info.sampler === undefined ? undefined : doc.samplers?.[info.sampler]
    const wrapS = wrap(sampler?.wrapS),
      wrapT = wrap(sampler?.wrapT)
    const key = [info.source, srgb, wrapS, wrapT].join('/')
    const previous = maps.get(key)
    if (previous) return previous.map
    check(maps.size < 64)
    const source = doc.images?.[info.source]
    check(source && Number.isInteger(source.bufferView))
    if (!images.has(info.source)) {
      const buffer = doc.bufferViews[source.bufferView]
      const start = buffer.byteOffset ?? 0,
        length = buffer.byteLength
      check(
        buffer.buffer === 0 &&
          Number.isInteger(start) &&
          start >= 0 &&
          Number.isInteger(length) &&
          length > 0 &&
          start + length <= binary.length,
      )
      const bytes = binary.subarray(start, start + length)
      const type = source.mimeType
      const [width, height] = imageSize(bytes, type)
      pixels += width * height
      // Embedded maps can be as large as external ones. Decode sequentially
      // at the smaller output size below, keeping the GPU budget unchanged.
      check(width > 0 && height > 0 && width <= 8192 && height <= 8192 && pixels <= 128 * 1024 * 1024)
      images.set(info.source, { bytes, type, width, height })
    }
    const image = images.get(info.source)!
    texturePixels += image.width * image.height
    const t = new T.Texture()
    t.wrapS = wrapS
    t.wrapT = wrapT
    t.flipY = false
    if (srgb) t.colorSpace = T.SRGBColorSpace
    maps.set(key, { map: t, source: info.source })
    return t
  }
  try {
    check(
      !doc.extensionsRequired?.some(
        (name) =>
          !['KHR_texture_transform', 'KHR_materials_emissive_strength', 'KHR_lights_punctual'].includes(
            name,
          ),
      ),
    )
    const list = slots.map(({ id, uv, uv1 }) => {
      const material: Material | undefined = id === undefined ? {} : doc.materials?.[id]
      check(material)
      const pbr = material.pbrMetallicRoughness ?? {}
      const u: Inputs = {
        glbBase: { value: rgb(pbr.baseColorFactor) },
        glbGlow: {
          value: rgb(material.emissiveFactor ?? [0, 0, 0]).multiplyScalar(
            factor(material.extensions?.KHR_materials_emissive_strength?.emissiveStrength, 1000),
          ),
        },
        glbMetal: { value: factor(pbr.metallicFactor) },
        glbRough: { value: factor(pbr.roughnessFactor) },
        glbNormalScale: { value: factor(material.normalTexture?.scale, 100) },
        glbOcclusionStrength: { value: factor(material.occlusionTexture?.strength) },
      }
      function map(name: string, ref?: Reference, srgb = false) {
        const transform = ref?.extensions?.KHR_texture_transform
        const channel = transform?.texCoord ?? ref?.texCoord ?? 0
        check(!ref || (channel === 0 && uv) || (channel === 1 && uv1))
        const [x, y] = transform?.offset ?? [0, 0],
          [w, h] = transform?.scale ?? [1, 1],
          angle = transform?.rotation ?? 0
        check([x, y, w, h, angle].every((v) => Number.isFinite(v) && Math.abs(v) < 1e6))
        u[name] = { value: ref ? texture(ref, srgb) : null }
        // KHR_texture_transform scales first, then rotates around the origin.
        const c = Math.cos(angle),
          s = Math.sin(angle)
        u[name + 'UV'] = { value: new T.Matrix3().set(w * c, -h * s, x, w * s, h * c, y, 0, 0, 1) }
        u[name + 'Set'] = { value: ref ? channel : -1 }
      }
      map('baseTex', pbr.baseColorTexture, true)
      map('metalTex', pbr.metallicRoughnessTexture)
      map('glowTex', material.emissiveTexture, true)
      map('bumpTex', material.normalTexture)
      map('aoTex', material.occlusionTexture)
      return u
    })
    // Bound texture memory across both WebGL contexts. One decode per source,
    // including packed occlusion/roughness/metallic maps shared by many parts.
    const budget = Math.sqrt((12 * 1024 * 1024) / Math.max(1, texturePixels))
    for (const image of images.values()) {
      const { width, height, bytes, type } = image
      const scale = Math.min(1, budget, 2048 / Math.max(width, height))
      image.bitmap = await createImageBitmap(new Blob([bytes], { type }), {
        colorSpaceConversion: 'none',
        premultiplyAlpha: 'none',
        resizeWidth: Math.max(1, Math.round(width * scale)),
        resizeHeight: Math.max(1, Math.round(height * scale)),
        resizeQuality: 'high',
      })
      // The bitmap is sufficient for GPU context restoration.
      image.bytes = new Uint8Array()
    }
    for (const { map, source } of maps.values()) {
      map.image = images.get(source)!.bitmap!
      map.needsUpdate = true
    }
    sources.set(geometry, list)
    geometry.addEventListener('dispose', dispose)
    return true
  } catch {
    dispose()
    return false
  }
}

// Use the existing draw passes and light uniforms. Only Original needs one
// draw per material group. Releasing the model releases all of its variants.
export function originalPass(g: T.BufferGeometry, pass: T.ShaderMaterial) {
  const variants = sources.get(g)?.map(
    (inputs) =>
      new T.ShaderMaterial({
        ...passSettings(pass),
        defines: { ...pass.defines, ORIGINAL: 1 },
        uniforms: { ...pass.uniforms, ...inputs },
      }),
  )
  if (variants) {
    const active = passes.get(g) ?? []
    active.push(...variants)
    passes.set(g, active)
  }
  return variants
}
function passSettings(m: T.ShaderMaterial) {
  return {
    vertexShader: m.vertexShader,
    fragmentShader: m.fragmentShader,
    depthWrite: m.depthWrite,
    depthFunc: m.depthFunc,
    transparent: m.transparent,
    blending: m.blending,
    blendSrc: m.blendSrc,
    blendDst: m.blendDst,
  }
}
