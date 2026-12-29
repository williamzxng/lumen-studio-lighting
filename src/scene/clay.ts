import { Box3, BufferAttribute, BufferGeometry, Matrix4, Quaternion, Vector3 } from 'three'
import { prepareMaterials, type MaterialDocument } from './materials.ts'
import { prepareLighting } from './prepareLighting.ts'
import { baseHeight } from '../lighting.ts'

// Cap the combined input after preprocessing large external maps. Geometry and
// decoded textures have separate budgets because file size cannot predict either.
export const maxModelMiB = 265
export const maxModelBytes = maxModelMiB * 1024 * 1024
export const maxTriangles = 1_000_000
// Expanded FBX/OBJ/STL faces and unindexed glTF meshes need all three corners.
export const maxVertices = 3 * maxTriangles
export const modelSizeError = 'Files exceed the {0} MB limit.'

// Check sizes before reading any data. Large external images can shrink in
// the worker, so bound their raw bytes separately from the model and supporting data.
export function fitsSourceBudget(files: readonly Pick<File, 'name' | 'size'>[]) {
  let geometry = 0,
    textures = 0
  for (const file of files) {
    if (/\.(png|jpe?g)$/i.test(file.name)) textures += file.size
    else geometry += file.size
  }
  return geometry <= maxModelBytes && textures <= maxModelBytes
}

// Input limits bound parsing. Only the smaller render mesh reaches WebGL,
// the ray tracer and the lighting worker.
export const renderVertices = 300_000
export const renderTriangles = 150_000
export const expandedRenderTriangles = 100_000
export class ModelImportError extends Error {
  detail: string
  constructor(message: string, detail = '') {
    super(message)
    this.detail = detail
  }
}
export function checkMeshSize(vertices: number, triangles: number) {
  if (vertices > maxVertices || triangles > maxTriangles)
    throw new ModelImportError(
      'This mesh exceeds the triangle or vertex limit.',
      triangles > maxTriangles
        ? '△ ' + Math.ceil(triangles) + ' > ' + maxTriangles
        : '● ' + vertices + ' > ' + maxVertices,
    )
}

function supportedGlb(value: unknown, detail = '') {
  if (!value)
    throw new ModelImportError('Use an uncompressed static GLB with embedded textures.', detail)
}
type Node = {
  matrix?: number[]
  translation?: number[]
  rotation?: number[]
  scale?: number[]
  children?: number[]
  mesh?: number
  skin?: number
}
export type Primitive = {
  mode?: number
  material?: number
  attributes: {
    POSITION: number
    NORMAL?: number
    TEXCOORD_0?: number
    TEXCOORD_1?: number
    COLOR_0?: number
  }
  indices?: number
  targets?: unknown
}
export type ModelDocument = MaterialDocument & {
  asset: { version: string }
  animations?: unknown[]
  skins?: unknown[]
  extensionsRequired?: string[]
  buffers: { byteLength: number }[]
  bufferViews: { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number }[]
  accessors: {
    bufferView: number
    byteOffset?: number
    count: number
    type: string
    componentType: number
    sparse?: unknown
    normalized?: boolean
  }[]
  nodes: Node[]
  scene?: number
  scenes: { nodes: number[] }[]
  meshes: { primitives: Primitive[] }[]
}
function check(value: unknown): asserts value {
  if (!value) throw new Error('Invalid or unsupported static GLB')
}
const integer = (n: number) => Number.isSafeInteger(n) && n >= 0
function at<T>(list: T[], index: number) {
  check(Array.isArray(list) && integer(index) && index < list.length)
  return list[index]
}
function vector(data: number[], len: number) {
  check(Array.isArray(data) && data.length === len && data.every(Number.isFinite))
  return data
}
function transform(node: Node) {
  if (node.matrix) {
    const m = vector(node.matrix, 16)
    check(
      !node.translation &&
        !node.rotation &&
        !node.scale &&
        m[3] === 0 &&
        m[7] === 0 &&
        m[11] === 0 &&
        m[15] === 1,
    )
    return new Matrix4().fromArray(m)
  }
  const q = new Quaternion().fromArray(vector(node.rotation ?? [0, 0, 0, 1], 4))
  check(Math.abs(q.length() - 1) < 0.001)
  return new Matrix4().compose(
    new Vector3().fromArray(vector(node.translation ?? [0, 0, 0], 3)),
    q.normalize(),
    new Vector3().fromArray(vector(node.scale ?? [1, 1, 1], 3)),
  )
}

