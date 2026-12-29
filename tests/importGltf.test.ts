import assert from 'node:assert/strict'
import test from 'node:test'
import { ModelImportError, prepareGltf } from '../src/scene/clay.ts'
import { convertGltf } from '../src/scene/importGltf.ts'

const triangle = new Float32Array([0, 0, 0, 0.125, 0.875, 1, 0, 0, 1, 0.75, 0, 1, 0, 0, 0])
const order = new Uint8Array([2, 0, 1])
const files = [
  { name: 'Order.bin', data: order.buffer },
  { name: 'My Triangle.bin', data: triangle.buffer },
]
const png = Uint8Array.from(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  ),
)

function scene() {
  return {
    asset: { version: '2.0' },
    buffers: [
      { uri: 'Order.bin', byteLength: order.byteLength },
      { uri: '../geometry/My%20Triangle.bin', byteLength: triangle.byteLength },
    ],
    bufferViews: [
      { buffer: 0, byteLength: order.byteLength },
      { buffer: 1, byteLength: triangle.byteLength, byteStride: 20 },
    ],
    accessors: [
      { bufferView: 0, type: 'SCALAR', componentType: 5121, count: 3 },
      { bufferView: 1, type: 'VEC3', componentType: 5126, count: 3 },
      { bufferView: 1, type: 'VEC2', componentType: 5126, count: 3, byteOffset: 12 },
    ],
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 1, TEXCOORD_0: 2 }, indices: 0, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
    textures: [{ source: 0 }],
    images: [{ uri: 'textures/paint%20map.png' }],
  }
}
const gltf = (doc: object) => ({
  name: 'scene.gltf',
  data: new TextEncoder().encode(JSON.stringify(doc)).buffer,
})

test('glTF aligns separate binary buffers, retains interleaved UV orientation and resolves local images', async () => {
  const file = gltf(scene())
  const { doc, data, missing } = await convertGltf(file, [
    { name: 'Paint Map.PNG', data: png.buffer },
    ...files,
  ])
  assert.deepEqual(missing, [])
  assert.deepEqual(doc.buffers, [{ byteLength: data.byteLength }])
  assert(doc.bufferViews.every((v) => v.buffer === 0))
  assert.equal(doc.bufferViews[1].byteOffset, 4)
  assert.deepEqual(doc.images, [{ bufferView: 2, mimeType: 'image/png' }])
  assert.deepEqual(new Uint8Array(data, doc.bufferViews[2].byteOffset), png)
  const model = await prepareGltf(doc, data, file.data)
  assert.deepEqual([...model.index], [...order])
  assert.deepEqual([...model.surface!.uv], [0.125, 0.875, 1, 0.75, 0, 0])
})

test('glTF reuses one binary companion and reads images only from its declared range', async () => {
  const source = scene()
  const data = new Uint8Array(64 + png.length)
  data.set(order)
  data.set(new Uint8Array(triangle.buffer), 4)
  data.set(png, 64)
  const buffers = [{ uri: 'packed.bin', byteLength: data.length }]
  const packed = gltf({
    ...source,
    buffers,
    bufferViews: [
      source.bufferViews[0],
      { ...source.bufferViews[1], buffer: 0, byteOffset: 4 },
      { buffer: 0, byteOffset: 64, byteLength: png.length },
    ],
    images: [{ bufferView: 2, mimeType: 'image/png' }],
  })
  const result = await convertGltf(packed, [{ name: 'packed.bin', data: data.buffer }])
  assert.equal(result.data, data.buffer)
  const model = await prepareGltf(result.doc, result.data, packed.data)
  assert.deepEqual(model.surface!.binary.subarray(64), png)
})

test('glTF fingerprints include geometry in a separate BIN even if the JSON stays the same', async () => {
  const source = gltf(scene())
  const fingerprint = async (geometry: Float32Array<ArrayBuffer>) => {
    const { doc, data } = await convertGltf(source, [files[0], { ...files[1], data: geometry.buffer }])
    return (await prepareGltf(doc, data, source.data)).fingerprint
  }
  const changed = triangle.slice()
  changed[5] = 2
  assert.notEqual(await fingerprint(changed), await fingerprint(triangle))
})

