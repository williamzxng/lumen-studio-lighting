import test from 'node:test'
import assert from 'node:assert/strict'
import { Mesh, Vector3, ShaderMaterial } from 'three'
import {
  baseHeight,
  defaultStage,
  fittedModel,
  presets,
  shotRig,
  worldRig,
  portraitAim,
  scaledHeight,
  target,
} from '../src/lighting.ts'
import { placeSubject, seatModel, subjectFrame } from '../src/scene/frameCamera.ts'
import { readClay, readModel, maxModelBytes } from '../src/scene/clay.ts'

import { imageSize, originalPass } from '../src/scene/materials.ts'
import { resetSession } from '../src/useEditor.ts'

function pair(changes: object = {}) {
  const bytes = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0])
  const doc = {
    asset: { version: '2.0' },
    buffers: [{ byteLength: bytes.byteLength }],
    bufferViews: [{ buffer: 0, byteLength: bytes.byteLength }],
    accessors: [{ bufferView: 0, type: 'VEC3', componentType: 5126, count: 3 }],
    scenes: [{ nodes: [0] }],
    nodes: [
      { translation: [10, -5, 8], scale: [1e8, 1e8, 1e8], children: [1, 2] },
      { mesh: 0 },
      { mesh: 0, translation: [3, 0, 0], scale: [-1, 1, 1] },
    ],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    ...changes,
  }
  const text = new TextEncoder().encode(JSON.stringify(doc))
  const n = Math.ceil(text.length / 4) * 4
  const file = new ArrayBuffer(n + 28 + bytes.byteLength)
  new Uint32Array(file, 0, 5).set([0x46546c67, 2, file.byteLength, n, 0x4e4f534a])
  new Uint8Array(file, 20, n).fill(32).set(text)
  new Uint32Array(file, 20 + n, 2).set([bytes.byteLength, 0x004e4942])
  new Float32Array(file, 28 + n).set(bytes)
  return file
}
test('Clay merges nested non-indexed primitives, fixes winding, grounds and computes normals', () => {
  const { geometry: g, subjectY } = readClay(pair())
  g.computeBoundingBox()
  const { min, max } = g.boundingBox!
  assert(Math.abs(min.y - baseHeight) < 1e-6)
  assert(Math.abs(max.x + min.x) < 1e-6)
  assert(Math.abs((min.y + max.y) / 2 - subjectY) < 1e-6)
  assert.equal(g.index?.count, 6)
  assert.equal(g.getAttribute('normal').getZ(5), 1)
  assert(!g.hasAttribute('_bounce'))
  const tiny = readClay(pair({ nodes: [{ mesh: 0, scale: [1e-20, 1e-20, 1e-20] }] }))
  assert(tiny.subjectY > baseHeight)
})
test('Resizing a clay subject keeps its foot on the plinth and moves both aim points', () => {
  const { geometry, subjectY } = readClay(pair())
  geometry.computeBoundingBox()
  const mesh = new Mesh(geometry)
  for (const scale of [0.25, 1, 1.4, 2, 4, 10]) {
    placeSubject(mesh, {
      ...presets[0],
      turn: 46,
      subjectY: scaledHeight(subjectY, scale),
      modelPose: { ...fittedModel, scale },
    })
    mesh.updateMatrixWorld()
    const { min, max } = geometry.boundingBox!.clone().applyMatrix4(mesh.matrixWorld)
    assert(Math.abs(min.y - baseHeight) < 1e-6)
    const y = scaledHeight(subjectY, scale)
    const centre = new Vector3(0, y, 0)
    assert(Math.abs((min.y + max.y) / 2 - y) < 1e-6)
    assert.deepEqual(portraitAim({ subjectY: y, zoom: 100, turn: 45 }), centre.toArray())
    assert.deepEqual(target({ aim: 'Face', subjectY: y }), centre.toArray())
    assert.equal(target({ aim: 'Chest', subjectY: y })[1], (y + baseHeight) / 2)
    assert.deepEqual(target({ aim: 'Backdrop', subjectY: y }), target({ aim: 'Backdrop' }))
  }
  placeSubject(mesh, presets[0])
  assert.equal(mesh.scale.y, 1)
  assert.equal(mesh.position.y, 0)
})
test('A valid GLB can fill the 265 MiB import budget', () => {
  // Extend the binary chunk without adding vertices or decoding textures.
  const size = 265 * 1024 * 1024
  assert.equal(maxModelBytes, size)
  const template = pair({ buffers: [{ byteLength: size }] })
  const header = template.byteLength - 9 * Float32Array.BYTES_PER_ELEMENT
  const bytes = size - header
  const glb = new ArrayBuffer(size)
  new Uint8Array(glb).set(new Uint8Array(pair({ buffers: [{ byteLength: bytes }] })))
  const view = new DataView(glb)
  view.setUint32(8, size, true)
  view.setUint32(header - 8, bytes, true)
  const { geometry } = readClay(glb)
  assert.equal(geometry.index?.count, 6)
  geometry.dispose()
})