// Parse one embedded binary buffer. The optional material pass runs only
// after validating and fitting the geometry and never resolves external URIs.
function readGeometry(data: ArrayBuffer) {
  const view = new DataView(data)
  const u32 = (offset: number) => view.getUint32(offset, true)
  check(
    data.byteLength <= maxModelBytes &&
      data.byteLength >= 28 &&
      u32(0) === 0x46546c67 &&
      u32(4) === 2 &&
      u32(8) === data.byteLength &&
      u32(16) === 0x4e4f534a,
  )
  const size = u32(12),
    bin = 28 + size
  check(
    size <= 1024 * 1024 &&
      size % 4 === 0 &&
      bin < data.byteLength &&
      u32(bin - 4) === 0x004e4942 &&
      u32(bin - 8) === data.byteLength - bin,
  )
  const text = new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(data, 20, size))
  const doc: ModelDocument = JSON.parse(text, (key, value) => {
    supportedGlb(key !== 'uri', 'URI')
    return value
  })
  supportedGlb(!doc.animations?.length, 'GLB · animations')
  supportedGlb(!doc.skins?.length, 'GLB · skins')
  supportedGlb(
    doc.asset.version === '2.0' &&
      doc.buffers.length === 1 &&
      (!doc.extensionsRequired ||
        doc.extensionsRequired.every((name) =>
          /^(KHR_materials_|KHR_texture_|EXT_texture_|KHR_lights_punctual$)/.test(name),
        )),
    doc.extensionsRequired?.slice(0, 3).join(' · ').slice(0, 100),
  )
  return assemble(doc, data, bin)
}

