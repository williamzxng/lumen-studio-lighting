import test from 'node:test'
import assert from 'node:assert/strict'
import { Mesh, PlaneGeometry, TorusKnotGeometry } from 'three'
import { STLExporter } from 'three/addons/exporters/STLExporter.js'
import { Document, NodeIO } from '@gltf-transform/core'
import { baseHeight } from '../src/lighting.ts'
import { readModel, renderTriangles, renderVertices } from '../src/scene/clay.ts'
import { importMesh } from '../src/scene/importMesh.ts'

// Adjacent panels use the same local positions with different transforms,
// independent materials, two UV sets and an opposing vertex-colour ramp.
async function panels(segments: number) {
  const g = new PlaneGeometry(1, 1, segments, segments)
  const doc = new Document()
  const buffer = doc.createBuffer()
  const scene = doc.createScene()
  const positions = g.getAttribute('position').array as Float32Array
  const uv = g.getAttribute('uv').array as Float32Array
  const indices = g.index!.array
  const position = doc.createAccessor().setType('VEC3').setArray(positions).setBuffer(buffer)
  const tex = doc.createAccessor().setType('VEC2').setArray(uv).setBuffer(buffer)
  const tex2 = doc
    .createAccessor()
    .setType('VEC2')
    .setArray(uv.map((x) => 1 - x))
    .setBuffer(buffer)
  const faces = doc.createAccessor().setType('SCALAR').setArray(indices).setBuffer(buffer)
  for (const side of [0, 1]) {
    const colors = new Float32Array(positions.length)
    for (let i = 0; i < positions.length / 3; i++) {
      colors[i * 3] = side
      colors[i * 3 + 1] = uv[i * 2]
      colors[i * 3 + 2] = 1 - uv[i * 2 + 1]
    }
    const tint = doc.createAccessor().setType('VEC3').setArray(colors).setBuffer(buffer)
    const p = doc
      .createPrimitive()
      .setAttribute('POSITION', position)
      .setAttribute('TEXCOORD_0', tex)
      .setAttribute('TEXCOORD_1', tex2)
      .setAttribute('COLOR_0', tint)
      .setIndices(faces)
      .setMaterial(doc.createMaterial().setMetallicFactor(side))
    scene.addChild(
      doc.createNode().setMesh(doc.createMesh().addPrimitive(p)).setTranslation([side, 0, 0]),
    )
  }
  g.dispose()
  return new Uint8Array(await new NodeIO().writeBinary(doc)).buffer
}

test('Dense GLB keeps its seat, two material ranges, both UVs and vertex colours on the compact mesh', async () => {
  const data = await panels(210)
  const { geometry: g, hasMaterials, reduced } = await readModel(data)
  assert.deepEqual(reduced, { triangles: 176400, vertices: 89042 })
  assert(hasMaterials)
  assert.equal(g.groups.length, 2)
  const idx = g.index!
  assert(idx.count / 3 <= renderTriangles && idx.count / 3 > 140000)
  const p = g.getAttribute('position')
  assert(p.count <= renderVertices && p.count < reduced.vertices)
  const uv = g.getAttribute('uv'),
    second = g.getAttribute('glbUV1'),
    tint = g.getAttribute('glbTint')
  let end = 0
  for (const group of g.groups) {
    assert.equal(group.start, end)
    assert(group.count > 0 && group.count % 3 === 0)
    end += group.count
    for (let i = group.start; i < end; i += 29) {
      const j = idx.getX(i)
      assert(j < p.count)
      assert.equal(tint.getX(j), group.materialIndex)
      assert.equal(tint.getY(j), uv.getX(j))
      assert.equal(tint.getZ(j), second.getY(j))
      assert(Math.abs(second.getX(j) + uv.getX(j) - 1) < 1e-6)
    }
  }
  assert.equal(end, idx.count)
  g.computeBoundingBox()
  assert(Math.abs(g.boundingBox!.min.y - baseHeight) < 1e-6)
  assert(Math.abs(g.boundingBox!.max.x - 0.265) < 1e-6)
  g.dispose()
})

