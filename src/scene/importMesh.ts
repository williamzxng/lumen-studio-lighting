import { Color, SRGBColorSpace } from 'three'
import {
  checkMeshSize,
  maxModelBytes,
  maxVertices,
  readConverted,
  type ModelDocument,
  type Primitive,
} from './clay.ts'
import type { MaterialDocument } from './materials.ts'

type Finish = NonNullable<MaterialDocument['materials']>[number]
export type FileData = { name: string; data: ArrayBuffer }
function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Unsupported or oversized mesh')
}
const basename = (name: string) =>
  name.slice(1 + Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\'))).toLowerCase()

// Decode a block at a time on complete line boundaries. Even a file with
// millions of tiny faces never creates a file-sized array of JS strings.
function lines(data: ArrayBuffer, visit: (tokens: string[]) => void) {
  const bytes = new Uint8Array(data)
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const continued: string[] = []
  let offset = 0,
    pending = 0,
    count = 0
  while (offset < bytes.length) {
    let end = Math.min(offset + 1024 * 1024, bytes.length)
    if (end !== bytes.length) {
      while (end > offset && bytes[end - 1] !== 10) end--
      check(end > offset)
    }
    const block = decoder.decode(bytes.subarray(offset, end))
    offset = end
    let start = 0
    while (start < block.length) {
      check(++count <= 4 * maxVertices)
      const newline = block.indexOf('\n', start)
      const stop = newline < 0 ? block.length : newline
      check(stop - start + pending <= 65536)
      let line = block.slice(start, stop)
      start = stop + 1
      if (line.endsWith('\r')) line = line.slice(0, -1)
      if (line.endsWith('\\')) {
        // Count even empty continuations and only join a logical line once.
        pending += line.length
        continued.push(line.slice(0, -1))
        continue
      }
      if (pending) {
        line = continued.join('') + line
        pending = continued.length = 0
      }
      const comment = line.indexOf('#')
      line = (comment < 0 ? line : line.slice(0, comment)).trim()
      if (line) visit(line.split(/\s+/))
    }
  }
  check(!pending)
}
function finiteFloat(s: string) {
  const value = Number(s)
  check(Number.isFinite(Math.fround(value)))
  return value
}
type Group = { name: string; start: number; count: number; uv: boolean; color: boolean }

// Allocate expanded corners directly in the transferable output buffer.
// Embedded companion images occupy its aligned prefix.
function output(prefix: number, triangles: number, normal: boolean, color: boolean, uv: boolean) {
  const vertices = triangles * 3
  checkMeshSize(vertices, triangles)
  check(triangles > 0)
  const width = 3 + (normal ? 3 : 0) + (color ? 3 : 0) + (uv ? 2 : 0)
  const data = new Uint8Array(prefix + 4 * vertices * width)
  let offset = prefix
  const channel = (width: number) => {
    const array = new Float32Array(data.buffer, offset, width * vertices)
    offset += array.byteLength
    return array
  }
  return {
    data,
    position: channel(3),
    normal: normal ? channel(3) : undefined,
    color: color ? channel(3) : undefined,
    uv: uv ? channel(2) : undefined,
    groups: [] as Group[],
  }
}

function stl(data: ArrayBuffer, prefix: number) {
  check(data.byteLength >= 84)
  const view = new DataView(data)
  const faces = view.getUint32(80, true)
  const binary = 84 + 50 * faces === data.byteLength
  let triangles = 0,
    tint: Color | undefined
  if (binary) {
    triangles = faces
    // Materialise Magics uses a COLOR=rgba header and per-face RGB555.
    for (let i = 0; i <= 70; i++) {
      if (view.getUint32(i) === 0x434f4c4f && view.getUint16(i + 4) === 0x523d) {
        tint = new Color().setRGB(
          view.getUint8(i + 6) / 255,
          view.getUint8(i + 7) / 255,
          view.getUint8(i + 8) / 255,
          SRGBColorSpace,
        )
        break
      }
    }
  } else {
    let started = false
    lines(data, (tokens) => {
      if (!started) check(tokens[0] === 'solid')
      started = true
      for (const t of tokens) if (t === 'facet') triangles++
    })
  }
  const mesh = output(prefix, triangles, true, !!tint, false)
  mesh.groups.push({ name: '', start: 0, count: triangles * 3, uv: false, color: !!tint })
  // STL usually uses Z-up, so rotate positions and normals together.
  const vector = (array: Float32Array, i: number, x: number, y: number, z: number) => {
    check(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z))
    array[i] = x
    array[i + 1] = z
    array[i + 2] = -y
  }
  if (binary) {
    const rgb = new Color()
    for (let face = 0; face < faces; face++) {
      const p = 84 + face * 50
      const nx = view.getFloat32(p, true),
        ny = view.getFloat32(p + 4, true),
        nz = view.getFloat32(p + 8, true)
      if (tint) {
        const color = view.getUint16(p + 48, true)
        if (color & 0x8000) rgb.copy(tint)
        else
          rgb.setRGB(
            (color & 31) / 31,
            ((color >> 5) & 31) / 31,
            ((color >> 10) & 31) / 31,
            SRGBColorSpace,
          )
      }
      for (let j = 0; j < 3; j++) {
        const i = face * 9 + j * 3,
          pos = p + 12 + j * 12
        vector(
          mesh.position,
          i,
          view.getFloat32(pos, true),
          view.getFloat32(pos + 4, true),
          view.getFloat32(pos + 8, true),
        )
        vector(mesh.normal!, i, nx, ny, nz)
        if (mesh.color) rgb.toArray(mesh.color, i)
      }
    }
  } else {
    let solid = false,
      fill = -1,
      first = 0,
      hasNormal = false
    lines(data, (tokens) => {
      for (let i = 0; i < tokens.length; i++) {
        const t = tokens[i]
        if (t === 'solid') {
          check(!solid)
          solid = true
        } else if (t === 'endsolid') {
          check(solid && fill === -1)
          solid = false
        } else if (t === 'facet') {
          check(solid && fill === -1)
          fill = 0
          hasNormal = false
        } else if (t === 'endfacet') {
          check(fill === 3)
          first += 9
          fill = -1
        } else if (t === 'vertex' || (t === 'normal' && fill >= 0)) {
          check(fill >= 0 && i + 3 < tokens.length)
          const x = finiteFloat(tokens[++i]),
            y = finiteFloat(tokens[++i]),
            z = finiteFloat(tokens[++i])
          if (t === 'vertex') {
            check(fill < 3)
            vector(mesh.position, first + 3 * fill++, x, y, z)
          } else {
            check(!hasNormal)
            hasNormal = true
            for (let j = 0; j < 9; j += 3) vector(mesh.normal!, first + j, x, y, z)
          }
        }
      }
    })
    check(!solid && first === triangles * 9)
  }
  return mesh
}