// Import adapters supply equivalent local typed buffers, with no URI lookup.
function assemble(doc: ModelDocument, data: ArrayBuffer, bin: number) {
  const view = new DataView(data)
  const bytes = doc.buffers[0].byteLength
  check(
    integer(bytes) &&
      bin + bytes <= data.byteLength &&
      data.byteLength - bin - bytes < 4 &&
      doc.nodes.length <= 512,
  )
  function accessor(index: number, indices = false) {
    const a = at(doc.accessors, index),
      b = at(doc.bufferViews, a.bufferView)
    check(!a.sparse && !a.normalized && integer(a.count) && a.count > 0)
    checkMeshSize(indices ? 0 : a.count, indices ? a.count / 3 : 0)
    check(
      indices
        ? a.type === 'SCALAR' && [5121, 5123, 5125].includes(a.componentType)
        : a.type === 'VEC3' && a.componentType === 5126,
    )
    const width = a.componentType === 5121 ? 1 : a.componentType === 5123 ? 2 : 4
    const packed = indices ? width : 12,
      stride = b.byteStride ?? packed,
      offset = a.byteOffset ?? 0,
      start = b.byteOffset ?? 0
    check(
      b.buffer === 0 &&
        integer(start) &&
        integer(offset) &&
        integer(stride) &&
        stride >= packed &&
        stride <= 252 &&
        stride % width === 0 &&
        (start + offset) % width === 0,
    )
    check(
      integer(b.byteLength) &&
        start + b.byteLength <= bytes &&
        offset + stride * (a.count - 1) + packed <= b.byteLength,
    )
    const read = (i: number) => {
      const p = bin + start + offset + i * stride
      return width === 1
        ? view.getUint8(p)
        : width === 2
          ? view.getUint16(p, true)
          : view.getUint32(p, true)
    }
    const point = (i: number, v: Vector3) => {
      const p = bin + start + offset + i * stride
      return v.set(view.getFloat32(p, true), view.getFloat32(p + 4, true), view.getFloat32(p + 8, true))
    }
    return { count: a.count, read, point }
  }
  const parts: { primitive: Primitive; matrix: Matrix4 }[] = []
  const visited = new Set<number>()
  function visit(i: number, parent: Matrix4, depth: number) {
    check(depth < 48 && !visited.has(i))
    visited.add(i)
    const node = at(doc.nodes, i)
    supportedGlb(node.skin === undefined)
    const matrix = parent.clone().multiply(transform(node))
    const det = matrix.determinant()
    check(Number.isFinite(det) && det !== 0)
    if (node.mesh !== undefined) {
      for (const primitive of at(doc.meshes, node.mesh).primitives) {
        supportedGlb((primitive.mode ?? 4) === 4 && !primitive.targets)
        check(parts.length < 256)
        parts.push({ primitive, matrix })
      }
    }
    for (const child of node.children ?? []) visit(child, matrix, depth + 1)
  }
  for (const root of at(doc.scenes, doc.scene ?? 0).nodes) visit(root, new Matrix4(), 0)
  let vertices = 0,
    indices = 0
  const meshes = parts.map(({ primitive: p, matrix }) => {
    const pos = accessor(p.attributes.POSITION),
      norm = p.attributes.NORMAL === undefined ? null : accessor(p.attributes.NORMAL)
    const index = p.indices === undefined ? null : accessor(p.indices, true)
    const count = index?.count ?? pos.count
    vertices += pos.count
    indices += count
    checkMeshSize(vertices, indices / 3)
    check(count % 3 === 0 && (!norm || norm.count === pos.count))
    return { pos, norm, index, count, matrix, primitive: p }
  })
  const bounds = new Box3(),
    v = new Vector3()
  for (const { pos, matrix, index, count } of meshes) {
    for (let i = 0; i < count; i++) {
      const j = index ? index.read(i) : i
      check(j < pos.count)
      bounds.expandByPoint(pos.point(j, v).applyMatrix4(matrix))
    }
  }
  const extent = bounds.getSize(new Vector3()),
    centre = bounds.getCenter(new Vector3())
  const scale = Math.min(0.61 / extent.y, 0.53 / Math.hypot(extent.x, extent.z))
  check(indices > 0 && Number.isFinite(scale) && scale > 0)
  const points = new Float32Array(3 * vertices),
    normals = new Float32Array(points.length)
  const order = new Uint32Array(indices)
  let offset = 0,
    cursor = 0
  let missingNormals = false
  for (const { pos, norm, matrix, index, count } of meshes) {
    const mirrored = matrix.determinant() < 0
    const normalTransform = matrix.clone().invert().transpose()
    for (let i = 0; i < pos.count; i++) {
      pos.point(i, v).applyMatrix4(matrix).sub(centre).multiplyScalar(scale)
      check(Number.isFinite(v.lengthSq()) && v.lengthSq() < 100)
      v.y += baseHeight + (extent.y * scale) / 2
      v.toArray(points, (offset + i) * 3)
      if (norm) {
        norm.point(i, v).transformDirection(normalTransform)
        check(Number.isFinite(v.lengthSq()))
        v.toArray(normals, (offset + i) * 3)
      }
      if (!norm || v.lengthSq() === 0) missingNormals = true
    }
    for (let i = 0; i < count; i++) {
      // Reverse each triangle after a reflection to preserve front faces.
      const j = mirrored ? i + 2 - 2 * (i % 3) : i
      order[cursor++] = offset + (index ? index.read(j) : j)
    }
    offset += pos.count
  }
  // Validate non-degenerate faces even if the source supplied normals.
  // Compute missing normals in object space before reducing the surface.
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(points, 3))
  geometry.setIndex(new BufferAttribute(order, 1))
  geometry.computeVertexNormals()
  const computed = geometry.getAttribute('normal').array
  check(computed.some((n) => n !== 0))
  if (missingNormals) {
    for (let i = 0; i < normals.length; i += 3) {
      if (normals[i] || normals[i + 1] || normals[i + 2]) continue
      normals[i] = computed[i]
      normals[i + 1] = computed[i + 1]
      normals[i + 2] = computed[i + 2]
    }
  }
  // Optional attributes are separate so a broken material never spoils a
  // valid clay import. glTF permits normalized bytes or shorts for UVs/colour.
  function channel(
    id: number | undefined,
    target: Float32Array,
    width: number,
    start: number,
    count: number,
  ) {
    if (id === undefined) return
    const a = at(doc.accessors, id),
      b = at(doc.bufferViews, a.bufferView)
    const size = a.componentType === 5121 ? 1 : a.componentType === 5123 ? 2 : 4
    const components = a.type === 'VEC4' ? 4 : width
    check(
      !a.sparse && a.count === count && (a.type === 'VEC' + width || (width === 3 && a.type === 'VEC4')),
    )
    check(size === 4 ? a.componentType === 5126 && !a.normalized : a.normalized)
    const offset = a.byteOffset ?? 0,
      base = b.byteOffset ?? 0,
      stride = b.byteStride ?? size * components
    check(
      b.buffer === 0 &&
        integer(base) &&
        integer(b.byteLength) &&
        base + b.byteLength <= bytes &&
        integer(offset) &&
        integer(stride) &&
        stride >= size * components &&
        stride <= 252 &&
        offset + (count - 1) * stride + size * components <= b.byteLength,
    )
    for (let i = 0; i < count; i++)
      for (let k = 0; k < width; k++) {
        const p = bin + base + offset + i * stride + size * k
        const value =
          size === 1
            ? view.getUint8(p) / 255
            : size === 2
              ? view.getUint16(p, true) / 65535
              : view.getFloat32(p, true)
        check(Number.isFinite(value))
        target[(start + i) * width + k] = value
      }
  }
  function materials() {
    if (
      !meshes.some(({ primitive: p }) => p.material !== undefined || p.attributes.COLOR_0 !== undefined)
    )
      return undefined
    const uv = new Float32Array(vertices * 2),
      second = new Float32Array(vertices * 2),
      tint = new Float32Array(vertices * 3).fill(1)
    const slots: { id?: number; uv: boolean; uv1: boolean }[] = []
    let start = 0,
      first = 0
    for (const { primitive: p, pos, count } of meshes) {
      check(p.material === undefined || integer(p.material))
      const a = p.attributes
      let slot = slots.findIndex((s) => s.id === p.material)
      if (slot < 0) slot = slots.push({ id: p.material, uv: true, uv1: true }) - 1
      slots[slot].uv &&= a.TEXCOORD_0 !== undefined
      slots[slot].uv1 &&= a.TEXCOORD_1 !== undefined
      channel(a.TEXCOORD_0, uv, 2, start, pos.count)
      channel(a.TEXCOORD_1, second, 2, start, pos.count)
      channel(a.COLOR_0, tint, 3, start, pos.count)
      const last = geometry.groups.at(-1)
      if (last?.materialIndex === slot) last.count += count
      else geometry.addGroup(first, count, slot)
      start += pos.count
      first += count
    }
    // Keep image bytes in their original buffer. Material decoding stays
    // on the renderer side and happens only after the geometry is accepted.
    const binary = doc.images?.length ? new Uint8Array(data, bin, bytes) : new Uint8Array()
    const groups = geometry.groups.map(({ start, count, materialIndex }) => ({
      start,
      count,
      slot: materialIndex!,
    }))
    return { uv, second, tint, slots, groups, doc, binary }
  }

  let surface: ReturnType<typeof materials>
  try {
    surface = materials()
  } catch {
    // Unsupported optional channels still allow a clay preview.
  }
  return {
    position: points,
    normal: normals,
    index: order,
    subjectY: baseHeight + (extent.y * scale) / 2,
    surface,
  }
}

