import test from 'node:test'
import assert from 'node:assert/strict'
import { cameraDefaults, defaultStage, fittedModel, presets, type FocusPoint } from '../src/lighting.ts'
import { changeSubject, resetSession } from '../src/useEditor.ts'
import { withoutModelTargets, workLightRig } from '../src/scene/modelTransform.ts'
import { subjectFrame } from '../src/scene/subject.ts'
import { checkMeshSize, fitsSourceBudget, maxModelBytes, ModelImportError } from '../src/scene/clay.ts'
import { importMesh } from '../src/scene/importMesh.ts'

test('Changing mesh clears picked targets in the scene and reset point, preserving centre tracking', () => {
  const pick: FocusPoint = { point: [0.21, -0.1, 0.07], lift: 0.07 }
  const lamp = { ...presets[0].lights[0], pick }
  const base = { ...presets[0], lights: [lamp], stage: { ...defaultStage, focus: pick } }
  const current = {
    base,
    rig: base,
    tripodAngle: -35,
    selected: lamp.id,
    modelPose: { ...fittedModel, ry: 88 },
    modelOriginal: true,
  }
  const next = changeSubject(current, false)
  assert.equal(next.modelPose, undefined)
  assert.equal(next.modelOriginal, false)
  assert.equal(next.tripodAngle, -35)
  for (const { rig } of [next, resetSession(next, true)]) {
    assert.equal(rig.stage?.focus, undefined)
    assert.equal(rig.lights[0].pick, undefined)
    assert.equal(rig.lights[0].id, lamp.id)
  }
  const sameFile = changeSubject(current, true, true)
  assert.equal(sameFile.rig.stage?.focus, pick)
  assert.equal(sameFile.rig.lights[0].pick, pick)
  const centre: FocusPoint = { point: [0, 0, 0], lift: 0.14 }
  const tracked = withoutModelTargets({ ...base, stage: { ...base.stage, focus: centre } })
  assert.equal(tracked.stage.focus, centre)
  assert.equal(tracked.lights[0].pick, undefined)
  assert.equal(withoutModelTargets(tracked), tracked)
})

test('The temporary work light follows a placed subject without changing the camera framing or saved rig', () => {
  const dark = {
    ...presets[0],
    exposure: -3,
    lights: [],
    subjectY: 1.25,
    camera: { ...cameraDefaults, shutter: 800, iso: 50, distance: 4.26, tilt: 8 },
    stage: { ...defaultStage, visible: false, scale: 2 },
    modelPose: { ...fittedModel, x: 0.36, y: 0.12 },
  }
  const preview = workLightRig(dark)
  assert.equal(preview.lights.length, 1)
  const light = workLightRig({ ...dark, stage: { ...dark.stage, scale: 1 } }).lights[0]
  assert.equal(preview.lights[0].distance, light.distance * 2)
  assert.equal(preview.lights[0].height, light.height)
  assert.equal(preview.lights[0].stage, dark.stage)
  assert.deepEqual(preview.lights[0].aimPoint, subjectFrame(dark).centre.toArray())
  assert.equal(preview.camera?.distance, dark.camera.distance)
  assert.equal(preview.camera?.tilt, dark.camera.tilt)
  assert.equal(preview.camera?.iso, cameraDefaults.iso)
  assert.equal(preview.exposure, 0)
  assert.equal(dark.camera.iso, 50)
  assert.equal(dark.exposure, -3)
  assert.deepEqual(dark.lights, [])
})

test('Local placement matches the source mesh bytes independently of file name', async () => {
  const mesh = 'v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n'
  const load = (name: string, source: string) =>
    importMesh({ name, data: new TextEncoder().encode(source).buffer }, [])
  const original = await load('one.obj', mesh)
  const renamed = await load('renamed.obj', mesh)
  const different = await load('one.obj', mesh.replace('1 0 0', '2 0 0'))
  assert.match(original.fingerprint, /^[0-9a-f]{64}$/)
  assert.equal(original.fingerprint, renamed.fingerprint)
  assert.notEqual(original.fingerprint, different.fingerprint)
  for (const item of [original, renamed, different]) item.geometry.dispose()
})

test('Raw OBJ maps have room to resize, with separate byte caps before decoding', () => {
  const model = { name: 'lion.obj', size: 61_224_840 }
  const material = { name: 'lion.mtl', size: 490 }
  const texture = { name: 'lion.PNG', size: 93_943_854 }
  assert(model.size + material.size + texture.size <= maxModelBytes)
  assert(fitsSourceBudget([model, material, texture]))
  const remaining = maxModelBytes - texture.size
  assert(fitsSourceBudget([model, texture, { name: 'roughness.jpg', size: remaining }]))
  assert(!fitsSourceBudget([model, texture, { name: 'roughness.jpg', size: remaining + 1 }]))
  assert(!fitsSourceBudget([{ ...model, size: maxModelBytes }, material]))
  assert(!fitsSourceBudget([{ name: 'lion.glb', size: maxModelBytes + 1 }]))
})

test('The processed OBJ budget includes companion files and rejects a single byte over the limit', async () => {
  const file = {
    name: 'part.obj',
    data: new TextEncoder().encode('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n').buffer,
  }
  // An unreferenced companion counts before decoding, just as it does in the picker.
  const image = { name: 'map.png', data: new ArrayBuffer(maxModelBytes - file.data.byteLength) }
  const model = await importMesh(file, [image])
  model.geometry.dispose()
  await assert.rejects(
    importMesh(file, [image, { name: 'extra.png', data: new ArrayBuffer(1) }]),
    /oversized mesh/,
  )
})

test('GLB and expanded OBJ/STL report specific geometry limits and accept their boundaries', async () => {
  checkMeshSize(3_000_000, 1_000_000)
  assert.throws(() => checkMeshSize(3_000_001, 1000), ModelImportError)
  assert.throws(() => checkMeshSize(200000, 1_000_001), ModelImportError)
  const data = new ArrayBuffer(84 + 1_000_001 * 50)
  new DataView(data).setUint32(80, 1_000_001, true)
  await assert.rejects(importMesh({ name: 'oversize.stl', data }, []), ModelImportError)
})

test('A rejected OBJ reports its face count and a missing MTL texture is surfaced without losing the mesh', async () => {
  const data = (text: string) => new TextEncoder().encode(text).buffer
  const vertices = 'v 0 0 0\nv 0 1 0\nv 1 0 0\n'
  await assert.rejects(
    importMesh({ name: 'large.obj', data: data(vertices + 'f 1 2 3\n'.repeat(1_000_001)) }, []),
    (error) => error instanceof ModelImportError && error.detail.includes('1000001 > 1000000'),
  )
  const model = await importMesh({ name: 'test.obj', data: data(vertices + 'usemtl test\nf 1 2 3\n') }, [
    { name: 'test.mtl', data: data('newmtl test\nKd 0.8 0.7 0.6\nmap_Kd missing.png\n') },
  ])
  assert.deepEqual(model.missing, ['missing.png'])
  assert.ok(model.hasMaterials)
  model.geometry.dispose()
})
