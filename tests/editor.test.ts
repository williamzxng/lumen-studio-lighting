import assert from 'node:assert/strict'
import { test } from 'node:test'
import { presets, type Lamp } from '../src/lighting.ts'
import { minimumHeight } from '../src/scene/clearance.ts'
import { beginStudy, changeStudy, keepStudy } from '../src/study.ts'
import { editRig } from '../src/useEditor.ts'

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