export type MeshSource = ReturnType<typeof assemble>
export type PreparedMesh = MeshSource & {
  fingerprint: string
  lightingKey?: string
  missing?: string[]
  reduced?: { triangles: number; vertices: number }
}

function clayGeometry(mesh: MeshSource) {
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(mesh.position, 3))
  geometry.setAttribute('normal', new BufferAttribute(mesh.normal, 3))
  geometry.setIndex(new BufferAttribute(mesh.index, 1))
  const colors = new Float32Array(mesh.position.length).fill(0.5)
  for (let i = 0; i < colors.length; i += 3) colors[i] = 1
  geometry.setAttribute('color', new BufferAttribute(colors, 3))
  return { geometry, subjectY: mesh.subjectY }
}

export function readClay(data: ArrayBuffer) {
  return clayGeometry(readGeometry(data))
}

// Match a reselected local model by content, never by a filename or path.
// Import still works where the browser doesn't expose Web Crypto.
async function fingerprintOf(data: ArrayBuffer | ArrayBuffer[]) {
  if (!globalThis.crypto?.subtle) return ''
  // A glTF's transforms are in JSON, but its vertices can live in a BIN.
  // Hash both without concatenating potentially large source buffers.
  if (Array.isArray(data)) {
    const parts = await Promise.all(data.map((part) => crypto.subtle.digest('SHA-256', part)))
    const bytes = new Uint8Array(32 * parts.length)
    parts.forEach((part, i) => bytes.set(new Uint8Array(part), 32 * i))
    data = bytes.buffer
  }
  const digest = await crypto.subtle.digest('SHA-256', data)
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function prepare(
  mesh: MeshSource,
  source: ArrayBuffer | ArrayBuffer[],
  limit: number,
): Promise<PreparedMesh> {
  const fingerprint = await fingerprintOf(source).catch(() => '')
  const triangles = mesh.index.length / 3,
    vertices = mesh.position.length / 3
  if (triangles <= limit && vertices <= renderVertices) return { ...mesh, fingerprint }
  try {
    const { reduceMesh } = await import('./reduceMesh.ts')
    // Adding an MTL to the same OBJ can change which seams are protected.
    // Share saved placement by source, but only reuse lighting for the same reduction.
    const lightingKey =
      fingerprint && mesh.surface ? fingerprint + JSON.stringify(mesh.surface.groups) : fingerprint
    const reduced = await reduceMesh(mesh, limit, renderVertices)
    return { ...reduced, fingerprint, lightingKey, reduced: { triangles, vertices } }
  } catch {
    throw new ModelImportError('This model could not be simplified. Try a lower-poly version.')
  }
}

export function prepareGlb(data: ArrayBuffer) {
  return prepare(readGeometry(data), data, renderTriangles)
}

export function prepareGltf(doc: ModelDocument, data: ArrayBuffer, json: ArrayBuffer) {
  return prepare(assemble(doc, data, 0), [json, data], renderTriangles)
}

export function prepareConverted(doc: ModelDocument, data: ArrayBuffer, source = data) {
  return prepare(assemble(doc, data, 0), source, expandedRenderTriangles)
}

export async function finishModel(mesh: PreparedMesh) {
  const { surface, fingerprint, missing, reduced } = mesh
  const clay = clayGeometry(mesh)
  const { geometry } = clay
  let hasMaterials = false
  if (surface) {
    const { doc, binary, slots, groups, uv, second, tint } = surface
    hasMaterials = await prepareMaterials(geometry, doc, binary, slots).catch(() => false)
    if (hasMaterials) {
      for (const { start, count, slot } of groups) geometry.addGroup(start, count, slot)
      geometry.setAttribute('uv', new BufferAttribute(uv, 2))
      geometry.setAttribute('glbUV1', new BufferAttribute(second, 2))
      geometry.setAttribute('glbTint', new BufferAttribute(tint, 3))
    }
  }
  prepareLighting(geometry, mesh.lightingKey ?? fingerprint)
  return { ...clay, hasMaterials, fingerprint, missing, reduced }
}

export type ImportedModel = Awaited<ReturnType<typeof finishModel>>

export async function readModel(data: ArrayBuffer) {
  return finishModel(await prepareGlb(data))
}

export async function readConverted(doc: ModelDocument, data: ArrayBuffer, source = data) {
  return finishModel(await prepareConverted(doc, data, source))
}