function obj(data: ArrayBuffer, prefix: number) {
  let vertices = 0,
    normals = 0,
    uvs = 0,
    triangles = 0,
    groups = 0,
    colors = false
  // Validate the budget before allocating source attributes or expanding
  // polygons. Finish counting so the error reports the actual face count.
  lines(data, (tokens) => {
    const op = tokens[0]
    if (op === 'v' || op === 'vn' || op === 'vt') {
      check(tokens.length >= (op === 'vt' ? 3 : 4) && tokens.length <= 9)
      if (op === 'v') {
        vertices++
        colors ||= tokens.length >= 7
      } else if (op === 'vn') normals++
      else uvs++
    } else if (op === 'f') {
      check(tokens.length >= 4)
      triangles += tokens.length - 3
    } else if (op === 'g' || op === 'o' || op === 'usemtl') check(++groups <= 1024)
    else check(op === 's' || op === 'mtllib')
  })
  checkMeshSize(Math.max(vertices, normals, uvs), triangles)
  check(vertices > 0)
  const mesh = output(prefix, triangles, !!normals, colors, !!uvs)
  const positions = new Float32Array(vertices * 3),
    normal = new Float32Array(normals * 3),
    uv = new Float32Array(uvs * 2)
  const tint = colors ? new Float32Array(vertices * 3).fill(NaN) : undefined
  const rgb = new Color()
  let v = 0,
    n = 0,
    u = 0,
    cursor = 0,
    material = '',
    group: Group | undefined
  function index(s: string, count: number) {
    const id = Number(s)
    check(Number.isInteger(id) && id !== 0 && Math.abs(id) <= count && /^[+-]?\d+$/.test(s))
    return id < 0 ? count + id : id - 1
  }
  type Corner = { p: number; n: number; t: number }
  function read(s: string, c: Corner) {
    const fields = s.split('/', 4)
    check(fields.length <= 3)
    c.p = index(fields[0], v) * 3
    c.t = fields[1] ? index(fields[1], u) * 2 : -1
    c.n = fields[2] ? index(fields[2], n) * 3 : -1
  }
  function emit(c: Corner, run: Group) {
    const i = cursor * 3
    for (let k = 0; k < 3; k++) {
      mesh.position[i + k] = positions[c.p + k]
      // Missing normals stay zero for the shared geometry pass to compute.
      if (c.n >= 0) mesh.normal![i + k] = normal[c.n + k]
    }
    if (mesh.color && tint) {
      const colored = !Number.isNaN(tint[c.p])
      run.color ||= colored
      for (let k = 0; k < 3; k++) mesh.color[i + k] = colored ? tint[c.p + k] : 1
    }
    if (c.t >= 0) {
      run.uv = true
      mesh.uv![cursor * 2] = uv[c.t]
      mesh.uv![cursor * 2 + 1] = 1 - uv[c.t + 1]
    } else if (mesh.uv) mesh.uv[cursor * 2 + 1] = 1
    cursor++
    run.count++
  }
  // Reuse three references for the entire file, including large n-gons.
  const a = { p: 0, n: 0, t: 0 }
  let b = { ...a },
    c = { ...a }
  lines(data, (tokens) => {
    const op = tokens[0]
    if (op === 'v' || op === 'vn' || op === 'vt') {
      const values = op === 'v' ? positions : op === 'vn' ? normal : uv
      const offset = op === 'v' ? v++ * 3 : op === 'vn' ? n++ * 3 : u++ * 2
      const width = op === 'vt' ? 2 : 3
      for (let i = 1; i < tokens.length; i++) {
        const x = finiteFloat(tokens[i])
        if (i <= width) values[offset + i - 1] = x
      }
      if (op === 'v' && tokens.length >= 7)
        rgb
          .setRGB(Number(tokens[4]), Number(tokens[5]), Number(tokens[6]), SRGBColorSpace)
          .toArray(tint!, offset)
    } else if (op === 'g' || op === 'o' || op === 'usemtl') {
      if (op === 'usemtl') material = tokens.slice(1).join(' ')
      group = undefined
    } else if (op === 'f') {
      if (!group) {
        check(mesh.groups.length < 256)
        group = { name: material, start: cursor, count: 0, color: false, uv: false }
        mesh.groups.push(group)
      }
      read(tokens[1], a)
      read(tokens[2], b)
      for (let j = 3; j < tokens.length; j++) {
        read(tokens[j], c)
        emit(a, group)
        emit(b, group)
        emit(c, group)
        const previous = b
        b = c
        c = previous
      }
    }
  })
  check(cursor === triangles * 3)
  return mesh
}

