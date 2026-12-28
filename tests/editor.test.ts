import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cameraDefaults, defaultStage, fittedModel, presets, type Lamp } from '../src/lighting.ts'
import { minimumHeight } from '../src/scene/clearance.ts'
import { beginStudy, changeStudy, keepStudy } from '../src/study.ts'
import { editRig, selectPreset, type Session } from '../src/useEditor.ts'

test('Inspector and lesson retain the requested pose and raise only enough to clear the floor', () => {
  const original = presets[0]
  const changes: Partial<Lamp>[] = [
    { height: 0.58 },
    { size: 100, azimuth: -180, distance: 0.45 },
    { azimuth: 0 },
    { type: 'Tube', size: 145, height: 0.58 },
    { type: 'Softbox', size: 125, aim: 'Backdrop', height: 0.58 },
    { size: 4 },
    { height: 1.45321, azimuth: -11.73 },
  ]
  let rig = editRig(original, {})
  let lesson = beginStudy(original)
  for (const patch of changes) {
    const requested = { ...rig.lights[0], ...patch }
    const expected = { ...requested, height: Math.max(requested.height, minimumHeight(requested)) }
    rig = editRig(rig, { lights: [requested, ...rig.lights.slice(1)] })
    lesson = changeStudy(lesson, patch)
    assert.deepEqual(rig.lights[0], expected)
    assert.deepEqual(lesson.lights[0], expected)
    assert.equal(rig.lights[1], original.lights[1])
    assert.equal(lesson.lights[1], original.lights[1])
    assert.deepEqual(keepStudy(original, lesson), rig.lights)
  }
  assert.equal(original.lights[0].height, 2.11)
})

test('Exposure, backdrop and framing changes preserve the light array', () => {
  const rig = presets[0]
  const edited = editRig(rig, { zoom: 135, turn: 45, sweep: '#eeeeee', exposure: 1.5 })
  assert.equal(edited.lights, rig.lights)
  assert.equal(edited.zoom, 135)
})

test('Saved and built-in thumbnails share the current frame until explicit restoration', () => {
  const current: Session = {
    base: presets[0],
    selected: 'key',
    tripodAngle: 36,
    rig: {
      ...presets[0],
      turn: -17,
      zoom: 111,
      sceneTurn: 24,
      cameraAngle: 34,
      camera: { ...cameraDefaults, distance: 3.4, focalLength: 83 },
      stage: { ...defaultStage, height: 0.7, focus: { point: [0.1, 0.12, 0], lift: 0 } },
    },
    modelPose: { ...fittedModel, ry: 19 },
    modelOriginal: true,
  }
  const saved = {
    ...presets[1],
    id: 'user-framing',
    category: 'Saved',
    zoom: 240,
    camera: { ...cameraDefaults, distance: 1.25 },
    stage: { ...defaultStage, visible: false },
    exposure: 0.75,
  }
  const viewed = selectPreset(current, saved)
  assert.equal(viewed.rig.lights, saved.lights)
  assert.equal(viewed.rig.exposure, saved.exposure)
  const builtIn = selectPreset(viewed, presets[2])
  for (const session of [viewed, builtIn]) {
    for (const key of ['turn', 'zoom', 'sceneTurn', 'cameraAngle', 'camera', 'stage'] as const)
      assert.equal(session.rig[key], current.rig[key], key)
    assert.equal(session.tripodAngle, current.tripodAngle)
    assert.equal(session.modelPose, current.modelPose)
    assert.equal(session.modelOriginal, true)
  }
  const restored = selectPreset(viewed, saved, { placement: { pose: fittedModel, original: false } })
  assert.equal(restored.rig.zoom, 240)
  assert.equal(restored.rig.camera, saved.camera)
  assert.equal(restored.rig.stage, saved.stage)
  assert.equal(restored.modelPose, fittedModel)
  assert.equal(restored.modelOriginal, false)
  assert.equal(restored.tripodAngle, 0)
  assert.equal(viewed.base.zoom, 240)
})
