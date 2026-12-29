import {
  ClampToEdgeWrapping,
  Loader,
  LoadingManager,
  Mesh,
  MeshLambertMaterial,
  MeshPhongMaterial,
  Texture,
  type Group,
} from 'three'
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js'
import {
  checkMeshSize,
  maxModelBytes,
  modelSizeError,
  ModelImportError,
  type ModelDocument,
  type Primitive,
} from './clay.ts'
import type { FileData } from './importMesh.ts'
import { basename, decodeDataUri, localFiles } from './localAssets.ts'
import { imageSize, type MaterialDocument } from './materials.ts'

type Finish = NonNullable<MaterialDocument['materials']>[number]
type Paint = MeshLambertMaterial | MeshPhongMaterial
const unsupported = (detail: string) =>
  new ModelImportError('Use a static, uncompressed model.', 'FBX · ' + detail)

// Give FBXLoader placeholders for *every* texture extension. This keeps it
// synchronous and prevents it from opening remote URLs or using DOM images.
class LocalTextures extends Loader<Texture> {
  load(name: string) {
    const map = new Texture()
    map.userData.localFile = name
    return map
  }
}

// Three creates object URLs for embedded binary images and reads the viewport
// for cameras. Keep those blobs inside this one-shot worker instead. No global
// changes survive the synchronous parse, even if the FBX is malformed.
function parse(data: ArrayBuffer) {
  const manager = new LoadingManager().addHandler(/.*/, new LocalTextures())
  const blobs = new Map<string, Blob>()
  const createURL = URL.createObjectURL
  const worker = typeof window === 'undefined'
  try {
    if (worker) Reflect.set(globalThis, 'window', { innerWidth: 1, innerHeight: 1 })
    URL.createObjectURL = (blob) => {
      if (!(blob instanceof Blob)) throw unsupported('image')
      const token = 'blob:lumen/' + blobs.size
      blobs.set(token, blob)
      return token
    }
    return { root: new FBXLoader(manager).parse(data, ''), blobs }
  } finally {
    URL.createObjectURL = createURL
    if (worker) Reflect.deleteProperty(globalThis, 'window')
  }
}

export async function convertFbx(file: FileData, companions: FileData[]) {
  if (file.data.byteLength + companions.reduce((n, f) => n + f.data.byteLength, 0) > maxModelBytes)
    throw new ModelImportError(modelSizeError)
  const { root, blobs } = parse(file.data)
  const header = new TextDecoder().decode(
    new Uint8Array(file.data, 0, Math.min(file.data.byteLength, 4096)),
  )
  return packFbx(root, companions, blobs, header.includes('Blender (stable FBX IO)'))
}