test('Clay rejects external resources, compressed or moving assets, bad accessors, cycles and resource overflows', () => {
  for (const invalid of [
    new ArrayBuffer(8),
    new ArrayBuffer(maxModelBytes + 1),
    pair({ images: [{ uri: 'https://invalid.example/x' }] }),
    pair({ extensionsRequired: ['KHR_draco_mesh_compression'] }),
    pair({ animations: [{}] }),
    pair({ nodes: [{ children: [0] }] }),
    pair({ nodes: [{ mesh: 0, scale: [0, 0, 0] }] }),
    pair({ bufferViews: [{ buffer: 0, byteOffset: 12, byteLength: 36 }] }),
    pair({ accessors: [{ count: 1e9, type: 'VEC3', componentType: 5126, bufferView: 0 }] }),
  ])
    assert.throws(() => readClay(invalid))
})

test('Model pivots, inverse rays, placement and the two cameras agree after a transform', () => {
  const { geometry, subjectY } = readClay(pair())
  const modelPose = { seat: 0, x: 0.11, y: 0.04, z: -0.05, rx: 52, ry: -131, rz: 81, scale: 1.7 }
  const rig = {
    ...presets[0],
    sceneTurn: 32,
    cameraAngle: -41,
    modelPose,
    subjectY: scaledHeight(subjectY, modelPose.scale),
  }
  const mesh = new Mesh(geometry)
  placeSubject(mesh, shotRig(rig))
  mesh.updateMatrix()
  const centre = new Vector3(0, subjectY, 0).applyMatrix4(mesh.matrix)
  const frame = subjectFrame(shotRig(rig))
  assert(centre.distanceTo(frame.centre) < 1e-9)
  assert(Math.abs(centre.y - rig.subjectY - modelPose.y) < 1e-9)
  const sample = new Vector3(0.1, 1.22, 0)
  const projected = sample.clone().applyMatrix4(mesh.matrix)
  placeSubject(mesh, worldRig(rig))
  mesh.updateMatrix()
  const world = sample.clone().applyMatrix4(mesh.matrix)
  assert(
    world
      .applyAxisAngle(new Vector3(0, 1, 0), (-rig.cameraAngle * Math.PI) / 180)
      .distanceTo(projected) < 1e-9,
  )
  const seated = seatModel(geometry, subjectY, modelPose)
  assert.equal(seated.x, 0)
  assert.equal(seated.y, 0)
  assert.equal(seated.z, 0)
  for (const scale of [0.25, 1, 1.7, 2, 4, 10]) {
    for (const visible of [true, false]) {
      const stage = { ...defaultStage, visible }
      const placed = {
        ...rig,
        stage,
        subjectY: scaledHeight(subjectY, scale),
        modelPose: { ...seated, scale },
      }
      placeSubject(mesh, worldRig(placed))
      mesh.updateMatrix()
      const points = geometry.getAttribute('position')
      const heights = Array.from(
        { length: points.count },
        (_, i) => new Vector3().fromBufferAttribute(points, i).applyMatrix4(mesh.matrix).y,
      )
      assert(Math.abs(Math.min(...heights) - (visible ? baseHeight : 0)) < 1e-7)
    }
  }
})