// MTL maps can refer only to explicitly selected files. Never follow paths
// or fetch resources from the model. Translate Phong shininess when Pr is absent.
function finishes(files: FileData[], doc: ModelDocument, append: (bytes: Uint8Array) => number) {
  const found = new Map<string, Finish>()
  const missing = new Set<string>()
  const images = new Map<string, number>()
  const local = new Map<string, FileData>()
  for (const file of files) {
    const name = basename(file.name)
    if (!local.has(name)) local.set(name, file)
  }
  for (const file of files.filter((f) => /\.mtl$/i.test(f.name))) {
    let material: Finish | undefined
    lines(file.data, ([op, ...args]) => {
      if (op === 'newmtl') {
        check(found.size < 1024)
        material = { pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 0.65 } }
        found.set(args.join(' '), material)
      }
      if (!material) return
      const pbr = material.pbrMetallicRoughness!
      const v = Number(args[0])
      const rgb = args.slice(0, 3).map((n) => Math.max(0, Math.min(1, Number(n))))
      if (op === 'Kd') pbr.baseColorFactor = [...rgb, 1]
      if (op === 'Ke') material.emissiveFactor = rgb
      if (op === 'Ns') pbr.roughnessFactor = Math.sqrt(2 / (2 + Math.max(0, v)))
      if (op === 'Pr') pbr.roughnessFactor = v
      if (op === 'Pm') pbr.metallicFactor = v
      if (!['map_Kd', 'map_Ke', 'norm'].includes(op)) return
      const filename = basename(args.join(' '))
      const img = local.get(filename)
      if (!img || !/\.(png|jpe?g)$/i.test(filename)) {
        if (missing.size < 2) missing.add(filename.slice(0, 50))
        return
      }
      if (!images.has(filename)) {
        const mimeType = filename.endsWith('.png') ? 'image/png' : 'image/jpeg'
        const source = doc.images!.push({ bufferView: append(new Uint8Array(img.data)), mimeType }) - 1
        images.set(filename, doc.textures!.push({ source }) - 1)
      }
      const ref = { index: images.get(filename)! }
      if (op === 'map_Kd') pbr.baseColorTexture = ref
      if (op === 'norm') material.normalTexture = ref
      if (op === 'map_Ke') {
        material.emissiveTexture = ref
        material.emissiveFactor ??= [1, 1, 1]
      }
    })
  }
  return { palette: found, missing }
}