// Adapt Three's static scene to Lumen's common geometry/material path. Let
// assemble() handle world transforms, winding, normal transforms and fitting.
async function packFbx(root: Group, companions: FileData[], blobs: Map<string, Blob>, blender: boolean) {
  const find = localFiles(companions)
  const missing = new Set<string>()
  const doc: ModelDocument = {
    asset: { version: '2.0' },
    buffers: [],
    bufferViews: [],
    accessors: [],
    nodes: [],
    scenes: [{ nodes: [] }],
    meshes: [],
    materials: [],
    images: [],
    samplers: [],
    textures: [],
  }
  const chunks: Uint8Array[] = []
  let length = 0
  function append(data: Uint8Array) {
    const start = length
    length += Math.ceil(data.byteLength / 4) * 4
    if (length > maxModelBytes) throw new ModelImportError(modelSizeError)
    chunks.push(data)
    return doc.bufferViews.push({ buffer: 0, byteOffset: start, byteLength: data.byteLength }) - 1
  }

  const images = new Map<string, number>()
  async function image(name: string) {
    const embedded = blobs.get(name)
    const inline = /^data:/i.test(name)
    const file = embedded
      ? { name, data: await embedded.arrayBuffer() }
      : inline
        ? decodeDataUri(name, maxModelBytes - length)
        : find(name)
    if (!file) return
    const bytes = new Uint8Array(file.data)
    const mimeType = bytes[0] === 0x89 ? 'image/png' : 'image/jpeg'
    try {
      imageSize(bytes, mimeType)
    } catch {
      return
    }
    return doc.images!.push({ bufferView: append(bytes), mimeType }) - 1
  }
  const wrap = (mode: number) => (mode === ClampToEdgeWrapping ? 33071 : 10497)
  async function map(texture: Texture | null, uv: boolean) {
    if (!texture || !uv) return
    const name: string = texture.userData.localFile ?? texture.name
    if (!images.has(name)) {
      if (images.size >= 64) throw unsupported('textures')
      const id = await image(name)
      if (id === undefined) {
        const label = /^(blob|data):/i.test(name) ? texture.name : basename(name)
        if (missing.size < 3) missing.add(label.slice(0, 80) || 'PNG / JPEG')
      }
      images.set(name, id ?? -1)
    }
    const source = images.get(name)!
    if (source < 0) return
    const sampler = doc.samplers!.push({ wrapS: wrap(texture.wrapS), wrapT: wrap(texture.wrapT) }) - 1
    const index = doc.textures!.push({ source, sampler }) - 1
    // Convert bottom-left FBX UVs to the top-left texture convention used by
    // glTF and ImageBitmap. Apply scale and offset before the vertical flip.
    const [x, y] = texture.repeat.toArray()
    const [u, v] = texture.offset.toArray()
    return { index, extensions: { KHR_texture_transform: { scale: [x, -y], offset: [u, 1 - v] } } }
  }
  const slots = new Map<string, number>()
  async function material(m: Paint, uv: boolean) {
    const key = m.uuid + '/' + uv
    if (slots.has(key)) return slots.get(key)!
    const shininess = m instanceof MeshPhongMaterial ? Math.max(0, m.shininess) : 0
    const emission = await map(m.emissiveMap, uv)
    const base = m.color.clone()
    const glow = m.emissive.clone()
    // Blender writes scene-linear factors, metallic as ReflectionFactor and
    // shininess as (10 * (1 - roughness))². Undo FBXLoader's sRGB conversion
    // on the factors only. Colour textures still need the normal sRGB decode.
    if (blender) {
      base.convertLinearToSRGB()
      glow.convertLinearToSRGB()
    }
    const clamp = (n: number) => Math.min(1, Math.max(0, n))
    const finish: Finish = {
      pbrMetallicRoughness: {
        baseColorFactor: [...base.toArray().map(clamp), 1],
        baseColorTexture: await map(m.map, uv),
        metallicFactor: blender ? clamp(m.reflectivity) : 0,
        roughnessFactor: blender ? clamp(1 - Math.sqrt(shininess) / 10) : Math.sqrt(2 / (2 + shininess)),
      },
      normalTexture: await map(m.normalMap, uv),
      occlusionTexture: await map(m.aoMap, uv),
      emissiveTexture: emission,
      emissiveFactor: glow.multiplyScalar(m.emissiveIntensity).toArray().map(clamp),
    }
    const id = doc.materials!.push(finish) - 1
    slots.set(key, id)
    return id
  }

  root.updateMatrixWorld(true)
  const meshes: Mesh[] = []
  let vertices = 0
  root.traverse((obj) => {
    if (obj.animations.length) throw unsupported('animations')
    if (!(obj instanceof Mesh)) return
    if (obj.type === 'SkinnedMesh' || obj.geometry.morphAttributes.position?.length)
      throw unsupported('skin / morph')
    const count = obj.geometry.index?.count ?? obj.geometry.getAttribute('position')?.count
    if (!count) return
    vertices += count
    checkMeshSize(vertices, vertices / 3)
    if (count % 3 || meshes.length >= 256) throw unsupported('mesh')
    meshes.push(obj)
  })
  if (!meshes.length) throw unsupported('mesh')
  let primitives = 0
  for (const mesh of meshes) {
    const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    const count = g.getAttribute('position').count
    // FBX groups can alternate materials on every face. Combine runs of the
    // same material without welding across UV seams.
    const runs = new Map<number, { start: number; count: number }[]>()
    const groups =
      materials.length > 1 && g.groups.length ? g.groups : [{ start: 0, count, materialIndex: 0 }]
    let cursor = 0
    for (const group of groups) {
      if (group.start !== cursor || group.count % 3 || group.count <= 0) throw unsupported('face group')
      const id = group.materialIndex ?? 0
      if (!runs.has(id)) runs.set(id, [])
      runs.get(id)!.push(group)
      cursor += group.count
    }
    if (cursor !== count) throw unsupported('face group')
    const parts: Primitive[] = []
    for (const [id, ranges] of runs) {
      if (++primitives > 256) throw unsupported('primitives')
      const paint = materials[id]
      const total = ranges.reduce((n, r) => n + r.count, 0)
      const attributes: Primitive['attributes'] = { POSITION: 0 }
      for (const [field, kind, width] of [
        ['position', 'POSITION', 3],
        ['normal', 'NORMAL', 3],
        ['uv', 'TEXCOORD_0', 2],
        ['color', 'COLOR_0', 3],
      ] as const) {
        const attr = g.getAttribute(field)
        if (!attr) continue
        if (attr.count !== count || attr.itemSize !== width || !(attr.array instanceof Float32Array))
          throw unsupported(field)
        const a = attr.array
        const values =
          ranges.length === 1
            ? a.subarray(ranges[0].start * width, (ranges[0].start + total) * width)
            : new Float32Array(total * width)
        if (ranges.length > 1) {
          let at = 0
          for (const r of ranges) {
            values.set(a.subarray(r.start * width, (r.start + r.count) * width), at)
            at += r.count * width
          }
        }
        const bufferView = append(new Uint8Array(values.buffer, values.byteOffset, values.byteLength))
        attributes[kind] =
          doc.accessors.push({ bufferView, componentType: 5126, type: 'VEC' + width, count: total }) - 1
      }
      const slot =
        paint instanceof MeshPhongMaterial || paint instanceof MeshLambertMaterial
          ? await material(paint, attributes.TEXCOORD_0 !== undefined)
          : undefined
      parts.push({ attributes, material: slot })
    }
    const index = doc.meshes.push({ primitives: parts }) - 1
    doc.scenes[0].nodes.push(doc.nodes.push({ mesh: index, matrix: mesh.matrixWorld.toArray() }) - 1)
  }
  const data = new Uint8Array(length)
  chunks.forEach((chunk, i) => data.set(chunk, doc.bufferViews[i].byteOffset))
  doc.buffers = [{ byteLength: length }]
  return { doc, data: data.buffer, missing: [...missing] }
}