test('Reset scene preserves imported subject angle, placement and finish while restoring the preset', () => {
  const base = presets[0]
  const modelPose = { ...fittedModel, x: 0.08, ry: -62, rz: 23, scale: 1.6, seat: 0.01 }
  const state = {
    base,
    rig: { ...base, turn: 91, lights: [], exposure: -2, zoom: 170 },
    selected: '',
    tripodAngle: 0,
    modelPose,
    modelOriginal: true,
  }
  const reset = resetSession(state, true)
  assert.equal(reset.rig.turn, 91)
  assert.equal(reset.modelPose, modelPose)
  assert.equal(reset.modelOriginal, true)
  assert.deepEqual(reset.rig.lights, base.lights)
  assert.equal(reset.rig.zoom, base.zoom)
  assert.equal(reset.rig.exposure, base.exposure)
  const david = resetSession(state, false)
  assert.equal(david.rig.turn, base.turn)
  assert.equal(david.modelPose, undefined)
  assert.equal(david.modelOriginal, undefined)
})

test('Each primitive retains its own finish, the two UV channels and vertex colours', async () => {
  const materials = [
    { pbrMetallicRoughness: { metallicFactor: 0, baseColorFactor: [1, 0, 0, 1] } },
    { pbrMetallicRoughness: { roughnessFactor: 0.25 } },
  ]
  const a = { POSITION: 0, COLOR_0: 0, TEXCOORD_0: 1, TEXCOORD_1: 2 }
  const model = await readModel(
    pair({
      materials,
      accessors: [
        { bufferView: 0, type: 'VEC3', componentType: 5126, count: 3 },
        { bufferView: 0, type: 'VEC2', componentType: 5126, count: 3 },
        { bufferView: 0, type: 'VEC2', componentType: 5121, count: 3, normalized: true },
      ],
      meshes: [
        {
          primitives: [
            { attributes: a, material: 1 },
            { attributes: a, material: 0 },
          ],
        },
      ],
    }),
  )
  assert(model.hasMaterials)
  const g = model.geometry
  assert.deepEqual(
    g.groups.map((group) => group.materialIndex),
    [0, 1, 0, 1],
  )
  assert.equal(g.getAttribute('uv').getY(1), 1)
  assert.equal(g.getAttribute('glbTint').getX(1), 1)
  assert.equal(g.getAttribute('glbUV1').getX(0), 0)
  const pass = new ShaderMaterial()
  const group = originalPass(g, pass)!
  assert.equal(group.length, 2)
  assert.equal(group[0].uniforms.glbRough.value, 0.25)
  assert.equal(group[1].uniforms.glbMetal.value, 0)
  assert.equal(group[1].uniforms.glbBase.value.x, 1)
  let disposed = 0
  group.forEach((m) => m.addEventListener('dispose', () => disposed++))
  g.dispose()
  assert.equal(disposed, 2)
  assert.equal(originalPass(g, pass), undefined)
})

test('Invalid material data and unavailable maps leave valid geometry available as clay', async () => {
  const meshes = [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }]
  for (const source of [
    pair(),
    pair({ meshes }),
    pair({ meshes, materials: [{ pbrMetallicRoughness: { metallicFactor: 14 } }] }),
    pair({
      meshes,
      materials: [{ normalTexture: { index: 0 } }],
      textures: [{ source: 0 }],
      images: [{ bufferView: 0, mimeType: 'image/png' }],
    }),
    pair({ meshes, materials: [{}], extensionsRequired: ['KHR_texture_basisu'] }),
  ]) {
    const { geometry, hasMaterials } = await readModel(source)
    assert.equal(hasMaterials, false)
    assert.equal(geometry.groups.length, 0)
    assert.deepEqual(
      geometry.getAttribute('position').array,
      readClay(source).geometry.getAttribute('position').array,
    )
  }
  await assert.rejects(readModel(pair({ images: [{ uri: 'https://example.com/texture.png' }] })))
})
test('Embedded image preflight reads PNG and JPEG dimensions and rejects bad data', () => {
  const jpeg = new Uint8Array([255, 216, 255, 224, 0, 2, 255, 194, 0, 8, 8, 4, 0, 8, 0, 3])
  assert.deepEqual(imageSize(jpeg, 'image/jpeg'), [2048, 1024])
  const png = new Uint8Array([
    137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 1, 0, 0, 0, 2, 0,
  ])
  assert.deepEqual(imageSize(png, 'image/png'), [256, 512])
  assert.throws(() => imageSize(jpeg, 'image/png'))
  assert.throws(() => imageSize(jpeg.slice(0, 9), 'image/jpeg'))
  assert.throws(() => imageSize(png, 'image/svg+xml'))
})