test('glTF handles inline data, bufferView images and JPEG files in one scene', async () => {
  const source = scene()
  const inline = (mime: string, bytes: Uint8Array) =>
    'data:' + mime + ';base64,' + Buffer.from(bytes).toString('base64')
  source.buffers[0].uri = 'data:application/octet-stream,%02%00%01'
  source.buffers[1].uri = inline('application/gltf-buffer', new Uint8Array(triangle.buffer))
  const photo = new Uint8Array([255, 216, 255, 217])
  const file = gltf({
    ...source,
    buffers: [...source.buffers, { uri: 'map.bin', byteLength: png.length }],
    bufferViews: [...source.bufferViews, { buffer: 2, byteLength: png.length }],
    images: [
      { uri: inline('image/png', png) },
      { bufferView: 2, mimeType: 'image/png' },
      { uri: 'a.jpeg' },
    ],
  })
  const { doc, data, missing } = await convertGltf(file, [
    { name: 'a.jpeg', data: photo.buffer },
    { name: 'map.bin', data: png.buffer },
  ])
  assert.deepEqual(missing, [])
  assert.deepEqual(
    doc.images!.map((i) => i.mimeType),
    ['image/png', 'image/png', 'image/jpeg'],
  )
  const bytes = doc.images!.map(({ bufferView }) => {
    const view = doc.bufferViews[bufferView]
    return new Uint8Array(data, view.byteOffset, view.byteLength)
  })
  assert.deepEqual(bytes, [png, png, photo])
  assert.deepEqual([...(await prepareGltf(doc, data, file.data)).index], [...order])
})

test('glTF never fetches missing resources and retains other texture slots', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', () => assert.fail('Expected local files only'))
  const source = scene()
  await assert.rejects(
    convertGltf(gltf(source), files.slice(0, 1)),
    (e) =>
      e instanceof ModelImportError &&
      e.message === 'Select the model and its supporting files together.' &&
      e.detail === 'My Triangle.bin',
  )
  const ref = { index: 1, extensions: { KHR_texture_transform: { offset: [0.5, 0.5] } } }
  const { doc, missing } = await convertGltf(
    gltf({
      ...source,
      images: [{ uri: 'https://invalid.example/normal%20map.png' }, { uri: 'colour.png' }],
      textures: [{ source: 0 }, { source: 1 }],
      materials: [
        {
          normalTexture: { index: 0 },
          pbrMetallicRoughness: { baseColorTexture: ref, roughnessFactor: 0.2 },
        },
      ],
    }),
    [...files, { name: 'colour.png', data: png.buffer }],
  )
  assert.equal(fetch.mock.callCount(), 0)
  assert.deepEqual(missing, ['normal map.png'])
  assert.deepEqual(doc.textures, [{ source: 0 }])
  const material = doc.materials![0]
  assert.equal(material.normalTexture, undefined)
  assert.equal(material.pbrMetallicRoughness!.roughnessFactor, 0.2)
  assert.deepEqual(material.pbrMetallicRoughness!.baseColorTexture, { ...ref, index: 0 })
})

test('glTF rejects unsupported features, short buffers and invalid view and accessor bounds before merging', async () => {
  const source = scene()
  const [indices, positions, uv] = source.accessors
  const [first, second] = source.bufferViews
  for (const override of [
    { asset: { version: '1.0' } },
    { skins: [{}] },
    { animations: [{}] },
    { nodes: [{ mesh: 0, skin: 0 }] },
    { extensionsRequired: ['KHR_draco_mesh_compression'] },
    { extensionsUsed: ['EXT_meshopt_compression'] },
    { meshes: [{ primitives: [{ extensions: { KHR_draco_mesh_compression: {} } }] }] },
    { bufferViews: [first, { ...second, extensions: { EXT_meshopt_compression: {} } }] },
    { meshes: [{ primitives: [{ targets: [{}] }] }] },
    { buffers: [source.buffers[0], { ...source.buffers[1], byteLength: 61 }] },
    { bufferViews: [{ ...first, byteLength: 4 }, second] },
    { bufferViews: [first, { ...second, byteStride: 19 }] },
    { accessors: [indices, { ...positions, byteOffset: 2 }, uv] },
    { accessors: [indices, positions, { ...uv, count: 4 }] },
    { images: [{ bufferView: 2, mimeType: 'image/png' }] },
  ]) {
    await assert.rejects(
      convertGltf(gltf({ ...source, ...override }), files),
      (e) => e instanceof ModelImportError && e.message === 'Use a static, uncompressed model.',
      JSON.stringify(override),
    )
  }
})
