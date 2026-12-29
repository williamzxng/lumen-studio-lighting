import { maxModelBytes, modelSizeError, ModelImportError, type ModelDocument } from './clay.ts'
import type { FileData } from './importMesh.ts'
import { basename, decodeDataUri, localFiles } from './localAssets.ts'

type Gltf = Omit<ModelDocument, 'buffers' | 'images'> & {
  buffers: { uri: string; byteLength: number }[]
  images?: { uri?: string; bufferView?: number; mimeType?: string }[]
  extensionsUsed?: string[]
}

function check(ok: unknown, detail = 'glTF'): asserts ok {
  if (!ok) throw new ModelImportError('Use a static, uncompressed model.', detail)
}
const integer = (v: number) => Number.isSafeInteger(v) && v >= 0
const componentBytes = new Map([
  [5121, 1],
  [5123, 2],
  [5125, 4],
  [5126, 4],
])
const unsupported = new Set([
  'KHR_draco_mesh_compression',
  'EXT_meshopt_compression',
  'KHR_meshopt_compression',
  'EXT_mesh_gpu_instancing',
])

function checkExtensions(item: object) {
  if ('extensions' in item && item.extensions)
    for (const name of Object.keys(item.extensions)) check(!unsupported.has(name), name)
}

function validate(doc: Gltf) {
  check(
    doc.asset.version === '2.0' && doc.buffers.length && doc.nodes.length <= 512 && doc.scenes.length,
  )
  check(!doc.animations?.length, 'glTF · animations')
  check(!doc.skins?.length, 'glTF · skins')
  for (const node of doc.nodes) {
    check(node.skin === undefined, 'glTF · skins')
    checkExtensions(node)
  }
  for (const name of doc.extensionsRequired ?? [])
    check(
      /^(KHR_materials_|KHR_texture_|EXT_texture_|KHR_lights_punctual$)/.test(name),
      name.slice(0, 100),
    )
  for (const name of doc.extensionsUsed ?? []) check(!unsupported.has(name), name)
  for (const mesh of doc.meshes)
    for (const p of mesh.primitives) {
      check((p.mode ?? 4) === 4 && !p.targets, 'glTF · triangles')
      checkExtensions(p)
    }
  // Check against each original buffer. Padding or adjacent files must never
  // make an out-of-bounds view valid after the buffers have been combined.
  for (const view of doc.bufferViews) {
    checkExtensions(view)
    const offset = view.byteOffset ?? 0
    const stride = view.byteStride
    check(
      integer(view.buffer) &&
        integer(offset) &&
        integer(view.byteLength) &&
        view.byteLength > 0 &&
        offset + view.byteLength <= doc.buffers[view.buffer].byteLength,
      'glTF · bufferView',
    )
    check(
      stride === undefined || (integer(stride) && stride >= 4 && stride <= 252 && stride % 4 === 0),
      'glTF · byteStride',
    )
  }
  for (const a of doc.accessors) {
    check(!a.sparse && integer(a.bufferView), 'glTF · accessor')
    const view = doc.bufferViews[a.bufferView]
    const size = componentBytes.get(a.componentType) ?? 0
    const width = ['SCALAR', 'VEC2', 'VEC3', 'VEC4'].indexOf(a.type) + 1
    const packed = size * width
    const stride = view.byteStride ?? packed
    const offset = a.byteOffset ?? 0
    check(
      packed &&
        integer(a.count) &&
        a.count > 0 &&
        stride >= packed &&
        integer(offset) &&
        offset % size === 0 &&
        (view.byteOffset ?? 0) % size === 0 &&
        offset + (a.count - 1) * stride + packed <= view.byteLength,
      'glTF · accessor',
    )
  }
}

