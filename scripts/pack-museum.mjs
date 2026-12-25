// Pack reconstruction and directional diffuse moments with the corresponding
// vertex so mesh optimisation can freely reorder the index and vertex buffers.
import { Document, NodeIO, Accessor } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { meshopt } from '@gltf-transform/functions'
import { MeshoptEncoder } from 'meshoptimizer'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { baseHeight, seat } from '../src/lighting.ts'
const folder = process.argv[2]
const mesh = readFileSync(join(folder, 'museum.bin'))
const bytes = readFileSync(join(folder, process.argv[3] ?? 'indirect.bin'))
const [n, m] = new Uint32Array(mesh.buffer, mesh.byteOffset, 2)
const pos = new Float32Array(mesh.buffer, mesh.byteOffset + 8, n * 3)
const faces = new Uint32Array(mesh.buffer, mesh.byteOffset + 8 + n * 12, m)
const normals = new Float32Array(mesh.buffer, mesh.byteOffset + 8 + n * 12 + m * 4, n * 3)
const curvature = new Float32Array(mesh.buffer, mesh.byteOffset + 8 + n * 24 + m * 4, n * 2)
const fields = 10
if (bytes.byteLength !== n * fields * 4)
  throw Error('Expected occlusion and nine radiance coefficients per vertex')
const light = new Float32Array(bytes.buffer, bytes.byteOffset, n * fields)
const smoothed = new Float32Array(light.length)
const pixel = new Uint8Array(n * 3)
const bounce = new Uint8Array(n * 4)
const tensor = new Uint8Array(n * 4)
const axial = new Uint8Array(n)
const signed = (v, range) => clamp(128 + 127 * Math.sign(v) * Math.sqrt(Math.abs(v) / range))
const clamp = (x) => Math.min(255, Math.max(0, Math.round(x)))
const weights = new Float32Array(m)
const sum = new Float32Array(n)
for (let i = 0; i < m; i++) {
  const a = faces[i],
    b = faces[i % 3 === 2 ? i - 2 : i + 1]
  const nd =
    normals[3 * a] * normals[3 * b] +
    normals[3 * a + 1] * normals[3 * b + 1] +
    normals[3 * a + 2] * normals[3 * b + 2]
  const w = 1 / (1 + Math.max(0, 1 - nd) * 9)
  weights[i] = w
  sum[a] += w
}
for (let iter = 0; iter < 5; iter++) {
  smoothed.fill(0)
  for (let i = 0; i < m; i++) {
    const a = faces[i],
      b = faces[i % 3 === 2 ? i - 2 : i + 1]
    const w = weights[i] / sum[a]
    for (let j = 0; j < fields; j++) smoothed[a * fields + j] += light[b * fields + j] * w
  }
  for (let i = 0; i < light.length; i++) {
    const strength = i % fields === 0 ? 0.27 : 0.66
    light[i] += strength * (smoothed[i] - light[i])
  }
}
for (let i = 0; i < n; i++) {
  pos[3 * i] = (pos[3 * i] + seat.x) / 0.49
  pos[3 * i + 1] = (pos[3 * i + 1] - baseHeight) / 0.49
  pos[3 * i + 2] = (pos[3 * i + 2] + seat.z) / 0.49
  pixel[3 * i] = clamp(light[i * fields] * 255)
  pixel[3 * i + 1] = clamp(127.5 * (1 + curvature[2 * i]))
  pixel[3 * i + 2] = clamp(127.5 * (1 + curvature[2 * i + 1]))
  // A signed square-root compander keeps broad regions of low energy smooth.
  for (let j = 0; j < 3; j++) {
    const x = light[fields * i + 1 + j]
    bounce[4 * i + j] = signed(x, 0.255)
  }
  bounce[4 * i + 3] = clamp(255 * Math.sqrt(Math.max(0, light[fields * i + 4]) / 0.155))
  axial[i] = signed(light[fields * i + 5], 0.18)
  for (let j = 0; j < 4; j++) tensor[4 * i + j] = signed(light[fields * i + 6 + j], 0.16)
}
const doc = new Document()
const buf = doc.createBuffer()
function attribute(array, type, normalized = false) {
  return doc.createAccessor().setType(type).setArray(array).setBuffer(buf).setNormalized(normalized)
}
const p = doc
  .createPrimitive()
  .setIndices(attribute(faces, Accessor.Type.SCALAR))
  .setAttribute('POSITION', attribute(pos, Accessor.Type.VEC3))
  .setAttribute('NORMAL', attribute(normals, Accessor.Type.VEC3))
  .setAttribute('COLOR_0', attribute(pixel, Accessor.Type.VEC3, true))
  .setAttribute('_BOUNCE', attribute(bounce, Accessor.Type.VEC4, true))
  .setAttribute('_TENSOR', attribute(tensor, Accessor.Type.VEC4, true))
  .setAttribute('_AXIAL', attribute(axial, Accessor.Type.SCALAR, true))
const sculpture = doc.createMesh('Head of David · SMK KAS2232').addPrimitive(p)
doc.createScene().addChild(doc.createNode('David').setMesh(sculpture))
doc.getRoot().getAsset().copyright = 'Public domain plaster scan · SMK Open, KAS2232'
await MeshoptEncoder.ready
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder })
await doc.transform(
  meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizePosition: 16, quantizeNormal: 12 }),
)
await io.write(join(folder, 'david-hd.glb'), doc)
console.log('Wrote', n, 'vertices and', m / 3, 'faces')
