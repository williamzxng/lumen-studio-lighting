import test from 'node:test'
import assert from 'node:assert/strict'
import { modelAccept, modelFiles } from '../src/scene/modelFiles.ts'
import { decodeDataUri, localFiles } from '../src/scene/localAssets.ts'

const files = (...names: string[]) => names.map((name) => new File([], name))

test('the picker accepts all five formats and passes the model first in any selection order', () => {
  const extensions = modelAccept.split(',')
  for (const [model, ...other] of [
    ['studio.glb'],
    ['studio.GLTF', 'albedo.JPEG', 'studio.BIN', 'roughness.png'],
    ['studio.FBX', 'map.jpg'],
    ['studio.obj', 'photo.png', 'paint.MTL'],
    ['studio.stl'],
  ]) {
    const selected = files(...other, model)
    for (const file of selected)
      assert(extensions.includes('.' + file.name.split('.').at(-1)!.toLowerCase()))
    assert.deepEqual(
      modelFiles(selected).map((file) => file.name),
      [model, ...other],
    )
    assert.equal(modelFiles(files(model)).length, 1)
  }
})

test('the picker rejects ambiguous models and unrelated files', () => {
  for (const selection of [
    ['cow.gltf', 'cow.fbx'],
    ['file.bin'],
    ['map.png'],
    ['cow.glb', 'map.jpg'],
    ['cow.fbx', 'cow.mtl'],
    ['cow.stl', 'cow.bin'],
    ['cow.gltf', 'script.js'],
  ])
    assert.throws(() => modelFiles(files(...selection)))
})

test('local lookup decodes paths without guessing between duplicate filenames', () => {
  const [a, b] = ['Paint Map.png', 'paint map.PNG'].map((name) => ({ name, data: new ArrayBuffer(8) }))
  assert.equal(localFiles([a])('../model/Paint%20Map.PNG?version=2'), a)
  assert.equal(localFiles([a])('https://example.invalid/no.png'), undefined)
  assert.throws(() => localFiles([a, b])('Paint%20Map.png'), /supporting files/)
})

test('inline texture decoding validates MIME and the decoded size', () => {
  assert.throws(() => decodeDataUri('data:text/html;base64,YWJj'))
  assert.throws(() => decodeDataUri('data:image/png;base64,YWJj', 2))
  assert.equal(decodeDataUri('data:image/png;base64,YWJj', 3).data.byteLength, 3)
})