// Compact image and texture indices together. A missing normal or colour map
// should not remove another material's maps, colour factors or vertex colours.
function remapTextures(doc: Gltf, images: Map<number, number>) {
  const indices = new Map<number, number>()
  const textures: NonNullable<ModelDocument['textures']> = []
  doc.textures?.forEach((texture, i) => {
    const source = images.get(texture.source)
    if (source !== undefined) indices.set(i, textures.push({ ...texture, source }) - 1)
  })
  function remap<T extends { index: number }>(ref?: T) {
    if (!ref) return
    const index = indices.get(ref.index)
    if (index !== undefined) return { ...ref, index }
  }
  for (const material of doc.materials ?? []) {
    const pbr = material.pbrMetallicRoughness
    if (pbr) {
      pbr.baseColorTexture = remap(pbr.baseColorTexture)
      pbr.metallicRoughnessTexture = remap(pbr.metallicRoughnessTexture)
    }
    material.normalTexture = remap(material.normalTexture)
    material.emissiveTexture = remap(material.emissiveTexture)
    material.occlusionTexture = remap(material.occlusionTexture)
  }
  return textures
}

function pack(file: FileData, companions: FileData[]) {
  if (file.data.byteLength > maxModelBytes) throw new ModelImportError(modelSizeError)
  const source: Gltf = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(file.data))
  validate(source)
  const local = localFiles(companions)
  const chunks: { offset: number; bytes: Uint8Array<ArrayBuffer> }[] = []
  let length = 0
  function resolve(uri: string) {
    check(typeof uri === 'string' && uri.length > 0, 'glTF · URI')
    return /^data:/i.test(uri) ? decodeDataUri(uri, maxModelBytes - length) : local(uri)
  }
  function append(data: ArrayBuffer, size = data.byteLength) {
    check(integer(size) && size > 0 && size <= data.byteLength, 'glTF · byteLength')
    const offset = Math.ceil(length / 4) * 4
    length = offset + size
    if (length > maxModelBytes) throw new ModelImportError(modelSizeError)
    chunks.push({ offset, bytes: new Uint8Array(data, 0, size) })
    return offset
  }
  const offsets = source.buffers.map(({ uri, byteLength }) => {
    check(integer(byteLength) && byteLength > 0, 'glTF · byteLength')
    const part = resolve(uri)
    if (!part)
      throw new ModelImportError(
        'Select the model and its supporting files together.',
        basename(uri).slice(0, 80),
      )
    return append(part.data, byteLength)
  })
  for (const view of source.bufferViews) {
    view.byteOffset = offsets[view.buffer] + (view.byteOffset ?? 0)
    view.buffer = 0
  }
  const missing = new Set<string>()
  const images: NonNullable<ModelDocument['images']> = []
  const indices = new Map<number, number>()
  const viewCount = source.bufferViews.length
  source.images?.forEach(({ uri, bufferView, mimeType }, i) => {
    if (uri !== undefined) {
      check(bufferView === undefined, 'glTF · image')
      const image = resolve(uri)
      if (!image) {
        if (missing.size < 3) missing.add(basename(uri).slice(0, 80))
        return
      }
      mimeType ??= /\.png$/i.test(image.name)
        ? 'image/png'
        : /\.jpe?g$/i.test(image.name)
          ? 'image/jpeg'
          : undefined
      const byteOffset = append(image.data)
      bufferView =
        source.bufferViews.push({ buffer: 0, byteOffset, byteLength: image.data.byteLength }) - 1
    } else {
      check(bufferView !== undefined && integer(bufferView) && bufferView < viewCount, 'glTF · image')
    }
    if (mimeType !== 'image/png' && mimeType !== 'image/jpeg') return
    indices.set(i, images.push({ bufferView, mimeType }) - 1)
  })
  const textures =
    images.length === (source.images?.length ?? 0) ? source.textures : remapTextures(source, indices)
  const doc: ModelDocument = { ...source, buffers: [{ byteLength: length }], images, textures }
  // A single binary companion with embedded images is already packed.
  if (chunks.length === 1 && chunks[0].bytes.buffer.byteLength === length)
    return { doc, data: chunks[0].bytes.buffer, missing: [...missing] }
  const data = new Uint8Array(length)
  for (const { offset, bytes } of chunks) data.set(bytes, offset)
  return { doc, data: data.buffer, missing: [...missing] }
}

export async function convertGltf(file: FileData, companions: FileData[]) {
  try {
    return pack(file, companions)
  } catch (error) {
    if (error instanceof ModelImportError) throw error
    throw new ModelImportError('Use a static, uncompressed model.', 'glTF')
  }
}