export function convertMesh(file: FileData, companions: FileData[]) {
  check(/\.(obj|stl)$/i.test(file.name) && companions.length <= 65)
  check(
    file.data.byteLength + companions.reduce((sum, f) => sum + f.data.byteLength, 0) <= maxModelBytes,
  )
  const primitives: Primitive[] = []
  const doc: ModelDocument = {
    asset: { version: '2.0' },
    buffers: [],
    bufferViews: [],
    accessors: [],
    nodes: [{ mesh: 0 }],
    scenes: [{ nodes: [0] }],
    meshes: [{ primitives }],
    materials: [],
    images: [],
    textures: [],
  }
  const chunks: Uint8Array[] = []
  let length = 0
  function append(bytes: Uint8Array) {
    chunks.push(bytes)
    doc.bufferViews.push({ buffer: 0, byteOffset: length, byteLength: bytes.byteLength })
    length += Math.ceil(bytes.byteLength / 4) * 4
    return chunks.length - 1
  }
  const isSTL = /\.stl$/i.test(file.name)
  const { palette, missing } = finishes(isSTL ? [] : companions, doc, append)
  const ids = new Map<Finish, number>()
  const paint: Finish = { pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 0.7 } }
  const mesh = isSTL ? stl(file.data, length) : obj(file.data, length)
  const data = mesh.data
  chunks.forEach((chunk, i) => data.set(chunk, doc.bufferViews[i].byteOffset))
  const channels = [
    ['POSITION', mesh.position, 3],
    ['NORMAL', mesh.normal, 3],
    ['COLOR_0', mesh.color, 3],
    ['TEXCOORD_0', mesh.uv, 2],
  ] as const
  for (const [key, array, width] of channels) {
    if (!array) continue
    const bufferView =
      doc.bufferViews.push({ buffer: 0, byteOffset: array.byteOffset, byteLength: array.byteLength }) - 1
    for (const [i, group] of mesh.groups.entries()) {
      if (key === 'POSITION') primitives.push({ attributes: { POSITION: 0 } })
      if ((key === 'TEXCOORD_0' && !group.uv) || (key === 'COLOR_0' && !group.color)) continue
      primitives[i].attributes[key] =
        doc.accessors.push({
          bufferView,
          byteOffset: group.start * 4 * width,
          count: group.count,
          componentType: 5126,
          type: 'VEC' + width,
        }) - 1
    }
  }
  for (const [i, group] of mesh.groups.entries()) {
    if (group.name && !palette.has(group.name) && missing.size < 2) missing.add('MTL')
    const material = palette.get(group.name) ?? (group.color ? paint : undefined)
    if (!material) continue
    if (!ids.has(material)) ids.set(material, doc.materials!.push(material) - 1)
    primitives[i].material = ids.get(material)
  }
  doc.buffers = [{ byteLength: data.byteLength }]
  return { doc, data: data.buffer, missing: [...missing] }
}

export async function importMesh(file: FileData, companions: FileData[]) {
  const { doc, data, missing } = convertMesh(file, companions)
  const model = await readConverted(doc, data, file.data)
  return { ...model, missing }
}