test('Small models bypass reduction and preserve original indices', async () => {
  const model = await readModel(await panels(4))
  assert.equal(model.reduced, undefined)
  assert.equal(model.geometry.index!.count, 64 * 3)
  assert.equal(model.geometry.getAttribute('position').count, 50)
  model.geometry.dispose()
})

test('A vertex-only overage drops unused vertices without reducing the triangle count', async () => {
  const doc = new Document()
  const buffer = doc.createBuffer()
  const vertices = new Float32Array(300001 * 3)
  vertices.set([0, 0, 0, 1, 0, 0, 0, 1, 0])
  const p = doc
    .createPrimitive()
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(vertices).setBuffer(buffer))
    .setIndices(
      doc
        .createAccessor()
        .setType('SCALAR')
        .setArray(new Uint32Array([0, 1, 2]))
        .setBuffer(buffer),
    )
  doc.createScene().addChild(doc.createNode().setMesh(doc.createMesh().addPrimitive(p)))
  const mesh = await readModel(new Uint8Array(await new NodeIO().writeBinary(doc)).buffer)
  assert.deepEqual(mesh.reduced, { triangles: 1, vertices: 300001 })
  assert.equal(mesh.geometry.index!.count, 3)
  assert.equal(mesh.geometry.getAttribute('position').count, 3)
  mesh.geometry.dispose()
})

test('Expanded OBJ corners weld before reduction and keep the material assigned to each face', async () => {
  const rows = ['mtllib test.mtl']
  const n = 225
  for (let y = 0; y <= n; y++) for (let x = 0; x <= n; x++) rows.push('v ' + x + ' ' + y + ' 0')
  for (let y = 0; y < n; y++) {
    if (y === 0 || y === 100) rows.push('usemtl ' + (y === 0 ? 'red' : 'blue'))
    for (let x = 0; x < n; x++) {
      const i = 1 + y * (n + 1) + x
      rows.push('f ' + [i, i + 1, i + n + 2, i + n + 1].join(' '))
    }
  }
  const data = (name: string, text: string) => ({ name, data: new TextEncoder().encode(text).buffer })
  const mesh = await importMesh(data('test.obj', rows.join('\n')), [
    data('test.mtl', 'newmtl red\nKd 1 0 0\nnewmtl blue\nKd 0 0 1'),
  ])
  assert.deepEqual(mesh.reduced, { triangles: 101250, vertices: 303750 })
  assert(mesh.hasMaterials)
  assert.equal(mesh.geometry.groups.length, 2)
  assert(mesh.geometry.getAttribute('position').count < 60000)
  assert(mesh.geometry.index!.count <= 300000)
  mesh.geometry.dispose()
})

test('Dense binary STL welds face corners, keeps its colour and stays within both budgets', async () => {
  const knot = new TorusKnotGeometry(1, 0.34, 400, 150)
  const stl = new STLExporter().parse(new Mesh(knot), { binary: true })
  knot.dispose()
  new Uint8Array(stl.buffer).set([67, 79, 76, 79, 82, 61, 255, 0, 0, 255]) // COLOR= and RGBA
  for (let i = 84; i < stl.byteLength; i += 50) stl.setUint16(i + 48, 0x8000, true)
  const mesh = await importMesh({ name: 'knot.stl', data: stl.buffer }, [])
  assert.deepEqual(mesh.reduced, { triangles: 120000, vertices: 360000 })
  assert(mesh.hasMaterials)
  const g = mesh.geometry
  assert(g.index!.count > 0 && g.index!.count / 3 <= 100000)
  assert(g.getAttribute('position').count <= renderVertices)
  const tint = g.getAttribute('glbTint')
  assert.deepEqual([tint.getX(0), tint.getY(0), tint.getZ(0)], [1, 0, 0])
  g.dispose()
})
